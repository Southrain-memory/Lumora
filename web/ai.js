"use strict";

// Lumora AI 学习模块：多轮对话、流式渲染、停止生成、历史持久化、模型设置。
// 复用 app.js 暴露的 window.Lumora 工具（byId / element / notify / request）。
// 整体包在 IIFE 里：app.js 与 ai.js 共享全局作用域，避免顶层标识符冲突。
(() => {
const { byId, element, notify, request, addIcon, renderMarkdown, jumpToEntry, expressionEntries } = window.Lumora;

const chatMessages = byId("chat-messages");
const chatInput = byId("chat-input");
const aiView = byId("ai-view");
const headerMenu = byId("header-chat-menu");
const chatSend = byId("chat-send");
const chatStop = byId("chat-stop");
const settingsDialog = byId("preferences-panel");
const settingsForm = byId("settings-form");
const settingsLayout = settingsDialog.querySelector(".settings-layout");

let currentConversation = null;
let generating = false;
let generationController = null;
let aiConfigured = false;
let contextBudget = 256000;
let conversationTokens = 0;

// 第三阶段：自动知识关联开关（记忆在 localStorage）与本轮 @ 引用的收藏范围。
let knowledgeOn = localStorage.getItem("phrasevault.knowledge") !== "off";
const activeRefs = [];   // [{kind, days?, start?, end?, ids?, label}]

marked.setOptions({ gfm: true, breaks: false });

function formatTokens(value) {
    if (value >= 1000) return (value / 1000).toFixed(value >= 10000 ? 0 : 1) + "k";
    return String(value);
}

// Qwen 官方标志（通义千问六瓣结，主色 #615CED，viewBox 0 0 46 46）。
// 路径与渐变取自官方 SVG；同一页面可能插入多个实例，渐变 id 统一带 qlogo<序号>_ 前缀去重。
// 非 Qwen 模型退回灰色芯片图标。
const QWEN_LOGO_PATHS = [
    `<path d="M16.7376 1.0957L19.8681 6.57174L16.7376 12.0478H41.7821L38.6515 17.5216H14.2327L10.7871 11.4993L16.7376 1.0957Z" fill="white"/>`,
    `<path d="M4.21582 12.0464H10.4769L22.6842 33.4042L19.2408 39.4287L7.34639 39.4243L10.4769 33.9483L16.7381 33.9505L4.21582 12.0464Z" fill="white"/>`,
    `<path d="M19.8643 39.4242L22.9948 44.9002L35.5171 22.9983L38.6455 28.4744H44.9088L38.9627 18.0708L32.0759 18.073L19.8643 39.4242Z" fill="white"/>`,
    `<path d="M16.7376 1.0957L19.8681 6.57174L16.7376 12.0478H41.7821L38.6515 17.5216H14.2327L10.7871 11.4993L16.7376 1.0957Z" fill="url(#qLOGO_0)"/>`,
    `<path d="M7.34639 39.4263L10.4769 33.9503H16.7381L4.21582 12.0483H10.4748L22.6842 33.404L19.2408 39.4284L7.34639 39.4263Z" fill="url(#qLOGO_1)"/>`,
    `<path d="M44.9117 28.4744H38.6484L35.52 22.9983L22.9978 44.9025L19.8672 39.4286L32.0766 18.073L38.9634 18.0708L44.9117 28.4744Z" fill="url(#qLOGO_2)"/>`,
    `<path d="M45.8484 27.9264L40.5278 18.6198L39.9023 17.5228L42.72 12.5975C42.8179 12.4286 42.8655 12.2399 42.8655 12.049C42.8655 11.8581 42.8179 11.6695 42.72 11.5005L39.5893 6.02449C39.4918 5.85556 39.3546 5.71954 39.1917 5.62302C39.0311 5.52869 38.8421 5.47601 38.6486 5.47601H26.7521L23.9344 0.548482C23.741 0.210617 23.3826 0 22.9959 0H16.7347C16.5414 0 16.3546 0.0526545 16.1938 0.146993C16.0308 0.241332 15.894 0.379549 15.7962 0.548482L10.4736 9.85728L9.84791 10.9499H4.21247C4.01911 10.9499 3.83228 11.0025 3.67152 11.0968C3.50858 11.1912 3.36953 11.3294 3.27394 11.4983L0.145558 16.9744C0.0477954 17.1433 0 17.332 0 17.5228C0 17.7137 0.0477954 17.9024 0.145558 18.0713L6.09384 28.4749L3.27613 33.4023C3.17836 33.5713 3.13057 33.76 3.13057 33.9509C3.13057 34.1418 3.17836 34.3305 3.27613 34.4995L6.40668 39.9753C6.50446 40.1443 6.64132 40.2805 6.80426 40.3768C6.9672 40.4711 7.15403 40.5239 7.34739 40.5239H19.2418L22.0595 45.4514C22.2529 45.7894 22.6113 45.9977 22.998 46H29.2592C29.4525 46 29.6394 45.9472 29.8023 45.8529C29.9631 45.7585 30.1021 45.6204 30.1999 45.4514L36.1483 35.0478H41.7838C41.9769 35.0478 42.1637 34.9953 42.3269 34.901C42.4875 34.8066 42.6266 34.6682 42.7242 34.4995L45.8549 29.0234C45.9527 28.8544 46.0004 28.6657 46.0004 28.4749C46.0004 28.284 45.9527 28.0953 45.8549 27.9264H45.8484ZM16.7369 1.09696L19.8675 6.57297L16.7369 12.0468H41.7815L38.6508 17.5206H14.232L10.7864 11.4983L16.7369 1.09696ZM19.2396 39.4293L7.34521 39.4247L10.4758 33.9486H16.7369L4.21463 12.0468H10.4758L13.6063 17.5228L22.683 33.4045L19.2396 39.4293ZM38.6466 28.4749L35.5182 22.9989L22.9959 44.9009L19.8653 39.4247L22.998 33.9509L32.0769 18.0735H38.9638L44.9099 28.4749H38.6466Z" fill="url(#qLOGO_3)"/>`,
    `<path d="M45.8484 27.9264L40.5278 18.6198L39.9023 17.5228L42.72 12.5975C42.8179 12.4286 42.8655 12.2399 42.8655 12.049C42.8655 11.8581 42.8179 11.6695 42.72 11.5005L39.5893 6.02449C39.4918 5.85556 39.3546 5.71954 39.1917 5.62302C39.0311 5.52869 38.8421 5.47601 38.6486 5.47601H26.7521L23.9344 0.548482C23.741 0.210617 23.3826 0 22.9959 0H16.7347C16.5414 0 16.3546 0.0526545 16.1938 0.146993C16.0308 0.241332 15.894 0.379549 15.7962 0.548482L10.4736 9.85728L9.84791 10.9499H4.21247C4.01911 10.9499 3.83228 11.0025 3.67152 11.0968C3.50858 11.1912 3.36953 11.3294 3.27394 11.4983L0.145558 16.9744C0.0477954 17.1433 0 17.332 0 17.5228C0 17.7137 0.0477954 17.9024 0.145558 18.0713L6.09384 28.4749L3.27613 33.4023C3.17836 33.5713 3.13057 33.76 3.13057 33.9509C3.13057 34.1418 3.17836 34.3305 3.27613 34.4995L6.40668 39.9753C6.50446 40.1443 6.64132 40.2805 6.80426 40.3768C6.9672 40.4711 7.15403 40.5239 7.34739 40.5239H19.2418L22.0595 45.4514C22.2529 45.7894 22.6113 45.9977 22.998 46H29.2592C29.4525 46 29.6394 45.9472 29.8023 45.8529C29.9631 45.7585 30.1021 45.6204 30.1999 45.4514L36.1483 35.0478H41.7838C41.9769 35.0478 42.1637 34.9953 42.3269 34.901C42.4875 34.8066 42.6266 34.6682 42.7242 34.4995L45.8549 29.0234C45.9527 28.8544 46.0004 28.6657 46.0004 28.4749C46.0004 28.284 45.9527 28.0953 45.8549 27.9264H45.8484ZM16.7369 1.09696L19.8675 6.57297L16.7369 12.0468H41.7815L38.6508 17.5206H14.232L10.7864 11.4983L16.7369 1.09696ZM19.2396 39.4293L7.34521 39.4247L10.4758 33.9486H16.7369L4.21463 12.0468H10.4758L13.6063 17.5228L22.683 33.4045L19.2396 39.4293ZM38.6466 28.4749L35.5182 22.9989L22.9959 44.9009L19.8653 39.4247L22.998 33.9509L32.0769 18.0735H38.9638L44.9099 28.4749H38.6466Z" fill="url(#qLOGO_4)"/>`,
    `<path d="M45.8484 27.9264L40.5278 18.6198L39.9023 17.5228L42.72 12.5975C42.8179 12.4286 42.8655 12.2399 42.8655 12.049C42.8655 11.8581 42.8179 11.6695 42.72 11.5005L39.5893 6.02449C39.4918 5.85556 39.3546 5.71954 39.1917 5.62302C39.0311 5.52869 38.8421 5.47601 38.6486 5.47601H26.7521L23.9344 0.548482C23.741 0.210617 23.3826 0 22.9959 0H16.7347C16.5414 0 16.3546 0.0526545 16.1938 0.146993C16.0308 0.241332 15.894 0.379549 15.7962 0.548482L10.4736 9.85728L9.84791 10.9499H4.21247C4.01911 10.9499 3.83228 11.0025 3.67152 11.0968C3.50858 11.1912 3.36953 11.3294 3.27394 11.4983L0.145558 16.9744C0.0477954 17.1433 0 17.332 0 17.5228C0 17.7137 0.0477954 17.9024 0.145558 18.0713L6.09384 28.4749L3.27613 33.4023C3.17836 33.5713 3.13057 33.76 3.13057 33.9509C3.13057 34.1418 3.17836 34.3305 3.27613 34.4995L6.40668 39.9753C6.50446 40.1443 6.64132 40.2805 6.80426 40.3768C6.9672 40.4711 7.15403 40.5239 7.34739 40.5239H19.2418L22.0595 45.4514C22.2529 45.7894 22.6113 45.9977 22.998 46H29.2592C29.4525 46 29.6394 45.9472 29.8023 45.8529C29.9631 45.7585 30.1021 45.6204 30.1999 45.4514L36.1483 35.0478H41.7838C41.9769 35.0478 42.1637 34.9953 42.3269 34.901C42.4875 34.8066 42.6266 34.6682 42.7242 34.4995L45.8549 29.0234C45.9527 28.8544 46.0004 28.6657 46.0004 28.4749C46.0004 28.284 45.9527 28.0953 45.8549 27.9264H45.8484ZM16.7369 1.09696L19.8675 6.57297L16.7369 12.0468H41.7815L38.6508 17.5206H14.232L10.7864 11.4983L16.7369 1.09696ZM19.2396 39.4293L7.34521 39.4247L10.4758 33.9486H16.7369L4.21463 12.0468H10.4758L13.6063 17.5228L22.683 33.4045L19.2396 39.4293ZM38.6466 28.4749L35.5182 22.9989L22.9959 44.9009L19.8653 39.4247L22.998 33.9509L32.0769 18.0735H38.9638L44.9099 28.4749H38.6466Z" fill="url(#qLOGO_5)"/>`
].join("");

const QWEN_LOGO_DEFS = `
<defs>
<linearGradient id="qLOGO_0" x1="14.0763" y1="17.2495" x2="37.0852" y2="3.8337" gradientUnits="userSpaceOnUse">
<stop stop-color="#6964ED" stop-opacity="0.53"/><stop offset="0.01" stop-color="#8884F1" stop-opacity="0.62"/><stop offset="0.03" stop-color="#A4A2F4" stop-opacity="0.72"/><stop offset="0.04" stop-color="#BDBBF7" stop-opacity="0.79"/><stop offset="0.06" stop-color="#D2D0F9" stop-opacity="0.86"/><stop offset="0.07" stop-color="#E2E1FB" stop-opacity="0.91"/><stop offset="0.09" stop-color="#EFEFFD" stop-opacity="0.95"/><stop offset="0.12" stop-color="#F8F8FE" stop-opacity="0.98"/><stop offset="0.15" stop-color="#FDFDFE"/><stop offset="0.25" stop-color="white"/>
</linearGradient>
<linearGradient id="qLOGO_1" x1="22.529" y1="33.6789" x2="-0.478598" y2="20.2629" gradientUnits="userSpaceOnUse">
<stop stop-color="#6964ED" stop-opacity="0.53"/><stop offset="0.01" stop-color="#8884F1" stop-opacity="0.62"/><stop offset="0.03" stop-color="#A4A2F4" stop-opacity="0.72"/><stop offset="0.04" stop-color="#BDBBF7" stop-opacity="0.79"/><stop offset="0.06" stop-color="#D2D0F9" stop-opacity="0.86"/><stop offset="0.07" stop-color="#E2E1FB" stop-opacity="0.91"/><stop offset="0.09" stop-color="#EFEFFD" stop-opacity="0.95"/><stop offset="0.12" stop-color="#F8F8FE" stop-opacity="0.98"/><stop offset="0.15" stop-color="#FDFDFE"/><stop offset="0.25" stop-color="white"/>
</linearGradient>
<linearGradient id="qLOGO_2" x1="32.3895" y1="18.0708" x2="32.3895" y2="44.9025" gradientUnits="userSpaceOnUse">
<stop stop-color="#6964ED" stop-opacity="0.53"/><stop offset="0.01" stop-color="#8884F1" stop-opacity="0.62"/><stop offset="0.03" stop-color="#A4A2F4" stop-opacity="0.72"/><stop offset="0.04" stop-color="#BDBBF7" stop-opacity="0.79"/><stop offset="0.06" stop-color="#D2D0F9" stop-opacity="0.86"/><stop offset="0.07" stop-color="#E2E1FB" stop-opacity="0.91"/><stop offset="0.09" stop-color="#EFEFFD" stop-opacity="0.95"/><stop offset="0.12" stop-color="#F8F8FE" stop-opacity="0.98"/><stop offset="0.15" stop-color="#FDFDFE"/><stop offset="0.25" stop-color="white"/>
</linearGradient>
<linearGradient id="qLOGO_3" x1="42.7199" y1="11.5005" x2="3.27606" y2="34.4972" gradientUnits="userSpaceOnUse">
<stop stop-color="#615CED"/><stop offset="0.17" stop-color="#6156EC"/><stop offset="0.38" stop-color="#6147E9"/><stop offset="0.61" stop-color="#622FE4"/><stop offset="0.62" stop-color="#632DE4"/>
</linearGradient>
<linearGradient id="qLOGO_4" x1="0" y1="22.9989" x2="45.9939" y2="22.9989" gradientUnits="userSpaceOnUse">
<stop stop-color="#615CED"/><stop offset="0.04" stop-color="#615CED" stop-opacity="0.96"/><stop offset="0.09" stop-color="#615CED" stop-opacity="0.86"/><stop offset="0.17" stop-color="#615CED" stop-opacity="0.69"/><stop offset="0.25" stop-color="#615CED" stop-opacity="0.46"/><stop offset="0.35" stop-color="#615CED" stop-opacity="0.16"/><stop offset="0.4" stop-color="#615CED" stop-opacity="0"/>
</linearGradient>
<linearGradient id="qLOGO_5" x1="34.4949" y1="2.8872" x2="11.4989" y2="43.1105" gradientUnits="userSpaceOnUse">
<stop stop-color="#A7A5F6"/><stop offset="0.05" stop-color="#9895F4" stop-opacity="0.79"/><stop offset="0.12" stop-color="#8784F1" stop-opacity="0.55"/><stop offset="0.19" stop-color="#7975F0" stop-opacity="0.35"/><stop offset="0.25" stop-color="#6F6AEE" stop-opacity="0.2"/><stop offset="0.31" stop-color="#6762ED" stop-opacity="0.09"/><stop offset="0.36" stop-color="#625DED" stop-opacity="0.02"/><stop offset="0.4" stop-color="#615CED" stop-opacity="0"/>
</linearGradient>
</defs>`;

// 品牌图标：官方彩色图标随仓库本地提供（web/brands/*.webp，取自 MIT 许可的 Lobe Icons），
// 不访问外部图标站，兼容 CSP default-src 'self'。Qwen 沿用其官方六瓣结 SVG。
function brandIcon(name) {
    return `<img class="brand-icon" src="/brands/${name}.webp" alt="" aria-hidden="true">`;
}
const FALLBACK_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="#7d8883" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3L22 8L12 13L2 8ZM2 12L12 17L22 12M2 16L12 21L22 16"/></svg>`;
const MODEL_BRANDS = [
    {match: /qwen|通义|dashscope/i},
    {match: /deepseek|深度求索/i, icon: brandIcon("deepseek")},
    {match: /claude|anthropic/i, icon: brandIcon("claude")},
    {match: /gpt|chatgpt|openai|o1\b|o3\b|o4\b|azure/i, icon: brandIcon("openai")},
    {match: /gemini|gemma|google|vertex/i, icon: brandIcon("gemini")},
    {match: /glm|zhipu|智谱|bigmodel/i, icon: brandIcon("zhipu")},
    {match: /kimi|moonshot|月之暗面/i, icon: brandIcon("moonshot")},
    {match: /doubao|豆包|volcengine|火山/i, icon: brandIcon("doubao")},
    {match: /ernie|文心|baidu/i, icon: brandIcon("baidu")},
    {match: /minimax|abab/i, icon: brandIcon("minimax")},
    {match: /llama|meta/i, icon: brandIcon("meta")},
    {match: /mistral/i, icon: brandIcon("mistral")},
    {match: /grok|xai\b/i, icon: brandIcon("xai")},
];
const QWEN_BRAND = MODEL_BRANDS[0];

let qLogoSeq = 0;
function qwenLogo() {
    const seq = qLogoSeq++;
    const paths = QWEN_LOGO_PATHS.replace(/qLOGO_(\d)/g, (_, n) => `qlogo${seq}_${n}`);
    const defs = QWEN_LOGO_DEFS.replace(/qLOGO_(\d)/g, (_, n) => `qlogo${seq}_${n}`);
    return `<svg viewBox="0 0 46 46" fill="none" aria-hidden="true">${paths}${defs}</svg>`;
}

function modelBrandIcon(profile) {
    const info = typeof profile === "string" ? {model: profile} : (profile || {});
    // 优先级：模型 ID > 服务商地址 > 自定义名称，避免显示名盖过真实模型。
    const signals = [info.model, info.base_url, info.name].filter(Boolean);
    for (const signal of signals) {
        for (const brand of MODEL_BRANDS) {
            if (!brand.match.test(signal)) continue;
            return brand === QWEN_BRAND ? qwenLogo() : brand.icon;
        }
    }
    return FALLBACK_ICON;
}

function setModelLabel(profile) {
    const info = typeof profile === "string" ? {model: profile} : (profile || {});
    const label = info.name || info.model || "未配置模型";
    byId("ai-model").textContent = label;
    byId("model-icon").innerHTML = (info.model || info.base_url) ? modelBrandIcon(info) : "";
}

// 右下角圆环：显示当前对话已用上下文 / 窗口预算。
const RING_CIRCUMFERENCE = 2 * Math.PI * 9;
function updateContextRing() {
    const progress = byId("ring-progress");
    const ring = byId("context-ring");
    const used = conversationTokens + roughTokens(chatInput.value);
    const fraction = Math.min(1, used / contextBudget);
    progress.setAttribute("stroke-dasharray", `${(fraction * RING_CIRCUMFERENCE).toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`);
    ring.title = `上下文 ${formatTokens(used)} / ${formatTokens(contextBudget)}`;
}

function actionIcon(icon, title) {
    const button = element("button", "", "icon-only");
    button.type = "button";
    button.title = title;
    button.setAttribute("aria-label", title);
    addIcon(button, icon);
    return button;
}

function copyButton(getText) {
    const button = actionIcon("copy", "复制");
    button.type = "button";
    button.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(getText());
            notify("已复制");
        } catch {
            notify("复制失败，可以选中文字后手动复制。");
        }
    });
    return button;
}

