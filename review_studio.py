"""Run explicitly with python3 review_studio.py. Uses the configured model, writes no records."""

from time import monotonic
from studio import grade

# Fixed English teaching cases with manually specified expectations, independent of the model.
cases = [
    (
        "你会在有新消息时及时通知同学。",
        "I'll keep you posted.",
        "I'll keep you posted.",
        "正确",
        "自然",
        "正确使用",
    ),
    (
        "你会在有新消息时及时通知同学。",
        "I'll keep you posted.",
        "I'll keep you updated.",
        "正确",
        "自然",
        "未使用",
    ),
    (
        "你要等实际情况明朗再决定。",
        "I'll play it by ear.",
        "I'll play it by my ear.",
        "正确",
        "不自然",
        "使用有误",
    ),
    (
        "会议快结束了，你希望大家的理解一致。",
        "I want everyone to be on the same page.",
        "Let's make sure we're all on the same page.",
        "正确",
        "自然",
        "正确使用",
    ),
    (
        "请承诺有进展时会通知对方。",
        "I'll keep you posted.",
        "I can't promise I'll tell you anything.",
        "偏离",
        "自然",
        "未使用",
    ),
]

if __name__ == "__main__":
    for task, target, answer, semantic, natural, use in cases:
        start = monotonic()
        lesson = dict(
            task=task, reference=target, mode="recall", scene="日常生活", targets=[dict(english=target)]
        )
        r = grade(lesson, answer, lambda: False)
        actual = (r["semantic"], r["natural"], r["evidence"][0]["use"])
        print(
            answer,
            round(monotonic() - start, 2),
            actual,
            actual == (semantic, natural, use),
            r["errors"],
            r["alternative"],
            r["feedback"],
            flush=True,
        )
