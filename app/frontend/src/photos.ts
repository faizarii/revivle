export type Mode = "both" | "repair" | "colorize";
export type Version = "colorized" | "repaired";
export type Results = Partial<Record<Version, string>>;
export type Photo = { file: File; url: string; width: number; height: number };

const invalid = "Choose a valid JPG, PNG or WebP photo.";
const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

let warmedUp = false;

export function warmupBackend(): void {
  if (warmedUp || !API_BASE) return;
  warmedUp = true;
  void fetch(`${API_BASE}/api/health`, { method: "GET" }).catch(() => {});
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatAspectRatio(width: number, height: number): string {
  if (!width || !height) return "";
  const ratio = width / height;
  const presets: [number, string][] = [
    [1, "1:1"],
    [4 / 3, "4:3"],
    [3 / 4, "3:4"],
    [3 / 2, "3:2"],
    [2 / 3, "2:3"],
    [16 / 9, "16:9"],
    [9 / 16, "9:16"],
    [5 / 4, "5:4"],
    [4 / 5, "4:5"],
  ];
  for (const [target, label] of presets) {
    if (Math.abs(ratio - target) < 0.03) return label;
  }
  return `${ratio.toFixed(2)}:1`;
}

export async function preview(files: FileList): Promise<Photo> {
  if (files.length !== 1) throw new Error("Choose one photo at a time.");
  const file = files[0];
  if (!file.size) throw new Error("This file is empty. Choose another photo.");
  if (file.size > 10_000_000) throw new Error("Choose a photo of 10 MB or less.");

  const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (
    !header.startsWith("\xff\xd8\xff") &&
    !header.startsWith("\x89PNG\r\n\x1a\n") &&
    !(header.startsWith("RIFF") && header.endsWith("WEBP"))
  ) throw new Error(invalid);

  const image = new Image();
  const url = URL.createObjectURL(file);
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(invalid);
  }
  const { naturalWidth: width, naturalHeight: height } = image;
  if (Math.max(width, height) > 8192 || width * height > 16_000_000) {
    URL.revokeObjectURL(url);
    throw new Error("Choose a photo up to 16 megapixels and 8192 pixels per side.");
  }
  return { file, url, width, height };
}

export async function restore(file: File, mode: Mode, signal: AbortSignal): Promise<Results> {
  const response = await fetch(`${API_BASE}/api/restore?mode=${mode}`, {
    method: "POST",
    body: file,
    signal,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.detail === "string" ? error.detail :
      "The server couldn't process your photo. Please try again.");
  }
  const data = await response.formData();
  signal.throwIfAborted();
  const selected: Version[] = mode === "both" ? ["colorized", "repaired"]
    : [mode === "repair" ? "repaired" : "colorized"];
  const images = selected.map((key) => {
    const image = data.get(key);
    if (!(image instanceof Blob) || image.type !== "image/png" || !image.size)
      throw new Error("The server returned an incomplete result. Please try again.");
    return image;
  });
  return Object.fromEntries(selected.map((key, i) => [key, URL.createObjectURL(images[i])]));
}
