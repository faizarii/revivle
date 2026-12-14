# Revivle

Restore an old scan, compare it with the original and save the result as a PNG. Revivle runs the two ONNX exports in this repository on the CPU. One FastAPI process serves both the React app and the inference API.

<img src="docs/main-screen.png" width="640" alt="Revivle main upload screen with darkroom viewfinder crop corners and subtle vintage CRT ambiance.">

<img src="frontend/public/og.png" width="640" alt="Audrey Hepburn’s 1957 studio portrait, split between the original scan and Revivle’s repair and colorization.">

## Run with Docker

Install Git, [Git LFS](https://git-lfs.com/) and Docker. If you already have the repository, start at `git lfs pull` in its root.

```sh
git lfs install
git clone https://github.com/faizarii/revivle.git
cd revivle
git lfs pull
docker build -t revivle .
docker run --rm -p 127.0.0.1:7860:7860 revivle
```

Open [http://127.0.0.1:7860](http://127.0.0.1:7860). Stop the server with Ctrl+C. Once built, the last command starts the whole application. It needs no GPU, API key, model download or database at runtime.

**If the build reports missing weights**, run `git lfs ls-files -s` and `git lfs fsck --objects`. The two `.onnx` graphs and their adjacent `.onnx.data` files in `models/` total about 133 MB. Small text pointers are not usable models. Run `git lfs pull` before rebuilding.

## Restore a photo

1. Drop one still JPG, PNG or WebP anywhere onto the main screen, or choose **Upload image**. The limit is 10 MB (10,000,000 bytes), 16 million pixels and 8,192 pixels on either side. You can also open **Try an archive scan** at the bottom of the screen to preview the four built-in archival scans.
2. Restoration begins automatically in **Restore** mode (repair and colorize), and you can switch modes at any time from the bottom floating HUD or with keys `1`, `2`, and `3`:

   | Mode | What you get |
   | --- | --- |
   | **Restore** (default) | Two PNGs: the grayscale repair (**B&W**) and a colorized version (**Color**) of that repair. |
   | **Repair** | One repaired grayscale PNG. **This removes all original color.** |
   | **Colorize** | One colorized PNG. Skips repair and uses the original full-resolution grayscale lightness, best for clean scans with fine detail. |

3. Compare the result using the **Split** slider, **Dual** side-by-side view (`S`), **Hold original** (`Space`), **Zoom** (`+`, `-`, `0`) with drag-to-pan, or fullscreen expand (`F` / `Esc`). While the slider is focused, use the arrow keys (`Shift` + arrow for 10% steps), `Home`, and `End`.
4. Switch between **Color** and **B&W** when both outputs are available and choose **Download** to save the PNG. Use **New** to load another photo or **Reset** to return to the main screen.

Colors are estimates. All modes begin with grayscale, even on color input. The models work at **256 × 256**: fine texture may soften, marks may remain and colors can bleed across edges. A PNG has the original oriented dimensions, but upscaling cannot recover lost detail. Very wide or tall photos can suffer from the square model input. Transparency, color profiles and EXIF metadata are not carried into the output.

## Repository layout

| Directory | Contents |
| --- | --- |
| [`backend/`](backend/) | FastAPI application, image processing, Python dependencies and tests |
| [`frontend/`](frontend/) | React source, Vite configuration, static assets and example photos |
| [`models/`](models/) | ONNX graphs and external weights tracked by Git LFS |
| [`notebooks/`](notebooks/) | Training and inference notebooks |
| [`docs/`](docs/) | Project notes and initial experiment report |

## Local development

Use Python 3.12 and Node.js 24 with npm. After the LFS checkout above, run these commands from the repository root in a POSIX shell:

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-dev.txt
npm --prefix frontend ci
npm --prefix frontend run build
python -m uvicorn backend.app:app --host 127.0.0.1 --port "${PORT:-7860}" --no-access-log
```

The frontend build type-checks TypeScript and writes Vite's production bundle to `frontend/dist/`. Build before starting FastAPI so it can mount that directory. For live frontend updates, leave FastAPI on 7860 and run `npm --prefix frontend run dev` in a second terminal. Open the URL printed by Vite. It proxies `/api` to FastAPI.

```sh
python -m pytest -q
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

The backend tests load the actual weights. They cover orientation, normalization, mode outputs, color removal, preservation of fine lightness detail, invalid files and upload limits. For a manual check, upload `frontend/public/examples/portrait.jpg` and compare both downloaded PNGs with the built-in example. The example previews use JPEG compression.

## API

`POST /api/restore?mode=both` accepts the **raw bytes of one image**. Send the corresponding image content type. The server validates the bytes independently of the header and filename. `mode` is `both` (default), `repair` or `colorize`.

Success is `200 multipart/form-data` with `Cache-Control: no-store`. Each part is an `image/png` file: `repaired` (`repaired.png`), `colorized` (`colorized.png`), or both. This sends both results in one request without base64 or server-side download links. For example, from the repository root with Node.js 24 and the app running:

```sh
node --input-type=module <<'JS'
import { readFile } from 'node:fs/promises';
const response = await fetch('http://127.0.0.1:7860/api/restore?mode=both', {
  method: 'POST',
  headers: { 'Content-Type': 'image/jpeg' },
  body: await readFile('frontend/public/examples/portrait.jpg')
});
if (!response.ok) throw new Error(await response.text());
for (const [name, file] of await response.formData()) {
  console.log(name, file.type, file.size);
}
JS
```

Validation errors return JSON with `detail`: `400` empty or interrupted upload, `408` upload exceeded 45 seconds, `413` too many bytes, `422` invalid image, dimensions, animation or mode. A busy server returns `503` with `Retry-After: 2` (seconds). The app keeps the preview for retries. **Cancel** aborts the browser request. An inference that already started may finish on the server before the slot becomes free.

## Inference and implementation decisions

[`backend/restoration.py`](backend/restoration.py) follows Section 8 of [Old_Photo_Repair_and_Colorizer.ipynb](notebooks/Old_Photo_Repair_and_Colorizer.ipynb). The deployed weights are the repository exports. Their exact training run is unconfirmed. [Project notes](docs/project.md) describe the experiments.

| CPU ONNX Runtime graph | Input | Output |
| --- | --- | --- |
| `stage1_repair.onnx` | `degraded_gray` `[N,1,256,256]` | `repaired_gray` `[N,1,256,256]` |
| `stage2_colorizer.onnx` | `L_channel` `[N,1,256,256]` | `ab_channels` `[N,2,256,256]` |

- Pillow decodes the allowed formats and applies EXIF orientation. OpenCV converts RGB to grayscale, resizes the whole frame with `INTER_AREA` and normalizes with `gray / 127.5 - 1`. Tensors are float32 NCHW with `N=1`.
- Repair maps the prediction back to `[0,1]`. For colorization, OpenCV converts the small grayscale image into float CIE LAB. Stage 2 receives `L / 50 - 1` and returns `ab`, scaled by 128 and clipped to `[-127,127]`.
- `INTER_CUBIC` restores the original dimensions of the repaired grayscale and predicted `ab` planes. Colorize only uses the source grayscale directly for full-size `L`. Combining LAB and converting to RGB in 128-row bands bounds temporary memory without tiling model inference.
- [`backend/app.py`](backend/app.py) loads both sessions once at startup. One upload and inference slot per process bounds memory and CPU use. Inference runs off the event loop, with two ONNX threads and one OpenCV thread.
- The endpoint streams the request into bounded memory to avoid multipart upload files on disk. The app does not save or log image contents. The browser releases object URLs when you replace or clear a photo. There is no photo history.
- [`frontend/src/`](frontend/src/) uses React, TypeScript, Vite, Tailwind, GSAP, Motion, and `@number-flow/react`. The full-viewport darkroom UI opens on a vintage CRT upload screen (`VintageTvEffect`), runs a custom WebGL liquid-prism reveal shader during inference (`NanoBananaShader`), and renders a photo-extracted moving ambient backdrop (`AmbientLavaBackdrop`) behind the comparison viewer (`Viewer`). Fonts and example images are bundled and served locally.

## Deployment

Build the root `Dockerfile` with the LFS files present. The Node build stage compiles the web app. The Python runtime runs as UID 1000, binds `0.0.0.0` and reads `PORT` (default `7860`). For another port:

```sh
docker run --rm --read-only -e PORT=8080 -p 127.0.0.1:8080:8080 revivle
```

On a Docker host, route traffic to that internal port. For a Docker-based Hugging Face Space use `app_port: 7860`. Use one worker per container so each container has one pair of sessions. Allow at least 1 GB RAM per worker and extra headroom for large PNG responses. For a public deployment, terminate HTTPS at the host and disable request-body logging and disk buffering at the proxy. Check that its request limit allows 10 MB.

## Example photographs

These public-domain photographs are from Wikimedia Commons. [`frontend/public/examples/`](frontend/public/examples/) contains grayscale 3:2 crops up to 1,080 pixels wide, plus `-repair`, `-colorize` and `-both` JPEG previews produced by running those crops through `Restorer.run`. No damage or color was painted in. User uploads always run through the API.

- `portrait`: [Audrey Hepburn, studio portrait, 1957](https://commons.wikimedia.org/wiki/File:Audrey_Hepburn_-_Studio_Portrait_%281957%29.png)
- `mountains`: [Ansel Adams, The Tetons and the Snake River](https://commons.wikimedia.org/wiki/File:Adams_The_Tetons_and_the_Snake_River.jpg)
- `square`: [Longacre Square, New York City, 1898](https://commons.wikimedia.org/wiki/File:Longacre_Square%2C_New_York_City%2C_1898.jpg)
- `flight`: [Amelia Earhart beside her plane, NASA archive](https://commons.wikimedia.org/wiki/File:Amelia_Earhart_-_GPN-2002-000211_%28restored%29.jpg)
