"use strict";
(() => {
    const canvas = document.querySelector(".library-embers");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = 640;
    const height = 480;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const { byId } = window.Lumora;
    const watched = ["collection-view", "ai-view", "chat-empty", "studio-view", "exercise"].map(byId);
    const cycle = 9;
    let animation = 0;
    let previousTime = 0;
    let elapsed = 1.9;
    let needsResize = true;

    // 固定种子只用来分布余烬，让预览在刷新后仍可对照。
    let seed = 47;
    const next = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    const motes = Array.from({length: 35}, () => ({
        offset: next() * 10,
        lane: (next() - .5) * 1.5,
        spread: next() * 65,
        scale: 1.5 + next() * 3.2,
        cool: next() > .79,
    }));

    function glow(colors) {
        const sprite = document.createElement("canvas");
        sprite.width = sprite.height = 48;
        const surface = sprite.getContext("2d");
        const gradient = surface.createRadialGradient(24, 24, 0, 24, 24, 24);
        for (const [offset, color] of colors) gradient.addColorStop(offset, color);
        surface.fillStyle = gradient;
        surface.fillRect(0, 0, 48, 48);
        return sprite;
    }
    const gold = glow([[0, "#fff9e2"], [.17, "#ffe7ac"], [.45, "#eaa64c51"], [1, "#d58a3400"]]);
    const silver = glow([[0, "#f7fff9"], [.18, "#d9fbf3"], [.45, "#659eac5b"], [1, "#5b94a700"]]);
    const warmHaze = glow([[0, "#fff2c38f"], [.4, "#efb45845"], [1, "#ce8b2600"]]);

    // 按曲线长度预采样，经过弯道时也能走过近似相同的距离。
    const curve = document.createElementNS("http://www.w3.org/2000/svg", "path");
    curve.setAttribute("d", "M663 445C569 459 374 410 368 329C362 248 484 184 155 195");
    const length = curve.getTotalLength();
    const samples = Array.from({length: 257}, (_, i) => curve.getPointAtLength(i * length / 256));
    function pathPoint(t, time, lane) {
        const sample = t * 256;
        const left = Math.min(255, Math.floor(sample));
        const weight = sample - left;
        const a = samples[left], b = samples[left + 1];
        const drift = Math.sin(t * 16.5 - time * .74 + lane) * 9 * Math.sin(Math.PI * t);
        const spread = lane * (9 + 25 * t);
        return [a.x + (b.x - a.x) * weight + spread, a.y + (b.y - a.y) * weight + drift + spread * t];
    }

    function ribbon(time, offset, lane, cool) {
        const progress = ((time + offset) % cycle) / cycle;
        const head = progress;
        const tail = Math.max(0, head - .27);
        const fade = Math.sin(head * Math.PI) ** 1.4;
        if (fade < .01) return;
        const [x, y] = pathPoint(head, time, lane);
        const [startX, startY] = pathPoint(tail, time, lane);
        const edge = cool ? "83,131,144" : "132,74,25";
        const tip = cool ? "228,255,248" : "255,240,193";
        const gradient = ctx.createLinearGradient(startX, startY, x, y);
        gradient.addColorStop(0, `rgba(${edge},0)`);
        gradient.addColorStop(.46, `rgba(${edge},.56)`);
        gradient.addColorStop(1, `rgb(${tip})`);
        ctx.strokeStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        for (let step = 1; step <= 20; step++) {
            const [px, py] = pathPoint(tail + (head - tail) * step / 20, time, lane);
            ctx.lineTo(px, py);
        }
        ctx.globalAlpha = fade * .24;
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.globalAlpha = fade * .86;
        ctx.lineWidth = 1.65;
        ctx.stroke();
        ctx.globalAlpha = fade;
        ctx.drawImage(cool ? silver : gold, x - 19, y - 19, 38, 38);
        ctx.globalAlpha = 1;
    }

    // 小纸页有折角和淡墨线，翻面时收窄，轮流出现。
    const paper = new Path2D("M-18-11Q-3-16 14-9L19 12Q6 7-18 14L-15 7Z");
    const fold = new Path2D("M14-9L19 12L11 8ZM-15 7L-18 14L-9 10Z");
    const ink = new Path2D("M-9-4Q0-6 8-3M-8 0Q1-2 11 1M-8 4Q-1 2 5 4");
    function page(time, offset, lane, size) {
        const age = ((time + offset) % 13) / 13;
        const [x, y] = pathPoint(.24 + age * .62, time, lane);
        const flutter = Math.sin(time * 2.2 + offset);
        ctx.save();
        ctx.translate(x + Math.sin(age * Math.PI * 2) * 23, y - 24 - age * 38);
        ctx.rotate(-.53 + flutter * .34 + age * .6);
        ctx.scale(size * (.42 + .58 * Math.abs(Math.cos(time * .9 + offset))), size);
        ctx.globalAlpha = Math.sin(age * Math.PI) ** 2 * .71;
        ctx.fillStyle = "#f5dfac";
        ctx.strokeStyle = "#aa763f";
        ctx.lineWidth = .85;
        ctx.fill(paper);
        ctx.stroke(paper);
        ctx.fillStyle = "#d9ad71";
        ctx.fill(fold);
        ctx.strokeStyle = "#896439";
        ctx.stroke(ink);
        ctx.restore();
    }

    function paint(time) {
        ctx.clearRect(0, 0, width, height);
        ctx.lineCap = "round";
        ctx.globalAlpha = .38 + .12 * Math.sin(time * .72);
        ctx.drawImage(warmHaze, 250 + Math.sin(time * .36) * 24, 205, 390, 285);
        ctx.globalAlpha = 1;
        page(time, 2, -.85, .74);
        ribbon(time, 3.3, -.9, true);
        ribbon(time, 0, 0, false);
        ribbon(time, 6.5, .58, false);
        page(time, 8, .9, .93);
        for (const mote of motes) {
            const age = ((time + mote.offset) % 10) / 10;
            const [x, y] = pathPoint(age * .88, time, mote.lane);
            const fade = Math.sin(age * Math.PI) * (.64 + .36 * Math.sin(time * 3 + mote.offset));
            const px = x + Math.sin(age * 7 + mote.offset) * mote.spread * age;
            const py = y - mote.spread * age;
            const size = mote.scale * (1.25 - age * .55);
            ctx.globalAlpha = fade * .7;
            ctx.fillStyle = mote.cool ? "#34776d" : "#9a581f";
            ctx.fillRect(px - .5, py - .5, 1, 1);
            ctx.globalAlpha = fade;
            ctx.drawImage(mote.cool ? silver : gold, px - size, py - size, size * 2, size * 2);
        }
        ctx.globalAlpha = 1;
    }

    function frame(now) {
        if (needsResize) {
            const pixels = Math.min(900, Math.min(window.devicePixelRatio || 1, 1.5) * canvas.getBoundingClientRect().width);
            const scale = pixels / width;
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
            needsResize = false;
        }
        elapsed += previousTime ? (now - previousTime) / 1000 : 0;
        previousTime = now;
        paint(elapsed);
        animation = requestAnimationFrame(frame);
    }

    function sync() {
        const [collection, ai, empty, studio, exercise] = watched;
        const visibleView = !collection.hidden || (!ai.hidden && !empty.hidden) || (!studio.hidden && exercise.hidden);
        const blocked = document.hidden || reduced.matches || document.body.classList.contains("ambient-disabled")
            || document.body.classList.contains("phone-keyboard") || document.querySelector("dialog[open]");
        if (visibleView && !blocked && !animation) animation = requestAnimationFrame(frame);
        if ((!visibleView || blocked) && animation) {
            cancelAnimationFrame(animation);
            animation = 0;
            previousTime = 0;
        }
    }
    const observer = new MutationObserver(sync);
    for (const element of watched) observer.observe(element, {attributeFilter: ["hidden"]});
    for (const dialog of document.querySelectorAll("dialog")) observer.observe(dialog, {attributeFilter: ["open"]});
    observer.observe(document.body, {attributeFilter: ["class"]});
    new ResizeObserver(() => { needsResize = true; }).observe(canvas);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    sync();
})();
