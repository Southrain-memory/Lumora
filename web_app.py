import argparse
import errno
import json
import os
import shutil
import signal
import select
import sqlite3
import subprocess
import sys
import threading
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import parse_qs, urlparse
from urllib.request import ProxyHandler, Request, build_opener, urlopen

import studio
from ai import (selection_task, study_expressions, AiStore, ClientGone, UpstreamError, profile_for_form, list_models_for_form, public_profiles, read_profiles, list_upstream_models, load_config,
                open_chat_stream, prepare_chat, probe_context_window, public_config, run_chat_turns, save_config, test_connection)
from backup import export_full, restore_full
from knowledge import citation_matches
from storage import ExpressionStore, parse_backup
from suggestions import build_suggestions


ASSETS = Path(__file__).resolve().parent / "web"
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/phone-preview": ("phone-preview.html", "text/html; charset=utf-8"),
    "/phone-view": ("index.html", "text/html; charset=utf-8"),
    "/phone-preview.css": ("phone-preview.css", "text/css; charset=utf-8"),
    "/chat-navigation.css": ("chat-navigation.css", "text/css; charset=utf-8"),
    "/chat-navigation.js": ("chat-navigation.js", "text/javascript; charset=utf-8"),
    "/chat-controls.css": ("chat-controls.css", "text/css; charset=utf-8"),
    "/magic.css": ("magic.css", "text/css; charset=utf-8"),
    "/ambient-embers.js": ("ambient-embers.js", "text/javascript; charset=utf-8"),
    "/wand-cursor.js": ("wand-cursor.js", "text/javascript; charset=utf-8"),
    "/wand-cursor.svg": ("wand-cursor.svg", "image/svg+xml"),
    "/sidebar.css": ("sidebar.css", "text/css; charset=utf-8"),
    "/mobile.css": ("mobile.css", "text/css; charset=utf-8"),
    "/mobile.js": ("mobile.js", "text/javascript; charset=utf-8"),
    "/desktop.css": ("desktop.css", "text/css; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/overlay-motion.js": ("overlay-motion.js", "text/javascript; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/glass.js": ("glass.js", "text/javascript; charset=utf-8"),
    "/studio.js": ("studio.js", "text/javascript; charset=utf-8"),
    "/ai.js": ("ai.js", "text/javascript; charset=utf-8"),
    "/marked.min.js": ("marked.min.js", "text/javascript; charset=utf-8"),
    "/purify.min.js": ("purify.min.js", "text/javascript; charset=utf-8"),
    "/favicon.ico": ("lumora-mark-48.png", "image/png"),
    "/lumora-mark-48.png": ("lumora-mark-48.png", "image/png"),
    "/lumora-mark-192.png": ("lumora-mark-192.png", "image/png"),
    "/lumora-mark-512.png": ("lumora-mark-512.png", "image/png"),
    "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"),
    **{f"/brands/{name}.webp": (f"brands/{name}.webp", "image/webp")
       for name in ("deepseek", "claude", "openai", "gemini", "zhipu", "moonshot",
                    "doubao", "baidu", "minimax", "meta", "mistral", "xai")},
}
HOST = os.environ.get("LUMORA_HOST", "127.0.0.1")
PORT = int(os.environ.get("LUMORA_PORT", "18467"))
# 代码版本标记：/health 会报告它。双击启动时若发现端口上是旧版本实例，
# 新进程会自动请旧实例退出并接管端口，无需注销或手动重启。
APP_BUILD = 68
VERSION = "1.4.0"
# 远程访问白名单：默认仅放行本机入口，不内置任何个人域名（防 DNS 重绑定）。
# 需要远程访问时用 LUMORA_ALLOWED_HOSTS（逗号分隔）显式声明对外域名；
# Host/Origin 检查只放行本机与这些域名。
REMOTE_AUTHORITIES = tuple(h.strip().lower() for h in os.environ.get("LUMORA_ALLOWED_HOSTS", "").split(",") if h.strip())
# 更新检查：仅在配置了 LUMORA_UPDATE_REPO（owner/repo）时启用，读取 GitHub
# 最新 Release 并给出更新命令；默认关闭，不影响本机使用。
UPDATE_REPO = os.environ.get("LUMORA_UPDATE_REPO", "").strip()
UPDATE_COMMAND = os.environ.get("LUMORA_UPDATE_COMMAND", "curl -fsSL https://raw.githubusercontent.com/Southrain-memory/Lumora/main/deploy/install.sh | bash")
_update_cache = {"at": 0.0, "data": None}


