"""完整备份：收藏、训练记录与聊天的统一导出和恢复。"""
import json
from dataclasses import asdict

import studio
from storage import parse_backup

FULL_VERSION = 2


def _practice_records(db):
    rows = []
    for key, created, lesson, hints, revealed, completed, answer, report in db.execute(
        "SELECT id, created, lesson, hints, revealed, completed, answer, report "
        "FROM practice ORDER BY rowid"
    ):
        rows.append({
            "id": key,
            "created": created,
            "lesson": json.loads(lesson),
            "hints": hints,
            "revealed": bool(revealed),
            "completed": completed,
            "answer": answer,
            "report": json.loads(report) if report else None,
        })
    return rows


def export_full(store, chat):
    """导出包含收藏、训练与聊天的完整快照（version 2）。"""
    studio.migrate(store.db)
    conversations = [
        {"id": row[0], "title": row[1], "created_at": row[2], "updated_at": row[3]}
        for row in chat.db.execute("SELECT id, title, created_at, updated_at FROM conversations ORDER BY id")
    ]
    messages = []
    for row in chat.db.execute(
        "SELECT id, conversation_id, role, content, stopped, created_at, finish_reason, citations, refs "
        "FROM chat_messages ORDER BY id"
    ):
        messages.append({
            "id": row[0],
            "conversation_id": row[1],
            "role": row[2],
            "content": row[3],
            "stopped": bool(row[4]),
            "created_at": row[5],
            "finish_reason": row[6],
            "citations": json.loads(row[7]) if row[7] else [],
            "refs": json.loads(row[8]) if row[8] else [],
        })
    return {
        "format": "Lumora",
        "version": FULL_VERSION,
        "expressions": store.backup_records(),
        "practice": _practice_records(store.db),
        "conversations": conversations,
        "messages": messages,
    }


def parse_full(snapshot):
    """严格校验完整备份，返回可直接写库的规范化数据。"""
    if (not isinstance(snapshot, dict) or snapshot.get("format") != "Lumora"
            or snapshot.get("version") != FULL_VERSION):
        raise ValueError("这不是有效的 Lumora 完整备份，或备份版本不受支持。")
    for key in ("expressions", "practice", "conversations", "messages"):
        if not isinstance(snapshot.get(key), list):
            raise ValueError("完整备份缺少必要的数据。")
    expressions = parse_backup(json.dumps({
        "format": "Lumora", "version": 1, "expressions": snapshot["expressions"],
    }, ensure_ascii=False))

    practice = []
    practice_ids = set()
    for row in snapshot["practice"]:
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not row["id"]:
            raise ValueError("训练记录格式不正确。")
        if row["id"] in practice_ids:
            raise ValueError("训练记录编号重复。")
        if not isinstance(row.get("created"), str) or not isinstance(row.get("lesson"), dict):
            raise ValueError("训练记录格式不正确。")
        hints = row.get("hints", 0)
        if type(hints) is not int or hints < 0:
            raise ValueError("训练记录格式不正确。")
        revealed = row.get("revealed", False)
        if not isinstance(revealed, (bool, int)) or revealed not in (True, False, 0, 1):
            raise ValueError("训练记录格式不正确。")
        completed, answer, report = row.get("completed"), row.get("answer"), row.get("report")
        if (completed is not None and not isinstance(completed, str)) or (
                answer is not None and not isinstance(answer, str)):
            raise ValueError("训练记录格式不正确。")
        if report is not None and not isinstance(report, dict):
            raise ValueError("训练记录格式不正确。")
        practice_ids.add(row["id"])
        practice.append((
            row["id"], row["created"], json.dumps(row["lesson"], ensure_ascii=False),
            hints, int(bool(revealed)), completed, answer,
            json.dumps(report, ensure_ascii=False) if report is not None else None,
        ))

    conversations = []
    conversation_ids = set()
    for row in snapshot["conversations"]:
        if not isinstance(row, dict):
            raise ValueError("对话备份格式不正确。")
        conversation_id = row.get("id")
        if type(conversation_id) is not int or not 0 < conversation_id < 2**63 or conversation_id in conversation_ids:
            raise ValueError("对话备份格式不正确。")
        if not all(isinstance(row.get(key), str) for key in ("title", "created_at", "updated_at")):
            raise ValueError("对话备份格式不正确。")
        conversation_ids.add(conversation_id)
        conversations.append((conversation_id, row["title"], row["created_at"], row["updated_at"]))

    messages = []
    message_ids = set()
    for row in snapshot["messages"]:
        if not isinstance(row, dict):
            raise ValueError("消息备份格式不正确。")
        message_id, conversation_id = row.get("id"), row.get("conversation_id")
        if type(message_id) is not int or not 0 < message_id < 2**63 or message_id in message_ids:
            raise ValueError("消息备份格式不正确。")
        if type(conversation_id) is not int or conversation_id not in conversation_ids:
            raise ValueError("消息所属的对话不存在。")
        role, content = row.get("role"), row.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str):
            raise ValueError("消息备份格式不正确。")
        stopped = row.get("stopped", False)
        if stopped not in (True, False, 0, 1) or not isinstance(row.get("created_at"), str):
            raise ValueError("消息备份格式不正确。")
        finish_reason = row.get("finish_reason")
        citations, refs = row.get("citations", []), row.get("refs", [])
        if (finish_reason is not None and not isinstance(finish_reason, str)) or (
                not isinstance(citations, list)) or not isinstance(refs, list):
            raise ValueError("消息备份格式不正确。")
        message_ids.add(message_id)
        messages.append((
            message_id, conversation_id, role, content, int(bool(stopped)), row["created_at"],
            finish_reason,
            json.dumps(citations, ensure_ascii=False) if citations else None,
            json.dumps(refs, ensure_ascii=False) if refs else None,
        ))
    return {"expressions": expressions, "practice": practice,
            "conversations": conversations, "messages": messages}


def restore_full(store, chat, snapshot):
    """用完整备份替换收藏、训练与聊天。所有数据先整体校验，再分别事务写入。"""
    data = parse_full(snapshot)
    studio.migrate(store.db)
    with store.db:
        store.db.execute("DELETE FROM expressions")
        store.db.executemany(
            "INSERT INTO expressions (id, english, notes, created_at, updated_at) "
            "VALUES (:id, :english, :notes, :created_at, :updated_at)",
            (asdict(entry) for entry in data["expressions"]))
        store.db.execute("DELETE FROM practice")
        store.db.executemany(
            "INSERT INTO practice (id, created, lesson, hints, revealed, completed, answer, report) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", data["practice"])
    with chat.db:
        chat.db.execute("DELETE FROM chat_messages")
        chat.db.execute("DELETE FROM conversations")
        chat.db.executemany(
            "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
            data["conversations"])
        chat.db.executemany(
            "INSERT INTO chat_messages (id, conversation_id, role, content, stopped, created_at, "
            "finish_reason, citations, refs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            data["messages"])
