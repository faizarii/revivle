"""Modal deployment entrypoint for Revivle (FastAPI + React darkroom UI + CPU ONNX models).

Deploy from the repository root:
    npm --prefix app/frontend run build
    .venv/bin/modal deploy app/modal_app.py
"""

from pathlib import Path
import sys

import modal

LOCAL_ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = LOCAL_ROOT / "app" / "frontend" / "dist"
MODELS_DIR = LOCAL_ROOT / "outputs" / "models"

if modal.is_local() and not DIST_DIR.is_dir():
    raise RuntimeError(
        f"Missing compiled frontend at {DIST_DIR}. Run 'npm --prefix app/frontend run build' first."
    )

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install_from_requirements(str(LOCAL_ROOT / "app" / "requirements.txt"))
    .add_local_file(LOCAL_ROOT / "app" / "__init__.py", "/root/revivle/app/__init__.py", copy=True)
    .add_local_file(LOCAL_ROOT / "app" / "app.py", "/root/revivle/app/app.py", copy=True)
    .add_local_file(LOCAL_ROOT / "app" / "model_loader.py", "/root/revivle/app/model_loader.py", copy=True)
    .add_local_dir(DIST_DIR, "/root/revivle/app/frontend/dist", copy=True)
    .add_local_dir(MODELS_DIR, "/root/revivle/outputs/models", copy=True)
)

app = modal.App("revivle", image=image)


@app.function(
    cpu=4.0,
    memory=2048,
    scaledown_window=120,
    max_containers=2,
)
@modal.concurrent(max_inputs=16)
@modal.asgi_app(label="revivle")
def web():
    if "/root/revivle" not in sys.path:
        sys.path.insert(0, "/root/revivle")
    from app.app import app as fastapi_app

    return fastapi_app