def build_authorities(host, port, remote_authorities=()):
    """构造 Host/Origin 白名单。

    监听通配地址（如 Docker 的 LUMORA_HOST=0.0.0.0）时，宿主机经回环访问，
    浏览器的 Host/Origin 是 127.0.0.1 / localhost / [::1]，需一并放行；
    外网域名仍只认 remote_authorities，防 DNS 重绑定不受影响。
    """
    authority = f"{host}:{port}"
    allowed_hosts = {authority, *remote_authorities}
    allowed_origins = {f"http://{authority}"}
    if host in ("0.0.0.0", "::", ""):
        for loopback in ("127.0.0.1", "localhost", "[::1]"):
            local_authority = f"{loopback}:{port}"
            allowed_hosts.add(local_authority)
            allowed_origins.add(f"http://{local_authority}")
    for remote in remote_authorities:
        allowed_origins.add(f"https://{remote}")
        allowed_origins.add(f"http://{remote}")
    return allowed_hosts, allowed_origins


class PhraseVaultServer(ThreadingHTTPServer):
    def __init__(self, path, port, ai_path):
        with closing(ExpressionStore(path)) as store:
            studio.migrate(store.db)
        self.db_path = path
        self.ai_db_path = ai_path
        # 浏览器真实加载页面时更新这个时间戳文件，供“页面是否打开”确认。
        self.visit_stamp = path.parent / "page_visit.stamp"
        self._visit_lock = threading.Lock()
        super().__init__((HOST, port), RequestHandler)
        self.authority = f"{HOST}:{self.server_port}"
        self.url = f"http://{self.authority}"
        self.allowed_hosts, self.allowed_origins = build_authorities(
            HOST, self.server_port, REMOTE_AUTHORITIES)


