import json
import tempfile
import unittest
from pathlib import Path
import studio
from storage import ExpressionStore, parse_backup
from ai import AiStore, UpstreamError
from knowledge import KnowledgeTools, CitationLedger, parse_refs, render_reference_block


class StudioTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name)
        self.store = ExpressionStore(path / "library")
        self.addCleanup(self.store.close)
        self.store.save("I'll keep you posted.", "我会随时告诉你进展", "")
        self.db = self.store.db
        self.chat = AiStore(path / "chat")
        self.addCleanup(self.chat.close)

    def test_migrate(self):
        saved = self.store.backup()
        cid = self.chat.create_conversation()
        self.chat.add_message(cid, "user", "最近收藏", refs=[{"kind": "recent", "days": 7}])
        old = self.chat.messages(cid)
        studio.migrate(self.db)
        studio.migrate(self.db)
        self.assertEqual(self.store.backup(), saved)
        self.assertEqual(self.chat.messages(cid), old)
        self.assertEqual(self.db.execute("pragma integrity_check").fetchone()[0], "ok")

    def test_schema(self):
        for obj in (
            {},
            dict(task="中文", clue=1, reference="English"),
            dict(task="中文", clue="提示", reference="English", level=5),
        ):
            with self.assertRaises(ValueError):
                studio.validate(studio.QUESTION, obj)

    def test_knowledge(self):
        ledger = CitationLedger(4096)
        tools = KnowledgeTools(self.store, ledger)
        for name, args in [
            ("search_expressions", {"query": "posted"}),
            ("get_expressions_by_date", {"start": studio.date.today().isoformat()}),
            ("get_recent_expressions", {}),
            ("check_expression_exists", {"english": "I'll keep you posted."}),
            ("get_expression_detail", {"id": 1}),
            ("get_library_stats", {}),
        ]:
            self.assertNotIn("error", tools.execute(name, args))
        block, _ = render_reference_block(parse_refs([dict(kind="ids", ids=["1"])]), self.store, ledger)
        self.assertIn("posted", block)
        self.assertEqual(len(ledger.validate_citations("[1] [9]")), 1)
        self.assertIn("error", tools.execute("delete", {}))

    def record(self, mode, assisted=False, use="正确使用", confused=False):
        e = self.store.entries()[0]
        lesson = dict(
            mode=mode,
            task="告知后续进展",
            reference=e.english,
            clue="及时同步",
            targets=[dict(id=str(e.id), created=e.created_at, english=e.english)],
        )
        report = dict(
            semantic="偏离" if confused else "正确",
            natural="自然",
            errors=[dict(kind="辨析", detail="语气不符")] if confused else [],
            evidence=[dict(use=use, quote=e.english)],
        )
        now = studio.current_timestamp()
        with self.db:
            self.db.execute(
                "INSERT INTO practice VALUES(?,?,?,?,?,?,?,?)",
                (
                    now,
                    now,
                    studio.encode(lesson),
                    int(assisted),
                    0,
                    now,
                    e.english,
                    studio.encode(report),
                ),
            )
        return studio.states(self.store)[0]

    def test_progress(self):
        studio.migrate(self.db)
        self.assertEqual(studio.states(self.store)[0]["level"], 1)
        self.assertEqual(self.record("free", use="未使用")["count"], 0)
        self.assertEqual(self.record("guided")["independent"], 0)
        self.assertEqual(self.record("recall", True)["recalls"], 0)
        self.assertEqual(self.record("recall")["level"], 2)
        self.assertEqual(self.record("recall")["mode"], "transfer")
        self.assertEqual(self.record("transfer")["level"], 4)
        self.assertEqual(self.record("free")["mode"], "free")
        self.assertEqual(self.record("free")["level"], 5)
        self.record("contrast", confused=True)
        self.assertEqual(self.record("contrast", confused=True)["mode"], "contrast")
        self.store.delete(1)
        self.store.save("I'll keep you posted.", "", "")
        self.assertEqual(studio.states(self.store)[0]["level"], 1)
        self.assertEqual(len(list(studio.records(self.db))), 10)

    def test_answer_visibility(self):
        studio.migrate(self.db)
        target = self.store.entries()[0]
        lesson = dict(
            mode="recall",
            task="告知进展",
            reference=target.english,
            clue="使用常见口语",
            targets=[dict(id="1", created=target.created_at, english=target.english)],
        )
        with self.db:
            self.db.execute(
                "INSERT INTO practice(id,created,lesson) VALUES(?,?,?)",
                ("q", "now", studio.encode(lesson)),
            )
        for i in (1, 2):
            hint = studio.handle(self.store, dict(action="hint", id="q"))
            self.assertEqual(len(hint["hints"]), i)
            self.assertNotIn(target.english, str(hint))
        self.assertFalse(studio.handle(self.store, dict(action="history"))["items"])
        self.assertEqual(
            studio.handle(self.store, dict(action="reveal", id="q"))["reference"], target.english
        )
        self.assertEqual(self.db.execute("select hints,revealed from practice").fetchone(), (2, 1))

    def test_invalid_responses_never_change_state(self):
        from io import BytesIO
        from unittest.mock import patch
        from ai import DEFAULTS, ClientGone

        studio.migrate(self.db)
        cfg = dict(DEFAULTS, model="test", base_url="http://127.0.0.1")
        args = dict(action="question", ids=["1"], scene="日常生活", mode="recall")

        def stream(text, reason="stop"):
            event = dict(choices=[dict(delta=dict(content=text), finish_reason=reason)])
            return BytesIO(("data: " + json.dumps(event) + "\n").encode())

        with patch("studio.load_config", return_value=cfg):
            for upstream, expected in [
                (stream("{"), UpstreamError),
                (stream("{}"), UpstreamError),
                (stream("", "length"), UpstreamError),
                (BytesIO(), UpstreamError),
                (TimeoutError(), TimeoutError),
                (ConnectionError(), ConnectionError),
            ]:
                with patch("studio._open_upstream", side_effect=[upstream]), self.assertRaises(expected):
                    studio.handle(self.store, args)
            with patch("studio._open_upstream", return_value=stream("x")), self.assertRaises(ClientGone):
                studio.handle(self.store, args, lambda: True)
        self.assertEqual(self.db.execute("SELECT count(*) FROM practice").fetchone()[0], 0)

    def test_priority(self):
        studio.migrate(self.db)
        self.record("recall")
        self.store.save("Let's play it by ear.", "看情况", "")
        rows = studio.states(self.store)
        self.assertEqual(rows[0]["id"], "2")
        self.assertEqual(rows[0]["count"], 0)
        self.assertEqual(rows[1]["count"], 1)
        self.assertEqual(rows[1]["mode"], "recall")
        snapshot = self.store.backup()
        self.store.restore(parse_backup(snapshot))
        self.assertEqual(rows, studio.states(self.store))