function normalizeExpression(text) {
    return String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function citationMatchesEntry(citation, entry) {
    if (!entry || String(entry.id) !== String(citation.id)) return false;
    if (citation.created_at) return entry.created_at === citation.created_at;
    return String(entry.created_at || "").slice(0, 10) === citation.day
        && normalizeExpression(entry.english) === normalizeExpression(citation.english);
}

function aiCard(message, latest) {
    const card = element("article", "", "chat-card assistant");
    const body = element("div", "", "markdown");
    if (message.content) body.innerHTML = renderMarkdown(message.content);
    else body.textContent = message.finish_reason === "length" ? "输出额度已用完，尚未生成正文。" : "（回答已停止）";
    const actions = element("div", "", "chat-actions");
    actions.append(copyButton(() => message.content));
    const limited = message.finish_reason === "length";
    if (limited || message.stopped) {
        actions.append(element("span", limited ? "回答已达到输出上限" : "已停止", "stopped-tag"));
    }
    // 旧版没有保存结束原因，允许手动续写，但不误报截断。
    if (limited || message.finish_reason === "interrupted" || !message.finish_reason) {
        const resume = element("button", "继续生成", "resume");
        resume.onclick = () => runGeneration({
            action: "continue", conversation_id: card.dataset.conversationId,
            message_id: message.id, previous: message.content,
        }, card);
        actions.append(resume);
    }
    if (latest && !generating) {
        const again = actionIcon("refresh", "重新生成");
        again.type = "button";
        again.addEventListener("click", () => runGeneration({
            action: "regenerate", conversation_id: currentConversation, old_content: message.content,
        }));
        actions.append(again);
    }
    if (message.content && !message.stopped) {
        const extract = element("button", "提取表达", "extract");
        addIcon(extract, "spark");
        extract.onclick = () => extractExpressions(message, card.dataset.conversationId);
        actions.append(extract);
    }
    card.append(body);
    // 知识来源：只列出后端校验过、确实检索到的收藏；点击前核对记录身份。
    if (message.citations?.length) {
        const sources = element("div", "", "citations");
        sources.append(element("span", "引用收藏", "citations-label"));
        for (const citation of message.citations) {
            const valid = citation.valid !== false;
            const chip = element("button", `[${citation.n}] ${citation.english}`,
                valid ? "citation" : "citation invalid");
            chip.type = "button";
            if (valid) {
                chip.title = `跳转到这条收藏（收藏于 ${citation.day}）`;
                chip.addEventListener("click", () => {
                    const current = expressionEntries().find(entry => String(entry.id) === String(citation.id));
                    if (current && citationMatchesEntry(citation, current)) {
                        jumpToEntry(citation.id);
                    } else {
                        chip.classList.add("invalid");
                        chip.title = "原收藏已删除或已变更，仅保留历史引用文字";
                        notify("这条引用对应的收藏已不存在或已变更。");
                    }
                });
            } else {
                chip.title = "原收藏已删除或已变更，仅保留历史引用文字";
                chip.setAttribute("aria-disabled", "true");
                chip.addEventListener("click", () => notify("这条引用对应的收藏已不存在或已被替换。"));
            }
            sources.append(chip);
        }
        card.append(sources);
    }
    card.append(actions);
    return card;
}

function userCard(text, task, refLabels) {
    const card = element("article", "", "chat-card user");
    const body = element("div", "", "user-text");
    if (task) {
        body.classList.add("study-request");
        body.append(element("strong", task + " · "), document.createTextNode(text));
    } else {
        body.textContent = text;
    }
    card.append(body);
    if (refLabels?.length) {
        const chips = element("div", "", "ref-chips user");
        for (const label of refLabels) chips.append(element("span", "@ " + label, "ref-chip static"));
        card.append(chips);
    }
    return card;
}

function renderConversation(messages, preserveScroll = false) {
    const scrollPosition = window.scrollY;
    if (!preserveScroll) window.Lumora.chatNavigation?.resume();
    if (!preserveScroll) byId("chat-form").classList.remove("phone-reading", "phone-manual-collapse");
    chatMessages.replaceChildren();
    byId("chat-empty").hidden = messages.length > 0;
    for (const message of messages) {
        const card = message.role === "user"
            ? userCard(message.selection || message.content, message.task, message.ref_labels)
            : aiCard(message, message === messages.at(-1));
        card.dataset.message = message.id;
        card.dataset.conversationId = currentConversation;
        chatMessages.append(card);
    }
    // 上游失败时提问已保留但没有回答：在末尾提供重试入口。
    if (messages.length && messages[messages.length - 1].role === "user") {
        const retry = element("article", "", "chat-card assistant");
        const body = element("div", "", "chat-actions");
        const button = actionIcon("refresh", "重新生成");
        button.type = "button";
        button.addEventListener("click", () => runGeneration({ action: "regenerate", conversation_id: currentConversation }));
        body.append(button);
        retry.append(body);
        chatMessages.append(retry);
    }
    conversationTokens = messages.reduce((sum, message) => sum + roughTokens(message.content), 0);
    updateContextRing();
    window.scrollTo(0, preserveScroll ? scrollPosition : document.body.scrollHeight);
}

async function loadConversations() {
    const rows = await request("/api/ai/conversations");
    const nav = byId("conversations");
    nav.replaceChildren();
    if (!rows.length) nav.append(element("p", "新对话会显示在这里", "history-empty"));
    let lastDay;
    const today = new Date().toLocaleDateString("sv-SE");
    for (const row of rows) {
        const day = row.updated_at.slice(0, 10);
        if (day !== lastDay) {
            const date = day === today ? "今天" : dateTitle(day);
            nav.append(element("h3", date, "history-date"));
            lastDay = day;
        }
        const button = element("button", "", "date-button conversation-item");
        const title = element("span", row.title || "未命名对话", "conversation-title");
        const meta = element("span", `${row.messages} 条消息 · ${formatTokens(row.tokens || 0)} tokens`, "conversation-meta");
        button.append(title, meta);
        button.type = "button";
        button.dataset.conversation = row.id;
        button.title = title.textContent;
        button.setAttribute("aria-current", String(row.id === currentConversation));
        button.addEventListener("click", () => openConversation(row.id));
        const more = actionIcon("more", "更多操作");
        more.classList.add("more");
        more.setAttribute("aria-label", "更多操作 · " + title.textContent);
        more.setAttribute("aria-controls", "chat-menu");
        more.onclick = () => showChatMenu(row, more);
        const item = element("div", "", "history-row");
        item.append(button, more);
        nav.append(item);
        if (row.id === currentConversation) byId("chat-title").textContent = title.textContent;
    }
}

async function openConversation(conversationId) {
    if (generating) stopGeneration();
    currentConversation = conversationId;
    const data = await request(`/api/ai/messages?conversation_id=${encodeURIComponent(conversationId)}`);
    if (conversationId !== currentConversation) return;
    byId("chat-title").textContent = data.conversation.title;
    headerMenu.disabled = false;
    renderConversation(data.messages);
    for (const button of byId("conversations").querySelectorAll("[data-conversation]")) {
        button.setAttribute("aria-current", String(button.dataset.conversation === String(conversationId)));
    }
}

byId("new-chat").addEventListener("click", () => {
    byId("chat-form").classList.remove("phone-reading", "phone-manual-collapse");
    if (generating) stopGeneration();
    currentConversation = null;
    headerMenu.disabled = true;
    conversationTokens = 0;
    updateContextRing();
    byId("chat-title").textContent = "";
    chatMessages.replaceChildren();
    byId("chat-empty").hidden = false;
    for (const button of byId("conversations").querySelectorAll("[data-conversation]")) {
        button.setAttribute("aria-current", "false");
    }
    loadSuggestions();
    chatInput.focus();
});

byId("header-new-chat").onclick = () => byId("new-chat").click();
headerMenu.onclick = () => {
    if (currentConversation === null) return;
    showChatMenu({id: currentConversation, title: byId("chat-title").textContent || "未命名对话"}, headerMenu);
};
const menu = byId("chat-menu");
const editDialog = byId("chat-edit");
const titleField = byId("new-title");
let selectedRow;
let menuTrigger;

function showChatMenu(row, trigger) {
    if (menu.matches(":popover-open") && menuTrigger === trigger && !menu.dataset.overlayClosing) {
        closeChatMenu();
        return;
    }
    selectedRow = row;
    menuTrigger = trigger;
    headerMenu.setAttribute("aria-expanded", String(trigger === headerMenu));
    menu.classList.toggle("header-menu", trigger === headerMenu);
    const rect = trigger.getBoundingClientRect();
    if (!menu.matches(":popover-open")) menu.showPopover();
    menu.style.left = Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top = (rect.bottom + menu.offsetHeight + 8 < innerHeight
        ? rect.bottom + 3 : rect.top - menu.offsetHeight - 3) + "px";
    overlayMotion.enter(menu, trigger);
    byId("rename-chat").focus({preventScroll: true});
}
function closeChatMenu(immediate = false) {
    headerMenu.setAttribute("aria-expanded", "false");
    if (menu.matches(":popover-open")) overlayMotion.leave(menu, () => menu.hidePopover(), immediate);
}
byId("sidebar").querySelector("nav").onscroll = () => closeChatMenu();
window.addEventListener("resize", () => closeChatMenu(true));
document.addEventListener("lumora:view-leave", () => closeChatMenu(true));
document.addEventListener("pointerdown", event => {
    if (!event.target.closest("#chat-menu, #header-chat-menu, #conversations .more")) closeChatMenu();
});
menu.addEventListener("click", event => { if (event.target === menu) closeChatMenu(); });
menu.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeChatMenu();
    menuTrigger?.focus({preventScroll: true});
});

