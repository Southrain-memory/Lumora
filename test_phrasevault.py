import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PySide6.QtCore import QPoint, Qt, QTimer
from PySide6.QtTest import QTest
from PySide6.QtWidgets import QApplication, QFileDialog, QLabel, QMessageBox, QPushButton, QToolButton

from app import ExpressionDialog, MainWindow, configure_app
from storage import ExpressionStore


class PhraseVaultTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication([])
        configure_app(cls.app)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "expressions.sqlite3"
        self.store = ExpressionStore(self.path)
        self.addCleanup(self.store.close)

    def open_window(self):
        self.window = MainWindow(self.store)
        self.addCleanup(self.window.close)
        self.window.show()
        self.app.processEvents()

    def click_with_dialog(self, button, callback):
        errors = []

        def interact():
            dialog = self.app.activeModalWidget()
            try:
                callback(dialog)
            except Exception as error:
                errors.append(error)
                if dialog is not None:
                    dialog.reject()

        QTimer.singleShot(0, interact)
        QTest.mouseClick(button, Qt.MouseButton.LeftButton)
        self.app.processEvents()
        if errors:
            raise errors[0]

    def titles(self):
        return [
            element.text()
            for element in self.window.scroll.widget().findChildren(QLabel, "expressionEnglish")
        ]

    def action(self, name):
        return self.window.scroll.widget().findChild(QToolButton, name)

    def click_date(self, date):
        tree = self.window.tree
        item = self.window.date_items[date]
        parent = item.parent()
        while parent is not None:
            parent.setExpanded(True)
            parent = parent.parent()
        point = tree.visualItemRect(item).topLeft() + QPoint(38, 13)
        QTest.mouseClick(tree.viewport(), Qt.MouseButton.LeftButton, pos=point)

    def test_create_edit_copy_delete_and_persistence(self):
        self.open_window()

        def create(dialog):
            self.assertIsInstance(dialog, ExpressionDialog)
            self.assertFalse(dialog.save_button.isEnabled())
            dialog.english.setPlainText("  take it for granted  ")
            dialog.meaning.setText("认为理所当然")
            dialog.usage.setPlainText("常与 that 从句连用。\n也可直接接名词。")
            QTest.mouseClick(dialog.save_button, Qt.MouseButton.LeftButton)

        self.click_with_dialog(self.window.findChild(QPushButton, "primary"), create)
        self.assertEqual(self.titles(), ["take it for granted"])
        original, = self.store.entries()
        self.assertEqual(original.created_at, original.updated_at)
        self.assertEqual(original.note_parts[0], "认为理所当然")
        self.assertIn("\n", original.note_parts[1])

        def edit(dialog):
            self.assertEqual(dialog.english.toPlainText(), "take it for granted")
            self.assertEqual(dialog.meaning.text(), "认为理所当然")
            dialog.english.setPlainText("Don't take it for granted.")
            QTest.mouseClick(dialog.save_button, Qt.MouseButton.LeftButton)

        self.click_with_dialog(self.action("edit"), edit)
        updated, = self.store.entries()
        self.assertEqual(updated.id, original.id)
        self.assertEqual(updated.created_at, original.created_at)
        self.assertGreater(updated.updated_at, original.updated_at)
        QTest.mouseClick(self.action("copy"), Qt.MouseButton.LeftButton)
        self.assertEqual(self.app.clipboard().text(), updated.english)

        reopened = ExpressionStore(self.path)
        self.addCleanup(reopened.close)
        self.assertEqual(reopened.entries(), [updated])

        self.click_with_dialog(self.action("delete"), lambda dialog: QTest.mouseClick(
            dialog.button(QMessageBox.StandardButton.Cancel), Qt.MouseButton.LeftButton
        ))
        self.assertEqual(self.titles(), [updated.english])
        self.click_with_dialog(self.action("delete"), lambda dialog: QTest.mouseClick(
            dialog.button(QMessageBox.StandardButton.Yes), Qt.MouseButton.LeftButton
        ))
        self.assertEqual(self.titles(), [])
        self.assertEqual(reopened.entries(), [])

    def test_date_groups_and_global_search(self):
        samples = [
            ("2025-12-03", "Come in handy", "派上用场", ""),
            ("2026-01-04", "Break it down", "拆解", "解释复杂概念时用"),
            ("2026-12-02", "Take a step back", "暂退一步", ""),
            ("2026-12-02", "By all means", "", ""),
        ]
        for day, english, meaning, usage in samples:
            with patch("storage.current_timestamp", return_value=f"{day}T12:15:38.000000+08:00"):
                self.store.save(english, meaning, usage)
        self.open_window()
        self.assertEqual(self.titles(), ["By all means", "Take a step back", "Break it down", "Come in handy"])
        dates = self.window.scroll.widget().findChildren(QLabel, "groupDate")
        self.assertEqual([date.text() for date in dates], ["2026年12月2日", "2026年1月4日", "2025年12月3日"])

        self.click_date("2026")
        self.assertEqual(len(self.titles()), 3)
        self.click_date("2026-01")
        self.assertEqual(self.titles(), ["Break it down"])
        self.click_date("2026-12-02")
        self.assertEqual(self.titles(), ["By all means", "Take a step back"])

        QTest.keyClicks(self.window.search, "HAND")
        self.assertEqual(self.titles(), ["Come in handy"])
        self.window.search.setText("复杂")
        self.assertEqual(self.titles(), ["Break it down"])
        self.window.search.setText("come 用场")
        self.assertEqual(self.titles(), ["Come in handy"])
        self.window.search.setText("%")
        self.assertEqual(self.titles(), [])
        self.window.search.clear()
        self.assertEqual(self.titles(), ["By all means", "Take a step back"])
        QTest.mouseClick(self.window.all_button, Qt.MouseButton.LeftButton)
        self.assertEqual(len(self.titles()), 4)

    def test_backup_round_trip_and_invalid_backup(self):
        self.store.save("On the same page", "达成共识", "讨论共同理解时使用")
        original = self.store.entries()
        self.open_window()
        folder = self.path.parent
        buttons = {button.text(): button for button in self.window.findChildren(QPushButton)}
        path = folder / "backup.json"

        with patch.object(QFileDialog, "getSaveFileName", return_value=(str(path), "")):
            QTest.mouseClick(buttons["备份数据"], Qt.MouseButton.LeftButton)
        snapshot = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(snapshot["expressions"][0]["notes"]["meaning"], "达成共识")

        self.store.save("Temporary expression", "", "")
        changed = self.store.entries()
        self.window.reload()
        with patch.object(QFileDialog, "getOpenFileName", return_value=(str(path), "")):
            self.click_with_dialog(buttons["恢复数据"], lambda dialog: QTest.mouseClick(
                dialog.button(QMessageBox.StandardButton.Cancel), Qt.MouseButton.LeftButton
            ))
            self.assertEqual(self.store.entries(), changed)
            self.click_with_dialog(buttons["恢复数据"], lambda dialog: QTest.mouseClick(
                dialog.button(QMessageBox.StandardButton.Yes), Qt.MouseButton.LeftButton
            ))
        self.assertEqual(self.store.entries(), original)
        self.assertEqual(self.titles(), ["On the same page"])

        with patch.object(QFileDialog, "getOpenFileName", return_value=(str(path), "")):
            snapshot["expressions"].append(snapshot["expressions"][0])
            path.write_text(json.dumps(snapshot), encoding="utf-8")
            with patch.object(QMessageBox, "critical") as failure:
                QTest.mouseClick(buttons["恢复数据"], Qt.MouseButton.LeftButton)
                failure.assert_called_once()
        self.assertEqual(self.store.entries(), original)

    def test_layout_at_minimum_size(self):
        line = "The best way to learn a phrase is to notice how people actually use it. " * 5
        self.store.save(line, "用法描述" * 40, "第一行\n第二行")
        self.open_window()
        self.window.resize(self.window.minimumSize())
        self.app.processEvents()
        card = self.window.scroll.widget().findChild(QLabel, "expressionEnglish")
        self.assertGreater(card.height(), card.fontMetrics().lineSpacing())
        self.assertGreaterEqual(card.height(), card.heightForWidth(card.width()))
        note = self.window.scroll.widget().findChild(QLabel, "expressionMeaning")
        self.assertGreaterEqual(note.height(), note.heightForWidth(note.width()))


if __name__ == "__main__":
    unittest.main()
