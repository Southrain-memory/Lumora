"""个人表达库只读检索层：为 AI 提供白名单内的查询工具，全部由后端执行。

模型只能调用本模块注册的只读工具，不能生成 SQL、不能写入或删除收藏。
每条被返回给模型的记录都在 CitationLedger 里登记一个引用编号 n；
模型回答中只能以 [n] 引用真实检索到的记录，落库前由后端对照台账
校验编号，模型编造的引用会被直接剔除。
"""
import json
import re
from datetime import date

from storage import expression_key

MAX_RESULT_LIMIT = 30
DEFAULT_RESULT_LIMIT = 10
DEFAULT_TOOL_LIMIT = 5
DEFAULT_LIBRARY_BUDGET = 4096

TOOL_LABELS = {
    "search_expressions": "正在检索个人表达库",
    "get_expressions_by_date": "正在按日期查看收藏",
    "get_recent_expressions": "正在查看最近收藏",
    "get_expression_detail": "正在查看收藏详情",
    "check_expression_exists": "正在确认是否已收藏",
    "get_library_stats": "正在统计表达库",
}


def _estimate_tokens(text):
    # 与 ai.estimate_tokens 相同的粗估口径；独立实现避免循环导入。
    ascii_count = sum(1 for ch in text if ord(ch) < 128)
    return ascii_count // 4 + (len(text) - ascii_count)


def _valid_day(value, field):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
        raise ValueError(f"{field} 需要是 YYYY-MM-DD 格式的日期。")
    try:
        return date.fromisoformat(value.strip())
    except ValueError as error:
        raise ValueError(f"{field} 不是有效日期。") from error


def _clamp_limit(value, default):
    if value is None:
        return default
    try:
        limit = int(value)
    except (TypeError, ValueError) as error:
        raise ValueError("limit 需要是整数。") from error
    if not 1 <= limit <= MAX_RESULT_LIMIT:
        raise ValueError(f"limit 应在 1 到 {MAX_RESULT_LIMIT} 之间。")
    return limit


TOOLS = [
    {"type": "function", "function": {
        "name": "search_expressions",
        "description": ("在用户的个人表达库中检索收藏，支持英文表达、中文释义和用法笔记；"
                        "多个关键词用空格分隔，结果需同时包含所有关键词。"
                        "适合回答「我收藏过哪些关于 X 的表达」「X 收藏过没有」这类问题。"),
        "parameters": {"type": "object", "properties": {
            "query": {"type": "string", "description": "检索关键词，可中英文混合，空格分隔多个关键词"},
            "limit": {"type": "integer", "description": f"最多返回条数 1-{MAX_RESULT_LIMIT}，默认 {DEFAULT_RESULT_LIMIT}"},
        }, "required": ["query"]}}},
    {"type": "function", "function": {
        "name": "get_expressions_by_date",
        "description": "获取指定日期或日期范围（本地时区，YYYY-MM-DD）内收藏的表达。",
        "parameters": {"type": "object", "properties": {
            "start": {"type": "string", "description": "起始日期 YYYY-MM-DD"},
            "end": {"type": "string", "description": "结束日期 YYYY-MM-DD，可省略（省略时等于 start）"},
            "limit": {"type": "integer", "description": f"最多返回条数 1-{MAX_RESULT_LIMIT}"},
        }, "required": ["start"]}}},
    {"type": "function", "function": {
        "name": "get_recent_expressions",
        "description": "获取最近 N 天（含今天）收藏的表达。",
        "parameters": {"type": "object", "properties": {
            "days": {"type": "integer", "description": "天数 1-90，默认 7"},
            "limit": {"type": "integer", "description": f"最多返回条数 1-{MAX_RESULT_LIMIT}"},
        }}}},
    {"type": "function", "function": {
        "name": "get_expression_detail",
        "description": "按记录 ID 获取单条收藏的完整内容。ID 必须来自其他工具返回的 id 字段。",
        "parameters": {"type": "object", "properties": {
            "id": {"type": "integer", "description": "记录 ID"},
        }, "required": ["id"]}}},
    {"type": "function", "function": {
        "name": "check_expression_exists",
        "description": "检查某个英文表达是否已经收藏。大小写和连续空白差异视为同一表达。",
        "parameters": {"type": "object", "properties": {
            "english": {"type": "string", "description": "要检查的英文表达"},
        }, "required": ["english"]}}},
    {"type": "function", "function": {
        "name": "get_library_stats",
        "description": "获取表达库统计：总条数、最早与最近收藏日期、近 6 个月每月条数。",
        "parameters": {"type": "object", "properties": {}}}},
]


