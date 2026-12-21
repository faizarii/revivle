FROM node:24-bookworm-slim AS web
WORKDIR /build
COPY app/frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY app/frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PORT=7860 HOME=/tmp PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY app/requirements.txt app/
RUN pip install --no-cache-dir --only-binary=:all: -r app/requirements.txt
COPY outputs/models/ outputs/models/
RUN python -c 'import pathlib; assert all(p.stat().st_size > 1024 for p in pathlib.Path("outputs/models").glob("*.onnx*")), "Missing model weights. Run git lfs pull."'
COPY app/*.py app/
COPY --from=web /build/dist/ app/frontend/dist/
USER 1000
EXPOSE 7860
CMD ["sh", "-c", "exec uvicorn app.app:app --host 0.0.0.0 --port \"${PORT:-7860}\" --no-access-log"]
