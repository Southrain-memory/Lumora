"use strict";

const byId = (id) => document.getElementById(id);
const search = byId("search");
const dates = byId("dates");
const list = byId("list");
const editor = byId("editor");
const form = byId("expression-form");
const backupFile = byId("backup-file");
let entries = [];
let selectedDate = "";
let editingId = null;
const collapsedDays = new Set();
let statusTimer;

function renderMarkdown(text) {
    return DOMPurify.sanitize(marked.parse(text));
}

function element(tag, text = "", className = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

const paths = {
    more: "M5 12h.1M12 12h.1M19 12h.1",
    refresh: "M20 10A8 8 0 0 0 6 6L3 9M3 4V9H8M4 14A8 8 0 0 0 18 18L21 15M21 20V15H16",
    close: "M6 6L18 18M6 18L18 6",
    type: "M3 19L9 4L15 19M5 14H13M17 11Q22 9 22 14V19M22 14Q16 13 17 17Q18 20 22 17",
    add: "M12 5V19M5 12H19",
    book: "M12 7Q7 3 2 5V19Q7 17 12 21Q17 17 22 19V5Q17 3 12 7V21",
    bookmark: "M6 3H18V21L12 16L6 21ZM9 10L11 12L15 8",
    panel: "M5 4H19Q21 4 21 6V18Q21 20 19 20H5Q3 20 3 18V6Q3 4 5 4ZM9 4V20",
    library: "M4 4V20M8 4V20M12 6V20M16 4L21 19",
    spark: "M10 4Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4ZM19 2V8M16 5H22",
    compose: "M12 4H6Q3 4 3 7V18Q3 21 6 21H17Q20 21 20 18V12M10 14L11 10L19 2L22 5L14 13Z",
    stack: "M3 6H21M3 12H21M3 18H21",
    download: "M12 3V15M7 10L12 15L17 10M4 15V20H20V15",
    upload: "M12 15V3M7 8L12 3L17 8M4 15V20H20V15",
    search: "M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L21 21",
    trash: "M3 6H21M9 3H15M6 6L7 21H17L18 6M10 10V17M14 10V17",
    settings: "M3 7H7M11 7H21M3 17H13M17 17H21M11 7A2 2 0 1 1 7 7A2 2 0 1 1 11 7M17 17A2 2 0 1 1 13 17A2 2 0 1 1 17 17",
    model: "M12 3L22 8L12 13L2 8ZM2 12L12 17L22 12M2 16L12 21L22 16",
    down: "M6 9L12 15L18 9",
    send: "M21 3 3 10.5l7 3.5 3.5 7L21 3ZM10 14 21 3",
    stop: "M6 6H18V18H6Z",
    quote: "M4 6H10V13L6 18H4L7 13H4ZM14 6H20V13L16 18H14L17 13H14Z",
    talk: "M21 11C21 16 16 20 10 19L4 21L5 16C0 9 6 3 12 3Q21 3 21 11ZM8 11H8.2M12 11H12.2M16 11H16.2",
    pen: "M4 16L16 4Q18 2 20 4Q22 6 20 8L8 20L3 21ZM14 6L18 10M13 20H21",
    copy: "M9 9H20V21H9ZM5 15H3V3H14V5",
    link: "M10.5 13.5A4.6 4.6 0 0 0 16.8 12.2L18.6 9.9A4.6 4.6 0 0 0 12.4 3.8L11 5M13.5 10.5A4.6 4.6 0 0 0 7.2 11.8L5.4 14.1A4.6 4.6 0 0 0 11.6 20.2L13 19",
};

function addIcon(node, name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", paths[name]);
    svg.append(path);
    node.prepend(svg);
}

for (const node of document.querySelectorAll("[data-icon]")) addIcon(node, node.dataset.icon);

const narrow = matchMedia("(max-width: 760px)");
function setSidebar(open) {
    document.body.classList.toggle("collapsed", !open);
    byId("sidebar-toggle").setAttribute("aria-expanded", String(open));
    byId("sidebar").inert = !open;
}
setSidebar(!narrow.matches);
requestAnimationFrame(() => {
    requestAnimationFrame(() => document.body.classList.add("sidebar-ready"));
});
narrow.addEventListener("change", () => {
    setSidebar(!narrow.matches);
    if (narrow.matches) document.documentElement.style.removeProperty("--side");
    else applySideWidth(localStorage.getItem("phrasevault.side-width"));
});
byId("sidebar-toggle").onclick = () => setSidebar(document.body.classList.contains("collapsed"));

// 桌面端侧栏宽度可拖拽调整，范围 200–420px，记忆在 localStorage。
const SIDE_MIN = 200;
const SIDE_MAX = 420;
const SIDE_DEFAULT = 246;
const resizer = byId("sidebar-resizer");

function applySideWidth(value) {
    if (value !== null && value !== undefined && value !== "") {
        const width = Math.round(Number(String(value).replace(/px$/, "")));
        if (Number.isFinite(width)) {
            const clamped = Math.min(SIDE_MAX, Math.max(SIDE_MIN, width));
            document.documentElement.style.setProperty("--side", clamped + "px");
        }
    }
    const current = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side"));
    resizer.setAttribute("aria-valuenow", String(Math.round(current) || SIDE_DEFAULT));
}

if (!narrow.matches) applySideWidth(localStorage.getItem("phrasevault.side-width"));

resizer.addEventListener("pointerdown", (event) => {
    if (narrow.matches || event.button !== 0) return;
    event.preventDefault();
    resizer.setPointerCapture(event.pointerId);
    document.body.classList.add("resizing");
    const startX = event.clientX;
    const startWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side")) || SIDE_DEFAULT;
    const onMove = (move) => {
        const next = Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(startWidth + move.clientX - startX)));
        document.documentElement.style.setProperty("--side", next + "px");
        resizer.setAttribute("aria-valuenow", String(next));
    };
    const onUp = () => {
        document.body.classList.remove("resizing");
        resizer.removeEventListener("pointermove", onMove);
        resizer.removeEventListener("pointerup", onUp);
        resizer.removeEventListener("pointercancel", onUp);
        localStorage.setItem("phrasevault.side-width",
            getComputedStyle(document.documentElement).getPropertyValue("--side").trim());
    };
    resizer.addEventListener("pointermove", onMove);
    resizer.addEventListener("pointerup", onUp);
    resizer.addEventListener("pointercancel", onUp);
});
resizer.addEventListener("dblclick", () => {
    localStorage.removeItem("phrasevault.side-width");
    applySideWidth(SIDE_DEFAULT);
});
resizer.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
    event.preventDefault();
    const current = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side")) || SIDE_DEFAULT;
    const next = event.key === "Home" ? SIDE_DEFAULT
        : Math.min(SIDE_MAX, Math.max(SIDE_MIN, current + (event.key === "ArrowRight" ? 16 : -16)));
    applySideWidth(next);
    localStorage.setItem("phrasevault.side-width", next + "px");
});
byId("shade").onclick = () => setSidebar(false);
byId("sidebar").addEventListener("click", (event) => {
    if (narrow.matches && event.target.closest("button:not(.more), a")) setSidebar(false);
});
document.addEventListener("keydown", (event) => {
    if (narrow.matches && event.key === "Escape") setSidebar(false);
});