class CitationLedger:
    """本轮对话实际注入给模型的记录台账：编号、去重、预算、以及落库前的引用校验。"""

    def __init__(self, budget):
        self.budget = max(500, int(budget))
        self.entries = []
        self._by_id = {}
        self.used = 0

    def register(self, entry):
        row = self._by_id.get(entry.id)
        if row:
            return row["n"]
        cost = _estimate_tokens(entry.english) + _estimate_tokens(entry.notes) + 12
        if self.used + cost > self.budget:
            return None
        self.used += cost
        row = {"n": len(self.entries) + 1, "id": entry.id,
               "english": entry.english, "day": entry.day, "created_at": entry.created_at}
        self.entries.append(row)
        self._by_id[entry.id] = row
        return row["n"]

    def snapshot(self):
        return [dict(row) for row in self.entries]

    def validate_citations(self, text):
        """从回答文本中提取 [n] 形式的引用，只保留台账里真实存在的编号。"""
        numbers = {int(match) for match in re.findall(r"\[(\d{1,2})\]", text)}
        by_n = {row["n"]: row for row in self.entries}
        return [dict(by_n[n]) for n in sorted(numbers) if n in by_n]


def citation_matches(citation, entry):
    """核对引用是否仍指向同一条收藏：优先比对创建时间，旧数据退化为日期+英文。"""
    if not isinstance(citation, dict) or entry is None:
        return False
    if str(citation.get("id")) != str(entry.id):
        return False
    if citation.get("created_at"):
        return entry.created_at == citation["created_at"]
    return (entry.day == citation.get("day")
            and expression_key(entry.english) == expression_key(str(citation.get("english") or "")))


