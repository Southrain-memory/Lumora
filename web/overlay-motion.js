"use strict";
(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const phone = matchMedia("(max-width: 760px)");
    const origins = new WeakMap();
    const animations = new WeakMap();
    let triggerRect = null;

    document.addEventListener("click", event => {
        const trigger = event.target.closest?.("button, [role=option]");
        const rect = trigger?.getBoundingClientRect();
        triggerRect = rect?.width ? rect : null;
        setTimeout(() => { if (triggerRect === rect) triggerRect = null; }, 0);
    }, true);

    function frames(surface, origin) {
        const box = surface.getBoundingClientRect();
        if (!box.width || !box.height) return null;
        const modal = surface instanceof HTMLDialogElement;
        const distance = modal && phone.matches ? .38 : 1;
        const dx = origin ? (origin.left + origin.width / 2 - box.left - box.width / 2) * distance : 0;
        const dy = origin ? (origin.top + origin.height / 2 - box.top - box.height / 2) * distance : 14;
        const scale = modal ? (phone.matches ? .88 : .27) : .86;
        return [
            {transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0},
            {transform: "none", opacity: 1},
        ];
    }

    function enter(surface, trigger = null) {
        animations.get(surface)?.cancel();
        animations.delete(surface);
        delete surface.dataset.overlayClosing;
        origins.set(surface, trigger?.getBoundingClientRect() || triggerRect);
        if (reduced.matches || !surface.animate) return;
        const keyframes = frames(surface, origins.get(surface));
        if (!keyframes) return;
        const animation = surface.animate(keyframes, {
            duration: surface instanceof HTMLDialogElement ? 300 : 210,
            easing: "cubic-bezier(.2,.75,.25,1)",
        });
        animations.set(surface, animation);
    }

    function leave(surface, hide, immediate = false) {
        if (surface.dataset.overlayClosing && !immediate) return;
        const rendered = getComputedStyle(surface);
        const current = {transform: rendered.transform, opacity: rendered.opacity};
        animations.get(surface)?.cancel();
        animations.delete(surface);
        const keyframes = frames(surface, origins.get(surface));
        if (immediate || reduced.matches || !keyframes || !surface.animate) {
            delete surface.dataset.overlayClosing;
            hide();
            return;
        }
        surface.dataset.overlayClosing = "true";
        const animation = surface.animate([current, keyframes[0]], {
            duration: surface instanceof HTMLDialogElement ? 205 : 145,
            easing: "cubic-bezier(.4,0,.75,.2)",
            fill: "forwards",
        });
        animations.set(surface, animation);
        animation.onfinish = () => {
            if (animations.get(surface) !== animation) return;
            hide();
            delete surface.dataset.overlayClosing;
            animations.delete(surface);
            animation.cancel();
        };
    }

    function openDialog(dialog) {
        if (dialog.open) return;
        dialog.showModal();
        enter(dialog);
    }

    function closeDialog(dialog, immediate = false) {
        if (dialog.open) leave(dialog, () => dialog.close(), immediate);
    }

    for (const dialog of document.querySelectorAll("dialog")) {
        dialog.addEventListener("submit", event => {
            if (!dialog.dataset.overlayClosing) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
        dialog.addEventListener("cancel", event => {
            event.preventDefault();
            closeDialog(dialog);
        });
    }
    window.overlayMotion = {enter, leave, openDialog, closeDialog};
})();
