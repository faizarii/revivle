import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowCounterClockwiseIcon,
  ArrowUpRightIcon,
  GithubLogoIcon,
  ImagesIcon,
  KeyboardIcon,
  QuestionIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import {
  formatBytes,
  preview,
  restore,
  type Mode,
  type Photo,
  type Results,
  type Version,
} from "./photos";
import AmbientLavaBackdrop from "./AmbientLavaBackdrop";
import NanoBananaShader from "./NanoBananaShader";
import VintageTvEffect from "./VintageTvEffect";
import Viewer from "./Viewer";
import { HoverRevealIcon, SpringIconMotion } from "./HoverButton";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/source-serif-4/wght-italic.css";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/azeret-mono";
import "./styles.css";

gsap.registerPlugin(useGSAP);

const EASE_EXPO = [0.22, 1, 0.36, 1] as const;
const SPRING_SNAPPY = { type: "spring", stiffness: 420, damping: 32, mass: 0.72 } as const;

const MODE_META: Record<Mode, { working: string; afterLabel: string }> = {
  both: { working: "Restoring & colorizing", afterLabel: "Colorized" },
  repair: { working: "Repairing scan", afterLabel: "Repaired" },
  colorize: { working: "Estimating color", afterLabel: "Colorized" },
};

const EXAMPLES = {
  portrait: { title: "Audrey Hepburn, 1957", short: "Portrait" },
  mountains: { title: "Tetons & Snake River", short: "Tetons" },
  square: { title: "Longacre Square, 1898", short: "New York" },
  flight: { title: "Amelia Earhart", short: "Earhart" },
} as const;

type ExampleKey = keyof typeof EXAMPLES;
type Stage = "idle" | "processing" | "revealing" | "ready";

function ApertureMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 36 36" fill="currentColor" aria-hidden="true">
      <defs>
        <path id="revivle-leaf" d="M1.52 12.1A17.5 17.5 0 0 1 13.55 1.08L19.9 12.1Z" />
      </defs>
      <use href="#revivle-leaf" />
      <use href="#revivle-leaf" transform="rotate(60 18 18)" />
      <use href="#revivle-leaf" transform="rotate(120 18 18)" />
      <use href="#revivle-leaf" transform="rotate(180 18 18)" />
      <use href="#revivle-leaf" transform="rotate(240 18 18)" />
      <use href="#revivle-leaf" transform="rotate(300 18 18)" />
    </svg>
  );
}

function AnimatedUploadGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <motion.g
        initial={{ y: 4 }}
        animate={{ y: 0 }}
        transition={{ type: "spring", stiffness: 520, damping: 18, mass: 0.6 }}
      >
        <path
          d="M12 15V4.5M12 4.5L7.75 8.75M12 4.5L16.25 8.75"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.g>
      <path
        d="M4.5 15.5V18.25C4.5 19.22 5.28 20 6.25 20H17.75C18.72 20 19.5 19.22 19.5 18.25V15.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function App() {
  const [stage, setStage] = useState<Stage>("idle");
  const [mode, setMode] = useState<Mode>("both");
  const [photo, setPhoto] = useState<Photo>();
  const [sample, setSample] = useState<ExampleKey>();
  const [results, setResults] = useState<Results>();
  const [version, setVersion] = useState<Version>("colorized");
  const [revealSrc, setRevealSrc] = useState<string>();
  const [didReveal, setDidReveal] = useState(false);
  const [error, setError] = useState<{ message: string; retryMode?: Mode }>();
  const [dragging, setDragging] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [hoveredBtn, setHoveredBtn] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const hoverProps = (id: string) => ({
    onMouseEnter: () => setHoveredBtn(id),
    onMouseLeave: () => setHoveredBtn((cur) => (cur === id ? null : cur)),
    onFocus: () => setHoveredBtn(id),
    onBlur: () => setHoveredBtn((cur) => (cur === id ? null : cur)),
  });

  const appRef = useRef<HTMLDivElement>(null);
  const cursorLightRef = useRef<HTMLDivElement>(null);
  const viewfinderCornersRef = useRef<HTMLDivElement>(null);
  const apertureRef = useRef<HTMLSpanElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const helpDialogRef = useRef<HTMLDialogElement>(null);
  const shortcutsDialogRef = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sampleTimerRef = useRef<number | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  useEffect(() => () => {
    if (results) Object.values(results).forEach(URL.revokeObjectURL);
  }, [results]);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (sampleTimerRef.current) window.clearTimeout(sampleTimerRef.current);
  }, []);

  // Elapsed timer during processing & reveal.
  useEffect(() => {
    if (stage !== "processing" && stage !== "revealing") {
      setElapsed(0);
      return;
    }
    const start = performance.now();
    const id = window.setInterval(() => {
      setElapsed((performance.now() - start) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, [stage]);

  // Pointer-reactive ambient light & darkroom viewfinder easel focus-lock on upload threshold.
  useGSAP(() => {
    if (stage !== "idle") return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(".vf-tl", { x: -24, y: -24, opacity: 0, duration: 0.72, ease: "power3.out", clearProps: "transform,opacity" });
      gsap.from(".vf-tr", { x: 24, y: -24, opacity: 0, duration: 0.72, ease: "power3.out", clearProps: "transform,opacity" });
      gsap.from(".vf-bl", { x: -24, y: 24, opacity: 0, duration: 0.72, ease: "power3.out", clearProps: "transform,opacity" });
      gsap.from(".vf-br", { x: 24, y: 24, opacity: 0, duration: 0.72, ease: "power3.out", clearProps: "transform,opacity" });

      const lightEl = cursorLightRef.current;
      const cornersEl = viewfinderCornersRef.current;
      if (lightEl) {
        gsap.set(lightEl, { x: window.innerWidth * 0.5, y: window.innerHeight * 0.48 });
      }
      const xLight = lightEl ? gsap.quickTo(lightEl, "x", { duration: 0.55, ease: "power3.out" }) : null;
      const yLight = lightEl ? gsap.quickTo(lightEl, "y", { duration: 0.55, ease: "power3.out" }) : null;
      const xFrame = cornersEl ? gsap.quickTo(cornersEl, "x", { duration: 0.65, ease: "power3.out" }) : null;
      const yFrame = cornersEl ? gsap.quickTo(cornersEl, "y", { duration: 0.65, ease: "power3.out" }) : null;

      const onMove = (event: PointerEvent) => {
        xLight?.(event.clientX);
        yLight?.(event.clientY);
        const nx = (event.clientX / Math.max(window.innerWidth, 1) - 0.5) * 14;
        const ny = (event.clientY / Math.max(window.innerHeight, 1) - 0.5) * 10;
        xFrame?.(nx);
        yFrame?.(ny);
      };
      window.addEventListener("pointermove", onMove, { passive: true });
      return () => window.removeEventListener("pointermove", onMove);
    });
    return () => mm.revert();
  }, { scope: appRef, dependencies: [stage] });

  // Aperture mark rotation during active Nano Banana processing.
  useGSAP(() => {
    if (stage !== "processing" && stage !== "revealing") return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      if (!apertureRef.current) return;
      gsap.to(apertureRef.current, {
        rotation: "+=360",
        duration: 3.2,
        ease: "none",
        repeat: -1,
      });
    });
    return () => mm.revert();
  }, { scope: appRef, dependencies: [stage] });

  // Keyboard shortcuts 1/2/3 to switch restoration mode when viewing a restored result.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (stage !== "ready" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (event.key === "1") handleModeChange("both");
      else if (event.key === "2") handleModeChange("repair");
      else if (event.key === "3") handleModeChange("colorize");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stage, photo, sample, mode]);

  async function runRestore(targetPhoto: Photo, targetMode: Mode) {
    abortRef.current?.abort();
    if (sampleTimerRef.current) window.clearTimeout(sampleTimerRef.current);

    const controller = new AbortController();
    abortRef.current = controller;
    setError(undefined);
    setMode(targetMode);
    setRevealSrc(undefined);
    setStage("processing");

    const startedAt = performance.now();
    const minShimmerMs = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 80 : 1050;

    try {
      const images = await restore(targetPhoto.file, targetMode, controller.signal);
      const elapsedMs = performance.now() - startedAt;
      if (elapsedMs < minShimmerMs) {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, minShimmerMs - elapsedMs);
          controller.signal.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true }
          );
        });
      }
      if (controller.signal.aborted) return;
      const nextVersion: Version = images.colorized ? "colorized" : "repaired";
      setVersion(nextVersion);
      setResults(images);
      setRevealSrc(images[nextVersion]);
      setStage("revealing");
    } catch (reason) {
      if (controller.signal.aborted) {
        setStage(results ? "ready" : "idle");
        return;
      }
      const message =
        reason instanceof TypeError
          ? "Connection lost. Check your network and try again."
          : reason instanceof Error
            ? reason.message
            : "Processing failed. Please try again.";
      setError({ message, retryMode: targetMode });
      setStage(results ? "ready" : "idle");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  async function handleFiles(files: FileList) {
    if (!files.length) return;
    setError(undefined);
    setSamplesOpen(false);
    try {
      const next = await preview(files);
      setSample(undefined);
      setResults(undefined);
      setPhoto(next);
      void runRestore(next, "both");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Cannot read this photo. Choose another.";
      setError({ message });
    }
  }

  function openSample(key: ExampleKey, targetMode: Mode = "both") {
    abortRef.current?.abort();
    if (sampleTimerRef.current) window.clearTimeout(sampleTimerRef.current);

    setError(undefined);
    setSamplesOpen(false);
    setPhoto(undefined);
    setResults(undefined);
    setSample(key);
    setMode(targetMode);
    setRevealSrc(undefined);
    setStage("processing");

    const delayMs = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 60 : 720;
    sampleTimerRef.current = window.setTimeout(() => {
      setRevealSrc(`/examples/${key}-${targetMode}.jpg`);
      setStage("revealing");
    }, delayMs);
  }

  function handleModeChange(nextMode: Mode) {
    if (nextMode === mode && stage === "ready") return;
    if (photo) {
      void runRestore(photo, nextMode);
    } else if (sample) {
      openSample(sample, nextMode);
    }
  }

  function cancelProcessing() {
    abortRef.current?.abort();
    if (sampleTimerRef.current) window.clearTimeout(sampleTimerRef.current);
    setRevealSrc(undefined);
    if (results || sample) {
      setStage("ready");
    } else {
      setPhoto(undefined);
      setStage("idle");
    }
  }

  function resetToUpload() {
    abortRef.current?.abort();
    if (sampleTimerRef.current) window.clearTimeout(sampleTimerRef.current);
    setPhoto(undefined);
    setSample(undefined);
    setResults(undefined);
    setRevealSrc(undefined);
    setError(undefined);
    setMode("both");
    setDidReveal(false);
    setStage("idle");
  }

  const beforeSrc = photo?.url ?? (sample ? `/examples/${sample}.jpg` : "");
  const afterSrc = photo ? results?.[version] : sample ? `/examples/${sample}-${mode}.jpg` : undefined;
  const ratio = photo ? photo.width / photo.height : 1.5;
  const versions = Object.keys(results ?? {}) as Version[];
  const afterLabel = photo
    ? version === "colorized"
      ? "Colorized"
      : "Repaired"
    : MODE_META[mode].afterLabel;

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={appRef}
        className="darkroom-app"
        onDragEnter={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            dragDepthRef.current += 1;
            setDragging(true);
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDragLeave={() => {
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepthRef.current = 0;
          setDragging(false);
          void handleFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={pickerRef}
          type="file"
          hidden
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            if (event.target.files) void handleFiles(event.target.files);
            event.target.value = "";
          }}
        />

        <AnimatePresence>
          {stage === "idle" ? (
            <motion.div
              key="vintage-tv-bg"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45 }}
            >
              <VintageTvEffect />
            </motion.div>
          ) : (
            <motion.div
              key="ambient-lava-bg"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.7 }}
            >
              <AmbientLavaBackdrop imageSrc={afterSrc ?? beforeSrc} />
            </motion.div>
          )}
        </AnimatePresence>

        {stage === "idle" && <div ref={cursorLightRef} className="ambient-cursor-light" aria-hidden="true" />}

        <header className="top-chrome">
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            className="brand-btn"
            aria-label={stage === "idle" ? "Revivle" : "Return to upload screen"}
            onClick={() => {
              if (stage !== "idle") resetToUpload();
            }}
          >
            <span ref={apertureRef} className="inline-flex">
              <ApertureMark className="brand-aperture" />
            </span>
            <span className="brand-wordmark">Revivle</span>
          </motion.button>

          <AnimatePresence>
            {stage !== "idle" && (photo || sample) && (
              <motion.div
                key={photo?.url ?? sample}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.24, ease: EASE_EXPO }}
                className="top-center-meta"
              >
                <span className="truncate text-ink font-medium">
                  {photo ? photo.file.name : sample ? EXAMPLES[sample].title : ""}
                </span>
                {photo && (
                  <span className="mono-data text-muted shrink-0">
                    {photo.width}×{photo.height} · {formatBytes(photo.file.size)}
                  </span>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <nav className="top-actions" aria-label="Studio utilities">
            {stage === "ready" && (
              <>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  className="chrome-icon-btn"
                  onClick={() => pickerRef.current?.click()}
                  aria-label="Upload another photo"
                  title="Upload another photo"
                  {...hoverProps("new")}
                >
                  <span className="btn-sheen" aria-hidden="true" />
                  <span className="hidden sm:inline-flex items-center">
                    <HoverRevealIcon show={hoveredBtn === "new"} kind="up" size={16} gap={7}>
                      <UploadSimpleIcon size={16} weight="bold" />
                    </HoverRevealIcon>
                    <span>New</span>
                  </span>
                  <span className="sm:hidden inline-flex">
                    <SpringIconMotion active={hoveredBtn === "new"} kind="up">
                      <UploadSimpleIcon size={18} />
                    </SpringIconMotion>
                  </span>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  className="chrome-icon-btn"
                  onClick={resetToUpload}
                  aria-label="Start over"
                  title="Start over"
                  {...hoverProps("reset")}
                >
                  <span className="btn-sheen" aria-hidden="true" />
                  <span className="hidden sm:inline-flex items-center">
                    <HoverRevealIcon show={hoveredBtn === "reset"} kind="spin" size={16} gap={7}>
                      <ArrowCounterClockwiseIcon size={16} weight="bold" />
                    </HoverRevealIcon>
                    <span>Reset</span>
                  </span>
                  <span className="sm:hidden inline-flex">
                    <SpringIconMotion active={hoveredBtn === "reset"} kind="spin">
                      <ArrowCounterClockwiseIcon size={18} />
                    </SpringIconMotion>
                  </span>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  className="chrome-icon-btn"
                  onClick={() => shortcutsDialogRef.current?.showModal()}
                  aria-label="Keyboard shortcuts"
                  title="Keyboard shortcuts"
                  {...hoverProps("shortcuts")}
                >
                  <span className="btn-sheen" aria-hidden="true" />
                  <SpringIconMotion active={hoveredBtn === "shortcuts"} kind="tilt">
                    <KeyboardIcon size={18} />
                  </SpringIconMotion>
                </motion.button>
              </>
            )}
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              className="chrome-icon-btn"
              onClick={() => helpDialogRef.current?.showModal()}
              aria-label="About Revivle"
              title="About Revivle"
              {...hoverProps("help")}
            >
              <span className="btn-sheen" aria-hidden="true" />
              <SpringIconMotion active={hoveredBtn === "help"} kind="tilt">
                <QuestionIcon size={18} />
              </SpringIconMotion>
            </motion.button>
            <motion.a
              whileTap={{ scale: 0.94 }}
              className="chrome-icon-btn"
              aria-label="GitHub repository"
              title="GitHub repository"
              href="https://github.com/faizarii/revivle"
              target="_blank"
              rel="noopener noreferrer"
              {...hoverProps("github")}
            >
              <span className="btn-sheen" aria-hidden="true" />
              <SpringIconMotion active={hoveredBtn === "github"} kind="pop">
                <GithubLogoIcon weight="fill" size={18} />
              </SpringIconMotion>
              <span className="hidden sm:inline-flex items-center ml-0.5">
                <HoverRevealIcon show={hoveredBtn === "github"} kind="up" size={13} gap={0}>
                  <ArrowUpRightIcon size={13} weight="bold" />
                </HoverRevealIcon>
              </span>
            </motion.a>
          </nav>
        </header>

        <div className="floating-error-wrap">
          <AnimatePresence>
            {error && (
              <motion.div
                key={error.message}
                initial={{ opacity: 0, y: -14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.96 }}
                transition={SPRING_SNAPPY}
                className="floating-error"
                role="alert"
              >
                <WarningCircleIcon size={19} className="shrink-0" />
                <span>{error.message}</span>
                {error.retryMode && photo && (
                  <button
                    type="button"
                    className="error-action-btn"
                    onClick={() => void runRestore(photo, error.retryMode!)}
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  className="error-action-btn"
                  aria-label="Dismiss error"
                  onClick={() => setError(undefined)}
                >
                  <XIcon size={14} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <main className="flex-1 flex flex-col">
          <AnimatePresence mode="wait">
            {stage === "idle" ? (
              <motion.section
                key="upload-threshold"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.34, ease: EASE_EXPO }}
                className="upload-threshold"
                aria-label="Upload photo"
              >
                <motion.button
                  type="button"
                  className="viewfinder-trigger"
                  whileTap={{ scale: 0.985 }}
                  transition={SPRING_SNAPPY}
                  onFocus={() => setHoveredBtn("upload")}
                  onBlur={() => setHoveredBtn((cur) => (cur === "upload" ? null : cur))}
                  onClick={() => pickerRef.current?.click()}
                  aria-label="Upload a photo to restore"
                >
                  <div ref={viewfinderCornersRef} className="vf-corners" aria-hidden="true">
                    <span className="vf-corner vf-tl" />
                    <span className="vf-corner vf-tr" />
                    <span className="vf-corner vf-bl" />
                    <span className="vf-corner vf-br" />
                  </div>

                  <span className="vf-crosshair" aria-hidden="true" />

                  <motion.h1
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55, delay: 0.08, ease: EASE_EXPO }}
                    className="portal-heading"
                  >
                    Drop a <em>photo</em>
                  </motion.h1>

                  <motion.span
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: hoveredBtn === "upload" ? -2 : 0, scale: hoveredBtn === "upload" ? 1.03 : 1 }}
                    transition={SPRING_SNAPPY}
                    onMouseEnter={() => setHoveredBtn("upload")}
                    onMouseLeave={() => setHoveredBtn((cur) => (cur === "upload" ? null : cur))}
                    className={`portal-cta ${hoveredBtn === "upload" ? "is-hovered" : ""}`}
                  >
                    <span className="portal-cta-sheen" aria-hidden="true" />
                    <HoverRevealIcon show={hoveredBtn === "upload"} kind="up" size={18} gap={9}>
                      <AnimatedUploadGlyph />
                    </HoverRevealIcon>
                    <span>Upload image</span>
                  </motion.span>
                </motion.button>

                <div className="threshold-bottom">
                  <AnimatePresence>
                    {samplesOpen && (
                      <motion.div
                        key="sample-drawer"
                        initial={{ opacity: 0, y: 16, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 12, scale: 0.96 }}
                        transition={SPRING_SNAPPY}
                        className="sample-strip"
                        role="group"
                        aria-label="Archive sample photos"
                      >
                        {(Object.keys(EXAMPLES) as ExampleKey[]).map((key, idx) => (
                          <motion.button
                            key={key}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.04, duration: 0.24, ease: EASE_EXPO }}
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.95 }}
                            type="button"
                            className="sample-thumb-btn"
                            onClick={() => openSample(key, "both")}
                            aria-label={`Try archive sample: ${EXAMPLES[key].title}`}
                          >
                            <img src={`/examples/${key}.jpg`} width="120" height="80" alt="" />
                            <span>{EXAMPLES[key].short}</span>
                          </motion.button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    className="sample-toggle-btn"
                    aria-expanded={samplesOpen}
                    onClick={() => setSamplesOpen((open) => !open)}
                    {...hoverProps("samples")}
                  >
                    <span className="btn-sheen" aria-hidden="true" />
                    <HoverRevealIcon show={hoveredBtn === "samples" || samplesOpen} kind="pop" size={16} gap={7}>
                      <ImagesIcon size={16} />
                    </HoverRevealIcon>
                    <span>{samplesOpen ? "Hide archive samples" : "Try an archive scan"}</span>
                  </motion.button>
                </div>
              </motion.section>
            ) : stage === "processing" || stage === "revealing" ? (
              <motion.section
                key="nano-processing-stage"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.004 }}
                transition={{ duration: 0.36, ease: EASE_EXPO }}
                className="stage-viewport"
                aria-label="Processing photograph"
              >
                <div className="nano-stage-wrap">
                  <motion.div
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.42, ease: EASE_EXPO }}
                    className="nano-frame"
                    style={{ width: `min(100%, ${ratio * 100}cqh)`, aspectRatio: ratio }}
                  >
                    <NanoBananaShader
                      beforeSrc={beforeSrc}
                      afterSrc={revealSrc}
                      aspectRatio={ratio}
                      onRevealComplete={() => {
                        setDidReveal(true);
                        setStage("ready");
                      }}
                    />
                  </motion.div>
                </div>

                <div className="nano-pill-wrap">
                  <motion.div
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: 12, opacity: 0 }}
                    transition={SPRING_SNAPPY}
                    className="nano-pill"
                    role="status"
                    aria-live="polite"
                  >
                    <span className="nano-prism-dot" aria-hidden="true" />
                    <span>{stage === "revealing" ? "Revealing restored print" : MODE_META[mode].working}</span>
                    <span className="nano-timer mono-data">
                      <NumberFlow
                        value={Number(elapsed.toFixed(1))}
                        format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                        suffix="s"
                      />
                    </span>
                    {stage === "processing" && (
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        type="button"
                        className="nano-cancel inline-flex items-center justify-center relative overflow-hidden"
                        onClick={cancelProcessing}
                        {...hoverProps("cancel")}
                      >
                        <span className="btn-sheen" aria-hidden="true" />
                        <HoverRevealIcon show={hoveredBtn === "cancel"} kind="spin" size={14} gap={6}>
                          <XIcon size={14} weight="bold" />
                        </HoverRevealIcon>
                        <span>Cancel</span>
                      </motion.button>
                    )}
                  </motion.div>
                </div>
              </motion.section>
            ) : (
              <motion.section
                key="ready-stage"
                initial={{ opacity: 0.92 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.25 }}
                className="stage-viewport"
                aria-label="Restored photograph comparison"
              >
                <Viewer
                  key={`${photo?.url ?? sample}-${mode}`}
                  before={beforeSrc}
                  after={afterSrc}
                  afterLabel={afterLabel}
                  description={
                    photo
                      ? `photo: ${photo.file.name}`
                      : sample
                        ? `example: ${EXAMPLES[sample].title}`
                        : "photograph"
                  }
                  ratio={ratio}
                  revealSweep={didReveal}
                  mode={mode}
                  onModeChange={handleModeChange}
                  versions={versions}
                  version={version}
                  onVersionChange={setVersion}
                  downloadHref={photo && results?.[version] ? results[version] : undefined}
                  downloadName={
                    photo ? `${photo.file.name.replace(/\.[^.]*$/, "")}-${version}.png` : undefined
                  }
                  onUploadNew={() => pickerRef.current?.click()}
                />
              </motion.section>
            )}
          </AnimatePresence>
        </main>

        <dialog
          ref={helpDialogRef}
          className="studio-dialog"
          aria-labelledby="help-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) helpDialogRef.current?.close();
          }}
        >
          <div className="studio-dialog-body">
            <div className="dialog-header">
              <h2 id="help-title">About Revivle</h2>
              <button
                type="button"
                className="chrome-icon-btn"
                aria-label="Close dialog"
                onClick={() => helpDialogRef.current?.close()}
                {...hoverProps("close-help")}
              >
                <SpringIconMotion active={hoveredBtn === "close-help"} kind="close">
                  <XIcon size={19} />
                </SpringIconMotion>
              </button>
            </div>
            <h3>Private local restoration</h3>
            <p>
              Drop any still JPG, PNG, or WebP up to 10 MB, 16 megapixels, and 8192 px per side.
              Photos are processed in memory by two local CPU ONNX models and are never stored.
            </p>
            <h3>Restoration modes</h3>
            <p>
              Restore repairs damage and estimates natural color (producing both Color and B&W PNGs).
              Repair fixes scratches in grayscale only. Colorize preserves full-resolution grayscale lightness on clean scans.
            </p>
            <h3>Model notes</h3>
            <p>
              Colors are estimates, not historical facts. Both models run at 256 × 256 pixels before upscaling to your original dimensions, so very fine texture may soften.
            </p>
          </div>
        </dialog>

        <dialog
          ref={shortcutsDialogRef}
          className="studio-dialog"
          aria-labelledby="shortcuts-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) shortcutsDialogRef.current?.close();
          }}
        >
          <div className="studio-dialog-body">
            <div className="dialog-header">
              <h2 id="shortcuts-title">Shortcuts</h2>
              <button
                type="button"
                className="chrome-icon-btn"
                aria-label="Close shortcuts"
                onClick={() => shortcutsDialogRef.current?.close()}
                {...hoverProps("close-shortcuts")}
              >
                <SpringIconMotion active={hoveredBtn === "close-shortcuts"} kind="close">
                  <XIcon size={19} />
                </SpringIconMotion>
              </button>
            </div>
            <div className="shortcut-grid">
              <div className="shortcut-row">
                <span>Hold to peek original</span>
                <kbd className="kbd-cap">Space</kbd>
              </div>
              <div className="shortcut-row">
                <span>Switch Split / Dual view</span>
                <kbd className="kbd-cap">S</kbd>
              </div>
              <div className="shortcut-row">
                <span>Fullscreen viewer</span>
                <kbd className="kbd-cap">F / Esc</kbd>
              </div>
              <div className="shortcut-row">
                <span>Zoom in / out / reset</span>
                <kbd className="kbd-cap">+ / - / 0</kbd>
              </div>
              <div className="shortcut-row">
                <span>Switch Restore / Repair / Colorize</span>
                <kbd className="kbd-cap">1 / 2 / 3</kbd>
              </div>
            </div>
          </div>
        </dialog>

        <AnimatePresence>
          {dragging && (
            <motion.div
              key="drag-portal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="drag-cover"
            >
              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                transition={SPRING_SNAPPY}
                className="drag-cover-frame"
              >
                <span className="vf-corner vf-tl" aria-hidden="true" />
                <span className="vf-corner vf-tr" aria-hidden="true" />
                <span className="vf-corner vf-bl" aria-hidden="true" />
                <span className="vf-corner vf-br" aria-hidden="true" />
                <UploadSimpleIcon size={36} className="text-accent" />
                <strong>Drop to restore</strong>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