class KnowledgeTools:
    """六个只读工具的实现。execute 返回要注入模型对话的 dict；
    参数不合法时返回 {"error": ...}，让模型自行纠正而不是中断对话。"""

    def __init__(self, store, ledger, default_limit=DEFAULT_RESULT_LIMIT):
        self.store = store
        self.ledger = ledger
        self.default_limit = default_limit

    def execute(self, name, arguments_text):
        if name not in TOOL_LABELS:
            return {"error": "这个工具不存在，只能使用提供的检索工具。"}
        try:
            if isinstance(arguments_text, str):
                args = json.loads(arguments_text) if arguments_text.strip() else {}
            else:
                args = arguments_text or {}
            if not isinstance(args, dict):
                raise ValueError("参数需要是 JSON 对象。")
            return getattr(self, "_" + name)(args)
        except (ValueError, TypeError) as error:
            return {"error": f"参数无效：{error}"}
        except Exception:
            return {"error": "检索执行失败，可以直接告诉用户暂时无法查询收藏。"}

    def _rows(self, entries, limit):
        rows = []
        truncated = False
        for entry in entries:
            if len(rows) >= limit:
                truncated = True
                break
            n = self.ledger.register(entry)
            if n is None:
                truncated = True
                break
            meaning, usage = entry.note_parts
            rows.append({"n": n, "id": str(entry.id), "english": entry.english,
                         "meaning": meaning, "usage": usage, "day": entry.day})
        return rows, truncated

    def _search_expressions(self, args):
        query = str(args.get("query") or "").strip()
        if not query:
            raise ValueError("query 不能为空。")
        if len(query) > 120:
            raise ValueError("query 过长，请精简关键词。")
        limit = _clamp_limit(args.get("limit"), self.default_limit)
        terms = [term.lower() for term in query.split() if term]
        exact = expression_key(query)
        matches = [entry for entry in self.store.entries()
                   if all(term in (entry.english + "\n" + entry.notes).lower() for term in terms)]
        matches.sort(key=lambda entry: (expression_key(entry.english) != exact,
                                        0 if query.lower() in entry.english.lower() else 1))
        rows, truncated = self._rows(matches, limit)
        return {"results": rows, "total": len(matches), "truncated": truncated}

    def _get_expressions_by_date(self, args):
        start = _valid_day(args.get("start"), "start")
        end = _valid_day(args.get("end"), "end") if args.get("end") else start
        if end < start:
            raise ValueError("end 不能早于 start。")
        if (end - start).days > 366:
            raise ValueError("日期范围不能超过 366 天。")
        limit = _clamp_limit(args.get("limit"), self.default_limit)
        matches = [entry for entry in self.store.entries()
                   if start <= date.fromisoformat(entry.day) <= end]
        rows, truncated = self._rows(matches, limit)
        return {"results": rows, "total": len(matches), "truncated": truncated}

    def _get_recent_expressions(self, args):
        try:
            days = 7 if args.get("days") is None else int(args["days"])
        except (TypeError, ValueError) as error:
            raise ValueError("days 需要是整数。") from error
        if not 1 <= days <= 90:
            raise ValueError("days 应在 1 到 90 之间。")
        limit = _clamp_limit(args.get("limit"), self.default_limit)
        today = date.today()
        start = today.fromordinal(today.toordinal() - days + 1)
        matches = [entry for entry in self.store.entries()
                   if date.fromisoformat(entry.day) >= start]
        rows, truncated = self._rows(matches, limit)
        return {"results": rows, "total": len(matches), "truncated": truncated,
                "window": f"{start.isoformat()} 至 {today.isoformat()}"}

    def _get_expression_detail(self, args):
        try:
            entry_id = int(args["id"])
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError("id 需要是整数。") from error
        if not 0 < entry_id < 2**63:
            raise ValueError("id 超出有效范围。")
        entry = next((item for item in self.store.entries() if item.id == entry_id), None)
        if entry is None:
            return {"error": f"编号 {entry_id} 的收藏不存在。"}
        n = self.ledger.register(entry)
        if n is None:
            return {"error": "这条收藏内容超出本轮引用预算，无法完整读取；请调整引用预算或稍后再试。"}
        meaning, usage = entry.note_parts
        return {"result": {"n": n, "id": str(entry.id), "english": entry.english,
                           "meaning": meaning, "usage": usage, "day": entry.day,
                           "updated_at": entry.updated_at}}

    def _check_expression_exists(self, args):
        english = str(args.get("english") or "").strip()
        if not english:
            raise ValueError("english 不能为空。")
        key = expression_key(english)
        entry = next((item for item in self.store.entries()
                      if expression_key(item.english) == key), None)
        if entry is None:
            return {"exists": False}
        n = self.ledger.register(entry)
        return {"exists": True, "n": n, "id": str(entry.id),
                "english": entry.english, "day": entry.day}

    def _get_library_stats(self, args):
        entries = self.store.entries()
        if not entries:
            return {"total": 0, "note": "表达库为空，用户还没有收藏任何表达。"}
        months = {}
        for entry in entries:
            month = entry.day[:7]
            months[month] = months.get(month, 0) + 1
        recent = [{"month": month, "count": count}
                  for month, count in sorted(months.items(), reverse=True)[:6]]
        return {"total": len(entries), "earliest": entries[-1].day, "latest": entries[0].day,
                "recent_months": recent}


REFERENCE_KINDS = ("today", "recent", "range", "ids", "all")


