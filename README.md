---
title: Revivle
emoji: 🎞️
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: Restore and colorize old black-and-white photos locally on CPU.
---

# Revivle

Bring old, scratched, or black-and-white photographs back to life right on your own machine. Revivle repairs photo damage, estimates natural color, lets you inspect before-and-after details in an interactive darkroom viewer, and exports lossless PNGs with zero cloud storage or API keys.

<img src="outputs/plots/app_main_screen.png" width="720" alt="Revivle main upload screen with darkroom viewfinder crop corners and vintage CRT ambiance.">

## Highlights

- **Private & local:** Photos are processed in memory and never saved or logged.
- **No GPU or accounts required:** Runs two bundled ONNX models directly on CPU via a single FastAPI app.
- **Interactive darkroom viewer:** Compare results with a split slider, side-by-side Dual view, press-and-hold Original peek, zoom & pan, and fullscreen inspection.
- **Flexible output modes:** Restore and colorize together, repair in grayscale only, or colorize clean scans while keeping original sharpness.

## Quick start (Docker)

Make sure you have Git, [Git LFS](https://git-lfs.com/), and Docker installed:

```sh
git lfs install
git clone https://github.com/faizarii/revivle.git
cd revivle
git lfs pull
docker build -t revivle .
docker run --rm -p 127.0.0.1:7860:7860 revivle
```

Then open [http://127.0.0.1:7860](http://127.0.0.1:7860) in your browser. Press `Ctrl+C` to stop the server.

> **Missing model weights?** Run `git lfs pull` before building. The v4 model files in `outputs/models/` total about 215 MB; if they are tiny text pointer files, Docker will not be able to load them.

## How to use

1. **Upload a photo:** Drop any JPG, PNG, or WebP (up to 10 MB, 16 MP, and 8,192 px per side) anywhere on the screen, or click **Upload image**. Want to test it first? Click **Try an archive scan** at the bottom of the screen.
2. **Switch restoration modes:** Restoration starts automatically in **Restore** mode. Switch modes anytime from the floating bottom bar (or keys `1`, `2`, `3`):
   - **Restore** *(default)*: Repairs damage and adds color, giving you both **Color** and **B&W** PNGs.
   - **Repair**: Fixes scratches and noise in grayscale only (removes any original color).
   - **Colorize**: Skips repair and preserves full-resolution grayscale detail, best for clean scans.
3. **Inspect & compare:** Scrub the **Split** handle, toggle **Dual** side-by-side view (`S`), hold **Original** (`Space`) to blink-compare, zoom in (`+` / `-` / `0`) and drag to pan, or press `F` for fullscreen (`Esc` to exit).
4. **Download:** Toggle **Color** or **B&W** when both versions exist, then click **Download** to save the PNG. Use **New** to load another image or **Reset** to return to the start screen.

**Good to know:** Colors are model estimates rather than historical facts. The v4 models (NAFNet repair + ResNet34-UNet colorizer) preserve your photo's aspect ratio (running repair up to `768 px` and colorization up to `512 px` on the longest side) before scaling back to original dimensions, so very fine textures can still soften slightly. Transparency, color profiles, and EXIF metadata are not preserved in the exported PNG.

## Local development

Requires Python 3.12 and Node.js 24+:

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r app/requirements-dev.txt
npm --prefix app/frontend ci
npm --prefix app/frontend run build
python -m uvicorn app.app:app --host 127.0.0.1 --port "${PORT:-7860}" --no-access-log
```

For live frontend hot-reloading while developing, keep FastAPI running on port `7860` and start Vite in a second terminal with `npm --prefix app/frontend run dev` (it proxies `/api` automatically).

Run tests and frontend checks:

```sh
python -m pytest -q
npm --prefix app/frontend run typecheck
npm --prefix app/frontend run build
```

## Project structure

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
├── app/                 # Web demo app (FastAPI backend + React frontend + tests)
│   ├── app.py
│   ├── model_loader.py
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

## Example photographs

The four built-in archive samples in [`app/frontend/public/examples/`](app/frontend/public/examples/) are public-domain scans from Wikimedia Commons processed through the local models:

- `portrait`: [Audrey Hepburn, studio portrait, 1957](https://commons.wikimedia.org/wiki/File:Audrey_Hepburn_-_Studio_Portrait_%281957%29.png)
- `mountains`: [Ansel Adams, The Tetons and the Snake River](https://commons.wikimedia.org/wiki/File:Adams_The_Tetons_and_the_Snake_River.jpg)
- `square`: [Longacre Square, New York City, 1898](https://commons.wikimedia.org/wiki/File:Longacre_Square%2C_New_York_City%2C_1898.jpg)
- `flight`: [Amelia Earhart beside her plane, NASA archive](https://commons.wikimedia.org/wiki/File:Amelia_Earhart_-_GPN-2002-000211_%28restored%29.jpg)
