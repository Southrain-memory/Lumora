import sqlite3
import sys
from itertools import groupby
from pathlib import Path

from PySide6.QtCore import (
    QIODevice, QRectF, QSaveFile, QSignalBlocker, QSize, QStandardPaths, Qt, QTimer,
)
from PySide6.QtGui import QAction, QColor, QFont, QIcon, QKeySequence, QPainter, QPen, QPixmap
from PySide6.QtWidgets import (
    QApplication, QDialog, QDialogButtonBox, QFileDialog, QFrame, QHBoxLayout,
    QLabel, QLineEdit, QMainWindow, QMessageBox, QPlainTextEdit, QPushButton,
    QScrollArea, QSizePolicy, QToolButton, QTreeWidget, QTreeWidgetItem, QVBoxLayout, QWidget,
)

from storage import ExpressionStore, read_backup


HERE = Path(__file__).resolve().parent
APP_ICON = HERE / "web" / "lumora-mark-192.png"
DATE_ROLE = Qt.ItemDataRole.UserRole


def icon(name, color="#65738b"):
    pixmap = QPixmap(48, 48)
    pixmap.setDevicePixelRatio(2)
    pixmap.fill(Qt.GlobalColor.transparent)
    pen = QPen(QColor(color))
    pen.setWidthF(1.65)
    pen.setCapStyle(Qt.PenCapStyle.RoundCap)
    pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setPen(pen)
    if name == "book":
        painter.drawRoundedRect(QRectF(4.5, 3, 15, 18), 2.4, 2.4)
        painter.drawLine(8, 3, 8, 21)
        painter.drawLine(11, 8, 16, 8)
        painter.drawLine(11, 12, 15, 12)
    elif name == "search":
        painter.drawEllipse(QRectF(4.5, 4.5, 10.5, 10.5))
        painter.drawLine(13.5, 13.5, 19, 19)
    elif name == "add":
        painter.drawLine(12, 5, 12, 19)
        painter.drawLine(5, 12, 19, 12)
    elif name == "copy":
        painter.drawRoundedRect(QRectF(9, 9, 11, 11), 1.8, 1.8)
        painter.drawLine(5, 15, 5, 5)
        painter.drawLine(5, 5, 15, 5)
    elif name == "edit":
        painter.drawLine(5, 15, 15, 5)
        painter.drawLine(15, 5, 19, 9)
        painter.drawLine(19, 9, 9, 19)
        painter.drawLine(9, 19, 4, 20)
        painter.drawLine(4, 20, 5, 15)
    elif name == "delete":
        painter.drawLine(4, 7, 20, 7)
        painter.drawLine(9, 4, 15, 4)
        painter.drawRoundedRect(QRectF(7, 7, 10, 13), 1.5, 1.5)
        painter.drawLine(11, 10, 11, 17)
        painter.drawLine(14, 10, 14, 17)
    painter.end()
    return QIcon(pixmap)


def date_title(prefix):
    parts = prefix.split("-")
    labels = ("年", "月", "日")
    return "".join(f"{int(part)}{label}" for part, label in zip(parts, labels))


def label(text, name="", wrap=False):
    widget = QLabel(text)
    widget.setObjectName(name)
    widget.setTextFormat(Qt.TextFormat.PlainText)
    widget.setWordWrap(wrap)
    return widget


