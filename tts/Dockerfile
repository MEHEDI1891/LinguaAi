FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/data/huggingface \
    VOICE_DATA_DIR=/data \
    AUDIO_TEMP_DIR=/tmp/linguaai-audio \
    GRADIO_ANALYTICS_ENABLED=False

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY app.py download_voices.py ./
RUN useradd --create-home --uid 10001 --no-user-group voice \
    && mkdir -p /data \
    && chown -R voice /app /data

USER voice
EXPOSE 5000
CMD ["sh", "-c", "python download_voices.py || true; exec uvicorn app:app --host 0.0.0.0 --port 5000 --workers 1"]
