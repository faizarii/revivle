# Revivle Demo Web Application

Folder ini berisi aplikasi demo lengkap untuk menjalankan model restorasi dan pewarnaan foto secara lokal di CPU (FastAPI + ONNX Runtime + React 19).

## Struktur Folder

- `app.py`: Server FastAPI utama yang menyajikan frontend dan endpoint `POST /api/restore`.
- `model_loader.py`: Loader sesi ONNX Runtime (`outputs/models/stage1_repair_nafnet.onnx` & `outputs/models/stage2_colorizer_v4.onnx`), validasi upload, dynamic padding, tiled repair, dan rekonstruksi CIE LAB.
- `requirements.txt`: Dependencies minimal untuk menjalankan aplikasi demo.
- `requirements-dev.txt`: Dependencies tambahan untuk menjalankan unit test (`pytest`, `httpx`).
- `tests/`: Automated test suite untuk preprocessing, endpoint API, dan validasi input.
- `frontend/`: Source code UI React 19 + TypeScript + Vite + Tailwind CSS.

## Menjalankan Aplikasi Secara Lokal

Dari folder root repository:

```sh
python -m pip install -r app/requirements.txt
npm --prefix app/frontend ci
npm --prefix app/frontend run build
python -m uvicorn app.app:app --host 127.0.0.1 --port 7860 --no-access-log
```

Buka [http://127.0.0.1:7860](http://127.0.0.1:7860) di browser.

## API Endpoint

- `POST /api/restore?mode=both|repair|colorize`
  - **Body:** raw bytes gambar (JPG, PNG, atau WebP; maks 10 MB, 16 MP, 8.192 px per sisi).
  - **Response:** `multipart/form-data` berisi output PNG (`repaired` dan/atau `colorized`) dengan header `Cache-Control: no-store`.

## Menjalankan Test

```sh
python -m pip install -r app/requirements-dev.txt
python -m pytest -q
```