function notify(message, saved = false) {
    const status = byId("status");
    status.classList.toggle("saved-notice", saved);
    status.textContent = message;
    if (saved) {
        const mark = element("span", "", "saved-mark");
        mark.setAttribute("aria-hidden", "true");
        addIcon(mark, "bookmark");
        status.prepend(mark);
    }
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
        status.textContent = "";
        status.classList.remove("saved-notice");
    }, 4500);
}

const magicLight = byId("magic-light-enabled");
magicLight.checked = localStorage.getItem("lumora.magic-light") !== "off";
function applyMagicLight() {
    document.body.classList.toggle("ambient-disabled", !magicLight.checked);
}
applyMagicLight();
magicLight.addEventListener("change", () => {
    localStorage.setItem("lumora.magic-light", magicLight.checked ? "on" : "off");
    applyMagicLight();
});
document.addEventListener("visibilitychange", () => {
    document.body.classList.toggle("ambient-paused", document.hidden);
});

window.Lumora = { byId, element, notify, request, addIcon, renderMarkdown };

const readingControls = [byId("family"), byId("size"), byId("leading")];
function applyReading() {
    const [family, size, leading] = readingControls.map(control => control.value);
    document.body.dataset.family = family;
    document.body.style.setProperty("--text-size", size + "px");
    document.body.style.setProperty("--leading", leading);
    byId("size-value").textContent = size + " px";
    byId("leading-value").textContent = Number(leading).toFixed(1);
}
for (const control of readingControls) {
    const key = "phrasevault." + control.id;
    const value = localStorage.getItem(key);
    if (value) control.value = value;
    control.oninput = () => {
        applyReading();
        localStorage.setItem(key, control.value);
    };
}
byId("reset-style").onclick = () => {
    for (const control of readingControls) {
        control.value = control.defaultValue || "sans";
        localStorage.removeItem("phrasevault." + control.id);
    }
    applyReading();
    window.Lumora.syncGlassSelects?.forEach(sync => sync());
};
applyReading();

