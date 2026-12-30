"""AI 对话空态推荐：本地统计收藏与提问偏好，结合随机扰动每次给出不同建议。"""
import random
import re
from collections import Counter

# 静态候选池：keywords 用二字中文词或英文单词，与提取出的主题词匹配加权。
TEMPLATES = [
    {"id": "t-understand", "icon": "quote", "title": "理解表达",
     "preview": "It slipped my mind. 怎么用？",
     "prompt": "“It slipped my mind.” 是什么意思？请结合日常场景举两个例子。",
     "keywords": ["意思", "含义", "用法", "例句", "解释", "mean", "meaning"]},
    {"id": "t-spoken", "icon": "talk", "title": "地道口语",
     "preview": "“到时候再看吧”怎么说？",
     "prompt": "朋友约我周末出去，我想说「到时候再看吧」，用英语怎么说比较自然？",
     "keywords": ["口语", "自然", "地道", "日常", "对话", "怎么说", "natural", "spoken"]},
    {"id": "t-polish", "icon": "pen", "title": "润色句子",
     "preview": "I very like this idea.",
     "prompt": "请帮我把这句话改得更自然，并解释修改的原因：I very like this idea.",
     "keywords": ["润色", "修改", "语法", "自然", "纠正", "polish", "grammar", "correct"]},
    {"id": "t-contrast", "icon": "link", "title": "辨析近义",
     "preview": "两个「看起来差不多」的说法差在哪？",
     "prompt": "请辨析 look forward to 和 expect 在用法与语气上的差别，各举一个例句。",
     "keywords": ["区别", "辨析", "差别", "近义", "对比", "difference", "versus"]},
    {"id": "t-collocation", "icon": "book", "title": "搭配语块",
     "preview": "一个动词能配哪些名词？",
     "prompt": "我想把「承担责任」说得地道，请给出 3 个常用动词搭配并说明语域差别。",
     "keywords": ["搭配", "语块", "短语", "动词", "collocation", "chunk"]},
    {"id": "t-scene", "icon": "spark", "title": "场景迁移",
     "preview": "同一句话，换到会议里怎么说？",
     "prompt": "我想在英文工作会议里礼貌地表达「我不同意，但想先听听你的理由」，怎么说得体？",
     "keywords": ["场景", "会议", "商务", "邮件", "面试", "职场", "meeting", "business", "email"]},
    {"id": "t-ielts", "icon": "talk", "title": "雅思口语",
     "preview": "Part 2 描述一次难忘经历",
     "prompt": "雅思口语 Part 2 让我描述一次难忘的旅行，请给我一段自然高分的回答思路和常用表达。",
     "keywords": ["雅思", "口语", "考试", "ielts", "part"]},
    {"id": "t-translate", "icon": "pen", "title": "中文转地道英文",
     "preview": "「我最近忙得团团转」",
     "prompt": "「我最近忙得团团转」用英语怎么说最自然？请给出 3 种不同正式度的说法。",
     "keywords": ["翻译", "中文", "怎么说", "地道", "translate"]},
    {"id": "t-review", "icon": "quote", "title": "复盘收藏",
     "preview": "把最近收藏串成一段话",
     "prompt": "请基于我最近收藏的表达，写一小段连贯的英文对话把它们用起来，并标注每处用法。",
     "keywords": ["收藏", "复盘", "复习", "整理", "review", "recent"]},
]

STOP_EN = {
    "the", "and", "for", "with", "that", "this", "from", "have", "will", "your",
    "you", "are", "was", "were", "not", "but", "can", "could", "would", "should",
    "into", "about", "like", "just", "they", "them", "their", "what", "when",
    "where", "which", "who", "how", "why", "been", "being", "does", "did", "done",
    "its", "our", "out", "off", "over", "under", "then", "than", "also", "very",
    "more", "most", "some", "any", "all", "one", "two", "too", "get", "got",
}
STOP_ZH = set("的了是在有和不这那一个我们你他她它们就也都得很会把被让给从到对与及或但而如果因为所以")


