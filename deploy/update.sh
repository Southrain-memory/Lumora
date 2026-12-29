#!/usr/bin/env bash
# 源码部署的一键更新脚本：拉取最新代码并重启服务。
# 用法：在仓库根目录执行 ./deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -d .git ]; then
    git pull --ff-only
else
    echo "当前目录不是 git 仓库，请手动下载新版源码。" >&2
    exit 1
fi

if command -v systemctl >/dev/null 2>&1 && systemctl --user is-active --quiet phrasevault-web.service; then
    systemctl --user restart phrasevault-web.service
    echo "已更新并重启 phrasevault-web.service"
else
    echo "代码已更新，请重启你的 Lumora 服务（Docker 部署请用 docker compose pull && docker compose up -d）。"
fi