async function request(path, content) {
    const response = await fetch(path, content === undefined ? {} : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: content,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
}

function dateTitle(prefix) {
    return prefix.split("-").map((part, index) => Number(part) + "年月日"[index]).join("");
}

function browse(prefix) {
    selectedDate = prefix;
    collapsedDays.clear();
    search.value = "";
    updateNavigation();
    renderEntries();
    window.scrollTo(0, 0);
}

function updateNavigation() {
    byId("all").setAttribute("aria-current", String(!selectedDate));
    for (const control of dates.querySelectorAll("[data-date]")) {
        control.setAttribute("aria-current", String(control.dataset.date === selectedDate));
    }
}

function expressionKey(text) {
    return text.trim().toLowerCase().replace(/\s+/gu, " ");
}

function savedExpression(text) {
    return entries.some(entry => expressionKey(entry.english) === expressionKey(text));
}

function renderDates() {
    const counts = new Map();
    for (const entry of entries) {
        for (const length of [4, 7, 10]) {
            const prefix = entry.created_at.slice(0, length);
            counts.set(prefix, (counts.get(prefix) || 0) + 1);
        }
    }
    const opened = new Set(Array.from(dates.querySelectorAll("details[open]"), (item) => item.dataset.prefix));
    if (!dates.childElementCount && entries.length) {
        opened.add(entries[0].created_at.slice(0, 4));
        opened.add(entries[0].created_at.slice(0, 7));
    }
    dates.replaceChildren();
    byId("all").querySelector(".date-count")?.remove();
    byId("all").append(element("span", String(entries.length), "date-count"));
    const branches = new Map();
    const days = new Set(entries.map((entry) => entry.created_at.slice(0, 10)));
    for (const day of days) {
        let parent = dates;
        for (const [prefix, unit, level] of [[day.slice(0, 4), "年", "year"], [day.slice(0, 7), "月", "month"], [day, "日", "day"]]) {
            if (!branches.has(prefix)) {
                const control = element(level === "day" ? "button" : "summary", "", "date-button date-" + level);
                if (level === "day") {
                    control.append(element("span", "", "date-dot"));
                } else {
                    addIcon(control, "down");
                }
                control.append(element("span", Number(prefix.split("-").at(-1)) + unit, "date-caption"));
                control.append(element("span", String(counts.get(prefix)), "date-count"));
                control.dataset.date = prefix;
                control.addEventListener("click", () => browse(prefix));
                if (unit === "日") {
                    control.type = "button";
                    parent.append(control);
                    branches.set(prefix, control);
                } else {
                    const branch = element("details");
                    branch.dataset.prefix = prefix;
                    branch.open = opened.has(prefix);
                    const children = element("div");
                    branch.append(control, children);
                    parent.append(branch);
                    branches.set(prefix, children);
                }
            }
            parent = branches.get(prefix);
        }
    }
    if (!branches.has(selectedDate)) selectedDate = "";
    updateNavigation();
}

const splitLibrary = matchMedia("(min-width: 1050px)");
const entryDetail = byId("entry-detail");
let selectedEntry = null;
splitLibrary.addEventListener("change", renderEntries);

function showEntry(entry) {
    selectedEntry = entry.id;
    for (const row of list.querySelectorAll("[data-entry]")) {
        row.setAttribute("aria-current", String(row.dataset.entry === entry.id));
    }
    const card = entryCard(entry);
    const stamp = element("p", dateTitle(entry.created_at.slice(0, 10)), "detail-date");
    entryDetail.replaceChildren(stamp, card);
}

function renderEntries() {
    const terms = search.value.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    const shown = entries.filter((entry) => {
        if (!terms.length) return entry.created_at.startsWith(selectedDate);
        const text = [entry.english, entry.notes.meaning, entry.notes.usage].join("\n").toLowerCase();
        return terms.every((term) => text.includes(term));
    });
    byId("heading").textContent = terms.length ? "搜索结果" : selectedDate ? dateTitle(selectedDate) : "全部表达";
    byId("count").textContent = shown.length + " 条表达";
    list.replaceChildren();
    entryDetail.replaceChildren();
    entryDetail.hidden = !splitLibrary.matches || !shown.length;

    if (!shown.length) {
        const empty = element("div", "", "empty");
        empty.append(
            element("span", "", "empty-mark"),
            element("h2", terms.length ? "没有匹配的表达" : "还没有收藏"),
            element("p", terms.length ? "试试更短的关键词，或清空搜索。" : "点击「新增表达」，收藏一句想留下的英文。"),
        );
        addIcon(empty.firstElementChild, terms.length ? "search" : "book");
        list.append(empty);
        return;
    }

    let group;
    let previousDay;
    for (const entry of shown) {
        const day = entry.created_at.slice(0, 10);
        if (day !== previousDay) {
            const section = element("section", "", "day-group");
            const heading = element("h2", "", "day-title");
            const toggle = element("button", "", "day-toggle");
            const collapse = element("div", "", "day-collapse");
            const bodyNode = element("div", "", "day-body");
            const bodyId = "day-" + day;
            const collapsed = collapsedDays.has(day);
            toggle.type = "button";
            toggle.setAttribute("aria-expanded", String(!collapsed));
            toggle.setAttribute("aria-controls", bodyId);
            addIcon(toggle, "down");
            toggle.append(element("span", dateTitle(day)));
            toggle.addEventListener("click", () => {
                const isCollapsed = section.classList.toggle("collapsed");
                toggle.setAttribute("aria-expanded", String(!isCollapsed));
                collapse.inert = isCollapsed;
                if (isCollapsed) collapsedDays.add(day);
                else collapsedDays.delete(day);
            });
            heading.append(toggle);
            collapse.id = bodyId;
            collapse.append(bodyNode);
            section.append(heading, collapse);
            if (collapsed) {
                section.classList.add("collapsed");
                collapse.inert = true;
            }
            list.append(section);
            group = bodyNode;
            previousDay = day;
        }
        if (splitLibrary.matches) {
            const row = element("button", "", "entry-row");
            row.type = "button";
            row.dataset.entry = entry.id;
            row.append(element("strong", entry.english));
            if (entry.notes.meaning) row.append(element("span", entry.notes.meaning));
            row.onclick = () => showEntry(entry);
            group.append(row);
        } else {
            group.append(entryCard(entry));
        }
    }
    if (splitLibrary.matches) showEntry(shown.find(entry => entry.id === selectedEntry) || shown[0]);
}

function entryCard(entry) {
    const card = element("article", "", "entry");
    card.dataset.entry = entry.id;
    const actions = element("div", "", "entry-actions");
    for (const [title, action] of [
        ["复制", async () => {
            try {
                await navigator.clipboard.writeText(entry.english);
                notify("英文已复制");
            } catch {
                notify("复制失败，可以选中英文后手动复制。");
            }
        }],
        ["编辑", () => openEditor(entry)],
        ["删除", async () => {
            if (!window.confirm("确定删除这条收藏吗？")) return;
            try {
                await request("/api/delete", JSON.stringify({ id: entry.id }));
                await reload();
                notify("已删除");
            } catch (error) {
                notify(error.message);
            }
        }],
    ]) {
        const button = element("button", "", "icon-only");
        button.title = title;
        button.setAttribute("aria-label", title);
        addIcon(button, { "复制": "copy", "编辑": "pen", "删除": "trash" }[title]);
        button.type = "button";
        button.addEventListener("click", action);
        actions.append(button);
    }
    card.append(element("h3", entry.english, "english"), actions);
    if (entry.notes.meaning) card.append(element("p", entry.notes.meaning, "meaning"));
    if (entry.notes.usage) card.append(element("p", entry.notes.usage, "usage"));
    if (entry.notes.source) {
        const source = entry.notes.source;
        const details = element("details", "", "source");
        details.append(element("summary", "对话来源 · " + source.conversation_id + " / " + source.message_id));
        details.addEventListener("toggle", () => {
            if (!details.open || details.querySelector(".markdown")) return;
            const body = element("div", "", "markdown");
            // 批量收藏的来源是截取的片段，末行可能只保留了加粗的起始标记。
            let text = source.context;
            const lastLine = text.slice(text.lastIndexOf("\n") + 1);
            if ((lastLine.match(/\*\*/g) || []).length % 2) {
                text = text.endsWith("**") ? text.slice(0, -2) : text + "**";
            }
            body.innerHTML = renderMarkdown(text);
            details.append(body);
        });
        card.append(details);
    }
    return card;
}

async function reload() {
    entries = await request("/api/entries");
    renderDates();
    renderEntries();
    document.dispatchEvent(new Event("library-updated"));
}

// 供 ai.js 引用来源跳转：切到收藏视图、定位到某条表达并高亮。
function jumpToEntry(id) {
    // 切到收藏视图：优先调用 ai.js 暴露的 showView，退回直接点击切换按钮。
    if (window.Lumora && typeof window.Lumora.showView === "function") {
        window.Lumora.showView("collection");
    } else {
        byId("view-collection").click();
    }
    search.value = "";
    selectedDate = "";
    selectedEntry = String(id);
    renderEntries();
    const card = Array.from(list.querySelectorAll("[data-entry]")).find(row => row.dataset.entry === String(id));
    if (!card) { notify("这条收藏已不存在，可能已被删除。"); return; }
    card.scrollIntoView({block: "center"});
    card.classList.add("flash");
    setTimeout(() => card.classList.remove("flash"), 1600);
}

window.Lumora = { byId, element, notify, request, addIcon, renderMarkdown, jumpToEntry, expressionEntries: () => entries };

let editorSource = null;
function openEditor(entry, source = null) {
    editorSource = source;
    byId("assist-status").textContent = "";
    editingId = entry?.id ?? null;
    form.reset();
    byId("editor-title").textContent = entry ? "编辑表达" : "新增表达";
    byId("form-error").textContent = "";
    byId("timestamps").replaceChildren();
    if (entry) {
        form.elements.english.value = entry.english;
        form.elements.meaning.value = entry.notes.meaning;
        form.elements.usage.value = entry.notes.usage;
        const format = (stamp) => stamp.slice(0, 19).replace("T", " ");
        byId("timestamps").append(
            element("span", "收藏于 " + format(entry.created_at)),
            element("span", "最后修改于 " + format(entry.updated_at)),
        );
    }
    if (source) {
        byId("editor-title").textContent = "收藏表达";
        form.elements.english.value = source.original;
    }
    overlayMotion.openDialog(editor);
}

search.addEventListener("input", () => {
    renderEntries();
    window.scrollTo(0, 0);
});
byId("all").addEventListener("click", () => browse(""));
byId("add").addEventListener("click", () => openEditor());
byId("cancel").addEventListener("click", () => overlayMotion.closeDialog(editor));

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    if (!fields.english.trim()) {
        byId("form-error").textContent = "请输入英文表达。";
        form.elements.english.focus();
        return;
    }
    const adding = editingId === null;
    byId("save").disabled = true;
    try {
        await request(adding ? "/api/add" : "/api/edit", JSON.stringify({ ...fields, id: editingId, source: editorSource }));
        overlayMotion.closeDialog(editor);
        if (adding && !editorSource) browse("");
        await reload();
        notify(adding ? "已收藏" : "已保存", adding);
    } catch (error) {
        if (editor.open) byId("form-error").textContent = error.message;
        else notify(error.message);
    } finally {
        byId("save").disabled = false;
    }
});