def _tokens(text):
    """提取英文实词与中文二字词，作为主题偏好的粗糙信号。"""
    words = [w for w in re.findall(r"[a-z]{3,}", text.lower()) if w not in STOP_EN]
    grams = []
    for seg in re.findall(r"[\u4e00-\u9fff]+", text):
        for i in range(len(seg) - 1):
            gram = seg[i:i + 2]
            if not any(ch in STOP_ZH for ch in gram):
                grams.append(gram)
    return words + grams


def _interests(store, chat):
    favorite = Counter()
    asked = Counter()
    for entry in store.entries():
        meaning, usage = entry.note_parts
        favorite.update(_tokens(entry.english + " " + meaning + " " + usage))
    for (content,) in chat.db.execute("SELECT content FROM chat_messages WHERE role = 'user'"):
        asked.update(_tokens(content))
    return favorite, asked


def _dynamic_templates(store, favorite, asked):
    """用真实收藏与提问里的高频词生成动态候选，让推荐真正贴合当前用户。"""
    entries = store.entries()
    candidates = []
    # 最近收藏优先，其次按主题词热度，挑最多 4 条真实表达出题。
    ranked = sorted(entries, key=lambda e: (
        sum(favorite.get(w, 0) for w in _tokens(e.english)),
        e.created_at,
    ), reverse=True)
    for entry in ranked[:4]:
        english = entry.english.strip()
        if not english or len(english) > 120:
            continue
        score = 1 + sum(favorite.get(w, 0) + asked.get(w, 0) for w in _tokens(english))
        base = f"expr-{entry.id}"
        candidates.append({
            "id": base + "-meaning", "icon": "quote", "title": "理解表达",
            "preview": f"{english} 怎么用？",
            "prompt": f"“{english}” 是什么意思？请结合日常场景举两个例子。",
            "score": score,
        })
        candidates.append({
            "id": base + "-use", "icon": "talk", "title": "用在对话里",
            "preview": f"把 {english} 用起来",
            "prompt": f"我想在真实对话里自然用上 “{english}”，请给两个贴切例句并说明使用场景。",
            "score": score * 0.85,
        })
    # 提问里反复出现的主题词，生成「围绕主题扩展」候选。
    for word, count in asked.most_common(3):
        if count < 2:
            continue
        candidates.append({
            "id": f"topic-{word}", "icon": "spark", "title": "围绕主题扩展",
            "preview": f"多练练「{word}」相关表达",
            "prompt": f"围绕「{word}」这个主题，请整理 4 个地道英文表达，说明搭配和语气差别并各举一例。",
            "score": count * 1.2,
        })
    return candidates


def build_suggestions(store, chat, exclude=(), count=3, rng=None):
    """返回 3 条推荐；exclude 为最近展示过的 id，用于避免连续重复。"""
    rng = rng or random
    favorite, asked = _interests(store, chat)
    weights = favorite + asked
    excluded = set(exclude)

    pool = []
    for template in TEMPLATES:
        score = 1.0 + sum(weights.get(word, 0) for word in template["keywords"])
        pool.append({**{k: template[k] for k in ("id", "icon", "title", "preview", "prompt")},
                     "score": score})
    pool.extend(_dynamic_templates(store, favorite, asked))

    available = [item for item in pool if item["id"] not in excluded] or pool
    chosen = []
    used_icons = set()
    for _ in range(min(count, len(available))):
        # 偏好权重 + 随机扰动，并轻微抑制已出现的图标，保证三条尽量多样。
        def weight(item):
            icon_penalty = 0.55 if item["icon"] in used_icons else 1.0
            return max(0.05, item["score"] * icon_penalty) * (0.6 + 0.8 * rng.random())
        pick = rng.choices(available, weights=[weight(item) for item in available], k=1)[0]
        chosen.append({k: pick[k] for k in ("id", "icon", "title", "preview", "prompt")})
        available.remove(pick)
        used_icons.add(pick["icon"])
    return chosen
