# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People restoring archival, vintage, or damaged photographic scans (personal family albums, historical collections, or studio reference prints) who want to repair scratches/noise, colorize monochrome scans, visually verify details against the original, and export a lossless PNG locally or from a self-hosted instance.

## Product Purpose

Revivle restores and colorizes scanned photographs through a two-stage local CPU ONNX inference pipeline served by a single FastAPI process. Success means the user immediately sees real model output on archival photographs, drops or selects their own scan without friction, chooses the right restoration mode, inspects fine before-and-after differences with zero color distortion from surrounding chrome, and downloads the PNG result cleanly.

## Positioning

Self-contained, privacy-first photo restoration studio running two local ONNX models (`stage1_repair.onnx` and `stage2_colorizer.onnx`) on CPU with no GPU, API key, account, cloud storage, or image logging. Uploaded scans remain in memory during inference and are never persisted.

## Operating Context

Single-screen restoration workspace accessed in desktop and mobile browsers (served locally via FastAPI/Docker or Hugging Face Spaces). Visitors evaluate photographs for tonal recovery, edge integrity, and color fidelity, making neutral dark viewing surrounds critical for accurate visual judgment.

## Capabilities and Constraints

- **Supported inputs:** Single still JPG, PNG, or WebP up to 10 MB (10,000,000 bytes), 16 megapixels, and 8,192 pixels per side. Local preview loads immediately before any server upload.
- **Restoration modes (`POST /api/restore?mode=both|repair|colorize`):**
  - `both` (default): Repair and colorize. Returns two PNGs (`repaired.png` and `colorized.png`).
  - `repair`: Repair only. Returns one repaired grayscale PNG (removes all original color).
  - `colorize`: Colorize only. Skips repair and preserves full-resolution original grayscale lightness; best for clean scans with fine detail.
- **Model behavior & honest caveats:** All modes begin from grayscale. Models operate at 256 × 256 before cubic upscaling to original oriented dimensions; colors are estimates, fine texture may soften, and transparency/color profiles/EXIF are not carried into output PNGs.
- **Server concurrency & errors:** Single inference slot per process (`503` with `Retry-After: 2` when busy); `400`/`408`/`413`/`422` JSON validation errors; user can cancel an in-flight request via AbortController.
- **Self-hosted assets:** Fonts and example assets must be bundled/served locally so the app runs offline in Docker without external CDN dependencies.

## Brand Commitments

- **Name & Mark:** Revivle, with the existing six-blade camera aperture mark (`frontend/public/favicon.svg`).
- **Confirmed Visual Direction:** Darkroom Light Table (matte obsidian/charcoal darkroom surface inspired by Darkroom, Magnific, and Krea so photographs carry true luminance and color fidelity, accented with functional warm tungsten/amber safelight highlights).
- **Honest Tone:** Clear, direct, technical honesty about model limits and privacy ("Your photos are never stored", "Colors are estimates, not historical facts"). No fabricated metrics, testimonials, or marketing hype.

## Evidence on Hand

- Four public-domain archival photographs in `frontend/public/examples/` with genuine pre-computed outputs (`-repair.jpg`, `-colorize.jpg`, `-both.jpg`) from `Restorer.run`:
  - `portrait`: Audrey Hepburn, studio portrait, 1957 (Wikimedia Commons)
  - `mountains`: Ansel Adams, The Tetons and the Snake River (Wikimedia Commons)
  - `square`: Longacre Square, New York City, 1898 (Wikimedia Commons)
  - `flight`: Amelia Earhart beside her plane (NASA archive / Wikimedia Commons)
- No testimonials, user counts, speed multipliers, or external customer logos exist and none may be fabricated.

## Product Principles

1. **Photograph leads, chrome recedes:** The scan under inspection is always the brightest, highest-authority element on the light table.
2. **Tactile precision over novelty:** Every control (split handle, zoom, hold-to-peek, mode switch, download) behaves like a calibrated darkroom instrument with clear keyboard and touch ergonomics.
3. **Honest processing & boundaries:** Communicate privacy, 256 × 256 model behavior, active inference progress, busy/error states, and cancellation clearly without hype.
4. **Local-first resilience:** Zero external font/asset dependencies, strict WCAG AA contrast, full reduced-motion support, and graceful reflow from 375px phones to 1440px+ desktop monitors.

## Accessibility & Inclusion

- WCAG AA contrast (≥ 4.5:1 normal text, ≥ 3:1 large text and interactive boundaries) across every surface and overlay tag.
- Full keyboard operability: Tab order matching visual order, visible focus indicators, Arrow/Home/End keys on comparison slider, Escape to close dialogs/lightbox, and optional single-key studio shortcuts when not typing in inputs.
- Minimum 44 × 44 px touch targets on mobile and desktop.
- Complete `prefers-reduced-motion: reduce` and `forced-colors: active` support.
