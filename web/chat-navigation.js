"use strict";
(() => {
    const { byId, element } = window.Lumora;
    const view = byId("ai-view");
    const messages = byId("chat-messages");
    const timeline = byId("chat-timeline");
    const marks = byId("timeline-marks");
    const scrollPosition = byId("chat-scroll-position");
    const preview = byId("timeline-preview");
    const scrim = byId("timeline-scrim");
    const latest = byId("chat-latest");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let turns = [];
    let selected = -1;
    let buttons = [];
    let scrollGesture = -Infinity;
    let scrollFrame = 0;
    let previewDismissTimer;
    let restoringFocus = false;

    function restoreFocus(button) {
        restoringFocus = true;
        button?.focus({preventScroll: true});
        restoringFocus = false;
    }

    const navigation = {
        paused: false,
        resume() { this.paused = false; scrollGesture = -Infinity; },
    };
    window.Lumora.chatNavigation = navigation;

    function wave(index) {
        buttons.forEach((button, i) => {
            const energy = index < 0 ? 0 : Math.exp(-((i - index) ** 2) / 5);
            button.style.setProperty("--wave", energy.toFixed(3));
        });
    }

    function dismissPreview(immediate = false) {
        clearTimeout(previewDismissTimer);
        if (!preview.hidden) overlayMotion.leave(preview, () => { preview.hidden = true; }, immediate);
        if (selected >= 0) buttons[selected]?.setAttribute("aria-expanded", "false");
        selected = -1;
        wave(-1);
    }

    function expand(open) {
        timeline.classList.toggle("expanded", open);
        if (!open) dismissPreview(true);
    }

    function jump(index) {
        const target = turns[index];
        if (!target?.isConnected) return;
        navigation.paused = true;
        const button = buttons[index];
        expand(false);
        target.scrollIntoView({block: "start", behavior: reduced.matches ? "instant" : "smooth"});
        target.classList.remove("timeline-target");
        requestAnimationFrame(() => target.classList.add("timeline-target"));
        restoreFocus(button);
    }

    function showPreview(index) {
        clearTimeout(previewDismissTimer);
        if (selected === index) return;
        const opening = preview.hidden || Boolean(preview.dataset.overlayClosing);
        if (selected >= 0) buttons[selected]?.setAttribute("aria-expanded", "false");
        selected = index;
        const turn = turns[index];
        byId("timeline-position").textContent = `第 ${index + 1} 轮 · 共 ${turns.length} 轮`;
        byId("timeline-question").textContent = turn.querySelector(".user-text").textContent.trim().slice(0, 400);
        const answer = turn.nextElementSibling?.querySelector(".markdown")?.textContent.trim();
        byId("timeline-answer").textContent = answer?.slice(0, 600) || "";
        byId("timeline-answer").hidden = !answer;
        preview.hidden = false;
        const row = buttons[index];
        row.setAttribute("aria-expanded", "true");
        const top = row.getBoundingClientRect().top + row.offsetHeight / 2 - preview.offsetHeight / 2;
        const timelineTop = timeline.getBoundingClientRect().top;
        const upper = Math.max(12, view.querySelector(".ai-toolbar").getBoundingClientRect().bottom + 8);
        preview.style.top = (Math.max(upper, Math.min(top, innerHeight - preview.offsetHeight - 16)) - timelineTop) + "px";
        if (opening) overlayMotion.enter(preview, row);
        wave(index);
    }

    function markVisible() {
        scrollFrame = 0;
        if (view.hidden) return;
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
        scrollPosition.hidden = maxScroll < 2 || !messages.firstElementChild;
        // 已经在最底端时不需要「跳到最新」，向上翻看历史才浮出按钮。
        latest.hidden = !messages.firstElementChild || maxScroll - scrollY <= 32;
        const progress = maxScroll ? Math.max(0, Math.min(1, scrollY / maxScroll)) : 0;
        scrollPosition.style.setProperty("--chat-scroll-progress", String(progress));
        if (!turns.length) return;
        const readingTop = view.querySelector(".ai-toolbar").getBoundingClientRect().bottom + 32;
        let active = 0;
        for (let i = 0; i < turns.length; i++) {
            if (turns[i].getBoundingClientRect().top <= readingTop) active = i;
            else break;
        }
        buttons.forEach((button, i) => {
            button.setAttribute("aria-current", String(i === active));
        });
    }

    function refresh() {
        const next = [...messages.querySelectorAll(":scope > .user")];
        marks.style.setProperty("--turn-count", String(Math.max(1,next.length)));
        if (next.length === turns.length && next.every((turn, i) => turn === turns[i])) { markVisible(); return; }
        expand(false);
        turns = next;
        timeline.hidden = !turns.length;
        buttons = turns.map((turn, i) => {
            const button = element("button", "", "timeline-mark");
            button.type = "button";
            button.append(element("span"));
            button.setAttribute("aria-label", `第 ${i + 1} 轮，${turn.querySelector(".user-text").textContent.trim().slice(0, 65)}`);
            button.setAttribute("aria-controls", preview.id);
            button.setAttribute("aria-expanded", "false");
            button.onpointerenter = event => {
                if (!narrow.matches && event.pointerType === "mouse") showPreview(i);
                else wave(i);
            };
            button.onfocus = () => {
                if (!restoringFocus && !narrow.matches && button.matches(":focus-visible")) showPreview(i);
                else wave(i);
            };
            button.onclick = () => {
                if (narrow.matches && !timeline.classList.contains("expanded")) {
                    expand(true);
                    wave(i);
                } else if (!narrow.matches || selected === i) jump(i);
                else showPreview(i);
            };
            return button;
        });
        marks.replaceChildren(...buttons);
        markVisible();
    }

    new MutationObserver(refresh).observe(messages, {childList: true});
    refresh();
    marks.addEventListener("pointermove", event => {
        const target = event.pointerType === "touch"
            ? document.elementFromPoint(event.clientX, event.clientY)
            : event.target;
        const button = target?.closest(".timeline-mark");
        if (button) wave(buttons.indexOf(button));
    });
    marks.addEventListener("touchmove", event => {
        const touch = event.touches[0];
        const button = document.elementFromPoint(touch.clientX, touch.clientY)?.closest(".timeline-mark");
        if (button) wave(buttons.indexOf(button));
    }, {passive: true});
    marks.addEventListener("pointerleave", () => wave(selected));
    marks.addEventListener("scroll", () => { if (selected >= 0) dismissPreview(true); }, {passive: true});
    timeline.addEventListener("pointerleave", () => {
        if (!narrow.matches) previewDismissTimer = setTimeout(() => dismissPreview(), 170);
    });
    timeline.addEventListener("pointerenter", () => clearTimeout(previewDismissTimer));
    timeline.addEventListener("focusout", event => {
        if (!narrow.matches && !timeline.contains(event.relatedTarget) && !timeline.matches(":hover")) dismissPreview();
    });
    scrim.onclick = () => expand(false);
    byId("timeline-jump").onclick = () => { if (selected >= 0) jump(selected); };

    document.addEventListener("pointerdown", event => {
        if (selected >= 0 && !timeline.contains(event.target) && !timeline.classList.contains("expanded")) dismissPreview();
    });
    document.addEventListener("keydown", event => {
        if (view.hidden || event.key !== "Escape") return;
        if (timeline.classList.contains("expanded")) {
            expand(false);
            (buttons.find(button => button.matches("[aria-current=true]")) || buttons[0])?.focus({preventScroll: true});
        } else if (selected >= 0) {
            const previous = buttons[selected];
            dismissPreview();
            restoreFocus(previous);
        }
    });
    document.addEventListener("lumora:view-leave", () => expand(false));
    window.addEventListener("resize", () => { expand(false); markVisible(); });
    document.addEventListener("lumora:view-enter", () => requestAnimationFrame(markVisible));
    new ResizeObserver(() => { if (!scrollFrame) scrollFrame = requestAnimationFrame(markVisible); }).observe(messages);
    const noteGesture = () => { scrollGesture = performance.now(); };
    window.addEventListener("wheel", noteGesture, {passive: true});
    window.addEventListener("touchmove", noteGesture, {passive: true});
    window.addEventListener("scroll", () => {
        if (view.hidden) return;
        if (performance.now() - scrollGesture < 900) {
            navigation.paused = document.documentElement.scrollHeight - innerHeight - scrollY > 72;
        }
        if (!scrollFrame) scrollFrame = requestAnimationFrame(markVisible);
    }, {passive: true});
    latest.onclick = () => {
        navigation.resume();
        const form = byId("chat-form");
        if (!form.classList.contains("phone-manual-collapse")) form.classList.remove("phone-reading");
        window.scrollTo({top: document.documentElement.scrollHeight, behavior: reduced.matches ? "instant" : "smooth"});
    };
})();
