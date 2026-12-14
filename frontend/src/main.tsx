import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowCounterClockwiseIcon, ArrowsHorizontalIcon, ArrowUpRightIcon, BandaidsIcon,
  CheckCircleIcon, CircleNotchIcon, DownloadSimpleIcon, FileImageIcon, GithubLogoIcon,
  InfoIcon, LockKeyIcon, PaletteIcon, QuestionIcon, StackIcon, UploadSimpleIcon,
  WarningCircleIcon, XIcon,
} from "@phosphor-icons/react";
import { preview, restore, type Mode, type Photo, type Results, type Version } from "./photos";
import Viewer from "./Viewer";
import "@fontsource-variable/figtree";
import "./styles.css";

const modes = {
  both: {
    title: "Repair and colorize", detail: "Reduce damage and add color.",
    action: "Restore photo", icon: StackIcon,
  },
  repair: {
    title: "Repair only", detail: "Removes all original color.",
    action: "Repair photo", icon: BandaidsIcon,
  },
  colorize: {
    title: "Colorize only", detail: "For clean grayscale scans.",
    action: "Colorize photo", icon: PaletteIcon,
  },
};

const examples = {
  portrait: "Audrey Hepburn, 1957",
  mountains: "The Tetons and the Snake River",
  square: "Longacre Square, New York, 1898",
  flight: "Amelia Earhart beside her plane",
};

const privacy = <span className="privacy"><LockKeyIcon size={17} /> Your photos are never stored</span>;

function Header() {
  const help = useRef<HTMLDialogElement>(null);
  return (
    <header className="bg-white border-b border-line">
      <div className="wrap flex items-center justify-between h-16 sm:h-[76px]">
        <div className="wordmark flex items-center gap-2.5">
          <img src="/favicon.svg" width="34" height="34" alt="" />Revivle
        </div>
        <nav className="flex items-center gap-2 sm:gap-5" aria-label="Resources">
          <button className="text-link" onClick={() => help.current?.showModal()}>
            <QuestionIcon size={20} /> How it works
          </button>
          <span className="h-5 border-l border-line" />
          <a className="text-link" aria-label="GitHub repository" href="https://github.com/faizarii/revivle"
            target="_blank" rel="noopener noreferrer">
            <GithubLogoIcon weight="fill" size={21} />
            <span className="hidden sm:inline">GitHub</span>
            <ArrowUpRightIcon className="hidden sm:inline" size={15} weight="bold" />
          </a>
        </nav>
      </div>
      <dialog ref={help} className="help" aria-labelledby="help-title"
        onClick={(event) => { if (event.target === event.currentTarget) help.current?.close(); }}>
        <div>
          <div className="flex items-center justify-between">
            <h2 id="help-title">How it works</h2>
            <button className="text-link" aria-label="Close help" onClick={() => help.current?.close()}>
              <XIcon size={21} />
            </button>
          </div>
          <h3>Choose one scan</h3>
          <p>Use a still JPG, PNG or WebP up to 10 MB, 16 megapixels and 8192 pixels per side.
            Your photo goes to the server only when you start processing. It stays in memory and is never saved.</p>
          <h3>Pick a restoration mode</h3>
          <p>Repair reduces marks and noise in black and white. Colorize predicts colors from light and
            shadow. Choose both to get two versions, or use Colorize only to keep fine details in a clean scan.</p>
          <h3>Compare and download</h3>
          <p>Drag the divider or use the left and right arrow keys. Choose a version and download
            it as a PNG before you start over.</p>
          <p className="border-t border-line pt-4 mt-5 text-sm">The example photos are public-domain scans.
            Switch modes to see results from the same models that process your photo.</p>
        </div>
      </dialog>
    </header>
  );
}