function editChat(deleting) {
    closeChatMenu(true);
    byId("edit-error").textContent = "";
    byId("edit-label").textContent = deleting ? "删除对话？" : "重命名对话";
    byId("edit-confirm").textContent = deleting ? "删除" : "保存";
    byId("edit-confirm").classList.toggle("danger", deleting);
    titleField.hidden = titleField.disabled = deleting;
    titleField.value = selectedRow.title;
    byId("delete-detail").hidden = !deleting;
    byId("delete-detail").textContent = "将删除「" + selectedRow.title + "」和其中的全部消息，此操作无法撤销。";
    overlayMotion.openDialog(editDialog);
    if (deleting) byId("edit-cancel").focus();
    else titleField.select();
}
byId("rename-chat").onclick = () => editChat(false);
byId("delete-chat").onclick = () => editChat(true);
byId("edit-cancel").onclick = () => overlayMotion.closeDialog(editDialog);
byId("chat-edit-form").onsubmit = async event => {
    event.preventDefault();
    const deleting = titleField.disabled;
    const id = selectedRow.id;
    if (deleting && generating && id === currentConversation) {
        byId("edit-error").textContent = "请先停止生成，再删除这条对话。";
        return;
    }
    byId("edit-confirm").disabled = true;
    try {
        await request(deleting ? "/api/ai/delete" : "/api/ai/rename",
            JSON.stringify({conversation_id: id, title: titleField.value.trim()}));
        if (deleting && id === currentConversation) byId("new-chat").click();
        overlayMotion.closeDialog(editDialog);
        await loadConversations();
        notify(deleting ? "对话已删除" : "标题已更新");
    } catch (error) {
        if (editDialog.open) byId("edit-error").textContent = error.message;
        else notify(error.message);
    } finally {
        byId("edit-confirm").disabled = false;
    }
};

