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
MODEL_SIZE = (256, 256)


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


def model_input(gray: np.ndarray) -> np.ndarray:
    small = cv2.resize(gray, MODEL_SIZE, interpolation=cv2.INTER_AREA)
    return (small.astype(np.float32) / 127.5 - 1.0)[None, None]


def gray_to_lab(gray: np.ndarray) -> np.ndarray:
    rgb = cv2.cvtColor(gray, cv2.COLOR_GRAY2RGB)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)


def combine(gray: np.ndarray, ab: np.ndarray) -> np.ndarray:
    # Resize the entire image as in Section 8, but bound the float RGB/LAB buffers.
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
        options.intra_op_num_threads = 2
        self.repair, self.colorize = (
            ort.InferenceSession(str(ROOT / "models" / name), options, providers=["CPUExecutionProvider"])
            for name in ("stage1_repair.onnx", "stage2_colorizer.onnx")
        )

    def run(self, data: bytes, mode: Mode) -> dict[str, bytes]:
        gray = decode(data)
        size = gray.shape[::-1]
        x = model_input(gray)
        results = {}

        if mode == "colorize":
            small = (x[0, 0] + 1.0) * 0.5
            full = gray.astype(np.float32) / 255.0
        else:
            repair = self.repair.run(["repaired_gray"], {"degraded_gray": x})[0]
            small = ((repair[0, 0] + 1.0) * 0.5).clip(0, 1)
            full = cv2.resize(small, size, interpolation=cv2.INTER_CUBIC).clip(0, 1)
            results["repaired"] = png((full * 255).astype(np.uint8))

        if mode != "repair":
            lightness = gray_to_lab(small)[:, :, 0] / 50.0 - 1.0
            ab = self.colorize.run(["ab_channels"], {"L_channel": lightness[None, None]})[0]
            ab = (ab[0].transpose(1, 2, 0) * 128.0).clip(-127, 127)
            ab_full = cv2.resize(ab, size, interpolation=cv2.INTER_CUBIC)
            results["colorized"] = png(combine(full, ab_full))

        return results
