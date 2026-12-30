#!/usr/bin/env bash
# Lumora 一键安装 / 升级脚本。
# 重复执行同一条命令即完成升级，收藏、训练与对话保存在 Docker 卷 lumora-data 中，不会丢失。
# 用法：curl -fsSL https://raw.githubusercontent.com/Southrain-memory/Lumora/main/deploy/install.sh | bash
set -euo pipefail

IMAGE="ghcr.io/southrain-memory/lumora:latest"
NAME="lumora"
VOLUME="lumora-data"
PORT="18467"
UPDATE_CMD='curl -fsSL https://raw.githubusercontent.com/Southrain-memory/Lumora/main/deploy/install.sh | bash'

if ! command -v docker >/dev/null 2>&1; then
  echo "未检测到 Docker，请先安装：https://docs.docker.com/get-docker/" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker 服务未运行或无访问权限；Linux 下可尝试 sudo bash，或把当前用户加入 docker 组。" >&2
  exit 1
fi

echo "==> 拉取镜像 $IMAGE"
docker pull "$IMAGE"

if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  echo "==> 移除旧容器 ${NAME}（数据卷 $VOLUME 保留）"
  docker rm -f "$NAME" >/dev/null
fi

echo "==> 启动容器 $NAME"
docker run -d \
  --name "$NAME" \
  --restart unless-stopped \
  -p "${PORT}:${PORT}" \
  -v "${VOLUME}:/data" \
  -e LUMORA_HOST=0.0.0.0 \
  -e LUMORA_UPDATE_REPO=Southrain-memory/Lumora \
  -e "LUMORA_UPDATE_COMMAND=$UPDATE_CMD" \
  "$IMAGE" >/dev/null

echo ""
echo "Lumora 已就绪：http://127.0.0.1:${PORT}/"
echo "进入「设置 → 模型」填写你的 API Base URL、API Key 与 Model ID 即可启用 AI 功能；收藏与训练无需模型即可使用。"
echo "数据保存在 Docker 卷 ${VOLUME}；以后升级只需再次执行同一条命令。"