def parse_refs(raw):
    """校验前端提交的引用范围，返回规范化列表；非法输入直接 ValueError（400）。"""
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > 6:
        raise ValueError("引用范围最多 6 个。")
    refs = []
    for item in raw:
        if not isinstance(item, dict) or item.get("kind") not in REFERENCE_KINDS:
            raise ValueError("引用范围格式无效。")
        kind = item["kind"]
        if kind == "today" or kind == "all":
            refs.append({"kind": kind})
        elif kind == "recent":
            try:
                days = int(item.get("days", 7))
            except (TypeError, ValueError) as error:
                raise ValueError("引用范围 days 需要是整数。") from error
            if not 1 <= days <= 90:
                raise ValueError("引用范围 days 应在 1 到 90 之间。")
            refs.append({"kind": "recent", "days": days})
        elif kind == "range":
            start = _valid_day(item.get("start"), "start")
            end = _valid_day(item.get("end"), "end") if item.get("end") else start
            if end < start or (end - start).days > 366:
                raise ValueError("引用范围日期无效或跨度过长。")
            refs.append({"kind": "range", "start": start.isoformat(), "end": end.isoformat()})
        elif kind == "ids":
            ids = item.get("ids")
            if not isinstance(ids, list) or not ids or len(ids) > 20:
                raise ValueError("引用表达最多选择 20 条。")
            normalized = []
            for value in ids:
                try:
                    entry_id = int(value)
                except (TypeError, ValueError) as error:
                    raise ValueError("引用表达编号无效。") from error
                if not 0 < entry_id < 2**63:
                    raise ValueError("引用表达编号无效。")
                normalized.append(entry_id)
            refs.append({"kind": "ids", "ids": normalized})
    return refs


def render_reference_block(refs, store, ledger):
    """把用户选择的引用范围渲染为注入模型的上下文块；引用全部库时只声明权限。
    返回 (注入文本, 引用标签列表) 供模型上下文与前端标签各用一份。"""
    if not refs:
        return "", []
    lines = []
    labels = []
    all_entries = store.entries()
    today = date.today()
    for ref in refs:
        kind = ref["kind"]
        if kind == "all":
            lines.append("用户本轮允许检索全部表达库：涉及收藏的问题请先调用工具再回答。")
            labels.append({"kind": "all", "label": "全部表达库"})
            continue
        if kind == "today":
            matches = [entry for entry in all_entries if date.fromisoformat(entry.day) == today]
            label = "今日收藏"
        elif kind == "recent":
            start = today.fromordinal(today.toordinal() - ref["days"] + 1)
            matches = [entry for entry in all_entries if date.fromisoformat(entry.day) >= start]
            label = f"最近 {ref['days']} 天收藏"
        elif kind == "range":
            start = date.fromisoformat(ref["start"])
            end = date.fromisoformat(ref["end"])
            matches = [entry for entry in all_entries
                       if start <= date.fromisoformat(entry.day) <= end]
            label = ref["start"] if ref["start"] == ref["end"] else f"{ref['start']} ~ {ref['end']}"
        else:
            wanted = set(ref["ids"])
            matches = [entry for entry in all_entries if entry.id in wanted]
            label = f"引用 {len(matches)} 条表达"
        labels.append({"kind": kind, "label": label})
        if not matches:
            lines.append(f"{label}：该范围内没有可引用的收藏（可能已被删除）。")
            continue
        header = f"{label}（{len(matches)} 条）："
        rows = []
        for entry in matches:
            n = ledger.register(entry)
            if n is None:
                rows.append("……（引用预算已满，其余用工具检索）")
                break
            meaning, _ = entry.note_parts
            rows.append(f"[{n}] {entry.english}——{meaning or '（无释义）'}（{entry.day}）")
        lines.append(header + "\n" + "\n".join(rows))
    block = "【用户指定的收藏引用】以下记录是用户本轮明确指定要参考的真实收藏，" \
            "引用时使用标注的 [n] 编号：\n" + "\n\n".join(lines)
    return block, labels