function PhotoStack() {
  return (
    <svg width="78" height="60" viewBox="0 0 78 60" fill="none" aria-hidden="true">
      <g transform="rotate(-13 31 28)">
        <rect x="8" y="9" width="44" height="36" rx="5" fill="#dad9ff" stroke="#918cf4" strokeWidth="2" />
      </g>
      <g transform="rotate(7 44 30)">
        <rect x="20" y="11" width="48" height="38" rx="5" fill="#fff" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="34" cy="23" r="4" fill="#a29bff" />
        <path d="M25 41l9-9 6 5 10-12q1-1 2 0l11 13v5H25Z" fill="#bbb7ff" />
        <path d="M25 41l8-8q1-1 2 0l5 4 10-12q1-1 2 0l11 13" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </g>
      <circle cx="61" cy="46" r="12" fill="currentColor" stroke="#f6f6ff" strokeWidth="2.5"/>
      <path d="M61 41v10m-5-5h10" stroke="white" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function App() {
  const [sample, setSample] = useState<keyof typeof examples>("portrait");
  const [mode, setMode] = useState<Mode>("both");
  const [photo, setPhoto] = useState<Photo>();
  const [results, setResults] = useState<Results>();
  const [version, setVersion] = useState<Version>("colorized");
  const [error, setError] = useState<{ message: string; retry: boolean }>();
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<"reading" | "processing">();
  const picker = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const processButton = useRef<HTMLButtonElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);
  useEffect(() => () => {
    if (results) Object.values(results).forEach(URL.revokeObjectURL);
  }, [results]);
  useEffect(() => {
    if (error?.retry) processButton.current?.focus({ preventScroll: true });
    alert.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  function showWorkspace() {
    requestAnimationFrame(() => {
      const target = resultTitle.current ?? processButton.current ?? uploadButton.current;
      target?.focus({ preventScroll: true });
      workspace.current?.scrollIntoView({ block: "nearest" });
    });
  }

  async function select(files: FileList) {
    if (busy || !files.length) return;
    setError(undefined);
    setBusy("reading");
    try {
      const next = await preview(files);
      setPhoto(next);
      setResults(undefined);
      showWorkspace();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Cannot read this photo. Choose another.";
      setError({ message, retry: false });
    } finally {
      setBusy(undefined);
    }
  }

  async function processPhoto() {
    if (!photo || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setError(undefined);
    setBusy("processing");
    try {
      const images = await restore(photo.file, mode, controller.signal);
      setVersion(images.colorized ? "colorized" : "repaired");
      setResults(images);
      showWorkspace();
    } catch (reason) {
      if (!controller.signal.aborted) {
        const message = reason instanceof TypeError ? "Connection lost. Check your network and try again."
          : reason instanceof Error ? reason.message : "Processing failed. Please try again.";
        setError({ message, retry: true });
      } else {
        showWorkspace();
      }
    } finally {
      setBusy(undefined);
      request.current = null;
    }
  }

  function reset() {
    setPhoto(undefined);
    setResults(undefined);
    setMode("both");
    setError(undefined);
    showWorkspace();
  }

  const example = `/examples/${sample}`;
  const processing = busy === "processing";
  const versions = Object.keys(results ?? {}) as Version[];

  return (
    <div className="min-h-dvh"
      onDragOver={(event) => {
        event.preventDefault();
        if (!busy && event.dataTransfer.types.includes("Files")) setDragging(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void select(event.dataTransfer.files);
      }}>
      <Header />
      <main className="wrap">
        <div className={photo ? "intro active" : "intro"}>
          <div>
            <h1>Photo restoration</h1>
            <p>Repair damaged scans and add color to black-and-white photos.</p>
          </div>
          {privacy}
        </div>

        <div className="workspace" ref={workspace}>
          <section className="min-w-0" aria-label={photo ? "Your photo" : "Example comparison"}>
            <Viewer key={photo?.url ?? sample}
              before={photo?.url ?? `${example}.jpg`}
              after={photo ? results?.[version] : `${example}-${mode}.jpg`}
              description={photo ? `photo: ${photo.file.name}` : `example: ${examples[sample]}`}
              ratio={photo ? photo.width / photo.height : 1.5} />

            <div className="strip">
              {photo ? (
                <>
                  <FileImageIcon className="shrink-0 text-muted" size={23} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{photo.file.name}</p>
                    <p className="text-sm text-muted">{photo.width} × {photo.height} px</p>
                  </div>
                  <button className="text-link" disabled={!!busy} onClick={reset}>
                    <ArrowCounterClockwiseIcon size={18} />Start over
                  </button>
                </>
              ) : (
                <>
                  <span className="font-semibold">Examples</span>
                  <div className="examples">
                    {(Object.keys(examples) as (keyof typeof examples)[]).map(key => (
                      <button key={key} aria-pressed={sample === key} onClick={() => setSample(key)}
                        aria-label={`Show example: ${examples[key]}`} title={examples[key]}>
                        <img src={`/examples/${key}.jpg`} width="78" height="55" alt="" />
                      </button>
                    ))}
                  </div>
                  <span className="compare-hint"><ArrowsHorizontalIcon size={19} />Drag to compare</span>
                </>
              )}
            </div>
          </section>

          <section className="panel" aria-label="Photo controls">
            <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp"
              onChange={event => {
                if (event.target.files) void select(event.target.files);
                event.target.value = "";
              }} />
            {!photo && (
              <button className="dropzone" ref={uploadButton} onClick={() => picker.current?.click()}
                disabled={!!busy} aria-label="Upload photo" aria-describedby="formats">
                <PhotoStack />
                <span className="drop-title">Drop your photo here</span>
                <span className="text-muted text-sm" id="formats">JPG, PNG or WebP · Up to 10 MB</span>
                <span className="primary"><UploadSimpleIcon size={20} weight="bold" />Upload photo</span>
                {privacy}
              </button>
            )}
            {error && (
              <div className="error" role="alert" ref={alert}>
                <WarningCircleIcon className="shrink-0" size={20} />{error.message}
              </div>
            )}
            {results && photo ? (
              <>
                <div>
                  <h2 ref={resultTitle} tabIndex={-1}>Your {versions.length > 1 ? "results" : "result"}</h2>
                  <p className="mt-2 text-muted">
                    {versions.length > 1 ? "Select a version to compare and download." : "Drag the divider to compare with the original."}
                  </p>
                </div>
                <div className="grid gap-3">
                  {versions.map((key) => (
                    <button key={key} disabled={versions.length === 1} aria-pressed={key === version}
                      className="version" onClick={() => setVersion(key)}>
                      <img src={results[key]} alt="" />
                      {key === "colorized" ? "Colorized" : "Repaired"}
                      {version === key && <CheckCircleIcon size={23} weight="fill" className="ml-auto text-accent" />}
                    </button>
                  ))}
                </div>
                <div className="grid gap-2 mt-auto">
                  <a className="primary" href={results[version]}
                    download={`${photo.file.name.replace(/\.[^.]*$/, "")}-${version}.png`}>
                    <DownloadSimpleIcon size={21} weight="bold" />Download PNG
                  </a>
                  <button className="text-link" onClick={() => {
                    setResults(undefined);
                    setError(undefined);
                    showWorkspace();
                  }}>Try another mode</button>
                </div>
              </>
            ) : (
              <>
                <fieldset disabled={!!busy}>
                  <legend>Restoration mode</legend>
                  <div className="grid gap-2.5">
                    {(Object.keys(modes) as Mode[]).map(key => {
                      const { title, detail, icon: Icon } = modes[key];
                      return (
                        <label className="mode" key={key}>
                          <Icon size={25} className="mode-icon" weight={mode === key ? "duotone" : "regular"} />
                          <span className="flex-1">
                            <span className="font-semibold">{title}</span>
                            <span className="mode-description">{detail}</span>
                          </span>
                          <input type="radio" name="mode" value={key} checked={key === mode}
                            onChange={() => { setMode(key); setError(undefined); }} />
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                {photo && (
                  <div className="grid gap-2 mt-auto">
                    <button className="primary" disabled={!!busy} ref={processButton} onClick={processPhoto}>
                      {processing ? <><CircleNotchIcon className="spinner" />Processing photo…</>
                        : error?.retry ? "Retry" : modes[mode].action}
                    </button>
                    {processing ? (
                      <button className="text-link" onClick={() => request.current?.abort()}>Cancel</button>
                    ) : (
                      <button className="text-link" disabled={!!busy} onClick={() => picker.current?.click()}>Change photo</button>
                    )}
                  </div>
                )}
              </>
            )}
            <span className="sr-only" role="status">
              {busy === "reading" ? "Reading photo" : processing ? "Processing photo" :
                results ? "Processing complete" : photo ? "Photo ready" : ""}
            </span>
          </section>
        </div>
        <footer>
          <InfoIcon size={18} className="shrink-0" />
          <p>Colors are estimates, not historical facts. The models work at 256 × 256 pixels, so fine detail is limited.</p>
        </footer>
      </main>
      {dragging && (
        <div className="drag-cover" onDragLeave={() => setDragging(false)}>
          <div><UploadSimpleIcon size={40} />Drop your photo to preview it</div>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