const tools = byId("selection-tools");
let chosen = null;
let dragging = false;

function hideTools() {
    tools.classList.remove("visible");
    chosen = null;
}

function positionTools() {
    const selection = window.getSelection();
    if (!selection || dragging || selection.isCollapsed || !selection.rangeCount || byId("ai-view").hidden) {
        hideTools();
        return;
    }
    const range = selection.getRangeAt(0);
    const start = range.startContainer;
    const container = start.nodeType === Node.TEXT_NODE ? start.parentElement : start;
    const body = container.closest(".markdown, .user-text");
    const original = selection.toString().trim();
    if (!body || !chatMessages.contains(body) || !body.contains(range.endContainer) || !/[a-z]/i.test(original)) {
        hideTools();
        return;
    }
    const card = body.closest(".chat-card");
    if (!card.dataset.message) return hideTools();
    const before = document.createRange();
    before.selectNodeContents(body);
    before.setEnd(range.startContainer, range.startOffset);
    const offset = before.toString().length;
    const text = body.textContent;
    const context = text.length < 2400 ? body.innerText :
        text.slice(Math.max(0, offset - 650), offset + original.length + 650);
    chosen = { original, context, message_id: card.dataset.message, conversation_id: card.dataset.conversationId };
    const top = document.querySelector(".ai-toolbar").getBoundingClientRect().bottom;
    const bottom = Math.min(innerHeight, byId("chat-form").getBoundingClientRect().top);
    const rects = Array.from(range.getClientRects()).filter(r => r.width && r.bottom > top && r.top < bottom);
    if (!rects.length) return hideTools();
    const first = rects[0];
    const last = rects.at(-1);
    const saved = savedExpression(original);
    byId("collect").textContent = saved ? "已收藏" : "收藏";
    byId("collect").disabled = byId("manual-collect").disabled = saved;
    const above = first.top - tools.offsetHeight - 8;
    const below = last.bottom + 8;
    const aboveFits = above > top;
    const belowFits = below + tools.offsetHeight < bottom;
    // 手机端浏览器自带选区菜单默认在上方，工具条改放下方避免重合；桌面端维持优先上方
    const useBelow = narrow.matches ? belowFits : !aboveFits && belowFits;
    const anchor = useBelow ? last : (aboveFits ? first : last);
    const y = useBelow ? below : (aboveFits ? above : Math.max(4, top - tools.offsetHeight - 4));
    tools.style.top = Math.min(y, innerHeight - tools.offsetHeight - 6) + "px";
    tools.style.left = Math.max(6, Math.min(innerWidth - tools.offsetWidth - 6,
        anchor.left + (anchor.width - tools.offsetWidth) / 2)) + "px";
    for (const button of tools.querySelectorAll("[data-study]")) button.disabled = generating;
    tools.classList.add("visible");
}

document.addEventListener("selectionchange", positionTools);
document.addEventListener("pointerdown", event => {
    if (tools.contains(event.target)) return;
    dragging = event.pointerType === "mouse";
    hideTools();
});
document.addEventListener("pointerup", () => {
    if (!dragging) return;
    dragging = false;
    requestAnimationFrame(positionTools);
});
tools.onmousedown = event => event.preventDefault();
for (const event of ["resize", "scroll"]) {
    window.addEventListener(event, () => {
        if (chosen || window.getSelection()?.isCollapsed === false) positionTools();
    }, {passive: true});
}
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && chosen) window.getSelection().removeAllRanges();
});

tools.onclick = async event => {
    const button = event.target.closest("button");
    if (!chosen || !button) return;
    const source = chosen;
    const copying = button.id === "copy-selection";
    const copied = copying && window.getSelection().toString() === source.original
        && document.execCommand("copy");
    window.getSelection().removeAllRanges();
    hideTools();
    if (copying) {
        try {
            if (!copied) await navigator.clipboard.writeText(source.original);
            notify("已复制");
        } catch { notify("无法访问剪贴板。"); }
    } else if (button.dataset.study) {
        if (generating) return;
        sendMessage(source.original, button.dataset.study, source.context);
    } else {
        openEditor(null, source);
        if (button.id === "collect") assistSelection(source);
    }
};