byId("restore").addEventListener("click", () => backupFile.click());
backupFile.addEventListener("change", async () => {
    const [file] = backupFile.files;
    backupFile.value = "";
    if (!file) return;
    try {
        const content = await file.text();
        const snapshot = JSON.parse(content);
        const full = snapshot?.format === "Lumora" && snapshot?.version === 2
            && ["expressions", "practice", "conversations", "messages"].every(key => Array.isArray(snapshot[key]));
        const legacy = ["Lumora", "PhraseVault"].includes(snapshot?.format)
            && snapshot?.version === 1 && Array.isArray(snapshot?.expressions);
        if (!full && !legacy) {
            throw new Error("请选择 Lumora 导出的 JSON 备份。");
        }
        const summary = full
            ? `完整备份包含：${snapshot.expressions.length} 条收藏、${snapshot.practice.length} 条训练记录、`
              + `${snapshot.conversations.length} 个对话、${snapshot.messages.length} 条消息。\n`
              + "恢复将替换当前全部收藏、训练记录与对话，确定继续吗？"
            : `收藏备份包含：${snapshot.expressions.length} 条收藏、0 条训练记录、0 个对话。\n`
              + "此备份不含训练与聊天，恢复只替换收藏，确定继续吗？";
        if (!window.confirm(summary)) return;
        await request("/api/restore", content);
        browse("");
        await reload();
        notify(full ? "完整备份已恢复" : "收藏备份已恢复");
    } catch (error) {
        notify(error instanceof SyntaxError ? "备份文件不是有效的 JSON。" : error.message);
    }
});

reload().catch((error) => notify("无法读取收藏。 " + error.message));

document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")) {
        event.preventDefault();
        window.Lumora.showView("collection");
        search.focus();
        search.select();
    }
    const row = event.target.closest?.(".entry-row");
    if (!row || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const rows = [...list.querySelectorAll(".entry-row")];
    const neighbor = rows[rows.indexOf(row) + (event.key === "ArrowDown" ? 1 : -1)];
    if (neighbor) {
        event.preventDefault();
        neighbor.focus();
        neighbor.click();
    }
});

document.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse") return;
    const control = event.target.closest?.("button, .chat-form");
    if (!control) return;
    const bounds = control.getBoundingClientRect();
    control.style.setProperty("--lens-x", (event.clientX - bounds.left) + "px");
    control.style.setProperty("--lens-y", (event.clientY - bounds.top) + "px");
});
