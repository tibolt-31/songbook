# syntax=docker/dockerfile:1
FROM python:3.12-slim-bookworm

# ffmpeg: lets yt-dlp handle any container format; deno: the JS runtime yt-dlp needs for YouTube.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libglib2.0-0 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=denoland/deno:bin-2.1.4 /deno /usr/local/bin/deno

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DATA_DIR=/data

WORKDIR /app
# exact versions (generated from requirements.txt with `uv pip compile --universal`)
COPY requirements.lock .
RUN pip install --no-cache-dir -r requirements.lock

# Bake homr's note-recognition models (~160 MB) into the image so the first
# piano song doesn't wait for a download (they live inside the homr package).
RUN homr --init

COPY app ./app
COPY config.toml .

RUN useradd --create-home --uid 1000 app \
 && mkdir -p /data && chown app:app /data
USER app

VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
