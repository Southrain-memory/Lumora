FROM python:3.11-slim

WORKDIR /app
COPY . /app/

# OrbStack 等容器工具按镜像标签显示图标；未指定时会回退到 GHCR 命名空间对应的 GitHub 账号头像。
# 白名单域名 raw.githubusercontent.com，指向仓库内已有的应用图标。
LABEL dev.orbstack.icon="https://raw.githubusercontent.com/Southrain-memory/Lumora/main/web/lumora-mark-192.png"

# 数据与模型配置都放在 /data 卷里，容器重建不丢失
ENV XDG_DATA_HOME=/data \
    LUMORA_CONFIG=/data/PhraseVault/ai_config.json \
    LUMORA_HOST=0.0.0.0 \
    LUMORA_PORT=18467 \
    PYTHONUNBUFFERED=1

VOLUME /data
EXPOSE 18467

CMD ["python3", "-B", "web_app.py"]
