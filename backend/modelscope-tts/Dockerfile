FROM modelscope-registry.cn-beijing.cr.aliyuncs.com/modelscope-repo/python:3.10

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple \
    XIAOZHI_TTS_MODEL_DIR=/mnt/workspace/models \
    HOJO_TTS_SOURCE=/opt/hojo/Hojo-TTS-Light-40M \
    XIAOZHI_TTS_ENGINE=edge

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libsndfile1 ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
COPY provider_registry.py .
COPY provider_gateway.py .
COPY test_provider_gateway.py .
COPY test_provider_registry.py .
COPY test_reference_analysis.py .
COPY test_video_jobs.py .
COPY test_media_generation.py .
COPY merchant_pipeline.py .
COPY start.sh .
RUN chmod +x /app/start.sh
EXPOSE 7860
CMD ["/app/start.sh"]