async function study(data, signal) {
    const response = await fetch("/api/ai/study", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({...data, profile_id: profiles?.active}), signal,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result.items;
}

function notesFor(item) {
    return item.usage + "\n例句：" + item.example;
}

async function assistSelection(source) {
    const status = byId("assist-status");
    const controller = new AbortController();
    editor.addEventListener("close", () => controller.abort(), {once: true});
    status.textContent = "正在整理释义和例句… 可随时直接保存";
    const touched = new Set();
    form.addEventListener("input", event => touched.add(event.target.name), {signal: controller.signal});
    try {
        const [item] = await study({selection: source.original, context: source.context}, controller.signal);
        if (!editor.open || source !== editorSource) return;
        if (form.elements.english.value !== source.original) {
            status.textContent = "英文已修改，已跳过自动填充。";
            return;
        }
        if (!touched.has("meaning")) form.elements.meaning.value = item.meaning;
        if (!touched.has("usage")) form.elements.usage.value = notesFor(item);
        status.textContent = item.suggestion && item.suggestion !== source.original
            ? "通用表达建议：" + item.suggestion : "整理完成，可修改后保存。";
    } catch (error) {
        if (!controller.signal.aborted && source === editorSource) {
            status.textContent = "整理失败，可直接保存或手动填写。" + error.message;
        }
    } finally {
        controller.abort();
    }
}

const extraction = byId("extraction");
const candidates = byId("candidates");
const chooseAll = byId("choose-all");
const batchSave = byId("save-batch");
const batchStatus = byId("batch-status");
let batch = [];
let extracting;

function refreshBatch() {
    const seen = new Set();
    let count = 0;
    let available = 0;
    for (const row of batch) {
        const key = expressionKey(row.english.value);
        const reason = !key ? "请输入英文" : savedExpression(key) ? "已收藏" : seen.has(key) ? "重复" : "";
        row.label.textContent = reason;
        row.check.disabled = Boolean(reason);
        if (reason) row.check.checked = false;
        else {
            available++;
            if (row.check.checked) count++;
        }
        seen.add(key);
    }
    chooseAll.disabled = !available;
    chooseAll.checked = available > 0 && count === available;
    chooseAll.indeterminate = count > 0 && count < available;
    batchSave.disabled = !count;
    batchSave.textContent = "收藏所选 (" + count + ")";
}

function candidate(item, message, conversationId) {
    const card = element("div", "", "candidate");
    const check = element("input");
    check.type = "checkbox";
    check.setAttribute("aria-label", "选择 " + item.english);
    const english = element("textarea");
    english.rows = 2;
    english.value = item.english;
    english.setAttribute("aria-label", "英文表达");
    const meaning = element("input");
    meaning.value = item.meaning;
    meaning.setAttribute("aria-label", "中文释义");
    const usage = element("textarea");
    usage.rows = 3;
    usage.value = notesFor(item);
    usage.setAttribute("aria-label", "用法和例句");
    const label = element("span", "", "hint");
    const offset = Math.max(0, message.content.indexOf(item.english));
    const source = {conversation_id: conversationId, message_id: message.id,
        original: item.english, context: message.content.slice(Math.max(0, offset - 350), offset + item.english.length + 350)};
    card.append(check, english, label, meaning, usage);
    candidates.append(card);
    return {check, english, label, meaning, usage, source};
}

async function extractExpressions(message, conversationId) {
    batch = [];
    candidates.replaceChildren();
    refreshBatch();
    if (!extraction.open) overlayMotion.openDialog(extraction);
    batchStatus.textContent = "正在从这条回答中提取表达…";
    byId("retry-extract").hidden = true;
    const controller = new AbortController();
    extracting = controller;
    try {
        const items = await study({context: message.content}, controller.signal);
        if (controller.signal.aborted) return;
        batch = items.map(item => candidate(item, message, conversationId));
        batchStatus.textContent = items.length ? "勾选要收藏的表达，内容可直接编辑。" : "这条回答没有可提取的表达。";
        refreshBatch();
    } catch (error) {
        if (controller.signal.aborted) return;
        batchStatus.textContent = "提取失败。" + error.message;
        byId("retry-extract").hidden = false;
        byId("retry-extract").onclick = () => extractExpressions(message, conversationId);
    }
}
byId("close-extraction").onclick = () => overlayMotion.closeDialog(extraction);
extraction.onclose = () => extracting.abort();
candidates.oninput = refreshBatch;
chooseAll.onchange = () => {
    for (const row of batch) row.check.checked = chooseAll.checked && !row.check.disabled;
    refreshBatch();
};
batchSave.onclick = async () => {
    const items = batch.filter(row => row.check.checked).map(row => ({
        english: row.english.value, meaning: row.meaning.value, usage: row.usage.value, source: row.source,
    }));
    batchSave.disabled = true;
    try {
        await request("/api/add", JSON.stringify({items}));
        overlayMotion.closeDialog(extraction);
        await reload();
        notify("已收藏 " + items.length + " 条表达", true);
    } catch (error) {
        batchStatus.textContent = error.message;
        await reload().catch(() => {});
        refreshBatch();
    }
};

function setChatPhase(phase) {
    const latest = byId("chat-latest");
    aiView.dataset.chatPhase = phase;
    const state = {waiting: "等待模型回复", lookup: "正在检索收藏", streaming: "正在输出"}[phase];
    const label = state ? state + "，跳到最新消息" : "跳到最新消息";
    latest.setAttribute("aria-label", label);
    latest.title = label;
}

function setGenerating(active) {
    generating = active;
    aiView.classList.toggle("chat-generating", active);
    setChatPhase(active ? "waiting" : "");
    chatStop.hidden = !active;
    chatSend.disabled = active;
    byId("chat-form").classList.toggle("generating", active);
}

function stopGeneration() {
    if (generationController) generationController.abort();
}

chatStop.addEventListener("click", stopGeneration);

async function runGeneration(payload, existingCard = null) {
    if (generating) return;
    window.Lumora.chatNavigation?.resume();
    setGenerating(true);
    const card = existingCard || element("article", "", "chat-card assistant");
    if (!existingCard) chatMessages.append(card);
    card.classList.add("streaming");
    const body = element("div", "", "markdown");
    const marker = element("span", "", "chat-stream-end");
    const toolLine = element("div", "", "tool-status");
    toolLine.setAttribute("role", "status");
    toolLine.hidden = true;
    let received = payload.previous || "";
    if (received) body.innerHTML = renderMarkdown(received);
    card.replaceChildren(body, toolLine, marker);
    byId("chat-empty").hidden = true;

    let errorMessage = "";
    let rolledBack = false;
    let aborted = false;
    const previousConversation = currentConversation;
    generationController = new AbortController();
    const render = () => {
        body.innerHTML = renderMarkdown(received);
        if (aiView.hidden || window.Lumora.chatNavigation?.paused ||
            (narrow.matches && byId("chat-form").classList.contains("phone-reading"))) return;
        if (existingCard) marker.scrollIntoView({block: "nearest"});
        else window.scrollTo(0, document.body.scrollHeight);
    };

    try {
        const response = await fetch("/api/ai/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                ...payload, profile_id: profiles?.active, use_knowledge: knowledgeOn,
                // 划词与续写不参与知识库；send 的 @ 引用范围由 sendMessage 快照带入，
                // regenerate 不显式带引用，由后端沿用原提问落库的 refs。
                refs: payload.refs || [],
            }),
            signal: generationController.signal,
        });
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            errorMessage = data.error || "请求失败。";
            rolledBack = true;
        } else {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            streamLoop: while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let boundary;
                while ((boundary = buffer.indexOf("\n\n")) >= 0) {
                    const rawEvent = buffer.slice(0, boundary);
                    buffer = buffer.slice(boundary + 2);
                    let event = "message";
                    let dataText = "";
                    for (const line of rawEvent.split("\n")) {
                        if (line.startsWith("event:")) event = line.slice(6).trim();
                        else if (line.startsWith("data:")) dataText += line.slice(5).trim();
                    }
                    if (!dataText) continue;
                    const data = JSON.parse(dataText);
                    if (event === "meta") {
                        currentConversation = data.conversation_id;
                        headerMenu.disabled = false;

                        // 借鉴 DSH：完整历史永久保留，只有超窗时才带入尾部窗口。
                        if (data.dropped) {
                            notify(`对话共 ${data.total} 条，本次带入最近部分（更早 ${data.dropped} 条超出上下文窗口，未带入）。`);
                        }
                    }
                    else if (event === "content") {
                        if (aiView.dataset.chatPhase !== "streaming") setChatPhase("streaming");
                        received += data.text;
                        render();
                    } else if (event === "tool") {
                        setChatPhase("lookup");
                        toolLine.hidden = false;
                        toolLine.textContent = data.label + "…";
                    } else if (event === "tool_done") {
                        setChatPhase("waiting");
                        toolLine.hidden = false;
                        const found = data.name === "check_expression_exists"
                            ? null : data.count;
                        toolLine.textContent = data.failed
                            ? "检索遇到问题，已继续回答。"
                            : found === null ? "检索完成。" : `找到 ${found} 条相关收藏。`;
                    } else if (event === "tool_note") {
                        toolLine.hidden = false;
                        toolLine.textContent = data.label;
                    } else if (event === "error") {
                        errorMessage = data.message;
                        if (data.rolled_back) rolledBack = true;
                    } else if (event === "done") {
                        break streamLoop;
                    }
                }
            }
        }
    } catch (error) {
        if (error.name === "AbortError") aborted = true;
        else errorMessage = "无法连接 Lumora 服务：" + error.message;
    }

    generationController = null;
    setGenerating(false);
    if (errorMessage) notify(errorMessage);
    if (rolledBack) {
        // 后端已回滚消息：本次新建的对话回到空白，已有对话恢复发送前的状态。
        if (previousConversation === null) {
            currentConversation = null;
            headerMenu.disabled = true;
            byId("chat-title").textContent = "";
            chatMessages.replaceChildren();
            byId("chat-empty").hidden = false;
        } else {
            await renderConversationFromServer();
        }
        return;
    }
    if (currentConversation === null) return;
    if (aborted) {
        // 用户停止时服务端要等上游写入失败才会落库，轮询等到落库完成再刷新界面。
        await waitForAssistant(currentConversation, payload);
    }
    await renderConversationFromServer();
    if (existingCard && currentConversation === previousConversation && !window.Lumora.chatNavigation?.paused &&
        !(narrow.matches && byId("chat-form").classList.contains("phone-reading"))) {
        chatMessages.querySelector(`[data-message="${payload.message_id}"] .chat-actions`)
            ?.scrollIntoView({block: "center"});
    }
}