class RequestHandler(BaseHTTPRequestHandler):
    def send_content(self, data, content_type, status=200, download=None, allow_same_origin_frame=False):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        ancestors = "'self'" if allow_same_origin_frame else "'none'"
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors " + ancestors)
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, data, status=200):
        self.send_content(json.dumps(data, ensure_ascii=False).encode("utf-8"),
                          "application/json; charset=utf-8", status)

    def allowed_host(self):
        host = self.headers.get("Host")
        if host in self.server.allowed_hosts:
            return True
        self.send_json({"error": "请从 Lumora 允许的入口打开页面。"}, 403)
        return False

    def do_GET(self):
        if not self.allowed_host():
            return
        if self.path == "/health":
            self.send_json({"app": "Lumora", "build": APP_BUILD, "version": VERSION})
        elif self.path == "/api/release-notes":
            notes_path = Path(__file__).resolve().parent / "RELEASE_NOTES.md"
            try:
                notes = notes_path.read_text("utf-8") if notes_path.exists() else ""
            except OSError:
                notes = ""
            self.send_json({"version": VERSION, "notes": notes})
        elif self.path == "/api/update/check":
            self.send_json(check_update())
        elif self.path.startswith("/api/ai/suggestions"):
            exclude = [value for value in parse_qs(urlparse(self.path).query).get("exclude", [""])[0].split(",") if value][:30]
            try:
                with closing(ExpressionStore(self.server.db_path)) as store, \
                        closing(AiStore(self.server.ai_db_path)) as chat:
                    self.send_json({"suggestions": build_suggestions(store, chat, exclude=exclude)})
            except sqlite3.Error as error:
                self.send_json({"error": str(error)}, 500)
        elif self.path == "/api/ai/profiles":
            try:
                self.send_json(public_profiles(read_profiles()))
            except ValueError as error:
                self.send_json({"error": str(error)}, 500)
        elif self.path == "/api/ai/config":
            try:
                config = load_config()
                payload = dict(public_config(config), profile_id=read_profiles()["active"])
                payload["context_window"] = probe_context_window(config)
                self.send_json(payload)
            except ValueError as error:
                self.send_json({"error": str(error)}, 500)
        elif self.path == "/api/ai/models":
            models = list_upstream_models(load_config())
            if models is None:
                self.send_json({"error": "无法从模型服务读取模型列表。"}, 502)
            else:
                self.send_json({"models": models})
        elif self.path.startswith("/api/ai/conversations") or self.path.startswith("/api/ai/messages"):
            self.handle_ai_get()
        elif self.path in FILES:
            if self.path == "/":
                try:
                    with self.server._visit_lock:
                        self.server.visit_stamp.touch()
                except OSError:
                    pass
            filename, content_type = FILES[self.path]
            self.send_content((ASSETS / filename).read_bytes(), content_type,
                              allow_same_origin_frame=self.path == "/phone-view")
        elif self.path == "/api/backup/full":
            try:
                with closing(ExpressionStore(self.server.db_path)) as store, \
                        closing(AiStore(self.server.ai_db_path)) as chat:
                    snapshot = export_full(store, chat)
                payload = (json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
                self.send_content(payload, "application/json; charset=utf-8",
                                  download="Lumora-full-backup.json")
            except (sqlite3.Error, ValueError) as error:
                self.send_json({"error": str(error)}, 500)
        elif self.path in ("/api/entries", "/api/backup"):
            try:
                with closing(ExpressionStore(self.server.db_path)) as store:
                    if self.path == "/api/backup":
                        self.send_content(store.backup(), "application/json; charset=utf-8",
                                          download="Lumora-backup.json")
                    else:
                        rows = store.backup_records()
                        for row in rows:
                            row["id"] = str(row["id"])
                        self.send_json(rows)
            except sqlite3.Error as error:
                self.send_json({"error": str(error)}, 500)
        else:
            self.send_json({"error": "找不到这个页面。"}, 404)

    def handle_ai_get(self):
        route = urlparse(self.path)
        try:
            with closing(AiStore(self.server.ai_db_path)) as store:
                if route.path == "/api/ai/conversations":
                    rows = store.conversations()
                    for row in rows:
                        row["id"] = str(row["id"])
                    self.send_json(rows)
                elif route.path == "/api/ai/messages":
                    conversation_id = int((parse_qs(route.query).get("conversation_id") or ["0"])[0])
                    if store.conversation(conversation_id) is None:
                        self.send_json({"error": "对话不存在。"}, 404)
                        return
                    messages = []
                    with closing(ExpressionStore(self.server.db_path)) as expressions:
                        all_entries = {entry.id: entry for entry in expressions.entries()}
                    for message in store.messages(conversation_id):
                        task = selection_task(message.content) if message.role == "user" else None
                        ref_labels = []
                        for ref in message.refs:
                            kind = ref.get("kind")
                            if kind == "today":
                                ref_labels.append("今日收藏")
                            elif kind == "recent":
                                ref_labels.append(f"最近 {ref.get('days', 7)} 天收藏")
                            elif kind == "all":
                                ref_labels.append("全部表达库")
                            elif kind == "range":
                                ref_labels.append(ref["start"] if ref["start"] == ref["end"]
                                                  else f"{ref['start']} ~ {ref['end']}")
                            elif kind == "ids":
                                known = sum(1 for value in ref.get("ids", []) if int(value) in all_entries)
                                ref_labels.append(f"引用 {known} 条表达" if known else "引用已删除")
                        citations = []
                        for citation in message.citations:
                            row = dict(citation) if isinstance(citation, dict) else {}
                            entry = all_entries.get(row.get("id"))
                            if entry is None and str(row.get("id", "")).isdigit():
                                entry = all_entries.get(int(row["id"]))
                            row["valid"] = citation_matches(row, entry)
                            citations.append(row)
                        messages.append({"id": str(message.id), "task": task[0] if task else None,
                                         "selection": task[1] if task else None, "role": message.role,
                                         "finish_reason": message.finish_reason,
                                         "citations": citations, "ref_labels": ref_labels,
                                         "content": message.content, "stopped": message.stopped})
                    self.send_json({"conversation": store.conversation(conversation_id), "messages": messages})
                else:
                    self.send_json({"error": "找不到这个操作。"}, 404)
        except (sqlite3.Error, ValueError) as error:
            self.send_json({"error": str(error)}, 500)

    def do_POST(self):
        if not self.allowed_host():
            return
        origin = self.headers.get("Origin")
        if (
            origin not in self.server.allowed_origins
            or self.headers.get_content_type() != "application/json"
        ):
            self.send_json({"error": "请求需要来自 Lumora 页面。"}, 403)
            return
        action = self.path.removeprefix("/api/") if self.path.startswith("/api/") else ""
        if action == "studio":
            def cancelled():
                return bool(select.select([self.connection], [], [], 0)[0])
            try:
                with closing(ExpressionStore(self.server.db_path)) as store:
                    result = studio.handle(store, self.read_json_body(), cancelled)
                self.send_json(result)
            except (ClientGone, BrokenPipeError, ConnectionResetError):
                return
            except (KeyError, TypeError, OverflowError):
                self.send_json({"error": "训练参数不正确。"}, 400)
            except ValueError as error:
                self.send_json({"error": str(error)}, 400)
            except (UpstreamError, OSError) as error:
                self.send_json({"error": f"模型请求失败，请重试。{error}"}, 502)
            except sqlite3.Error as error:
                self.send_json({"error": str(error)}, 500)
            return
        if action.startswith("ai/"):
            self.handle_ai_post(action)
            return
        if action not in ("add", "edit", "delete", "restore"):
            self.send_json({"error": "找不到这个操作。"}, 404)
            return
        try:
            size = int(self.headers["Content-Length"])
            if size <= 0:
                raise ValueError("缺少数据。")
            content = self.rfile.read(size).decode("utf-8-sig")
            with closing(ExpressionStore(self.server.db_path)) as store:
                if action == "restore":
                    try:
                        snapshot = json.loads(content)
                    except ValueError:
                        snapshot = None
                    if isinstance(snapshot, dict) and snapshot.get("version") == 2:
                        with closing(AiStore(self.server.ai_db_path)) as chat:
                            restore_full(store, chat, snapshot)
                    else:
                        entries = parse_backup(content)
                        store.restore(entries)
                else:
                    data = json.loads(content)
                    entry_id = None
                    if action != "add":
                        entry_id = int(data["id"])
                        if not isinstance(data["id"], str) or not 0 < entry_id < 2**63:
                            raise ValueError("表达编号无效。")
                    if action == "add" and "items" in data:
                        store.save_many(data["items"])
                    elif action == "delete":
                        store.delete(entry_id)
                    else:
                        fields = [data[field] for field in ("english", "meaning", "usage")]
                        if not all(isinstance(field, str) for field in fields):
                            raise ValueError("表达和笔记应为文字。")
                        store.save(*fields, entry_id=entry_id, source=data.get("source"))
            self.send_json({"ok": True})
        except (KeyError, TypeError):
            self.send_json({"error": "数据格式不正确。"}, 400)
        except ValueError as error:
            self.send_json({"error": str(error)}, 400)
        except sqlite3.Error as error:
            self.send_json({"error": str(error)}, 500)

    def read_json_body(self):
        size = int(self.headers["Content-Length"])
        if size <= 0:
            raise ValueError("缺少数据。")
        return json.loads(self.rfile.read(size).decode("utf-8-sig"))

    def send_sse_headers(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.close_connection = True

    def send_sse(self, event, data):
        self.wfile.write(f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode("utf-8"))

    def handle_ai_post(self, action):
        if action not in ("ai/config", "ai/test", "ai/models", "ai/study", "ai/chat", "ai/delete", "ai/rename"):
            self.send_json({"error": "找不到这个操作。"}, 404)
            return
        try:
            data = self.read_json_body()
        except (KeyError, ValueError):
            self.send_json({"error": "数据格式不正确。"}, 400)
            return
        if action in ("ai/delete", "ai/rename"):
            try:
                with closing(AiStore(self.server.ai_db_path)) as store:
                    conversation_id = int(data["conversation_id"])
                    if action == "ai/rename":
                        store.rename_conversation(conversation_id, data["title"])
                    else:
                        store.delete_conversation(conversation_id)
                self.send_json({"ok": True})
            except (KeyError, TypeError, ValueError, OverflowError) as error:
                self.send_json({"error": str(error)}, 400)
            except sqlite3.Error as error:
                self.send_json({"error": str(error)}, 500)
            return
        try:
            if action == "ai/config":
                self.send_json(save_config(data))
                return
            if action == "ai/test":
                config = profile_for_form(read_profiles(), data)
                self.send_json(test_connection(config))
                return
            if action == "ai/models":
                models = list_models_for_form(read_profiles(), data)
                if models is None:
                    raise UpstreamError("无法从模型服务读取模型列表。")
                self.send_json({"models": models})
                return
            config = load_config(data.get("profile_id"))
            if action == "ai/study":
                self.send_json(study_expressions(config, data))
                return
        except (ValueError, TypeError, KeyError) as error:
            self.send_json({"error": str(error)}, 400)
            return
        except (UpstreamError, OSError) as error:
            self.send_json({"error": str(error)}, 502)
            return
        self.handle_ai_chat(config, data)

    def handle_ai_chat(self, config, data):
        expressions = None
        try:
            try:
                with closing(AiStore(self.server.ai_db_path)) as store:
                    expressions = ExpressionStore(self.server.db_path)
                    try:
                        conversation_id, history, undo, info = prepare_chat(config, data, store, expressions)
                    except ValueError as error:
                        self.send_json({"error": str(error)}, 400)
                        return
                    # 先建立 SSE 通道并发 meta，排队等待上游时前端也能看到请求已开始。
                    self.send_sse_headers()
                    try:
                        self.send_sse("meta", {"conversation_id": str(conversation_id),
                                               "dropped": info["dropped"], "total": info["total"]})
                    except OSError:
                        undo()
                        return
            except sqlite3.Error as error:
                self.send_json({"error": str(error)}, 500)
                return

            streamed = []

            def forward_event(kind, value):
                # SSE 转发：客户端断开时抛出 ClientGone，让生成循环尽快停下。
                try:
                    if kind == "content":
                        self.send_sse("content", value)
                        streamed.append(value["text"])
                    elif kind == "tool":
                        self.send_sse("tool", value)
                    elif kind == "tool_done":
                        self.send_sse("tool_done", value)
                    elif kind == "tool_note":
                        self.send_sse("tool_note", value)
                    else:
                        self.send_sse("keepalive", {})
                except (BrokenPipeError, ConnectionError):
                    raise ClientGone() from None

            parts = []
            upstream_error = None
            client_stopped = False
            try:
                parts, reason, tool_error = run_chat_turns(config, history, expressions, info, forward_event)
                if tool_error:
                    upstream_error = tool_error
            except ClientGone:
                # 前端点「停止生成」：保存已经发送给浏览器的正文并标记为可续写。
                client_stopped = True
                reason = "interrupted"
                parts = streamed
            except (UpstreamError, TimeoutError) as error:
                reason = "interrupted"
                upstream_error = str(error)
            except (ConnectionError, OSError):
                reason = "interrupted"
                upstream_error = "与模型服务的连接中断。"
            finally:
                if expressions is not None:
                    expressions.close()
                    expressions = None

            content = "".join(parts)
            citations = info["ledger"].validate_citations(content)
            try:
                with closing(AiStore(self.server.ai_db_path)) as store:
                    previous = info["previous"]
                    replace = info.get("replace")
                    if not content and reason == "stop":
                        upstream_error = "模型未返回正文，请重试。"
                    if previous:
                        if content:
                            store.append_answer(conversation_id, previous, content, reason, citations)
                        elif reason == "length":
                            upstream_error = "输出已达上限，未生成新正文，请提高模型输出上限。"
                    elif replace is not None:
                        if content:
                            store.replace_message(replace.id, conversation_id, content,
                                                  stopped=reason != "stop", finish_reason=reason,
                                                  citations=citations)
                        elif reason == "length":
                            upstream_error = "输出已达上限，未生成新正文，请提高模型输出上限。"
                    elif content or reason == "length":
                        store.add_message(conversation_id, "assistant", content,
                                          stopped=reason != "stop", finish_reason=reason, citations=citations)
                    store.touch(conversation_id)
            except (sqlite3.Error, ValueError) as error:
                upstream_error = str(error)

            if upstream_error:
                try:
                    self.send_sse("error", {"message": upstream_error, "partial": bool(content)})
                except OSError:
                    pass
            try:
                self.send_sse("done", {"stopped": client_stopped, "finish_reason": reason,
                                       "citations": citations})
            except OSError:
                pass
        finally:
            if expressions is not None:
                expressions.close()

    def log_message(self, *_args):
        pass


def _version_key(text):
    """把 v1.2.3 这样的版本号转成可比较的整数元组，忽略非数字前后缀。"""
    parts = str(text).strip().lstrip("vV").split("-")[0].split(".")
    numbers = []
    for part in parts:
        digits = "".join(ch for ch in part if ch.isdigit())
        numbers.append(int(digits) if digits else 0)
    return tuple(numbers)


def check_update():
    """只读检查 GitHub 最新 Release；未配置更新源或网络不可达时安静返回。"""
    now = time.monotonic()
    if UPDATE_REPO and _update_cache["data"] is not None and now - _update_cache["at"] < 600:
        return dict(_update_cache["data"])
    result = {"enabled": bool(UPDATE_REPO), "current": VERSION, "available": False}
    if UPDATE_REPO:
        result["command"] = UPDATE_COMMAND
        try:
            request = Request(
                f"https://api.github.com/repos/{UPDATE_REPO}/releases/latest",
                headers={"User-Agent": "Lumora", "Accept": "application/vnd.github+json"},
            )
            with urlopen(request, timeout=6) as response:
                release = json.load(response)
            tag = str(release.get("tag_name") or "")
            result["latest"] = tag.lstrip("vV")
            result["url"] = release.get("html_url", "")
            result["available"] = bool(tag) and _version_key(tag) > _version_key(VERSION)
            _update_cache["data"] = dict(result)
            _update_cache["at"] = now
        except (OSError, URLError, ValueError, KeyError, TimeoutError):
            result["error"] = "暂时无法连接更新服务器。"
    return result


def page_visited(stamp, window=30):
    """浏览器真实请求过页面（服务器收到 GET /）才算打开成功。"""
    try:
        return time.time() - stamp.stat().st_mtime < window
    except OSError:
        return False


def open_browser(url, stamp):
    """在浏览器中打开页面，并以“页面确实被加载过”为准逐步确认。
    浏览器窗口存在但吞掉打开请求时（Chrome 单实例转发失败等），
    自动换下一个方式；全部失败则弹窗提示手动访问。"""
    attempts = [
        ["xdg-open", url],
        ["google-chrome", "--new-window", url],
        ["google-chrome-stable", "--new-window", url],
        ["chromium-browser", url],
        ["chromium", url],
        ["firefox", url],
    ]
    try:
        stamp.unlink()          # 清掉上次访问的痕迹，避免把旧加载当成本次成功
    except OSError:
        pass
    for command in attempts:
        if not shutil.which(command[0]):
            continue
        try:
            subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             start_new_session=True)
        except OSError:
            continue
        for _ in range(30):
            time.sleep(0.5)
            if page_visited(stamp):
                print(f"已用 {command[0]} 打开 {url}", flush=True)
                return True
        print(f"{command[0]} 打开 {url} 没有得到页面加载响应，改用下一种方式。", flush=True)
    print(f"无法自动打开浏览器，请手动访问 {url}", flush=True)
    try:
        subprocess.run(["zenity", "--info", "--title=Lumora",
                        f"--text=浏览器未能自动打开，请手动访问：\n{url}"], check=False)
    except OSError:
        pass
    return False


def _ctl(*args, timeout=5):
    """运行 systemctl 命令，成功返回 stdout，失败返回 None。"""
    try:
        result = subprocess.run(["systemctl", *args], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout if result.returncode == 0 else None


def own_unit_name():
    """当前进程所属的 systemd unit 名（transient 或常驻服务），避免停止自身。"""
    try:
        text = Path("/proc/self/cgroup").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    for line in text.splitlines():
        path = line.partition("::")[2]
        for part in reversed(path.split("/")):
            if part.endswith(".service"):
                return part
    return None


def server_pid_on_port(port):
    """扫描 /proc，找到正在监听该端口、且确实是 PhraseVault web_app.py 的进程 PID。"""
    suffix = f":{port:04X}"
    inodes = set()
    for net in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            with open(net, encoding="ascii") as handle:
                for line in handle.readlines()[1:]:
                    fields = line.split()
                    if fields[3] == "0A" and fields[1].upper().endswith(suffix):
                        inodes.add(fields[9])
        except OSError:
            pass
    marker = str(Path(__file__).resolve())
    socket_pids = []
    cmdline_pids = []
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        pid = int(entry.name)
        if pid == os.getpid():
            continue
        try:
            raw = entry.joinpath("cmdline").read_bytes()
        except OSError:
            continue
        if b"web_app.py" not in raw:
            continue
        argv = [part for part in raw.split(b"\0") if part]
        try:
            cwd = os.fsdecode(entry.joinpath("cwd").resolve())
        except OSError:
            cwd = ""
        matches_script = False
        for part in argv:
            if part.endswith(b"web_app.py"):
                candidate = part.decode("utf-8", "replace")
                if not candidate.startswith("/"):
                    candidate = os.path.join(cwd, candidate)
                try:
                    if str(Path(candidate).resolve()) == marker:
                        matches_script = True
                        break
                except OSError:
                    continue
        if not matches_script:
            continue
        cmdline_pids.append(pid)
        try:
            for fd in entry.joinpath("fd").iterdir():
                try:
                    target = os.readlink(fd)
                except OSError:
                    continue
                if target.startswith("socket:[") and target[8:-1] in inodes:
                    socket_pids.append(pid)
                    break
        except OSError:
            continue
    # 能确认谁占着端口就只停谁；确认不了时退回本项目的所有实例。
    return socket_pids or cmdline_pids


def stale_unit_names():
    """通过 systemd 找到用户会话里其他仍在运行的 PhraseVault 网页版 transient unit。"""
    listing = _ctl("list-units", "--user", "--all", "--plain", "--no-legend", "--type=service", timeout=6)
    if listing is None:
        return []
    marker = str(Path(__file__).resolve())
    mine = own_unit_name()
    names = []
    for line in listing.splitlines():
        fields = line.split(None, 4)
        if len(fields) < 4 or not fields[0].endswith(".service") or fields[2] != "active":
            continue
        unit = fields[0]
        if unit == mine:
            continue
        # 双击产生的 transient unit，以及开机常驻的 phrasevault-web.service。
        if not (unit.startswith("run-") or unit.startswith("app-")
                or unit == "phrasevault-web.service"):
            continue
        description = fields[4] if len(fields) > 4 else ""
        if "web_app.py" not in description and "PhraseVault" not in description:
            continue
        # DESC 可能被截断，用 ExecStart 属性做最终确认；同时确认不是自己。
        detail = _ctl("show", "--user", unit, "-p", "ExecStart", "-p", "ExecMainPID", timeout=5) or ""
        if marker not in detail:
            continue
        main_pid = ""
        for pair in detail.splitlines():
            if pair.startswith("ExecMainPID="):
                main_pid = pair.split("=", 1)[1].strip()
        if main_pid.isdigit() and int(main_pid) == os.getpid():
            continue
        names.append(unit)
    return names


def replace_stale_server(port):
    """端口上若运行的是旧版 PhraseVault（/health 无 build 或版本落后），
    请旧进程退出并等待端口释放，让新代码接管。返回 True 表示端口已释放
    可继续绑定；返回 "restarted" 表示常驻服务已用新代码原地重启接管。"""
    opener = build_opener(ProxyHandler({}))
    try:
        with opener.open(f"http://{HOST}:{port}/health", timeout=2) as response:
            info = json.load(response)
    except (OSError, URLError, ValueError):
        return False  # 端口上是别的应用，或无法判断，不擅自处理
    if not isinstance(info, dict) or info.get("app") not in ("Lumora", "PhraseVault"):
        return False
    if info.get("build") == APP_BUILD:
        return False  # 已是最新版，正常复用
    units = stale_unit_names()
    # 开机常驻服务优先原地重启：新代码从磁盘重新加载，服务保持常驻不断档。
    restarted_service = "phrasevault-web.service" in units
    if restarted_service:
        _ctl("restart", "--user", "phrasevault-web.service", timeout=25)
    stopped = restarted_service
    for unit in units:
        if unit == "phrasevault-web.service":
            continue
        if _ctl("stop", "--user", unit, timeout=15) is not None:
            stopped = True
    if not stopped:
        for pid in server_pid_on_port(port):   # 直接运行在会话里的实例用 SIGTERM
            try:
                os.kill(pid, signal.SIGTERM)
                stopped = True
            except OSError:
                pass
    if not stopped:
        return False
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        if restarted_service:
            try:
                with opener.open(f"http://{HOST}:{port}/health", timeout=2) as response:
                    info = json.load(response)
                if isinstance(info, dict) and info.get("app") in ("Lumora", "PhraseVault") \
                        and info.get("build") == APP_BUILD:
                    return "restarted"  # 常驻服务已以新代码恢复服务
            except (OSError, URLError, ValueError):
                pass  # 服务正在重启的间隙，继续等
            time.sleep(0.5)
            continue
        try:
            with opener.open(f"http://{HOST}:{port}/health", timeout=1):
                time.sleep(0.3)
        except (OSError, URLError, ValueError):
            return True  # 旧实例已退出，端口已释放
        time.sleep(0.3)
    return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--port", type=int, default=PORT)
    # 启动器用递增的 nonce 让 systemd-run 每次都创建新 unit，
    # 这样新版代码有机会接管旧实例的端口；nonce 本身被忽略。
    parser.add_argument("--nonce", default="")
    options = parser.parse_args()
    data_dir = Path(os.environ.get("LUMORA_DATA_DIR") or (
        Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "PhraseVault"
    ))
    db_path = data_dir / "expressions.sqlite3"
    ai_db_path = data_dir / "ai.sqlite3"
    stamp_path = data_dir / "page_visit.stamp"
    url = f"http://{HOST}:{options.port}"
    try:
        try:
            server = PhraseVaultServer(db_path, options.port, ai_db_path)
        except OSError as error:
            if error.errno != errno.EADDRINUSE:
                raise
            replaced = False
            try:
                replaced = replace_stale_server(options.port)
            except Exception:
                replaced = False
            if replaced == "restarted":
                # 常驻服务已用新代码原地重启接管端口，本 transient 实例只负责开页面。
                if options.open:
                    open_browser(url, stamp_path)
                return 0
            if replaced:
                deadline = time.monotonic() + 10.0
                while True:
                    try:
                        server = PhraseVaultServer(db_path, options.port, ai_db_path)
                        break
                    except OSError:
                        if time.monotonic() >= deadline:
                            raise
                        time.sleep(0.4)
            else:
                try:
                    opener = build_opener(ProxyHandler({}))
                    with opener.open(url + "/health", timeout=2) as response:
                        info = json.load(response)
                    is_vault = isinstance(info, dict) and info.get("app") in ("Lumora", "PhraseVault")
                except (OSError, URLError, ValueError):
                    is_vault = False
                if not is_vault:
                    raise OSError(f"端口 {options.port} 已被其他应用占用。") from error
                if options.open:
                    open_browser(url, stamp_path)
                    return 0
                # 常驻服务模式撞上同版实例：占端口的只可能是双击遗留的 transient
                # 或会话实例，请它们退出后重新绑定；服务自己绝不叫浏览器。
                for unit in stale_unit_names():
                    if unit.startswith(("run-", "app-")):
                        _ctl("stop", "--user", unit, timeout=15)
                for pid in server_pid_on_port(options.port):
                    try:
                        os.kill(pid, signal.SIGTERM)
                    except OSError:
                        pass
                deadline = time.monotonic() + 10.0
                server = None
                while time.monotonic() < deadline:
                    try:
                        server = PhraseVaultServer(db_path, options.port, ai_db_path)
                        break
                    except OSError:
                        time.sleep(0.4)
                if server is None:
                    raise OSError(f"端口 {options.port} 已被其他 Lumora 实例占用。") from error

        with server:
            print(server.url, flush=True)
            if options.open:
                # 后台确认打开结果：服务器要先开始处理请求，
                # 页面加载的时间戳才可能被记录。
                threading.Thread(target=open_browser, args=(server.url, stamp_path),
                                 daemon=True).start()
            server.serve_forever()
    except KeyboardInterrupt:
        return 0
    except (OSError, sqlite3.Error) as error:
        if options.open:
            subprocess.run(["zenity", "--error", "--title=Lumora",
                            f"--text=无法启动网页版。{error}"], check=False)
        else:
            print(error, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
