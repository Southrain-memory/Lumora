<div align="center">

<img src="web/lumora-mark-192.png" alt="Lumora" width="96">

# ✨ Lumora

**本地优先的英语表达收藏、AI 导师与间隔重复训练工作台**

把地道英文收进自己的库，在对话和练习里反复调用，再把学到的新表达收藏回来，形成「收藏 → 运用 → 再收藏」的闭环 🔄

[![License: MIT](https://img.shields.io/badge/License-MIT-176354.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-176354.svg)](https://www.python.org/)
[![SQLite](https://img.shields.io/badge/Storage-SQLite-176354.svg)](https://www.sqlite.org/)
[![Local First](https://img.shields.io/badge/Privacy-Local%20First-176354.svg)](#数据与隐私)

🖼️ [界面预览](#界面预览) · 🚀 [快速开始](#快速开始) · 📖 [功能详解](#功能详解) · ⚙️ [部署与更新](#部署与更新)

</div>

Lumora 由 Python 标准库后端、SQLite 与原生 JavaScript 前端构成，没有前端构建步骤，也没有第三方 Web 框架。所有收藏、训练记录与对话都保存在运行者自己的机器上，模型 API Key 只留在服务端，不随页面下发；软件本身不提供托管服务，也不收集任何数据 🔒

## 💡 为什么是 Lumora

多数英语学习工具把「查词」和「背诵」割裂开：查到的表达散落在聊天记录里，背过的单词又和实际语境脱节。Lumora 把四件事接成一条可循环的链路——收藏地道表达、让 AI 基于你的真实收藏库讲解和举例、用四种训练模式把它们练到会用、再把练习反馈里的新表达收回来。数据始终在你手里，离线也能浏览与检索收藏，AI 功能则接入你自己选择的任意 OpenAI 兼容模型 🧠

| 能力 | 说明 |
| --- | --- |
| 📚 表达收藏 | 日期树归档、全文搜索、规范化去重、对话来源追溯、JSON 备份恢复 |
| 🤖 AI 英语导师 | 流式 Markdown 对话、多模型切换、划词收藏与详解、批量提取表达 |
| 🔗 个人表达库感知 | 六个只读检索工具、引用编号校验、`@` 引用范围、自动关联历史表达 |
| 🎯 Learning Studio | 主动回忆 / 语境迁移 / 表达辨析 / 自由表达，结构化出题评分、Lv.1–5 与间隔重复 |
| 📱 双端体验 | 桌面分屏与手机卡片流，玉色玻璃拟态，支持 `prefers-reduced-motion` |
| 🐳 易于自托管 | 纯标准库 + 单文件 Docker 镜像，一条命令安装与更新 |

## 🖼️ 界面预览

桌面端三视图：收藏分屏、AI 学习、训练工作台 💻

| 📚 收藏表达 | 💬 AI 学习 | 🎯 学习工作台 |
| --- | --- | --- |
| ![收藏表达](docs/screenshots/01-library.png) | ![AI 学习](docs/screenshots/02-ai.png) | ![学习工作台](docs/screenshots/03-studio.png) |

手机端响应式布局：底部悬浮导航、阅读态收起输入区、2×2 模式卡 📱

| 📚 移动端收藏 | 💬 移动端 AI | 🎯 移动端训练 |
| --- | --- | --- |
| ![移动端收藏](docs/screenshots/04-mobile-library.png) | ![移动端 AI](docs/screenshots/05-mobile-ai.png) | ![移动端训练](docs/screenshots/06-mobile-studio.png) |

## 🚀 快速开始

Lumora 以 Docker 镜像分发，部署本身只需**一条命令**；唯一前提是机器上已安装并启动 Docker（装一次即可，之后无需再管）🐳

**第 1 步 · 安装 Docker**（已安装可跳过）

- 🪟 Windows / 🍎 macOS：下载安装 [Docker Desktop](https://www.docker.com/products/docker-desktop/)，装完打开应用即可（默认开机自启）。
- 🐧 Linux：执行官方一键脚本，并把当前用户加入 `docker` 组以免每次加 `sudo`：

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # 重新登录后生效
```

**第 2 步 · 一条命令启动 Lumora**（无需克隆仓库、无需 Python、无需改任何文件，任意目录执行）：

```bash
curl -fsSL https://raw.githubusercontent.com/Southrain-memory/Lumora/main/deploy/install.sh | bash
```

脚本会自动拉取 GHCR 镜像（支持 x86-64 与 arm64）、创建数据卷 `lumora-data`、启动容器并打印访问地址。**以后升级只需再次执行同一条命令**——它会拉取最新版镜像并重建容器，而数据保存在 `lumora-data` 卷里，收藏、训练与对话都不会丢失 💾

**服务会一直在后台运行，关掉浏览器不会停止它** ⚙️：浏览器只是客户端，真正提供服务的是独立的后端进程，数据也存在服务端 SQLite 中，关闭标签页或浏览器只断开连接，下次打开仍连到同一端口和同一份数据；空闲时只占一个监听端口与少量内存，不做后台轮询。`127.0.0.1` 是回环地址，只监听各自本机，每个用户都在自己的机器上运行一份独立实例，其他设备无法通过网络直接访问这个端口。

按上面的步骤部署完即已具备开机自启，无需额外配置，这由两层机制共同保证：一键脚本用 `docker run -d --restart unless-stopped` 启动容器（`--restart unless-stopped` 表示只要 Docker 守护进程启动就会自动拉起该容器，除非你手动 `docker stop` 过它），而第 1 步安装的 Docker 默认已开启自身开机自启（Docker Desktop 默认随系统启动；Linux 官方脚本执行 `systemctl enable --now docker.service`）。因此开机后 Docker 先启动、再自动拉起容器，`127.0.0.1:18467` 随即就绪。需要知情的是三种不会自启的情况：手动执行过 `docker stop lumora` 后重启不会自动拉起（需 `docker start lumora` 或重跑安装命令）；安装 Docker 时用了 `--no-autostart` 或在 Docker Desktop 里关闭了开机自启；以及关机或断电期间服务本就不运行。可用 `docker ps` 或 `curl http://127.0.0.1:18467/health` 查看运行状态，用 `docker stop lumora` 停止、`docker start lumora` 启动。

打开 `http://127.0.0.1:18467/`，进入「设置 → 模型」填写你自己的 API Base URL、API Key 与 Model ID 即可启用 AI 功能 ✨；收藏与训练管理无需模型即可使用。若不想执行远程脚本，也可以克隆仓库后用 Docker Compose 部署：`docker compose -f deploy/docker-compose.yml up -d --build`，具体见[部署与更新](#部署与更新)。

不用 Docker 时，只要 Python 3.10+，在项目目录运行 `python3 -B web_app.py` 即可，默认监听 `127.0.0.1:18467`。可按需设置 `LUMORA_HOST`、`LUMORA_PORT`、`LUMORA_DATA_DIR`、`LUMORA_CONFIG`、`LUMORA_ALLOWED_HOSTS` 等环境变量，详见[部署与更新](#部署与更新)。历史 PySide6 桌面版保留在 `app.py`，本机装有 PySide6 时可用 `./start.sh` 启动，但它不含 AI 与训练入口，完整功能以网页版为准 ⚠️

## 📖 功能详解

### 📚 收藏表达

点击「新增表达」填写英文，中文释义与用法笔记可留空；收藏时间、最后修改时间与对话来源自动记录。列表按收藏日期倒序分组，展开侧栏的年、月、日三级目录可定位到任意一天；全局搜索覆盖英文、释义与笔记，空格分词按 AND 匹配、大小写不敏感，`Ctrl+K` 聚焦 🔍。≥1050px 时左列表右详情分屏，桌面侧栏还可拖拽调整宽度；其余宽度切换为卡片流。每条表达可复制、编辑、删除，编辑保留原 `created_at` 与原 `source`。「设置 → 数据」可导出只含收藏的 `Lumora-backup.json`，或包含收藏、训练记录与全部对话的 `Lumora-full-backup.json`，恢复前严格校验后分库事务替换，同时兼容旧 PhraseVault 备份 💾

### 🤖 AI 英语导师

内置聊天界面通过本机后端代理访问任意 OpenAI 兼容模型，API Key 只保存在服务端 `ai_config.json`（权限 0600）🔑。支持多模型 Profile 切换、模型发现、流式 Markdown 渲染、新建与删除对话、停止生成、继续生成、重新生成，以及可编辑的 System Prompt——默认设定是一位用中文讲解地道搭配、语块与句法、兼顾雅思口语的英语导师 👩‍🏫

在同一条消息内选中英文会弹出划词工具条：「收藏」调用当前模型整理释义、用法与迁移例句（用户手改字段不被覆盖），笔形按钮可全程离线手动收藏，「详解」「拓展」「翻译」只向模型提供本次任务与选区、不污染主对话历史 ✏️。点击完整回答下的「提取表达」可批量整理候选，去重后事务写入。来自对话的收藏在 `notes.source` 中保留对话与消息编号及上下文片段，可在收藏列表展开「对话来源」🔗

### 🔗 个人表达库感知

AI 学习可查询你的收藏库来回答问题，所有检索由后端执行，模型只能调用六个只读工具（搜索表达、按日期取表达、最近收藏、表达详情、查重、库统计），不能执行任意 SQL，也不能修改或删除收藏 🛡️。回答基于真实数据库查询，查不到会如实说明；每条注入模型的收藏由后端登记 `[n]` 编号，模型编造的编号在落库前剔除，回答下方的引用标签点击即可跳回收藏并高亮 ✅。若对应收藏之后被删除或替换，历史回答里的引用会显示为失效样式且不可跳转，不会误跳到 ID 复用后的新收藏。

- 🗣️ **自然语言查询**：「今天收藏了哪些」「最近一周关于信任的表达」「我有没有收藏过 put faith in」「我一共收藏了多少条」，支持相对日期与指定范围。
- 🔗 **自动关联**：普通聊天时模型可主动检索同核心词的不同搭配、近义或易混淆表达，输入框右下角链条图标可随时关闭。
- 📌 **`@` 引用**：把今日收藏、最近七天、指定日期范围、选中的表达或整个表达库带入本次提问；「全部表达库」只授予检索权限，不把整库塞进上下文。
- ⚖️ **检索边界**：单次默认 10 条、最多 30 条，每轮最多 5 次工具调用，知识库上下文预算默认 4096 tokens；参数在接口层严格校验，检索失败或模型不支持工具调用时自动退回普通对话。

### 🎯 Learning Studio 学习工作台

从侧栏进入。每次只出一道题，交卷后一次性生成评价与教学反馈，打开工作台、切换范围、查看历史与提示均在本地完成。支持按今日、最近七天、指定起止日、手动勾选、尚未练习、掌握较低、推荐或全部收藏筛选，可选 1–20 题、超出循环取材 📝

| 模式 | 训练方式 |
| --- | --- |
| 🧠 主动回忆 | 读中文情境回忆英文，按需看语用提示、首字母或参考；分别判断语义、自然度与目标用法 |
| 🔄 语境迁移 | 换新场景运用目标表达，带入近期同目标题面以减少重复 |
| ⚖️ 表达辨析 | 选择 / 对比 / 开放三题型，先检索相关表达再挑选真正易混者配对 |
| ✍️ 自由表达 | 围绕最多三个目标作答，可选雅思口语场景；无提示题不显示目标与参考 |

出题与评分通过 `response_format: json_schema` 严格结构化，校验字段集合、类型、证据逐字引用与答案不可泄露；「正确使用」的目标语块还会复核证据是否真实包含该表达（支持词干与不规则动词变化），证据对不上会自动降级为「未使用」，不计入掌握度提升。掌握度按已完成练习实时重算为 Lv.1–5，回顾间隔依次为 1、2、4、7、14 天 📈；推荐排序综合等级、未练习、新收藏、错误与逾期程度，多次辨析混淆优先推荐辨析，全程只在本地计算，模型看不到整个库或完整历史。反馈里的补充表达可确认后入库，也可带着题目、回答与反馈一键「去 AI 学习追问」💬

## 🔒 数据与隐私

Lumora 是单用户、本地优先工具，数据全部落在运行者自己的机器 🏠：

| 文件 | 内容 |
| --- | --- |
| `expressions.sqlite3` | 收藏表达（`expressions` 表）与训练记录（`practice` 表） |
| `ai.sqlite3` | 对话与消息，与收藏库分离 |
| `ai_config.json` | 模型地址与 API Key，权限 0600，仅存于服务端 |

| `Lumora-full-backup.json` | **完整备份**：`expressions` 收藏、`practice` 训练记录、`conversations` 与 `chat_messages` 全部对话（`version: 2`） |
| `Lumora-backup.json` | **仅收藏备份**：只含 `expressions` 收藏（含来源片段），不含训练记录与对话（`version: 1`，兼容旧 PhraseVault 备份） |

恢复时会先完整校验再分库事务替换，非法或残缺的备份会被拒绝且不改动现有数据。整机迁移也可直接关闭服务后复制整个数据目录 📦

Lumora **没有账号系统**，任何能访问到页面的人都能读写同一份数据、使用同一个模型配置。因此不要直接把 `LUMORA_HOST=0.0.0.0` 暴露公网，应通过带 HTTPS 与访问控制的反向代理（或 Tailscale 等私有网络）提供访问，并仅把对外域名加入 `LUMORA_ALLOWED_HOSTS`；Host/Origin 白名单默认只放行本机，用于防止 DNS 重绑定 ⚠️

## ⚙️ 部署与更新

环境变量均可选，默认即本机可用：

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `LUMORA_HOST` | 监听地址 | `127.0.0.1` |
| `LUMORA_PORT` | 监听端口 | `18467` |
| `LUMORA_DATA_DIR` | 数据目录 | `XDG_DATA_HOME` 或 `~/.local/share` 下的 `PhraseVault` |
| `LUMORA_CONFIG` | 模型配置文件路径 | 项目目录下 `ai_config.json` |
| `LUMORA_ALLOWED_HOSTS` | 额外放行的对外 Host，逗号分隔 | 空（仅本机） |
| `LUMORA_UPDATE_REPO` | 更新检查的 `owner/repo` | 空（关闭） |
| `LUMORA_UPDATE_COMMAND` | 展示给部署者的更新命令 | `curl -fsSL https://raw.githubusercontent.com/Southrain-memory/Lumora/main/deploy/install.sh \| bash`（一键脚本部署）<br>Docker Compose 部署时为 `docker compose -f deploy/docker-compose.yml pull && docker compose -f deploy/docker-compose.yml up -d --force-recreate` |

推送 `v*` 标签时，`.github/workflows/release.yml` 会运行单测、构建 amd64 + arm64 多架构镜像推送到 GHCR 并创建 Release 🚀。一键脚本部署者执行快速开始里的同一条命令即完成升级；Docker Compose 部署者执行 `docker compose -f deploy/docker-compose.yml pull && docker compose -f deploy/docker-compose.yml up -d --force-recreate`（本地构建改用 `--build`），源码部署可执行 `./deploy/update.sh` 拉取并重启服务。配置 `LUMORA_UPDATE_REPO` 后，网页端「设置 → 关于」会只读检查 GitHub 最新 Release，发现新版本时显示版本号与可复制的更新命令；检查失败静默，留空即关闭。Linux 桌面开机自启可参考 `deploy/launch_web.sh.example` 与 `deploy/lumora.desktop.example` 🖥️

## 📁 项目结构

```text
web_app.py          Web 服务主入口：路由、SSE、Host/Origin/CSP 校验、更新检查
ai.py               模型配置、上下文裁剪、对话存储、多轮工具循环与流式代理
knowledge.py        六个只读检索工具与 CitationLedger 引用编号校验
studio.py           训练出题、评分校验、掌握状态重算与推荐
backup.py           完整备份导出、严格校验与分库恢复（version 2）
storage.py          收藏库稳定层与 JSON 备份恢复
app.py              历史 PySide6 桌面版（复用同一收藏库）
web/                原生 JS / CSS 前端，无构建步骤
deploy/             install.sh 一键安装升级、Dockerfile、docker-compose.yml、update.sh、桌面启动模板
docs/screenshots/   README 界面展示图
.github/workflows/  打标签自动构建与发布
```

## 🧪 测试

在项目目录运行 `python3 -m unittest -v test_studio`（或 `.venv/bin/python -m unittest -v test_studio`），测试使用临时 SQLite 文件，不碰真实数据，无需安装任何第三方依赖 ✅。历史桌面版测试 `test_phrasevault.py` 需要 PySide6，仅用于 `app.py` 开发，普通用户不必运行；`python3 review_studio.py` 会向当前配置的模型发送五组固定审核样例并打印结果，不写入学习历史。语法检查：`python3 -m py_compile web_app.py ai.py backup.py studio.py knowledge.py storage.py`。

## 📄 许可

MIT License，详见 [LICENSE](LICENSE)。前端使用的 `marked.min.js` 与 `purify.min.js`、模型品牌图标（[Lobe Icons](https://github.com/lobehub/lobe-icons)）分别遵循各自上游的 MIT 许可 🤝