class ExpressionDialog(QDialog):
    def __init__(self, parent, entry=None):
        super().__init__(parent)
        title = "编辑表达" if entry else "新增表达"
        self.setWindowTitle(title)
        self.resize(530, 465)
        form = QVBoxLayout(self)
        form.setContentsMargins(26, 24, 26, 22)
        form.setSpacing(9)
        form.addWidget(label(title, "dialogTitle"))
        form.addSpacing(5)

        self.english = QPlainTextEdit()
        self.english.setObjectName("englishInput")
        self.english.setPlaceholderText("输入单词搭配、句型或句子")
        self.english.setMinimumHeight(86)
        self.meaning = QLineEdit()
        self.meaning.setObjectName("meaningInput")
        self.meaning.setPlaceholderText("可选")
        self.usage = QPlainTextEdit()
        self.usage.setObjectName("usageInput")
        self.usage.setPlaceholderText("可选，可填写使用场景或例句")
        self.usage.setMinimumHeight(75)
        for title, widget in (
            ("英文表达", self.english),
            ("中文释义", self.meaning),
            ("用法笔记", self.usage),
        ):
            caption = label(title, "fieldLabel")
            caption.setBuddy(widget)
            form.addWidget(caption)
            form.addWidget(widget)

        if entry:
            meaning, usage = entry.note_parts
            self.english.setPlainText(entry.english)
            self.meaning.setText(meaning)
            self.usage.setPlainText(usage)
            created = entry.created_at[:19].replace("T", " ")
            updated = entry.updated_at[:19].replace("T", " ")
            form.addWidget(label(f"收藏于 {created}    最后修改于 {updated}", "subtle"))

        form.addSpacing(6)
        buttons = QDialogButtonBox()
        self.save_button = QPushButton("保存")
        self.save_button.setObjectName("primary")
        buttons.addButton(self.save_button, QDialogButtonBox.ButtonRole.AcceptRole)
        cancel = QPushButton("取消")
        cancel.setObjectName("secondary")
        buttons.addButton(cancel, QDialogButtonBox.ButtonRole.RejectRole)
        buttons.accepted.connect(self.accept)
        buttons.rejected.connect(self.reject)
        form.addWidget(buttons)
        self.english.textChanged.connect(self.update_save_button)
        self.update_save_button()
        self.english.setFocus()

    def update_save_button(self):
        self.save_button.setEnabled(bool(self.english.toPlainText().strip()))

    def values(self):
        return self.english.toPlainText(), self.meaning.text(), self.usage.toPlainText()


