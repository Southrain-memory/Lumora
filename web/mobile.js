"use strict";
(() => {
    const { byId, showView } = window.Lumora;
    const nav = byId("mobile-nav");
    const buttons = [...nav.querySelectorAll("[data-mobile-view]")];
    const autoHide = byId("auto-hide-tabs");
    const composer = byId("chat-form");
    const toolsButton = byId("phone-chat-tools");
    const input = byId("chat-input");
    const desktopPlaceholder = input.placeholder;
    function setTools(open, immediate = false) {
        const panel = byId("chat-tools");
        const wasOpen = composer.classList.contains("phone-tools-open");
        if (open === wasOpen) return;
        toolsButton.setAttribute("aria-expanded", String(open));
        if (open) {
            composer.classList.add("phone-tools-open");
            overlayMotion.enter(panel, toolsButton);
        } else {
            byId("ref-menu").hidden = true;
            byId("model-menu").hidden = true;
            overlayMotion.leave(panel, () => composer.classList.remove("phone-tools-open"), immediate);
        }
    }
    toolsButton.onclick = () => setTools(!composer.classList.contains("phone-tools-open"));
    byId("phone-reply").onclick = () => {
        composer.classList.remove("phone-reading", "phone-manual-collapse");
        input.focus({preventScroll: true});
    };
    byId("phone-collapse").onclick = () => {
        setTools(false, true);
        if (composer.contains(document.activeElement)) document.activeElement.blur();
        composer.classList.add("phone-reading", "phone-manual-collapse");
    };
    document.addEventListener("pointerdown", event => {
        if (narrow.matches && !composer.contains(event.target)) setTools(false);
    });
    composer.addEventListener("submit", () => {
        if (narrow.matches && !input.value.trim()) setTools(false);
    });
    function syncComposerWidth() {
        input.placeholder = narrow.matches ? "继续提问…" : desktopPlaceholder;
        input.rows = narrow.matches ? 1 : 2;
        input.style.height = "";
        composer.classList.remove("phone-reading", "phone-manual-collapse");
        setTools(false, true);
    }
    narrow.addEventListener("change", syncComposerWidth);
    syncComposerWidth();
    const positions = new Map();
    let current = "collection";
    let lastScroll = 0;
    let travel = 0;
    let lastScrollGesture = -Infinity;
    autoHide.checked = localStorage.getItem("phrasevault.auto-hide-tabs") !== "off";

    function hideTabs(hidden) {
        document.body.classList.toggle("mobile-tabs-hidden", hidden);
        nav.inert = hidden;
    }

    autoHide.addEventListener("change", () => {
        localStorage.setItem("phrasevault.auto-hide-tabs", autoHide.checked ? "on" : "off");
        hideTabs(false);
        travel = 0;
    });

    function recordGesture() {
        lastScrollGesture = performance.now();
    }
    window.addEventListener("touchmove", recordGesture, {passive: true});
    window.addEventListener("wheel", recordGesture, {passive: true});
    window.addEventListener("keydown", event => {
        if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)) recordGesture();
    });
    window.addEventListener("scroll", () => {
        const top = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - innerHeight));
        const delta = top - lastScroll;
        lastScroll = top;
        if (!narrow.matches || document.body.classList.contains("phone-keyboard")) return;
        if (current === "ai" && byId("chat-empty").hidden &&
            !composer.matches(":focus-within") && !composer.classList.contains("phone-tools-open") &&
            !composer.classList.contains("phone-manual-collapse")) {
            if (document.documentElement.scrollHeight - innerHeight - top < 36) composer.classList.remove("phone-reading");
            else if (delta && performance.now() - lastScrollGesture < 1400) composer.classList.add("phone-reading");
        }
        if (!autoHide.checked) return;
        if (top < 12) {
            hideTabs(false);
            travel = 0;
        } else if (delta && performance.now() - lastScrollGesture < 1400) {
            travel = Math.sign(delta) === Math.sign(travel) ? travel + delta : delta;
            if (travel > 28 || travel < -18) {
                hideTabs(travel > 0);
                travel = 0;
            }
        }
    }, {passive: true});

    function paint() {
        const selected = current;
        const index = ["collection", "ai", "studio", "settings"].indexOf(selected);
        nav.style.setProperty("--tab-position", index);
        for (const button of buttons) {
            if (button.dataset.mobileView === current) button.setAttribute("aria-current", "page");
            else button.removeAttribute("aria-current");
        }
        if (current === "settings") byId("mobile-settings").setAttribute("aria-current", "page");
        else byId("mobile-settings").removeAttribute("aria-current");
        byId("sidebar-toggle").setAttribute("aria-label", !narrow.matches ? "切换侧栏" : ({
            collection: "按日期浏览", ai: "对话历史", studio: "打开菜单", settings: "设置",
        })[current]);
    }

    for (const button of buttons) {
        button.onclick = () => {
            setSidebar(false);
            if (button.dataset.mobileView !== current) showView(button.dataset.mobileView);
        };
    }
    byId("mobile-settings").onclick = () => {
        setSidebar(false);
        if (current !== "settings") byId("preferences").click();
    };
    document.addEventListener("lumora:view-leave", event => {
        if (narrow.matches) positions.set(event.detail, window.scrollY);
    });
    document.addEventListener("lumora:view-enter", event => {
        current = event.detail;
        setTools(false, true);
        hideTabs(false);
        travel = 0;
        lastScrollGesture = -Infinity;
        paint();
        if (!narrow.matches) return;
        window.scrollTo(0, positions.get(current) || 0);
        const view = byId(current + "-view");
        view.getAnimations().forEach(animation => animation.cancel());
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
            view.animate([{opacity: .65, translate: "0 5px"}, {opacity: 1, translate: "none"}],
                {duration: 230, easing: "cubic-bezier(.2,.75,.25,1)"});
        }
    });
    narrow.addEventListener("change", () => { hideTabs(false); paint(); });

    const viewport = window.visualViewport;
    function resizeForKeyboard() {
        const active = document.activeElement;
        const typing = active.matches("textarea, input:not([type=button]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=date]):not([type=file])");
        const inset = viewport ? Math.max(0, innerHeight - viewport.height - viewport.offsetTop) : 0;
        const open = narrow.matches && typing && inset > 100 && viewport.scale < 1.1;
        document.body.classList.toggle("phone-keyboard", open);
        document.body.style.setProperty("--keyboard-offset", (open ? inset : 0) + "px");
    }
    viewport?.addEventListener("resize", resizeForKeyboard);
    viewport?.addEventListener("scroll", resizeForKeyboard);
    narrow.addEventListener("change", resizeForKeyboard);
    document.addEventListener("focusin", resizeForKeyboard);
    document.addEventListener("focusout", () => requestAnimationFrame(resizeForKeyboard));
    paint();
})();