async function waitForAssistant(conversationId, payload) {
    for (let attempt = 0; attempt < 20; attempt++) {
        try {
            const data = await request(`/api/ai/messages?conversation_id=${encodeURIComponent(conversationId)}`);
            if (payload.action === "continue") {
                const answer = data.messages.find(message => message.id === payload.message_id);
                if (answer?.content !== payload.previous) return;
            } else if (payload.action === "regenerate" && payload.old_content !== undefined) {
                const answer = data.messages.at(-1);
                if (answer?.role === "assistant" && answer.content !== payload.old_content) return;
            } else if (data.messages.at(-1)?.role === "assistant") return;
        } catch { /* 落库尚未完成，继续等待 */ }
        await new Promise((resolve) => setTimeout(resolve, 300));
    }
}

async function renderConversationFromServer() {
    if (currentConversation === null) {
        // 发送失败（如连接错误）时后端已回滚，界面回到空对话。
        chatMessages.replaceChildren();
        byId("chat-empty").hidden = false;
        return;
    }
    try {
        const id = currentConversation;
        const data = await request(`/api/ai/messages?conversation_id=${encodeURIComponent(id)}`);
        if (id !== currentConversation) return;
        renderConversation(data.messages, aiView.hidden || Boolean(window.Lumora.chatNavigation?.paused) ||
            (narrow.matches && byId("chat-form").classList.contains("phone-reading")));
    } catch (error) {
        notify(error.message);
    }
    await loadConversations().catch(() => {});
}

byId("chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const message = chatInput.value.trim();
    if (!message || generating) return;
    if (narrow.matches) chatInput.blur();
    chatInput.value = "";
    resizeComposer();
    sendMessage(message);
});

// 新发出的提问从输入区上沿滑到自己的位置，滑行期间被输入框遮住的部分自然露出。
function riseFromComposer(card) {
    if (!card.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const travel = byId("chat-form").getBoundingClientRect().top - card.getBoundingClientRect().top;
    if (travel <= 0) return;
    // 首条消息时输入区会贴到页面底部，限制起点距离，避免气泡跨屏飞入。
    const distance = Math.min(travel, 140);
    card.animate([
        {transform: `translateY(${distance}px)`, opacity: 0},
        {transform: "none", opacity: 1},
    ], {duration: 480, easing: "cubic-bezier(.35,.65,.15,1)"});
}

function sendMessage(message, task, context) {
    const labels = task ? [] : activeRefs.map(ref => ref.label);
    // 发送前取出引用快照：chip 会在提交后清空，必须把范围随请求一起带出去。
    const refSnapshot = task ? [] : activeRefs.map(({ kind, days, start, end, ids }) => ({ kind, days, start, end, ids }));
    const card = userCard(message, task, labels);
    chatMessages.append(card);
    byId("chat-empty").hidden = true;
    window.scrollTo(0, document.body.scrollHeight);
    riseFromComposer(card);
    if (!task) { activeRefs.length = 0; renderRefChips(); }
    const payload = task ? { action: "selection", task, selection: message, context } : { action: "send", message };
    runGeneration({ ...payload, conversation_id: currentConversation, refs: refSnapshot });
}

// —— @ 收藏引用：今日 / 最近 N 天 / 日期范围 / 指定表达 / 全部库 ——
const refChips = byId("ref-chips");
const refMenu = byId("ref-menu");

function refLabel(ref) {
    if (ref.kind === "today") return "今日收藏";
    if (ref.kind === "recent") return `最近 ${ref.days} 天收藏`;
    if (ref.kind === "all") return "全部表达库";
    if (ref.kind === "range") return ref.start === ref.end ? ref.start : `${ref.start} ~ ${ref.end}`;
    return `引用 ${ref.ids.length} 条表达`;
}

function addRef(ref) {
    ref.label = refLabel(ref);
    if (ref.kind === "ids") {
        const existing = activeRefs.find(item => item.kind === "ids");
        if (existing) {
            const merged = new Set([...existing.ids, ...ref.ids]);
            existing.ids = Array.from(merged);
            existing.label = refLabel(existing);
            if (existing.ids.length > 20) notify("一次最多引用 20 条表达。");
            renderRefChips();
            return;
        }
    } else if (activeRefs.some(item => item.kind === ref.kind
        && item.days === ref.days && item.start === ref.start && item.end === ref.end)) {
        return;
    }
    if (activeRefs.length >= 6) { notify("一次最多引用 6 个范围。"); return; }
    activeRefs.push(ref);
    renderRefChips();
}

function renderRefChips() {
    refChips.hidden = activeRefs.length === 0;
    refChips.replaceChildren();
    for (const [index, ref] of activeRefs.entries()) {
        const chip = element("span", "", "ref-chip");
        chip.append(element("span", "@ " + ref.label));
        const remove = element("button", "", "chip-remove");
        remove.type = "button";
        remove.setAttribute("aria-label", "移除引用：" + ref.label);
        addIcon(remove, "close");
        remove.onclick = () => { activeRefs.splice(index, 1); renderRefChips(); };
        chip.append(remove);
        refChips.append(chip);
    }
}

function closeRefMenu() {
    if (refMenu.hidden) return;
    overlayMotion.leave(refMenu, () => {
        refMenu.hidden = true;
        byId("ref-results").replaceChildren();
    });
}

byId("ref-choice").addEventListener("click", (event) => {
    event.stopPropagation();
    if (!refMenu.hidden) { closeRefMenu(); return; }
    refMenu.hidden = false;
    overlayMotion.enter(refMenu, event.currentTarget);
    if (!narrow.matches) byId("ref-query").focus({preventScroll: true});
});
for (const button of refMenu.querySelectorAll("[data-ref]")) {
    button.addEventListener("click", () => {
        const kind = button.dataset.ref;
        addRef(kind === "recent" ? {kind: "recent", days: 7} : {kind});
        closeRefMenu();
    });
}
byId("ref-add-range").addEventListener("click", () => {
    const start = byId("ref-start").value;
    const end = byId("ref-end").value || start;
    if (!start) { notify("请先选择起始日期。"); return; }
    if (end < start) { notify("结束日期不能早于起始日期。"); return; }
    addRef({kind: "range", start, end});
    byId("ref-start").value = byId("ref-end").value = "";
    closeRefMenu();
});

let refSearchTimer;
byId("ref-query").addEventListener("input", () => {
    clearTimeout(refSearchTimer);
    refSearchTimer = setTimeout(searchRefResults, 260);
});

function searchRefResults() {
    const terms = byId("ref-query").value.trim().toLowerCase().split(/\s+/u).filter(Boolean);
    const results = byId("ref-results");
    results.replaceChildren();
    if (!terms.length) return;
    const matches = expressionEntries().filter(entry => {
        const text = [entry.english, entry.notes?.meaning, entry.notes?.usage].join("\n").toLowerCase();
        return terms.every(term => text.includes(term));
    }).slice(0, 8);
    if (!matches.length) {
        results.append(element("p", "收藏库里没有匹配的", "ref-empty"));
        return;
    }
    for (const entry of matches) {
        const item = element("button", "", "ref-option");
        item.type = "button";
        item.append(element("strong", entry.english), element("span", entry.created_at.slice(0, 10), "model-window"));
        item.onclick = () => { addRef({kind: "ids", ids: [entry.id]}); closeRefMenu(); };
        results.append(item);
    }
}

document.addEventListener("click", (event) => {
    if (!refMenu.hidden && !event.target.closest(".ref-picker")) closeRefMenu();
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !refMenu.hidden) closeRefMenu();
});

// 自动知识关联开关：关闭后普通英语学习照常，只是不再自动检索收藏。
const knowledgeToggle = byId("knowledge-toggle");
function paintKnowledgeToggle() {
    knowledgeToggle.setAttribute("aria-pressed", String(knowledgeOn));
    knowledgeToggle.title = knowledgeOn ? "回答会自动关联你的个人表达库" : "自动知识关联已关闭";
}
knowledgeToggle.addEventListener("click", () => {
    knowledgeOn = !knowledgeOn;
    localStorage.setItem("phrasevault.knowledge", knowledgeOn ? "on" : "off");
    paintKnowledgeToggle();
    notify(knowledgeOn ? "已开启自动知识关联" : "已关闭自动知识关联，@ 收藏仍可手动引用");
});
paintKnowledgeToggle();

function roughTokens(text) {
    let ascii = 0;
    for (const ch of text) if (ch.charCodeAt(0) < 128) ascii += 1;
    return Math.floor(ascii / 4) + (text.length - ascii);
}

