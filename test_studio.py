import json
import tempfile
import unittest
from pathlib import Path
import studio
from storage import ExpressionStore, parse_backup
from ai import AiStore, UpstreamError
import backup
from knowledge import KnowledgeTools, CitationLedger, citation_matches, parse_refs, render_reference_block


class StudioTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tmp = tempfile.TemporaryDirectory()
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

    def test_detail_respects_budget(self):
        note = "x" * 12000
        self.store.save("a very long note", note, "")
        entry = self.store.entries()[0]
        tools = KnowledgeTools(self.store, CitationLedger(500))
        result = tools.execute("get_expression_detail", {"id": entry.id})
        self.assertIn("error", result)
        self.assertNotIn("result", result)
        self.assertNotIn(note, json.dumps(result, ensure_ascii=False))
        # 预算充足时正常登记引用编号
        tools = KnowledgeTools(self.store, CitationLedger(20000))
        result = tools.execute("get_expression_detail", {"id": entry.id})
        self.assertEqual(result["result"]["n"], 1)
        self.assertEqual(result["result"]["meaning"], note)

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

    def test_citation_identity(self):
        entry = self.store.entries()[0]
        full = dict(id=entry.id, created_at=entry.created_at, day=entry.day, english=entry.english)
        self.assertTrue(citation_matches(full, entry))
        self.assertFalse(citation_matches(dict(full, created_at="2000-01-01T00:00:00+00:00"), entry))
        self.assertTrue(citation_matches(dict(id=entry.id, day=entry.day, english=entry.english.lower()), entry))
        self.assertFalse(citation_matches(dict(full, id=entry.id + 1), entry))
        self.assertFalse(citation_matches(full, None))

    def test_evidence_must_match_target(self):
        self.assertTrue(studio._quote_supports_target("She kept me posted.", "I'll keep you posted."))
        self.assertTrue(studio._quote_supports_target("I'll keep you posted.", "I'll keep you posted."))
        self.assertFalse(studio._quote_supports_target("I'll keep you informed.", "I'll keep you posted."))
        self.assertFalse(studio._quote_supports_target("I'll tell you later.", "I'll keep you posted."))

        studio.migrate(self.db)
        entry = self.store.entries()[0]
        lesson = dict(
            mode="recall", task="告知后续进展", reference=entry.english, clue="及时同步",
            targets=[dict(id=str(entry.id), created=entry.created_at, english=entry.english)],
        )
        report = dict(
            semantic="正确", natural="自然", errors=[],
            evidence=[dict(use="正确使用", quote="I'll keep you informed.")],
        )
        now = studio.current_timestamp()
        with self.db:
            self.db.execute(
                "INSERT INTO practice VALUES(?,?,?,?,?,?,?,?)",
                ("bad", now, studio.encode(lesson), 0, 0, now, "I'll keep you informed.", studio.encode(report)),
            )
        row = studio.states(self.store)[0]
        # 旧报告即便写着「正确使用」，证据不支持目标时不计入掌握度
        self.assertEqual((row["count"], row["level"], row["missed"]), (1, 1, 1))
        report["evidence"] = [dict(use="正确使用", quote="She kept me posted.")]
        with self.db:
            self.db.execute(
                "INSERT INTO practice VALUES(?,?,?,?,?,?,?,?)",
                ("good", now, studio.encode(lesson), 0, 0, now, "She kept me posted.", studio.encode(report)),
            )
        row = studio.states(self.store)[0]
        self.assertEqual((row["level"], row["recalls"]), (2, 1))

    def test_suggestions_vary_and_learn(self):
        import random
        import suggestions
        from ai import AiStore
        chat = AiStore(Path(self._tmp.name) / "chat2")
        self.addCleanup(chat.close)
        empty = suggestions.build_suggestions(self.store, chat, rng=random.Random(1))
        self.assertEqual(len(empty), 3)
        self.assertEqual(len({item["id"] for item in empty}), 3)
        for item in empty:
            self.assertEqual(set(item), {"id", "icon", "title", "preview", "prompt"})
        # exclude 最近展示的 id 后给出不同组合
        again = suggestions.build_suggestions(
            self.store, chat, exclude=[item["id"] for item in empty], rng=random.Random(2))
        self.assertFalse({item["id"] for item in empty} & {item["id"] for item in again})
        # 收藏与提问偏好影响候选：写入高频主题词与真实收藏
        for _ in range(6):
            self.store.save(f"build trust {_}", "建立信任", "商务沟通场景")
            chat.add_message(chat.create_conversation(), "user", "会议里怎么表达建立信任？")
        learned = suggestions.build_suggestions(self.store, chat, rng=random.Random(3))
        self.assertTrue(any("trust" in item["prompt"].lower() or "信任" in item["prompt"]
                            or "主题" in item["title"] for item in learned))

    def test_docker_host_whitelist(self):
        import web_app
        hosts, origins = web_app.build_authorities("0.0.0.0", 18467, ("example.ts.net",))
        for local in ("127.0.0.1:18467", "localhost:18467", "[::1]:18467", "0.0.0.0:18467", "example.ts.net"):
            self.assertIn(local, hosts)
        self.assertIn("http://127.0.0.1:18467", origins)
        self.assertIn("http://localhost:18467", origins)
        self.assertIn("https://example.ts.net", origins)
        self.assertNotIn("evil.example.com:18467", hosts)
        # 默认本地监听时不额外放行回环之外的名字
        hosts, origins = web_app.build_authorities("127.0.0.1", 18467, ())
        self.assertEqual(hosts, {"127.0.0.1:18467"})
        self.assertEqual(origins, {"http://127.0.0.1:18467"})

    def test_full_backup_roundtrip(self):
        studio.migrate(self.db)
        self.record("recall")
        cid = self.chat.create_conversation()
        self.chat.add_message(cid, "user", "最近收藏了哪些？", refs=[{"kind": "recent", "days": 7}])
        self.chat.add_message(
            cid, "assistant", "你收藏了 I'll keep you posted.", citations=[{"id": 1, "english": "I'll keep you posted."}],
            finish_reason="stop")
        snapshot = backup.export_full(self.store, self.chat)
        self.assertEqual((snapshot["format"], snapshot["version"]), ("Lumora", 2))
        self.assertEqual(len(snapshot["practice"]), 1)
        self.assertEqual(len(snapshot["messages"]), 2)

        target_dir = Path(self._tmp.name) / "restored"
        store2 = ExpressionStore(target_dir / "library")
        self.addCleanup(store2.close)
        chat2 = AiStore(target_dir / "chat")
        self.addCleanup(chat2.close)
        backup.restore_full(store2, chat2, snapshot)
        self.assertEqual(store2.backup(), self.store.backup())
        self.assertEqual(chat2.messages(cid), self.chat.messages(cid))
        after = backup.export_full(store2, chat2)
        self.assertEqual(after["practice"], snapshot["practice"])
        self.assertEqual(after["conversations"], snapshot["conversations"])
        self.assertEqual(studio.states(store2), studio.states(self.store))

        before = store2.backup()
        bad = dict(snapshot, messages=[dict(snapshot["messages"][0], conversation_id=999999)])
        with self.assertRaises(ValueError):
            backup.restore_full(store2, chat2, bad)
        self.assertEqual(store2.backup(), before)
        self.assertEqual(len(chat2.messages(cid)), 2)
        with self.assertRaises(ValueError):
            backup.parse_full(dict(snapshot, version=3))
