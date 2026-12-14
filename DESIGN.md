# Design System: Revivle (Full-Bleed Darkroom Studio)

## Visual World

Revivle is a zero-card, full-viewport darkroom restoration studio (`100dvh`) built across three choreographed stages:

1. **Main Upload Threshold:** Serene dark obsidian ground (`#09090b`) overlaid with a subtle old-timey CRT television ambiance (`VintageTvEffect.tsx`: fine 3px scanlines, curved tube glass sheen, slow vertical refresh hum bar, delicate edge film hair & dust motes). Four hairline darkroom viewfinder crop corners frame `"Drop a photo"` in Source Serif 4 and a single tungsten **Upload image** pill.
2. **Processing & Reveal Stage:** Dropping or picking a photo immediately launches `NanoBananaShader.tsx`, a custom 60fps WebGL GLSL fragment shader combining dynamic 12-tap Gaussian blur of the uploaded photo, 3D Simplex Noise liquid-prism iridescence, diagonal shimmer, and soft stardust motes that dissolve cleanly into sharp restored pixels via an organic noise-warped wave front.
3. **Full-Bleed Editor & Comparison Stage:** The restored print floats borderless over `AmbientLavaBackdrop.tsx`, a WebGL metaball lava-lamp shader whose 4 color swatches are dynamically extracted from the active photograph and calibrated to deep darkroom luminance. Controls live in a split smoked-glass HUD (`Split` / `Dual` / `Original` / `Zoom` / `Expand` optical island, editorial `Restore` / `Repair` / `Colorize` + `Color` / `B&W` island with a gliding tungsten hairline indicator, and a standalone sculpted `Download` pill).

## Color Tokens

Defined in [`frontend/src/styles.css`](frontend/src/styles.css):

- `--color-canvas`: `#09090b` (matte obsidian ground)
- `--color-surface`: `#141418` (dialogs)
- `--color-elevated`: `#1f1f26` (keycaps & elevated interactive fills)
- `--color-ink`: `#f2efe9` (warm silver-gelatin ivory text)
- `--color-secondary`: `#aeaba5` (secondary copy & icons)
- `--color-muted`: `#94918b` (metadata & inactive labels)
- `--color-accent`: `#e29a3b` / hover `#f2b159` with `#0d0c0a` dark ink (primary CTA pills & active mode underline)
- `--color-danger-bg` / `-ink`: `#261315` / `#f8a1a8` (floating error toast)

## Typography

100% self-hosted via `@fontsource-variable`:

- **Display & Wordmark (`--font-serif`):** `Source Serif 4 Variable` (regular + true optical italic)
- **Studio UI (`--font-sans`):** `Schibsted Grotesk Variable`
- **Tabular Measurements (`--font-mono`):** `Azeret Mono Variable` (`tabular-nums` for zoom %, split ratio, timer, dimensions, file size, and keycaps)

## Motion & Accessibility

- Powered by **GSAP** (`useGSAP` + `gsap.matchMedia()` + `gsap.quickTo`), **Motion** (`MotionConfig reducedMotion="user"`, `AnimatePresence`, shared-element `layoutId` indicators), and **`@number-flow/react`**.
- **Signature Button Hover (`HoverButton.tsx`):** Labeled icon buttons (`Upload image`, `New`, `Reset`, `Download`, `Upload yours`, `Try an archive scan`, `Cancel`, `GitHub`) keep clean typography at rest and spring-reveal their directional icon with a subtle light sheen on hover/focus; icon-only controls use tailored directional spring micro-motion.
- Full keyboard navigation, native `<dialog>` modals with `Escape` dismissal, 44 × 44 px minimum touch targets, `prefers-reduced-motion: reduce` support, and `forced-colors: active` fallbacks.
