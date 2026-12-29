"use strict";
(() => {
    const desktop = matchMedia("(min-width: 761px)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    if (!HTMLElement.prototype.showPopover) return;

    const { element, addIcon } = window.Lumora;
    let activeMenu;

    for (const select of document.querySelectorAll("#studio-view select, #family")) {
        const label = select.closest("label");
        const caption = label.firstChild.textContent.trim();
        const trigger = element("button", "", "glass-select");
        const value = element("span");
        const arrow = element("span", "", "glass-arrow");
        trigger.type = "button";
        addIcon(arrow, "down");
        trigger.append(value, arrow);
        const menu = element("div", "", "glass-menu");
        menu.id = select.id + "-choices";
        menu.popover = "manual";
        menu.tabIndex = -1;
        menu.setAttribute("role", "listbox");
        menu.setAttribute("aria-label", caption);
        trigger.setAttribute("aria-haspopup", "listbox");
        trigger.setAttribute("aria-controls", menu.id);
        trigger.setAttribute("aria-expanded", "false");

        let index = 0;
        const choices = Array.from(select.options, (option, i) => {
            const choice = element("div", option.textContent.trim(), "glass-choice");
            choice.id = menu.id + "-" + i;
            choice.setAttribute("role", "option");
            choice.append(element("span", "✓", "glass-check"));
            choice.lastChild.setAttribute("aria-hidden", "true");
            choice.onpointermove = () => highlight(i);
            choice.onclick = () => commit(i);
            menu.append(choice);
            return choice;
        });

        function sync() {
            value.textContent = select.selectedOptions[0]?.textContent.trim() || "";
            trigger.setAttribute("aria-label", caption + "，" + value.textContent);
            choices.forEach((choice, i) => choice.setAttribute("aria-selected", String(i === select.selectedIndex)));
        }

        function highlight(next, scroll = false) {
            index = Math.max(0, Math.min(choices.length - 1, next));
            choices.forEach((choice, i) => choice.classList.toggle("highlight", i === index));
            menu.setAttribute("aria-activedescendant", choices[index].id);
            if (scroll) choices[index].scrollIntoView({block: "nearest"});
        }

        function position() {
            const rect = trigger.getBoundingClientRect();
            const bottomInset = desktop.matches ? 14 : 86;
            const below = innerHeight - rect.bottom - bottomInset;
            const above = rect.top - 14;
            const flip = below < 252 && above > below;
            const width = Math.min(innerWidth - 24, Math.max(rect.width, desktop.matches ? 0 : 208));
            menu.style.width = width + "px";
            menu.style.maxHeight = Math.max(60, flip ? above : below) + "px";
            menu.style.left = Math.max(12, Math.min(rect.left, innerWidth - width - 12)) + "px";
            menu.style.top = (flip ? rect.top - menu.offsetHeight - 7 : rect.bottom + 7) + "px";
            menu.style.transformOrigin = flip ? "bottom center" : "top center";
        }

        function close(focus = false, immediate = false) {
            if (!menu.matches(":popover-open")) return;
            activeMenu = null;
            trigger.setAttribute("aria-expanded", "false");
            overlayMotion.leave(menu, () => menu.hidePopover(), immediate);
            if (focus) trigger.focus({preventScroll: true});
        }

        function open() {
            activeMenu?.close(false, true);
            sync();
            if (!menu.matches(":popover-open")) menu.showPopover();
            trigger.setAttribute("aria-expanded", "true");
            activeMenu = {trigger, menu, close, position};
            position();
            overlayMotion.enter(menu, trigger);
            highlight(select.selectedIndex, true);
            menu.focus({preventScroll: true});
        }

        function commit(next) {
            const changed = select.selectedIndex !== next;
            select.selectedIndex = next;
            close(true);
            sync();
            if (changed) {
                select.dispatchEvent(new Event("input", {bubbles: true}));
                select.dispatchEvent(new Event("change", {bubbles: true}));
            }
        }

        trigger.onclick = () => menu.matches(":popover-open") ? close(true) : open();
        trigger.onkeydown = event => {
            if (["ArrowDown", "ArrowUp"].includes(event.key)) {
                event.preventDefault();
                open();
            }
        };
        menu.onkeydown = event => {
            const key = event.key;
            if (key === "Tab") {
                close(true);
                return;
            }
            if (key === "Escape") close(true);
            else if (key === "Enter" || key === " ") commit(index);
            else if (key === "ArrowDown") highlight(index + 1, true);
            else if (key === "ArrowUp") highlight(index - 1, true);
            else if (key === "Home") highlight(0, true);
            else if (key === "End") highlight(choices.length - 1, true);
            else if (key.length === 1 && !event.ctrlKey && !event.metaKey) {
                const next = choices.findIndex(choice => choice.textContent.toLowerCase().startsWith(key.toLowerCase()));
                if (next >= 0) highlight(next, true);
            } else return;
            event.preventDefault();
            event.stopPropagation();
        };
        select.addEventListener("change", sync);
        select.addEventListener("input", sync);
        window.Lumora.syncGlassSelects ??= [];
        window.Lumora.syncGlassSelects.push(sync);

        select.classList.add("glass-native");
        select.after(trigger, menu);
        sync();
    }

    document.addEventListener("pointerdown", event => {
        if (activeMenu && !activeMenu.menu.contains(event.target) && !activeMenu.trigger.contains(event.target)) {
            activeMenu.close();
        }
    });
    window.addEventListener("scroll", () => activeMenu?.position(), {passive: true});
    window.addEventListener("resize", () => activeMenu?.close(false, true));
    desktop.addEventListener("change", () => activeMenu?.close(false, true));
    document.addEventListener("lumora:view-leave", () => activeMenu?.close(false, true));

    const group = document.getElementById("modes");
    const lens = element("span", "", "mode-lens");
    lens.setAttribute("aria-hidden", "true");
    group.append(lens);

    function moveLens(card) {
        if (!desktop.matches || reduced.matches) return;
        lens.style.width = card.offsetWidth + "px";
        lens.style.height = card.offsetHeight + "px";
        lens.style.transform = "translate(" + card.offsetLeft + "px, " + card.offsetTop + "px)";
        if (lens.dataset.visible !== "true") {
            lens.classList.add("initial");
            lens.getBoundingClientRect();
            lens.classList.remove("initial");
            lens.dataset.visible = "true";
        }
    }

    group.addEventListener("pointerover", event => {
        if (event.pointerType !== "mouse") return;
        const card = event.target.closest(".practice-mode");
        if (card) moveLens(card);
    });
    group.addEventListener("focusin", event => {
        if (event.target.matches(":focus-visible") && event.target.matches(".practice-mode")) moveLens(event.target);
    });
    const hideLens = () => { lens.dataset.visible = "false"; };
    group.addEventListener("pointerleave", hideLens);
    group.addEventListener("focusout", event => {
        if (!group.contains(event.relatedTarget)) hideLens();
    });
    window.addEventListener("resize", hideLens);
})();
