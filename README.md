# Revivle

AI web application for repairing damaged photographs and colorizing black-and-white scans using two local CPU ONNX models behind an interactive darkroom viewer.

<p align="center">
  <img src="outputs/plots/app_main_screen.png" width="720" alt="Revivle upload screen">
</p>

## Overview

| Component | Details |
| --- | --- |
| **Stage 1 (Repair)** | Fine-tuned `NAFNet-SIDD-width32` exported to `outputs/models/stage1_repair_nafnet.onnx` |
| **Stage 2 (Colorize)** | `ResNet34-UNet` + `PatchGAN` (CIE LAB) exported to `outputs/models/stage2_colorizer_v4.onnx` |
| **Modes** | **Restore** (repair + colorize), **Repair** (grayscale only), **Colorize** (clean scans) |
| **Web App** | React 19 + Vite + Tailwind CSS frontend, FastAPI + ONNX Runtime CPU backend |
| **Dataset** | COCO 2017 `val2017` (~5,000 images, synthetic old-photo degradation). See [`data/dataset_source.txt`](data/dataset_source.txt) |

## Project Structure

```text
revivle/
├── data/                # Dataset notes & Kaggle/COCO download instructions (raw data excluded)
│   ├── dataset_source.txt
│   └── README.md
├── notebooks/           # Training & experiment notebooks (v1 -> v4 NAFNet)
├── src/                 # Modular training, model, dataset, evaluation, and utility code
│   ├── __init__.py
│   ├── data_loader.py
│   ├── model.py
│   ├── train.py
│   ├── evaluate.py
│   └── utils.py
├── config/              # Experiment & inference configuration (config.yaml)
├── outputs/             # Trained artifacts & experiment outputs
│   ├── models/          # Final ONNX weights via Git LFS (stage1_repair_nafnet.onnx, stage2_colorizer_v4.onnx)
│   ├── logs/            # Training & evaluation logs
│   └── plots/           # Training curves, validation comparisons, and app screenshot
├── app/                 # Web demo app (FastAPI backend + React frontend + Modal deploy)
│   ├── app.py
│   ├── model_loader.py
│   ├── modal_app.py
│   ├── requirements.txt
│   ├── frontend/
│   ├── tests/
│   └── README.md
├── report/              # Experiment report, final_report/, presentation/, and README.md
├── docs/                # Project notes, product & design specs
├── Dockerfile
├── requirements.txt     # Full research & app Python dependencies
├── README.md
├── .gitignore
└── LICENSE
```

## Quick Start

> Model weights (~215 MB) are stored with [Git LFS](https://git-lfs.com/). Run `git lfs pull` after cloning.

### Local

Requires Python 3.12+ and Node.js 24+:

```sh
git clone https://github.com/faizarii/revivle.git
cd revivle
git lfs pull

python3.12 -m venv .venv
source .venv/bin/activate
pip install -r app/requirements-dev.txt
npm --prefix app/frontend ci && npm --prefix app/frontend run build
uvicorn app.app:app --host 127.0.0.1 --port 7860 --no-access-log
```

Open [http://127.0.0.1:7860](http://127.0.0.1:7860). Run tests with `pytest -q`.

### Docker

```sh
docker build -t revivle .
docker run --rm -p 127.0.0.1:7860:7860 revivle
```

## Deployment (Vercel + Modal)

- **Backend (Modal):** Run `modal setup` and `modal deploy app/modal_app.py` to serve `/api/restore` on 4 vCPU / 2 GB RAM with scale-to-zero.
- **Frontend (Vercel):** Import this repository with Root Directory `app/frontend` and set `VITE_API_URL` to your Modal endpoint URL.

## License

MIT. See [`LICENSE`](LICENSE). Built-in archive sample scans are public-domain photographs from Wikimedia Commons.
