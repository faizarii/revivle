import os
import struct
from io import BytesIO
from typing import Literal

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

from . import ROOT


Mode = Literal["both", "repair", "colorize"]
MAX_BYTES = 10_000_000
MAX_PIXELS = 16_000_000
MAX_SIDE = 8192
REPAIR_MAX_SIDE = 768
COLOR_MAX_SIDE = 512
TILE_SIZE = 768
TILE_OVERLAP = 64
PAD_MULTIPLE = 32


class InvalidPhoto(ValueError):
    pass


def decode(data: bytes) -> np.ndarray:
    try:
        with Image.open(BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as image:
            if max(image.size) > MAX_SIDE or image.width * image.height > MAX_PIXELS:
                raise InvalidPhoto("Choose a photo up to 16 megapixels and 8192 pixels per side.")
            if getattr(image, "is_animated", False):
                raise InvalidPhoto("Choose a still photo instead of an animation.")
            ImageOps.exif_transpose(image, in_place=True)
            rgb = np.asarray(image.convert("RGB"))
    except InvalidPhoto:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError, OverflowError, struct.error):
        raise InvalidPhoto("Cannot read this photo. Choose a valid JPG, PNG or WebP.") from None
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)


def pad_border(img_2d: np.ndarray, pad_h: int, pad_w: int) -> np.ndarray:
    if pad_h == 0 and pad_w == 0:
        return img_2d
    h, w = img_2d.shape[:2]
    # BORDER_REFLECT_101 requires border size strictly smaller than the image dimension.
    border = cv2.BORDER_REFLECT_101 if (pad_h < h and pad_w < w) else cv2.BORDER_REPLICATE
    return cv2.copyMakeBorder(img_2d, 0, pad_h, 0, pad_w, border)


def pad_to_multiple(img_2d: np.ndarray, multiple: int = PAD_MULTIPLE) -> np.ndarray:
    h, w = img_2d.shape[:2]
    pad_h = (multiple - h % multiple) % multiple
    pad_w = (multiple - w % multiple) % multiple
    return pad_border(img_2d, pad_h, pad_w)


def model_input(gray: np.ndarray) -> np.ndarray:
    padded = pad_to_multiple(gray, PAD_MULTIPLE)
    return (padded.astype(np.float32) / 127.5 - 1.0)[None, None]


def make_blend_window(h: int, w: int) -> np.ndarray:
    wy = np.hanning(h + 2)[1:-1].astype(np.float32)
    wx = np.hanning(w + 2)[1:-1].astype(np.float32)
    return np.outer(wy, wx) + 1e-4


def gray_to_lab(gray: np.ndarray) -> np.ndarray:
    rgb = cv2.cvtColor(gray, cv2.COLOR_GRAY2RGB)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)


def combine(gray: np.ndarray, ab: np.ndarray) -> np.ndarray:
    # Combine full-resolution lightness and predicted ab channels in bounded 128-row bands.
    rgb = np.empty((*gray.shape, 3), dtype=np.uint8)
    for start in range(0, gray.shape[0], 128):
        rows = slice(start, start + 128)
        lab = gray_to_lab(gray[rows])
        lab[:, :, 1:] = ab[rows]
        color = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
        rgb[rows] = np.clip(color, 0, 1) * 255
    return rgb


def png(pixels: np.ndarray) -> bytes:
    buffer = BytesIO()
    Image.fromarray(pixels).save(buffer, format="PNG", compress_level=3)
    return buffer.getvalue()