class MainWindow(QMainWindow):
    def __init__(self, store):
        super().__init__()
        self.store = store
        self.entries = []
        self.selected_date = ""
        self.date_items = {}
        self.setWindowTitle("Lumora")
        self.setWindowIcon(QIcon(str(APP_ICON)))
        self.resize(1060, 730)
        self.setMinimumSize(620, 460)

        root = QWidget()
        root.setObjectName("root")
        root_layout = QHBoxLayout(root)
        root_layout.setContentsMargins(0, 0, 0, 0)
        root_layout.setSpacing(0)
        self.setCentralWidget(root)
        root_layout.addWidget(self.build_sidebar())
        root_layout.addWidget(self.build_main(), 1)

        self.feedback_timer = QTimer(self)
        self.feedback_timer.setSingleShot(True)
        self.feedback_timer.timeout.connect(self.feedback.clear)
        self.set_shortcut(QKeySequence.StandardKey.Find, self.focus_search)
        self.set_shortcut(QKeySequence.StandardKey.New, self.add_expression)
        self.reload()

    def set_shortcut(self, sequence, handler):
        action = QAction(self)
        action.setShortcut(QKeySequence(sequence))
        action.triggered.connect(handler)
        self.addAction(action)

    def build_sidebar(self):
        sidebar = QFrame()
        sidebar.setObjectName("sidebar")
        sidebar.setFixedWidth(204)
        layout = QVBoxLayout(sidebar)
        layout.setContentsMargins(16, 19, 16, 16)
        layout.setSpacing(0)

        brand = QHBoxLayout()
        brand.setContentsMargins(2, 0, 0, 0)
        brand.setSpacing(9)
        mark = QLabel()
        mark.setObjectName("brandMark")
        mark.setFixedSize(33, 33)
        mark.setAlignment(Qt.AlignmentFlag.AlignCenter)
        mark.setPixmap(QIcon(str(APP_ICON)).pixmap(QSize(33, 33), 2))
        brand.addWidget(mark)
        brand.addWidget(label("Lumora", "brand"))
        brand.addStretch()
        layout.addLayout(brand)
        layout.addSpacing(31)

        self.all_button = QPushButton(icon("book", "#315fc2"), "全部表达")
        self.all_button.setObjectName("allEntries")
        self.all_button.setCheckable(True)
        self.all_button.clicked.connect(self.show_all)
        layout.addWidget(self.all_button)
        layout.addSpacing(23)
        date_label = label("按日期浏览", "sidebarLabel")
        date_label.setContentsMargins(9, 0, 0, 0)
        layout.addWidget(date_label)
        layout.addSpacing(8)
        self.tree = QTreeWidget()
        self.tree.setAccessibleName("按日期浏览")
        self.tree.setHeaderHidden(True)
        self.tree.setIndentation(15)
        self.tree.setUniformRowHeights(True)
        self.tree.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.tree.currentItemChanged.connect(self.select_date)
        self.tree.itemClicked.connect(self.open_date)
        layout.addWidget(self.tree, 1)

        rule = QFrame()
        rule.setObjectName("rule")
        rule.setFixedHeight(1)
        layout.addWidget(rule)
        layout.addSpacing(10)
        footer = QHBoxLayout()
        footer.setSpacing(5)
        for title, hint, handler in (
            ("备份数据", "导出 JSON 备份", self.export_backup),
            ("恢复数据", "从 JSON 备份恢复", self.import_backup),
        ):
            button = QPushButton(title)
            button.setObjectName("quiet")
            button.setToolTip(hint)
            button.clicked.connect(handler)
            footer.addWidget(button)
        layout.addLayout(footer)
        return sidebar

    def build_main(self):
        main = QWidget()
        layout = QVBoxLayout(main)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        toolbar = QFrame()
        toolbar.setObjectName("toolbar")
        bar = QHBoxLayout(toolbar)
        bar.setContentsMargins(27, 16, 27, 16)
        bar.setSpacing(14)
        self.search = QLineEdit()
        self.search.setObjectName("search")
        self.search.setAccessibleName("全局搜索")
        self.search.setPlaceholderText("搜索英文、中文或笔记")
        self.search.setClearButtonEnabled(True)
        self.search.addAction(icon("search"), QLineEdit.ActionPosition.LeadingPosition)
        self.search.textChanged.connect(self.render_list)
        bar.addWidget(self.search, 1)
        add = QPushButton(icon("add", "#ffffff"), "新增表达")
        add.setObjectName("primary")
        add.setToolTip("新增表达（Ctrl+N）")
        add.clicked.connect(self.add_expression)
        bar.addWidget(add)
        layout.addWidget(toolbar)

        heading = QHBoxLayout()
        heading.setContentsMargins(27, 22, 27, 13)
        heading.setSpacing(12)
        self.heading = label("", "heading")
        heading.addWidget(self.heading)
        self.count = label("", "count")
        heading.addWidget(self.count, 0, Qt.AlignmentFlag.AlignBottom)
        heading.addStretch()
        self.feedback = label("", "feedback")
        heading.addWidget(self.feedback, 0, Qt.AlignmentFlag.AlignVCenter)
        layout.addLayout(heading)

        self.scroll = QScrollArea()
        self.scroll.setWidgetResizable(True)
        self.scroll.setFrameShape(QFrame.Shape.NoFrame)
        self.scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        layout.addWidget(self.scroll, 1)
        return main

    def focus_search(self):
        self.search.setFocus()
        self.search.selectAll()

    def show_all(self):
        self.selected_date = ""
        with QSignalBlocker(self.tree), QSignalBlocker(self.search):
            self.tree.setCurrentItem(None)
            self.tree.clearSelection()
            self.search.clear()
        self.all_button.setChecked(True)
        self.render_list()

    def select_date(self, item, _previous):
        if item is None:
            return
        self.selected_date = item.data(0, DATE_ROLE)
        self.all_button.setChecked(False)
        with QSignalBlocker(self.search):
            self.search.clear()
        self.render_list()

    def open_date(self, item, _column):
        if self.search.text():
            self.select_date(item, None)

    def reload(self):
        self.entries = self.store.entries()
        self.refresh_dates()
        self.render_list()

    def refresh_dates(self):
        expanded = {prefix for prefix, item in self.date_items.items() if item.isExpanded()}
        if not self.date_items and self.entries:
            latest = self.entries[0].day
            expanded = {latest[:4], latest[:7]}
        with QSignalBlocker(self.tree):
            self.tree.clear()
            self.date_items = {}
            for day in dict.fromkeys(entry.day for entry in self.entries):
                parent = self.tree
                for prefix, suffix in ((day[:4], "年"), (day[:7], "月"), (day, "日")):
                    if prefix not in self.date_items:
                        caption = f"{int(prefix.split('-')[-1])} {suffix}"
                        item = QTreeWidgetItem(parent, [caption])
                        item.setData(0, DATE_ROLE, prefix)
                        self.date_items[prefix] = item
                    parent = self.date_items[prefix]
            for prefix in expanded:
                if prefix in self.date_items:
                    self.date_items[prefix].setExpanded(True)
            if self.selected_date in self.date_items:
                self.tree.setCurrentItem(self.date_items[self.selected_date])
            else:
                self.selected_date = ""
        self.all_button.setChecked(not self.selected_date)

    def render_list(self):
        terms = self.search.text().casefold().split()
        if terms:
            shown = []
            for entry in self.entries:
                searchable = "\n".join((entry.english, *entry.note_parts)).casefold()
                if all(term in searchable for term in terms):
                    shown.append(entry)
            title = "搜索结果"
        else:
            shown = [entry for entry in self.entries if entry.day.startswith(self.selected_date)]
            title = date_title(self.selected_date) if self.selected_date else "全部表达"
        self.heading.setText(title)
        self.count.setText(f"{len(shown)} 条表达")

        content = QWidget()
        content.setObjectName("listContent")
        layout = QVBoxLayout(content)
        layout.setContentsMargins(27, 4, 27, 24)
        layout.setSpacing(9)
        if not shown:
            layout.addStretch(2)
            symbol = QLabel()
            symbol.setObjectName("emptyMark")
            symbol.setFixedSize(54, 54)
            symbol.setAlignment(Qt.AlignmentFlag.AlignCenter)
            symbol.setPixmap(icon("search" if terms else "book", "#315fc2").pixmap(QSize(28, 28), 2))
            layout.addWidget(symbol, 0, Qt.AlignmentFlag.AlignHCenter)
            empty_title = "没有匹配的表达" if terms else "还没有收藏"
            help_text = "试试更短的关键词，或清空搜索。" if terms else "点击「新增表达」，收藏一句想留下的英文。"
            layout.addWidget(label(empty_title, "emptyTitle"), 0, Qt.AlignmentFlag.AlignHCenter)
            layout.addWidget(label(help_text, "subtle"), 0, Qt.AlignmentFlag.AlignHCenter)
            layout.addStretch(3)
        else:
            for day, entries in groupby(shown, key=lambda entry: entry.day):
                group_header = QHBoxLayout()
                group_header.setContentsMargins(0, 7, 0, 1)
                group_header.setSpacing(12)
                group_header.addWidget(label(date_title(day), "groupDate"))
                rule = QFrame()
                rule.setObjectName("rule")
                rule.setFixedHeight(1)
                group_header.addWidget(rule, 1)
                layout.addLayout(group_header)
                for entry in entries:
                    layout.addWidget(self.expression_card(entry))
                layout.addSpacing(5)
            layout.addStretch()
        old = self.scroll.takeWidget()
        if old is not None:
            old.deleteLater()
        self.scroll.setWidget(content)

    def expression_card(self, entry):
        card = QFrame()
        card.setObjectName("expressionCard")
        layout = QVBoxLayout(card)
        layout.setContentsMargins(16, 11, 12, 13)
        layout.setSpacing(4)

        title_row = QHBoxLayout()
        title_row.setSpacing(9)
        title = label(entry.english, "expressionEnglish", wrap=True)
        title.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        title.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Preferred)
        title_row.addWidget(title, 1, Qt.AlignmentFlag.AlignVCenter)
        actions = QHBoxLayout()
        actions.setSpacing(1)
        for name, caption, handler in (
            ("copy", "复制英文", self.copy_expression),
            ("edit", "编辑表达", self.edit_expression),
            ("delete", "删除表达", self.delete_expression),
        ):
            button = QToolButton()
            button.setObjectName(name)
            button.setIcon(icon(name))
            button.setIconSize(QSize(19, 19))
            button.setToolTip(caption)
            button.setAccessibleName(caption)
            button.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
            button.clicked.connect(lambda checked=False, action=handler: action(entry))
            actions.addWidget(button)
        title_row.addLayout(actions)
        title_row.setAlignment(actions, Qt.AlignmentFlag.AlignTop)
        layout.addLayout(title_row)

        meaning, usage = entry.note_parts
        for value, name in ((meaning, "expressionMeaning"), (usage, "expressionUsage")):
            if value:
                note = label(value, name, wrap=True)
                note.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
                layout.addWidget(note)
        return card

    def notify(self, message):
        self.feedback.setText(message)
        self.feedback_timer.start(3600)

    def add_expression(self):
        self.open_editor(None)

    def edit_expression(self, entry):
        self.open_editor(entry)

    def open_editor(self, entry):
        dialog = ExpressionDialog(self, entry)
        accepted = dialog.exec() == QDialog.DialogCode.Accepted
        values = dialog.values()
        dialog.deleteLater()
        if not accepted:
            return
        try:
            self.store.save(*values, entry_id=entry.id if entry else None)
            if entry is None:
                with QSignalBlocker(self.search):
                    self.search.clear()
                self.selected_date = ""
            self.reload()
            self.notify("已保存" if entry else "已收藏")
        except (sqlite3.Error, ValueError) as error:
            QMessageBox.critical(self, "保存失败", str(error))

    def copy_expression(self, entry):
        QApplication.clipboard().setText(entry.english)
        self.notify("英文已复制")

    def confirm(self, title, detail, action):
        yes = QMessageBox.StandardButton.Yes
        cancel = QMessageBox.StandardButton.Cancel
        dialog = QMessageBox(
            QMessageBox.Icon.Warning, title, detail, yes | cancel, self
        )
        dialog.button(yes).setText(action)
        dialog.button(cancel).setText("取消")
        dialog.setDefaultButton(cancel)
        accepted = dialog.exec() == yes
        dialog.deleteLater()
        return accepted

    def delete_expression(self, entry):
        if self.confirm("删除表达", "确定删除这条收藏吗？", "删除"):
            try:
                self.store.delete(entry.id)
                self.reload()
                self.notify("已删除")
            except sqlite3.Error as error:
                QMessageBox.critical(self, "删除失败", str(error))

    def export_backup(self):
        filename, _ = QFileDialog.getSaveFileName(
            self, "导出 JSON 备份", "Lumora-backup.json", "JSON 文件 (*.json)"
        )
        if not filename:
            return
        path = Path(filename)
        if path.suffix.lower() != ".json":
            path = path.with_name(path.name + ".json")
            if path.exists() and not self.confirm("覆盖备份", f"覆盖现有文件 {path.name} 吗？", "覆盖"):
                return
        try:
            data = self.store.backup()
            output = QSaveFile(str(path))
            if not output.open(QIODevice.OpenModeFlag.WriteOnly):
                raise OSError(output.errorString())
            if output.write(data) != len(data) or not output.commit():
                raise OSError(output.errorString())
            self.notify("JSON 备份已导出")
        except (OSError, sqlite3.Error) as error:
            QMessageBox.critical(self, "备份失败", str(error))

    def import_backup(self):
        filename, _ = QFileDialog.getOpenFileName(self, "选择 JSON 备份", "", "JSON 文件 (*.json)")
        if not filename:
            return
        try:
            entries = read_backup(Path(filename))
            if self.confirm(
                "恢复备份",
                f"此备份包含 {len(entries)} 条表达。恢复将替换当前所有收藏，确定继续吗？",
                "替换收藏",
            ):
                self.store.restore(entries)
                self.selected_date = ""
                with QSignalBlocker(self.search):
                    self.search.clear()
                self.reload()
                self.notify("备份已恢复")
        except (OSError, ValueError, sqlite3.Error) as error:
            QMessageBox.critical(self, "恢复失败", str(error))


def configure_app(app):
    app.setApplicationName("Lumora")
    app.setWindowIcon(QIcon(str(APP_ICON)))
    app.setStyle("Fusion")
    font = QFont()
    font.setFamilies(["Inter", "Noto Sans SC", "Noto Sans CJK SC", "Microsoft YaHei UI"])
    font.setPointSize(10)
    app.setFont(font)
    app.setStyleSheet((HERE / "style.qss").read_text(encoding="utf-8"))


def main():
    app = QApplication(sys.argv)
    data_path = Path(QStandardPaths.writableLocation(QStandardPaths.StandardLocation.GenericDataLocation)) / "PhraseVault"
    configure_app(app)
    try:
        store = ExpressionStore(data_path / "expressions.sqlite3")
        window = MainWindow(store)
    except (OSError, sqlite3.Error) as error:
        QMessageBox.critical(None, "Lumora 无法启动", str(error))
        return 1
    app.aboutToQuit.connect(store.close)
    window.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
