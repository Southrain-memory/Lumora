import json
import sqlite3
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path


def current_timestamp():
    return datetime.now().astimezone().isoformat(timespec="microseconds")


def expression_key(text):
    return " ".join(text.lower().split())


def encode_notes(meaning, usage, source=None):
    notes = {"meaning": meaning, "usage": usage}
    if source is not None:
        if not isinstance(source, dict) or not all(isinstance(source.get(k), str)
                for k in ("conversation_id", "message_id", "context", "original")):
            raise ValueError("来源格式错误。")
        notes["source"] = source
    return json.dumps(notes, ensure_ascii=False)


@dataclass(frozen=True)
class Expression:
    id: int
    english: str
    notes: str
    created_at: str
    updated_at: str

    @property
    def day(self):
        return self.created_at[:10]

    @property
    def note_parts(self):
        notes = json.loads(self.notes)
        return notes["meaning"], notes["usage"]


class ExpressionStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("""
            CREATE TABLE IF NOT EXISTS expressions (
                id INTEGER PRIMARY KEY,
                english TEXT NOT NULL,
                notes TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        """)

    def close(self):
        self.db.close()

    def entries(self):
        rows = self.db.execute("""
            SELECT id, english, notes, created_at, updated_at
            FROM expressions
            ORDER BY created_at DESC, id DESC
        """)
        return [Expression(*row) for row in rows]

    def save(self, english, meaning, usage, entry_id=None, source=None):
        item = dict(english=english, meaning=meaning, usage=usage, source=source)
        self.save_many([item], entry_id)

    def save_many(self, items, entry_id=None):
        if not isinstance(items, list) or not items:
            raise ValueError("请先选择表达。")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            existing = {expression_key(text) for row_id, text in
                        self.db.execute("SELECT id, english FROM expressions") if row_id != entry_id}
            for item in items:
                if not isinstance(item, dict) or not all(isinstance(item.get(k), str)
                        for k in ("english", "meaning", "usage")):
                    raise ValueError("表达和笔记应为文字。")
                english = item["english"].strip()
                key = expression_key(english)
                if not key:
                    raise ValueError("请输入英文表达。")
                if key in existing:
                    raise ValueError(f"已收藏或重复：{english[:80]}")
                existing.add(key)
                source = item.get("source")
                if entry_id is not None:
                    row = self.db.execute("SELECT notes FROM expressions WHERE id = ?", (entry_id,)).fetchone()
                    if row is None:
                        raise ValueError("该记录已删除。")
                    source = json.loads(row[0]).get("source")
                notes = encode_notes(item["meaning"].strip(), item["usage"].strip(), source)
                now = current_timestamp()
                if entry_id is None:
                    self.db.execute("""
                        INSERT INTO expressions (english, notes, created_at, updated_at)
                        VALUES (?, ?, ?, ?)
                    """, (english, notes, now, now))
                else:
                    self.db.execute("""
                        UPDATE expressions SET english = ?, notes = ?, updated_at = ?
                        WHERE id = ?
                    """, (english, notes, now, entry_id))

    def delete(self, entry_id):
        with self.db:
            self.db.execute("DELETE FROM expressions WHERE id = ?", (entry_id,))

    def backup_records(self):
        rows = []
        for entry in self.entries():
            row = asdict(entry)
            row["notes"] = json.loads(entry.notes)
            rows.append(row)
        return rows

    def backup(self):
        snapshot = {
            "format": "Lumora",
            "version": 1,
            "expressions": self.backup_records(),
        }
        return (json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    def restore(self, entries):
        with self.db:
            self.db.execute("DELETE FROM expressions")
            self.db.executemany("""
                INSERT INTO expressions (id, english, notes, created_at, updated_at)
                VALUES (:id, :english, :notes, :created_at, :updated_at)
            """, (asdict(entry) for entry in entries))


def read_backup(path):
    return parse_backup(path.read_bytes())


def parse_backup(content):
    try:
        snapshot = json.loads(content)
        if (
            snapshot["format"] not in ("Lumora", "PhraseVault")
            or type(snapshot["version"]) is not int
            or snapshot["version"] != 1
            or not isinstance(snapshot["expressions"], list)
        ):
            raise ValueError
        entries = []
        ids = set()
        for row in snapshot["expressions"]:
            meaning, usage = row["notes"]["meaning"], row["notes"]["usage"]
            if not isinstance(meaning, str) or not isinstance(usage, str):
                raise ValueError
            row["notes"] = encode_notes(meaning, usage, row["notes"].get("source"))
            entry = Expression(**row)
            if (
                type(entry.id) is not int
                or not 0 < entry.id < 2**63
                or entry.id in ids
                or not isinstance(entry.english, str)
                or not entry.english.strip()
            ):
                raise ValueError
            for timestamp in (entry.created_at, entry.updated_at):
                parsed = datetime.fromisoformat(timestamp)
                if parsed.tzinfo is None or parsed.isoformat(timespec="microseconds") != timestamp:
                    raise ValueError
            ids.add(entry.id)
            entries.append(entry)
        return entries
    except (ValueError, TypeError, KeyError, OverflowError) as error:
        raise ValueError("这不是有效的 Lumora JSON 备份，或备份版本不受支持。") from error