class Restorer:
    def __init__(self):
        cv2.setNumThreads(1)
        ort.disable_telemetry_events()
        options = ort.SessionOptions()
        options.intra_op_num_threads = min(4, os.cpu_count() or 2)
        self.repair, self.colorize = (
            ort.InferenceSession(str(ROOT / "outputs" / "models" / name), options, providers=["CPUExecutionProvider"])
            for name in ("stage1_repair_nafnet.onnx", "stage2_colorizer_v4.onnx")
        )

    def _run_repair_tiled(self, gray_u8: np.ndarray) -> np.ndarray:
        h, w = gray_u8.shape
        if h <= TILE_SIZE and w <= TILE_SIZE:
            x = model_input(gray_u8)
            out = self.repair.run(["repaired_gray"], {"degraded_gray": x})[0]
            return ((out[0, 0] + 1.0) * 0.5).clip(0.0, 1.0)[:h, :w]

        stride = TILE_SIZE - TILE_OVERLAP
        pad_bottom = max(0, TILE_SIZE - h)
        pad_right = max(0, TILE_SIZE - w)
        work = pad_border(gray_u8, pad_bottom, pad_right)
        wh, ww = work.shape

        ys = list(range(0, max(1, wh - TILE_SIZE + 1), stride))
        if ys[-1] != wh - TILE_SIZE:
            ys.append(wh - TILE_SIZE)
        xs = list(range(0, max(1, ww - TILE_SIZE + 1), stride))
        if xs[-1] != ww - TILE_SIZE:
            xs.append(ww - TILE_SIZE)

        acc = np.zeros((wh, ww), dtype=np.float32)
        weight_sum = np.zeros((wh, ww), dtype=np.float32)
        win = make_blend_window(TILE_SIZE, TILE_SIZE)

        for y in ys:
            for x0 in xs:
                tile = work[y : y + TILE_SIZE, x0 : x0 + TILE_SIZE]
                inp = (tile.astype(np.float32) / 127.5 - 1.0)[None, None]
                out = self.repair.run(["repaired_gray"], {"degraded_gray": inp})[0]
                rep_tile = ((out[0, 0] + 1.0) * 0.5).clip(0.0, 1.0)
                acc[y : y + TILE_SIZE, x0 : x0 + TILE_SIZE] += rep_tile * win
                weight_sum[y : y + TILE_SIZE, x0 : x0 + TILE_SIZE] += win

        return (acc / np.maximum(weight_sum, 1e-6)).clip(0.0, 1.0)[:h, :w]

    def _run_colorize(self, gray_01: np.ndarray, orig_size: tuple[int, int]) -> np.ndarray:
        h, w = gray_01.shape
        scale = min(1.0, COLOR_MAX_SIDE / max(h, w))
        ch = max(1, int(round(h * scale)))
        cw = max(1, int(round(w * scale)))
        if (ch, cw) != (h, w):
            small = cv2.resize(gray_01, (cw, ch), interpolation=cv2.INTER_AREA)
        else:
            small = gray_01

        padded = pad_to_multiple(small, PAD_MULTIPLE).astype(np.float32)
        lightness = (gray_to_lab(padded)[:, :, 0] / 50.0 - 1.0)[None, None]
        ab_pad = self.colorize.run(["ab_channels"], {"L_channel": lightness})[0]
        ab = (ab_pad[0].transpose(1, 2, 0) * 128.0).clip(-127, 127)[:ch, :cw, :]
        return cv2.resize(ab, orig_size, interpolation=cv2.INTER_CUBIC)

    def run(self, data: bytes, mode: Mode) -> dict[str, bytes]:
        gray = decode(data)
        orig_h, orig_w = gray.shape
        orig_size = (orig_w, orig_h)
        results: dict[str, bytes] = {}

        if mode == "colorize":
            base_for_color = gray.astype(np.float32) / 255.0
            full = base_for_color
        else:
            scale_rep = min(1.0, REPAIR_MAX_SIDE / max(orig_h, orig_w))
            if scale_rep < 1.0:
                rh = max(1, int(round(orig_h * scale_rep)))
                rw = max(1, int(round(orig_w * scale_rep)))
                gray_work = cv2.resize(gray, (rw, rh), interpolation=cv2.INTER_AREA)
            else:
                gray_work = gray

            rep_01 = self._run_repair_tiled(gray_work)
            base_for_color = rep_01
            if rep_01.shape != (orig_h, orig_w):
                full = cv2.resize(rep_01, orig_size, interpolation=cv2.INTER_CUBIC).clip(0.0, 1.0)
            else:
                full = rep_01
            results["repaired"] = png((full * 255).astype(np.uint8))

        if mode != "repair":
            ab_full = self._run_colorize(base_for_color, orig_size)
            results["colorized"] = png(combine(full, ab_full))

        return results
