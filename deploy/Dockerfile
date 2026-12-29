FROM python:3.11-slim

WORKDIR /app
COPY . /app/

# 数据与模型配置都放在 /data 卷里，容器重建不丢失
ENV XDG_DATA_HOME=/data \
    LUMORA_CONFIG=/data/PhraseVault/ai_config.json \
    LUMORA_HOST=0.0.0.0 \
    LUMORA_PORT=18467 \
    PYTHONUNBUFFERED=1

VOLUME /data
EXPOSE 18467

CMD ["python3", "-B", "web_app.py"]
