"use strict";
(() => {
    const canvas = document.getElementById("wand-sparks");
    const toggle = document.getElementById("wand-cursor-enabled");
    const ctx = canvas.getContext("2d");
    const pointer = matchMedia("(any-hover: hover) and (any-pointer: fine)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const forcedColors = matchMedia("(forced-colors: active)");
    const nativeCursor = "input, textarea, select, [contenteditable], #sidebar-resizer, :disabled, [aria-disabled=true]";
    const preference = "lumora.wand-cursor";
    const tailLife = 460;
    const flashLife = 390;
    const supportsPopover = typeof canvas.showPopover === "function";
    let points = [];
    let flashes = [];
    let frame = 0;
    let surface = null;
    let enabled = false;
    let glints = false;
    let dustDistance = 0;
    let dustIndex = 0;

    // 与背景流光使用相同的暖白核心和琥珀色光晕，预绘一次供每帧使用。
    const aura = document.createElement("canvas");
    aura.width = aura.height = 48;
    const glow = aura.getContext("2d");
    if (glow) {
        const gradient = glow.createRadialGradient(24, 24, 0, 24, 24, 24);
        gradient.addColorStop(0, "#fff9e2");
        gradient.addColorStop(.17, "#ffe7ac");
        gradient.addColorStop(.45, "#eaa64c51");
        gradient.addColorStop(1, "#d58a3400");
        glow.fillStyle = gradient;
        glow.fillRect(0, 0, 48, 48);
    }

    function clear() {
        cancelAnimationFrame(frame);
        frame = 0;
        points = [];
        flashes = [];
        dustDistance = 0;
        ctx?.clearRect(0, 0, innerWidth, innerHeight);
        if (supportsPopover && canvas.matches(":popover-open")) canvas.hidePopover();
        surface = null;
    }

    function apply() {
        enabled = toggle.checked && pointer.matches && !forcedColors.matches;
        glints = enabled && !reduced.matches && Boolean(ctx);
        document.documentElement.classList.toggle("wand-cursor-on", enabled);
        if (!glints) clear();
    }

    function resize() {
        if (!ctx) return;
        const scale = Math.min(devicePixelRatio || 1, 1.35);
        canvas.width = Math.round(innerWidth * scale);
        canvas.height = Math.round(innerHeight * scale);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
    }

    function lightLayer(target) {
        if (!supportsPopover) return;
        const next = target.closest("dialog[open], [popover]:popover-open");
        if (surface === next && canvas.matches(":popover-open")) return;
        if (canvas.matches(":popover-open")) canvas.hidePopover();
        canvas.showPopover();
        surface = next;
    }

    function drawTail(now) {
        if (!points.length) return;
        const tail = points[0], tip = points.at(-1);
        const fade = (1 - Math.max(0, now - tip.time) / tailLife) ** 1.75;
        const lead = points.find(point => Math.hypot(tip.x - point.x, tip.y - point.y) >= 6);

        if (lead) {
            const ink = ctx.createLinearGradient(lead.x, lead.y, tip.x, tip.y);
            ink.addColorStop(0, "rgba(180,118,58,0)");
            ink.addColorStop(.46, "rgba(175,117,58,.44)");
            ink.addColorStop(.81, "rgba(220,160,72,.65)");
            ink.addColorStop(1, "rgba(255,231,163,.94)");
            ctx.beginPath();
            ctx.moveTo(tail.x, tail.y);
            for (let i = 1; i < points.length - 1; i++) {
                const point = points[i];
                const next = points[i + 1];
                ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
            }
            ctx.lineTo(tip.x, tip.y);
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = ink;
            ctx.lineWidth = 4;
            ctx.globalAlpha = fade * .13;
            ctx.stroke();
            ctx.lineWidth = 1.05;
            ctx.globalAlpha = fade * .82;
            ctx.stroke();
        }

        ctx.fillStyle = "#b77830";
        for (const point of points) {
            if (!point.dust) continue;
            const age = Math.max(0, (now - point.time) / tailLife);
            const {x, y, size} = point.dust;
            ctx.globalAlpha = fade * Math.sin(Math.PI * age) * .45;
            ctx.beginPath();
            ctx.arc(point.x + x * (1 + age), point.y + y * (1 + age), size, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = fade;
        ctx.drawImage(aura, tip.x - 16, tip.y - 16, 32, 32);
        ctx.globalAlpha = 1;
    }

    function draw(now) {
        frame = 0;
        points = points.filter(point => now - point.time < tailLife);
        flashes = flashes.filter(flash => now - flash.time < flashLife);
        ctx.clearRect(0, 0, innerWidth, innerHeight);
        drawTail(now);

        for (const flash of flashes) {
            const t = Math.max(0, (now - flash.time) / flashLife);
            const fade = (1 - t) ** 2;
            const radius = 8 + 21 * t;
            const halo = ctx.createRadialGradient(flash.x, flash.y, 0, flash.x, flash.y, radius);
            halo.addColorStop(0, `rgba(255,255,225,${fade})`);
            halo.addColorStop(.24, `rgba(255,217,122,${fade * .76})`);
            halo.addColorStop(1, "rgba(240,167,60,0)");
            ctx.fillStyle = halo;
            ctx.fillRect(flash.x - radius, flash.y - radius, radius * 2, radius * 2);
            ctx.strokeStyle = `rgba(181,103,36,${fade * .82})`;
            ctx.lineWidth = .85 + fade;
            ctx.beginPath();
            ctx.arc(flash.x, flash.y, 3 + t * 16, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = `rgba(210,127,38,${fade * .85})`;
            for (let i = 0; i < 6; i++) {
                const angle = flash.spin + i * Math.PI / 3;
                const distance = (5 + t * 20) * (i % 2 ? .65 : 1);
                ctx.beginPath();
                ctx.arc(flash.x + Math.cos(angle) * distance, flash.y + Math.sin(angle) * distance,
                        .65 + fade * 1.05, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        if (points.length || flashes.length) frame = requestAnimationFrame(draw);
    }

    function canDraw(event) {
        return glints && event.pointerType === "mouse" && !event.target.closest(nativeCursor);
    }

    document.addEventListener("pointermove", event => {
        if (!canDraw(event)) {
            points = [];
            return;
        }
        const time = performance.now();
        const point = {x: event.clientX, y: event.clientY, time};
        const last = points.at(-1);
        const distance = last ? Math.hypot(point.x - last.x, point.y - last.y) : 0;
        if (last && distance < 1.5) return;
        if (last && (distance > 135 || time - last.time > 115)) {
            points = [];
            dustDistance = 0;
        } else if (last) {
            dustDistance += distance;
            if (dustDistance >= 34) {
                const offset = (dustIndex % 2 ? 1 : -1) * (4 + dustIndex % 5);
                point.dust = {x: -(point.y - last.y) / distance * offset,
                              y: (point.x - last.x) / distance * offset, size: .55 + dustIndex % 3 * .17};
                dustDistance %= 34;
                dustIndex++;
            }
        }
        if (!frame) {
            if (!canvas.width || canvas.clientWidth !== innerWidth) resize();
            frame = requestAnimationFrame(draw);
        }
        lightLayer(event.target);
        points.push(point);
        if (points.length > 32) points.shift();
    }, {passive: true});

    document.addEventListener("pointerdown", event => {
        if (!canDraw(event) || event.button !== 0) return;
        lightLayer(event.target);
        flashes.push({x: event.clientX, y: event.clientY, time: performance.now(), spin: event.clientX * .035});
        if (flashes.length > 7) flashes.shift();
        if (!frame) {
            resize();
            frame = requestAnimationFrame(draw);
        }
    }, {passive: true, capture: true});

    toggle.checked = localStorage.getItem(preference) !== "off";
    toggle.addEventListener("change", () => {
        localStorage.setItem(preference, toggle.checked ? "on" : "off");
        apply();
    });
    for (const query of [pointer, reduced, forcedColors]) query.addEventListener("change", apply);
    window.addEventListener("resize", resize, {passive: true});
    window.addEventListener("blur", clear);
    document.documentElement.addEventListener("pointerleave", () => { points = []; });
    document.addEventListener("visibilitychange", () => { if (document.hidden) clear(); });
    apply();
})();