function resizeComposer() {
    chatInput.style.height = "auto";
    chatInput.style.height = chatInput.scrollHeight + "px";
    updateContextRing();
}
chatInput.addEventListener("input", resizeComposer);
chatInput.addEventListener("focus", () => {
    if (narrow.matches) resizeComposer();
});

// 模型下拉：列出上游可用模型（后端代理），选择即保存；API 配置走左下角「设置」。
const modelMenu = byId("model-menu");

function closeModelMenu() {
    if (modelMenu.hidden) return;
    overlayMotion.leave(modelMenu, () => {
        modelMenu.hidden = true;
        modelMenu.replaceChildren();
    });
}

let profiles;
let editingId = null;

function profileLabel(profile) {
    return profile.name || profile.model || "未配置模型";
}

function profileSubtitle(profile) {
    return [profile.name && profile.model, profile.base_url].filter(Boolean).join(" · ");
}

function displayProfiles(state) {
    profiles = state;
    const active = state.profiles.find(item => item.id === state.active);
    setModelLabel(active);
    aiConfigured = Boolean(active.base_url && active.model);
    contextBudget = Number(active.context_budget) || 256000;
    updateContextRing();
    if (aiConfigured) refreshContextBudget();
    const list = byId("profile-list");
    list.replaceChildren();
    for (const profile of state.profiles) {
        const row = element("div", "", "profile-row");
        const current = profile.id === state.active;
        const choose = element("button", "", "profile-select");
        choose.setAttribute("aria-current", String(current));
        choose.title = current ? "当前模型" : "切换到此模型";
        const icon = element("span", "", "profile-icon");
        icon.innerHTML = modelBrandIcon(profile);
        const text = element("span", "", "profile-text");
        text.append(element("strong", profileLabel(profile)),
            element("small", profileSubtitle(profile) || "点击编辑，填写连接信息"));
        choose.append(icon, text);
        choose.onclick = () => {
            if (!profile.model) editProfile(profile);
            else if (!current) changeProfile("activate", profile.id);
        };
        row.append(choose);
        if (current) row.append(element("span", "当前", "current-tag"));
        const edit = actionIcon("pen", "编辑模型");
        edit.onclick = () => editProfile(profile);
        row.append(edit);
        if (state.profiles.length > 1) {
            const remove = actionIcon("trash", "删除模型");
            remove.onclick = () => {
                if (confirm("删除模型配置「" + profileLabel(profile) + "」？已有对话会保留。")) {
                    changeProfile("delete", profile.id);
                }
            };
            row.append(remove);
        }
        list.append(row);
    }
}

async function changeProfile(operation, id, model) {
    closeModelMenu();
    const errorBox = byId("profile-error");
    errorBox.textContent = "";
    try {
        const state = await request("/api/ai/config", JSON.stringify({ operation, profile_id: id, model }));
        displayProfiles(state);
        if (!settingsDialog.open && byId("settings-view").hidden) notify("已切换到 " + byId("ai-model").textContent);
    } catch (error) {
        if (settingsDialog.open || !byId("settings-view").hidden) errorBox.textContent = error.message;
        else notify(error.message);
    }
}

function editProfile(profile) {
    editingId = profile.id ?? null;
    byId("models").classList.add("editing");
    byId("settings-error").textContent = "";
    byId("ai-settings-title").textContent = editingId ? "编辑模型" : "添加模型";
    settingsForm.hidden = false;
    settingsForm.reset();
    for (const field of settingsForm.elements) {
        if (field.name) field.value = profile[field.name] ?? "";
    }
    hideModelOptions();
    const key = settingsForm.elements.api_key;
    key.placeholder = profile.has_api_key ? "留空保留原密钥" : "无需密钥的本地服务可留空";
    settingsForm.elements.base_url.oninput = () => {
        const changed = settingsForm.elements.base_url.value.trim().replace(/\/+$/, "") !== profile.base_url;
        byId("api-key-hint").textContent = profile.has_api_key
            ? changed ? "地址变更时请重新填写密钥" : "已保存 " + profile.api_key_masked
            : "";
        hideModelOptions();
    };
    settingsForm.elements.base_url.oninput();
    byId("models").scrollTop = 0;
    settingsForm.elements.namedItem("name").focus();
}

function hideModelOptions() {
    const list = byId("model-options");
    list.hidden = true;
    list.replaceChildren();
}

byId("fetch-models").addEventListener("click", async () => {
    const button = byId("fetch-models");
    const fields = Object.fromEntries(new FormData(settingsForm));
    fields.profile_id = editingId;
    const baseUrl = String(fields.base_url || "").trim();
    if (!baseUrl) {
        byId("settings-error").textContent = "请先填写 API Base URL。";
        return;
    }
    const error = byId("settings-error");
    error.textContent = "";
    button.disabled = true;
    const originalLabel = button.textContent;
    button.textContent = "获取中…";
    try {
        const response = await fetch("/api/ai/models", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fields),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        const models = data.models || [];
        const input = settingsForm.elements.model;
        const list = byId("model-options");
        list.replaceChildren();
        if (!models.length) {
            list.hidden = true;
            error.textContent = "模型服务返回了空列表。";
            return;
        }
        if (models.length === 1) {
            input.value = models[0].id;
            list.hidden = true;
            return;
        }
        for (const entry of models) {
            const option = element("button", entry.id);
            option.type = "button";
            if (entry.window) option.title = `上下文窗口约 ${entry.window} tokens`;
            if (entry.id === input.value.trim()) option.setAttribute("aria-current", "true");
            option.onclick = () => {
                input.value = entry.id;
                for (const item of list.querySelectorAll("button")) item.removeAttribute("aria-current");
                option.setAttribute("aria-current", "true");
                input.focus();
            };
            list.append(option);
        }
        list.hidden = false;
    } catch (error) {
        byId("settings-error").textContent = error.message;
    } finally {
        button.disabled = false;
        button.textContent = originalLabel;
    }
});

function closeProfileEditor() {
    settingsForm.hidden = true;
    settingsForm.elements.api_key.value = "";
    hideModelOptions();
    byId("models").classList.remove("editing");
    byId("models").scrollTop = 0;
}

byId("add-profile").onclick = () => editProfile(profiles.defaults);

function toggleModelMenu() {
    if (!modelMenu.hidden) { closeModelMenu(); return; }
    modelMenu.replaceChildren();
    modelMenu.hidden = false;
    if (profiles) {
        for (const profile of profiles.profiles) {
            if (!profile.model) continue;
            const item = element("button", "", "model-option");
            const icon = element("span", "", "profile-icon");
            icon.innerHTML = modelBrandIcon(profile);
            const text = element("span", "", "profile-text");
            text.append(element("span", profileLabel(profile), "conversation-title"),
                element("span", profileSubtitle(profile), "model-window"));
            item.append(icon, text);
            item.setAttribute("aria-current", String(profiles.active === profile.id));
            item.onclick = () => changeProfile("activate", profile.id);
            modelMenu.append(item);
        }
    }
    if (aiConfigured) {
        const discover = element("button", "查看当前服务的其他模型", "model-settings-item");
        discover.onclick = async () => {
            discover.disabled = true;
            discover.textContent = "正在读取模型列表…";
            const id = profiles.active;
            try {
                const { models } = await request("/api/ai/models");
                const alternatives = models.filter(entry => entry.id !== profiles.profiles.find(p => p.id === id)?.model);
                discover.textContent = alternatives.length ? "选择后保存并切换" : "没有其他可用模型";
                const baseUrl = profiles.profiles.find(p => p.id === id)?.base_url;
                for (const entry of alternatives) {
                    const item = element("button", "", "model-option");
                    const icon = element("span", "", "profile-icon");
                    icon.innerHTML = modelBrandIcon({model: entry.id, base_url: baseUrl});
                    const text = element("span", "", "profile-text");
                    text.append(element("span", entry.id, "conversation-title"));
                    item.append(icon, text);
                    item.onclick = () => changeProfile("discover", id, entry.id);
                    modelMenu.insertBefore(item, discover.nextSibling);
                }
            } catch (error) {
                discover.textContent = error.message;
            }
        };
        modelMenu.append(discover);
    }
    const settings = element("button", "管理模型…", "model-settings-item");
    settings.onclick = () => { closeModelMenu(); showPreferences("models"); };
    modelMenu.append(settings);
    overlayMotion.enter(modelMenu, byId("model-choice"));
}

byId("model-choice").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleModelMenu();
});
document.addEventListener("click", (event) => {
    if (!modelMenu.hidden && !event.target.closest(".model-picker")) closeModelMenu();
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modelMenu.hidden) closeModelMenu();
});

async function refreshContextBudget() {
    try {
        const config = await request("/api/ai/config");
        if (config.profile_id !== profiles?.active) return;
        contextBudget = Number(config.context_window)
            ? Math.min(Number(config.context_budget), Number(config.context_window))
            : Number(config.context_budget) || 256000;
        updateContextRing();
    } catch { /* 预算取不到时保持现值 */ }
}

function bindSuggestion(button, prompt) {
    button.onclick = () => {
        chatInput.setRangeText(prompt, chatInput.selectionStart, chatInput.selectionEnd, "end");
        resizeComposer();
        chatInput.focus();
    };
}

