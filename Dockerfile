FROM node:24-bookworm-slim AS web
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PORT=7860 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir --only-binary=:all: -r backend/requirements.txt
COPY models/ models/
RUN python -c 'import pathlib; assert all(p.stat().st_size > 1024 for p in pathlib.Path("models").glob("*.onnx*")), "Missing model weights. Run git lfs pull."'
COPY backend/*.py backend/
COPY --from=web /build/dist/ frontend/dist/
USER 1000
EXPOSE 7860
CMD ["sh", "-c", "exec uvicorn backend.app:app --host 0.0.0.0 --port \"${PORT:-7860}\" --no-access-log"]
