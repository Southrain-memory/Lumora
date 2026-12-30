# ✨ Lumora v1.3.1 更新公告

一次小修复，纠正模型图标与桌面端按钮高亮的两处体验问题。

## 🤖 模型图标改用官方图标

此前 DeepSeek 等模型的图标为自行设计的字母徽章，现改为对应厂商的**官方彩色图标**（取自 MIT 许可的 Lobe Icons，随仓库本地提供，不请求外部图标站），覆盖 DeepSeek、Claude、OpenAI、Gemini、智谱 GLM、Kimi、豆包、文心、MiniMax、Meta、Mistral、Grok；Qwen 沿用官方六瓣结 SVG。

## 🖥️ 桌面端快捷列悬停反馈

侧栏收起后的快捷视图列与展开按钮，悬停时改用与右上角按钮一致的玉色光晕渐变反馈（鼠标跟随透镜 + 渐变绿底 + 上浮），并修复当前视图按钮悬停无反馈的问题。

## 🐳 容器图标

Dockerfile 增加 `dev.orbstack.icon` 标签，在 OrbStack 等工具中显示 Lumora 应用图标，不再回退为 GitHub 账号头像。
