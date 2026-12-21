import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowsOutIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  ColumnsIcon,
  DownloadSimpleIcon,
  EyeIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  SplitHorizontalIcon,
  UploadSimpleIcon,
  XIcon,
} from "@phosphor-icons/react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import type { Mode, Version } from "./photos";
import { HoverRevealIcon, SpringIconMotion } from "./HoverButton";

gsap.registerPlugin(useGSAP);

type Props = {
  before: string;
  after?: string;
  afterLabel?: string;
  description: string;
  ratio: number;
  revealSweep?: boolean;
  mode: Mode;
  onModeChange: (next: Mode) => void;
  versions: Version[];
  version: Version;
  onVersionChange: (next: Version) => void;
  downloadHref?: string;
  downloadName?: string;
  onUploadNew: () => void;
};

type ViewMode = "split" | "side";
const ZOOM_STEPS = [1, 1.5, 2, 3] as const;
const SPRING_SNAPPY = { type: "spring", stiffness: 460, damping: 34, mass: 0.7 } as const;
const MODE_LABELS: { key: Mode; label: string }[] = [
  { key: "both", label: "Restore" },
  { key: "repair", label: "Repair" },
  { key: "colorize", label: "Colorize" },
];

export default function Viewer({
  before,
  after,
  afterLabel = "Restored",
  description,
  ratio,
  revealSweep = false,
  mode,
  onModeChange,
  versions,
  version,
  onVersionChange,
  downloadHref,
  downloadName,
  onUploadNew,
}: Props) {
  const [split, setSplit] = useState(revealSweep ? 0 : 38);
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [peeking, setPeeking] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [expandedOpen, setExpandedOpen] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [hoveredDock, setHoveredDock] = useState<string | null>(null);

  const dockHover = (id: string) => ({
    onMouseEnter: () => setHoveredDock(id),
    onMouseLeave: () => setHoveredDock((cur) => (cur === id ? null : cur)),
    onFocus: () => setHoveredDock(id),
    onBlur: () => setHoveredDock((cur) => (cur === id ? null : cur)),
  });

  const rootRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const scrubTimerRef = useRef<number | null>(null);
  const savedTimerRef = useRef<number | null>(null);
  const zoom = ZOOM_STEPS[zoomIndex];

  useEffect(() => {
    setZoomIndex(0);
    setPan({ x: 0, y: 0 });
    setPeeking(false);
  }, [before]);

  useEffect(() => {
    if (!after && viewMode === "side") setViewMode("split");
  }, [after, viewMode]);

  useEffect(() => () => {
    if (scrubTimerRef.current) window.clearTimeout(scrubTimerRef.current);
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
  }, []);

  // Seamless handoff after Nano Banana WebGL reveal: glide comparison divider in from 0% -> 38%.
  useGSAP(() => {
    if (!revealSweep || !after) return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const proxy = { value: 0 };
      setSplit(0);
      gsap.to(proxy, {
        value: 38,
        duration: 0.78,
        delay: 0.12,
        ease: "power3.out",
        onUpdate: () => setSplit(Math.round(proxy.value)),
      });
    });
    mm.add("(prefers-reduced-motion: reduce)", () => {
      setSplit(38);
    });
    return () => mm.revert();
  }, { scope: rootRef, dependencies: [revealSweep, after] });

  // Keyboard shortcuts (Space hold original, S split/dual, F fullscreen, +/-/0 zoom).
  useEffect(() => {
    function isInteractive(target: EventTarget | null) {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        tag === "A" ||
        target.isContentEditable
      );
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const openDialogs = document.querySelectorAll("dialog[open]");
      if (openDialogs.length > 0 && !(openDialogs.length === 1 && openDialogs[0] === dialogRef.current)) {
        return;
      }

      if (event.code === "Space" && after && !isInteractive(event.target)) {
        event.preventDefault();
        setPeeking(true);
        return;
      }

      if (isInteractive(event.target)) return;

      const key = event.key.toLowerCase();
      if (key === "s" && after) {
        event.preventDefault();
        setViewMode((current) => (current === "split" ? "side" : "split"));
      } else if (key === "f") {
        event.preventDefault();
        toggleExpanded();
      } else if (key === "=" || key === "+") {
        event.preventDefault();
        stepZoom(1);
      } else if (key === "-") {
        event.preventDefault();
        stepZoom(-1);
      } else if (key === "0") {
        event.preventDefault();
        resetZoom();
      }
    }

    function onKeyUp(event: KeyboardEvent) {
      if (event.code === "Space") setPeeking(false);
    }

    function onBlur() {
      setPeeking(false);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [after, expandedOpen]);

  function notifyScrub() {
    setScrubbing(true);
    if (scrubTimerRef.current) window.clearTimeout(scrubTimerRef.current);
    scrubTimerRef.current = window.setTimeout(() => setScrubbing(false), 900);
  }

  function stepZoom(delta: number) {
    setZoomIndex((current) => {
      const next = Math.min(ZOOM_STEPS.length - 1, Math.max(0, current + delta));
      if (next === 0) setPan({ x: 0, y: 0 });
      return next;
    });
  }

  function resetZoom() {
    setZoomIndex(0);
    setPan({ x: 0, y: 0 });
  }

  function toggleExpanded() {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialog.open) {
      dialog.close();
      setExpandedOpen(false);
    } else {
      dialog.showModal();
      setExpandedOpen(true);
    }
  }

  function onCanvasPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (zoom <= 1) return;
    if ((event.target as HTMLElement).closest("button, input")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  }

  function onCanvasPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!panStartRef.current || zoom <= 1) return;
    const dx = event.clientX - panStartRef.current.x;
    const dy = event.clientY - panStartRef.current.y;
    const limit = ((zoom - 1) / zoom) * 46;
    const rect = event.currentTarget.getBoundingClientRect();
    const nextX = Math.max(-limit, Math.min(limit, panStartRef.current.panX + (dx / rect.width) * 100));
    const nextY = Math.max(-limit, Math.min(limit, panStartRef.current.panY + (dy / rect.height) * 100));
    setPan({ x: nextX, y: nextY });
  }

  function onCanvasPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!panStartRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    panStartRef.current = null;
    setIsPanning(false);
  }

  function onHandleDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (zoom <= 1) return;
    event.stopPropagation();
    const plate = event.currentTarget.closest(".plate");
    if (!plate) return;
    event.currentTarget.setPointerCapture(event.pointerId);

    const onMove = (moveEvent: PointerEvent) => {
      const rect = plate.getBoundingClientRect();
      const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      setSplit(Math.max(0, Math.min(100, Math.round(pct))));
      notifyScrub();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function triggerSavedFeedback() {
    setSavedFlash(true);
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setSavedFlash(false), 1800);
  }

  const effectiveAfter = after && !peeking ? after : undefined;
  const transformStyle = {
    transform: `scale(${zoom}) translate3d(${pan.x}%, ${pan.y}%, 0)`,
    transition: isPanning ? "none" : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
  };

  function renderOpticalDock(expanded: boolean) {
    const viewPillId = expanded ? "hud-view-exp" : "hud-view";
    return (
      <div className="studio-dock-wrap">
        <motion.div
          initial={{ y: 18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="studio-hud"
          role="toolbar"
          aria-label="Darkroom controls"
        >
          {/* Island 1: Optical Viewing Instruments */}
          <div className="hud-island">
            {after && (
              <>
                <div className="hud-group">
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    type="button"
                    className="hud-icon-btn"
                    aria-pressed={viewMode === "split"}
                    aria-label="Split comparison view"
                    title="Split view (S)"
                    onClick={() => setViewMode("split")}
                    {...dockHover("split")}
                  >
                    {viewMode === "split" && (
                      <motion.span layoutId={viewPillId} className="hud-smoked-pill" transition={SPRING_SNAPPY} />
                    )}
                    <span className="btn-sheen" aria-hidden="true" />
                    <SpringIconMotion active={hoveredDock === "split"} kind="pop">
                      <SplitHorizontalIcon size={17} />
                    </SpringIconMotion>
                    <span className="dock-label">Split</span>
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    type="button"
                    className="hud-icon-btn"
                    aria-pressed={viewMode === "side"}
                    aria-label="Side by side view"
                    title="Side by side (S)"
                    onClick={() => setViewMode("side")}
                    {...dockHover("dual")}
                  >
                    {viewMode === "side" && (
                      <motion.span layoutId={viewPillId} className="hud-smoked-pill" transition={SPRING_SNAPPY} />
                    )}
                    <span className="btn-sheen" aria-hidden="true" />
                    <SpringIconMotion active={hoveredDock === "dual"} kind="pop">
                      <ColumnsIcon size={17} />
                    </SpringIconMotion>
                    <span className="dock-label">Dual</span>
                  </motion.button>
                </div>

                <motion.button
                  whileTap={{ scale: 0.94 }}
                  type="button"
                  className={`hud-icon-btn ${peeking ? "is-peeking" : ""}`}
                  aria-pressed={peeking}
                  aria-label="Hold to view original"
                  title="Hold original (Space)"
                  onMouseEnter={() => setHoveredDock("original")}
                  onMouseLeave={() => setHoveredDock((cur) => (cur === "original" ? null : cur))}
                  onFocus={() => setHoveredDock("original")}
                  onPointerDown={() => setPeeking(true)}
                  onPointerUp={() => setPeeking(false)}
                  onPointerLeave={() => setPeeking(false)}
                  onPointerCancel={() => setPeeking(false)}
                  onKeyDown={(event) => {
                    if (event.key === " " || event.key === "Enter") {
                      event.preventDefault();
                      setPeeking(true);
                    }
                  }}
                  onKeyUp={(event) => {
                    if (event.key === " " || event.key === "Enter") setPeeking(false);
                  }}
                  onBlur={() => {
                    setPeeking(false);
                    setHoveredDock((cur) => (cur === "original" ? null : cur));
                  }}
                >
                  <span className="btn-sheen" aria-hidden="true" />
                  <SpringIconMotion active={hoveredDock === "original" || peeking} kind="expand">
                    <EyeIcon size={17} />
                  </SpringIconMotion>
                  <span className="dock-label">Original</span>
                </motion.button>

                <span className="hud-divider" aria-hidden="true" />
              </>
            )}

            <div className="hud-group">
              <motion.button
                whileTap={zoomIndex > 0 ? { scale: 0.9 } : undefined}
                type="button"
                className="hud-icon-btn"
                aria-label="Zoom out"
                title="Zoom out (-)"
                disabled={zoomIndex === 0}
                onClick={() => stepZoom(-1)}
                {...dockHover("zoom-out")}
              >
                <span className="btn-sheen" aria-hidden="true" />
                <SpringIconMotion active={hoveredDock === "zoom-out" && zoomIndex > 0} kind="pop">
                  <MagnifyingGlassMinusIcon size={16} />
                </SpringIconMotion>
              </motion.button>
              <motion.button
                whileTap={zoomIndex > 0 ? { scale: 0.92 } : undefined}
                type="button"
                className="hud-icon-btn hud-zoom-dial mono-data"
                aria-label={`Reset zoom, currently ${Math.round(zoom * 100)} percent`}
                title="Reset zoom (0)"
                disabled={zoomIndex === 0}
                onClick={resetZoom}
              >
                <NumberFlow value={Math.round(zoom * 100)} suffix="%" />
              </motion.button>
              <motion.button
                whileTap={zoomIndex < ZOOM_STEPS.length - 1 ? { scale: 0.9 } : undefined}
                type="button"
                className="hud-icon-btn"
                aria-label="Zoom in"
                title="Zoom in (+)"
                disabled={zoomIndex === ZOOM_STEPS.length - 1}
                onClick={() => stepZoom(1)}
                {...dockHover("zoom-in")}
              >
                <span className="btn-sheen" aria-hidden="true" />
                <SpringIconMotion active={hoveredDock === "zoom-in" && zoomIndex < ZOOM_STEPS.length - 1} kind="expand">
                  <MagnifyingGlassPlusIcon size={16} />
                </SpringIconMotion>
              </motion.button>
            </div>

            <span className="hud-divider" aria-hidden="true" />

            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              className="hud-icon-btn"
              aria-label={expanded ? "Close enlarged viewer" : "Open enlarged viewer"}
              title={expanded ? "Close fullscreen (Esc)" : "Expand viewer (F)"}
              onClick={toggleExpanded}
              {...dockHover(expanded ? "close-exp" : "expand")}
            >
              <span className="btn-sheen" aria-hidden="true" />
              <SpringIconMotion
                active={hoveredDock === (expanded ? "close-exp" : "expand")}
                kind={expanded ? "close" : "expand"}
              >
                {expanded ? <XIcon size={17} /> : <ArrowsOutIcon size={17} />}
              </SpringIconMotion>
            </motion.button>
          </div>

          {/* Island 2: Editorial Mode & Output Selector */}
          {!expanded && (
            <div className="hud-island">
              <div className="hud-group" role="group" aria-label="Restoration mode">
                {MODE_LABELS.map((item) => {
                  const active = mode === item.key;
                  return (
                    <motion.button
                      key={item.key}
                      whileTap={{ scale: 0.95 }}
                      type="button"
                      className="hud-mode-btn"
                      aria-pressed={active}
                      onClick={() => onModeChange(item.key)}
                    >
                      <span>{item.label}</span>
                      {active && (
                        <motion.span
                          layoutId="hud-mode-underline"
                          className="hud-mode-underline"
                          transition={SPRING_SNAPPY}
                        />
                      )}
                    </motion.button>
                  );
                })}
              </div>

              {versions.length > 1 && (
                <>
                  <span className="hud-divider" aria-hidden="true" />
                  <div className="hud-group" role="group" aria-label="Output version">
                    {versions.map((v) => {
                      const active = version === v;
                      return (
                        <motion.button
                          key={v}
                          whileTap={{ scale: 0.94 }}
                          type="button"
                          className="hud-ver-btn"
                          aria-pressed={active}
                          onClick={() => onVersionChange(v)}
                        >
                          {active && (
                            <motion.span layoutId="hud-ver-pill" className="hud-smoked-pill" transition={SPRING_SNAPPY} />
                          )}
                          <span>{v === "colorized" ? "Color" : "B&W"}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Standalone Sculpted Primary Pill (matches landing "Upload image") */}
          {!expanded && (
            downloadHref && downloadName ? (
              <motion.a
                whileHover={{ y: -2, scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                className={`dock-primary ${hoveredDock === "download" ? "is-hovered" : ""}`}
                href={downloadHref}
                download={downloadName}
                onClick={triggerSavedFeedback}
                {...dockHover("download")}
              >
                <span className="btn-sheen" aria-hidden="true" />
                <AnimatePresence mode="wait" initial={false}>
                  {savedFlash ? (
                    <motion.span
                      key="saved"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16 }}
                      className="inline-flex items-center gap-1.5"
                    >
                      <CheckIcon size={17} weight="bold" />
                      Saved PNG
                    </motion.span>
                  ) : (
                    <motion.span
                      key="download"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16 }}
                      className="inline-flex items-center"
                    >
                      <HoverRevealIcon show={hoveredDock === "download"} kind="down" size={17} gap={8}>
                        <DownloadSimpleIcon size={17} weight="bold" />
                      </HoverRevealIcon>
                      <span>Download</span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.a>
            ) : (
              <motion.button
                whileHover={{ y: -2, scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                type="button"
                className={`dock-primary ${hoveredDock === "upload-yours" ? "is-hovered" : ""}`}
                onClick={onUploadNew}
                {...dockHover("upload-yours")}
              >
                <span className="btn-sheen" aria-hidden="true" />
                <HoverRevealIcon show={hoveredDock === "upload-yours"} kind="up" size={17} gap={8}>
                  <UploadSimpleIcon size={17} weight="bold" />
                </HoverRevealIcon>
                <span>Upload yours</span>
              </motion.button>
            )
          )}
        </motion.div>
      </div>
    );
  }

  function renderStage(expanded: boolean) {
    return (
      <div className={`viewer ${expanded ? "expanded" : ""}`}>
        <div className="viewer-stage-area">
          <AnimatePresence mode="wait" initial={false}>
            {viewMode === "side" && after ? (
              <motion.div
                key="dual-stage"
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className={`dual-grid ${zoom > 1 ? "is-zoomed" : ""} ${isPanning ? "is-panning" : ""}`}
                style={{ ["--photo-ratio" as string]: ratio }}
                onPointerDown={onCanvasPointerDown}
                onPointerMove={onCanvasPointerMove}
                onPointerUp={onCanvasPointerUp}
                onPointerCancel={onCanvasPointerUp}
              >
                <div className="dual-pane">
                  <img src={before} alt={description} draggable={false} style={transformStyle} />
                  <span className="photo-tag photo-tag-left">Original</span>
                </div>
                <div className="dual-pane">
                  <img
                    src={peeking ? before : after}
                    alt={peeking ? description : `Processed ${description}`}
                    draggable={false}
                    style={transformStyle}
                  />
                  <span className={`photo-tag photo-tag-right ${peeking ? "photo-tag-accent" : ""}`}>
                    {peeking ? "Original" : afterLabel}
                  </span>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="split-stage"
                initial={{ opacity: 0, scale: 0.988 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.988 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className={`viewer-canvas ${zoom > 1 ? "is-zoomed" : ""} ${isPanning ? "is-panning" : ""}`}
                onPointerDown={onCanvasPointerDown}
                onPointerMove={onCanvasPointerMove}
                onPointerUp={onCanvasPointerUp}
                onPointerCancel={onCanvasPointerUp}
              >
                <div className="plate-transform" style={transformStyle}>
                  <div
                    className="plate"
                    style={{ width: `min(100%, ${ratio * 100}cqh)`, aspectRatio: ratio }}
                  >
                    <img className="scan" src={before} alt={description} draggable={false} />
                    {effectiveAfter && (
                      <>
                        <motion.img
                          key={effectiveAfter}
                          initial={{ opacity: 0.65 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.24 }}
                          className="scan scan-after"
                          src={effectiveAfter}
                          alt={`Processed ${description}`}
                          style={{ clipPath: `inset(0 0 0 ${split}%)` }}
                          draggable={false}
                        />
                        <input
                          className="plate-range"
                          aria-label="Compare original and restored photo"
                          type="range"
                          min="0"
                          max="100"
                          value={split}
                          style={zoom > 1 ? { pointerEvents: "none" } : undefined}
                          aria-valuetext={`${split}% original, ${100 - split}% ${afterLabel.toLowerCase()}`}
                          onChange={(event) => {
                            setSplit(event.currentTarget.valueAsNumber);
                            notifyScrub();
                          }}
                          onKeyDown={(event) => {
                            if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                              event.preventDefault();
                              const step = event.key === "ArrowRight" ? 10 : -10;
                              setSplit((current) => Math.max(0, Math.min(100, current + step)));
                              notifyScrub();
                            }
                          }}
                        />
                        <div className="divider" style={{ left: `${split}%` }}>
                          <span className={`split-readout mono-data ${scrubbing ? "is-visible" : ""}`}>
                            <NumberFlow value={split} suffix="%" /> / <NumberFlow value={100 - split} suffix="%" />
                          </span>
                          <div
                            className="handle"
                            style={zoom > 1 ? { pointerEvents: "auto", cursor: "ew-resize" } : undefined}
                            onPointerDown={onHandleDrag}
                          >
                            <CaretLeftIcon size={14} weight="bold" />
                            <CaretRightIcon size={14} weight="bold" />
                          </div>
                        </div>
                      </>
                    )}
                    {(!effectiveAfter || split > 8) && (
                      <span className={`photo-tag photo-tag-left ${peeking ? "photo-tag-accent" : ""}`}>
                        {peeking ? "Original" : effectiveAfter ? "Before" : "Original"}
                      </span>
                    )}
                    {effectiveAfter && split < 92 && (
                      <span className="photo-tag photo-tag-right">{afterLabel}</span>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {renderOpticalDock(expanded)}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="viewer-wrap">
      {renderStage(false)}
      <dialog
        className="lightbox-dialog"
        ref={dialogRef}
        aria-label="Enlarged darkroom viewer"
        onClose={() => setExpandedOpen(false)}
      >
        {expandedOpen && renderStage(true)}
      </dialog>
    </div>
  );
}