for (const suggestion of document.querySelectorAll("[data-prompt]")) {
    bindSuggestion(suggestion, suggestion.dataset.prompt);
}

// 空态推荐每次打开 AI 页或新建对话时重新拉取：后端按收藏与提问偏好加权并随机，
// 前端记住最近展示过的 id 传给 exclude，避免连续重复。
const SUGGESTION_KEY = "phrasevault.suggestions.recent";
let recentSuggestions = [];
try {
    const saved = JSON.parse(localStorage.getItem(SUGGESTION_KEY) || "[]");
    if (Array.isArray(saved)) recentSuggestions = saved;
} catch { /* 忽略损坏的本地记录 */ }

async function loadSuggestions() {
    const box = document.querySelector(".suggestions");
    if (!box) return;
    try {
        const data = await request("/api/ai/suggestions?exclude=" + encodeURIComponent(recentSuggestions.join(",")));
        const items = data.suggestions || [];
        if (!items.length) return;
        box.replaceChildren();
        for (const item of items) {
            const button = element("button");
            button.type = "button";
            button.dataset.icon = item.icon;
            button.append(element("strong", item.title));
            button.append(element("span", item.preview));
            addIcon(button, item.icon);
            bindSuggestion(button, item.prompt);
            box.append(button);
        }
        recentSuggestions = [...recentSuggestions, ...items.map(item => item.id)].slice(-9);
        localStorage.setItem(SUGGESTION_KEY, JSON.stringify(recentSuggestions));
    } catch { /* 网络异常时保留静态默认卡片 */ }
}

chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        byId("chat-form").requestSubmit();
    }
});

// “重新生成”按钮在 aiCard 内直接调用 runGeneration。

async function loadProfiles() {
    displayProfiles(await request("/api/ai/profiles"));
}

async function checkForUpdate() {
    const status = byId("update-status");
    const info = byId("update-info");
    const link = byId("update-link");
    const box = byId("update-command-box");
    const button = byId("check-update");
    info.hidden = false;
    link.hidden = true;
    box.hidden = true;
    button.disabled = true;
    status.textContent = "正在检查…";
    try {
        const data = await request("/api/update/check");
        byId("version-line").textContent = `当前版本 ${data.current}`;
        if (!data.enabled) {
            status.textContent = "当前为个人部署，未开启自动更新检查。";
        } else if (data.error) {
            status.textContent = data.error;
        } else if (data.available) {
            status.textContent = `发现新版本 ${data.latest}，当前 ${data.current}。`;
            if (data.url) { link.href = data.url; link.hidden = false; }
            if (data.command) { byId("update-command").textContent = data.command; box.hidden = false; }
        } else {
            status.textContent = `已是最新版本 ${data.latest}。`;
        }
    } catch (error) {
        status.textContent = "检查失败：" + error.message;
    } finally {
        button.disabled = false;
    }
}

function showPreferences(panel) {
    if (narrow.matches) {
        byId("phone-settings-content").append(settingsLayout);
        setSidebar(false);
        showView("settings");
    }
    if (panel === "models" && !settingsDialog.dataset.loaded) {
        settingsDialog.dataset.loaded = "true";
        byId("add-profile").disabled = true;
        byId("profile-error").textContent = "";
        loadProfiles().catch(error => {
            byId("profile-error").textContent = error.message;
        }).finally(() => { byId("add-profile").disabled = !profiles; });
    }
    if (panel === "about") checkForUpdate();
    for (const button of settingsLayout.querySelectorAll("[data-panel]")) {
        const active = button.dataset.panel === panel;
        button.setAttribute("aria-current", String(active));
        byId(button.dataset.panel).hidden = !active;
    }
    if (!narrow.matches && !settingsDialog.open) {
        byId("settings-error").textContent = "";
        overlayMotion.openDialog(settingsDialog);
    }
}
narrow.addEventListener("change", () => {
    if (narrow.matches && settingsDialog.open) {
        const panel = settingsLayout.querySelector("[aria-current=true]").dataset.panel;
        overlayMotion.closeDialog(settingsDialog, true);
        showPreferences(panel);
    } else if (!narrow.matches) {
        settingsDialog.append(settingsLayout);
        if (!byId("settings-view").hidden) showView("collection");
    }
});
byId("preferences").onclick = () => showPreferences("reading");
byId("close-preferences").onclick = () => overlayMotion.closeDialog(settingsDialog);
byId("check-update").onclick = () => checkForUpdate();

// 更新公告：版本变化时首次打开自动弹出，关闭后可在「关于」里再次查看。
const NOTES_SEEN_KEY = "phrasevault.release-notes-seen";
const notesDialog = byId("release-notes-dialog");
const notesBody = byId("release-notes-body");

async function showReleaseNotes() {
    try {
        const data = await request("/api/release-notes");
        notesBody.innerHTML = renderMarkdown(data.notes || "_暂无更新说明_");
        overlayMotion.openDialog(notesDialog);
    } catch { /* 公告读取失败不打扰正常使用 */ }
}

byId("view-release-notes").onclick = () => showReleaseNotes();
byId("close-release-notes").onclick = () => overlayMotion.closeDialog(notesDialog);
byId("release-notes-ok").onclick = () => overlayMotion.closeDialog(notesDialog);

async function maybeShowReleaseNotes() {
    try {
        const data = await request("/api/release-notes");
        if (localStorage.getItem(NOTES_SEEN_KEY) === data.version) return;
        notesBody.innerHTML = renderMarkdown(data.notes || "_暂无更新说明_");
        localStorage.setItem(NOTES_SEEN_KEY, data.version);
        overlayMotion.openDialog(notesDialog);
    } catch { /* 公告读取失败不打扰正常使用 */ }
}
maybeShowReleaseNotes();
byId("copy-update-command").onclick = async () => {
    const text = byId("update-command").textContent;
    try {
        await navigator.clipboard.writeText(text);
        notify("更新命令已复制。");
    } catch (error) {
        notify("复制失败，请手动选中命令复制。");
    }
};
for (const button of settingsLayout.querySelectorAll("[data-panel]")) {
    button.onclick = () => showPreferences(button.dataset.panel);
}
settingsDialog.addEventListener("close", () => {
    closeProfileEditor();
    delete settingsDialog.dataset.loaded;
});

byId("settings-cancel").addEventListener("click", closeProfileEditor);

settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(settingsForm));
    fields.profile_id = editingId;
    if (!fields.api_key) delete fields.api_key;
    byId("settings-save").disabled = true;
    try {
        const state = await request("/api/ai/config", JSON.stringify(fields));
        displayProfiles(state);
        closeProfileEditor();
    } catch (error) {
        byId("settings-error").textContent = error.message;
    } finally {
        byId("settings-save").disabled = false;
    }
});

byId("test-model").addEventListener("click", async () => {
    const fields = Object.fromEntries(new FormData(settingsForm));
    fields.profile_id = editingId;
    if (!fields.api_key) delete fields.api_key;
    const button = byId("test-model");
    button.disabled = true;
    byId("settings-error").textContent = "正在测试连接…";
    try {
        const response = await fetch("/api/ai/test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fields),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        byId("settings-error").textContent = `连接成功：${data.model}`;
    } catch (error) {
        byId("settings-error").textContent = error.message;
    } finally {
        button.disabled = false;
    }
});

async function showView(view) {
    const isAi = view === "ai";
    const pages = ["collection", "ai", "studio", "settings"];
    const previous = pages.find(name => !byId(name + "-view").hidden);
    if (previous !== view) document.dispatchEvent(new CustomEvent("lumora:view-leave", {detail: previous}));
    for (const name of pages) {
        byId(name + "-view").hidden = name !== view;
        byId("view-" + name)?.setAttribute("aria-current", String(name === view));
    }
    byId("collection-nav").hidden = view !== "collection";
    byId("ai-nav").hidden = !isAi;
    if (view === "studio") window.Lumora.openStudio();
    if (previous !== view) document.dispatchEvent(new CustomEvent("lumora:view-enter", {detail: view}));
    if (isAi) {
        loadSuggestions();
        await loadConversations().catch((error) => notify(error.message));
        if (!aiConfigured) {
            try {
                await loadProfiles();
            } catch { /* 配置读取失败时发送环节会给出明确错误 */ }
            if (!aiConfigured) notify("请先在「模型设置」中配置模型连接。");
        }
        if (!narrow.matches && !byId("ai-view").hidden) chatInput.focus();
    }
}

byId("view-collection").addEventListener("click", () => showView("collection"));
byId("view-ai").addEventListener("click", () => showView("ai"));
for (const button of document.querySelectorAll("#quick-nav button")) {
    button.addEventListener("click", () => showView(button.dataset.view));
}
document.addEventListener("lumora:view-enter", event => {
    for (const button of document.querySelectorAll("#quick-nav button")) {
        button.setAttribute("aria-current", String(button.dataset.view === event.detail));
    }
});
window.Lumora.showView = showView;
window.Lumora.askCoach = async text => {
    if (generating || chatInput.value.trim() || activeRefs.length) {
        notify("请先完成 AI 学习中的对话或清空草稿和引用。");
        return;
    }
    byId("new-chat").click();
    await showView("ai");
    sendMessage(text);
};

loadProfiles().catch(() => {});
})();
