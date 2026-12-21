"""Shared utilities: seeding, config loading, padding, tiled inference, and ONNX export."""

from pathlib import Path
import random

import cv2
import numpy as np
import yaml

try:
    import torch
except ImportError:
    torch = None


def load_config(config_path: str | Path = "config/config.yaml") -> dict:
    with open(config_path, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def seed_everything(seed: int = 42) -> None:
    random.seed(seed)
    np.random.seed(seed)
    if torch is not None:
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)


def pad_to_multiple(img_2d: np.ndarray, multiple: int = 32) -> tuple[np.ndarray, tuple[int, int]]:
    h, w = img_2d.shape[:2]
    pad_h = (multiple - h % multiple) % multiple
    pad_w = (multiple - w % multiple) % multiple
    if pad_h == 0 and pad_w == 0:
        return img_2d, (0, 0)
    border = cv2.BORDER_REFLECT_101 if (pad_h < h and pad_w < w) else cv2.BORDER_REPLICATE
    return cv2.copyMakeBorder(img_2d, 0, pad_h, 0, pad_w, border), (pad_h, pad_w)


def make_blend_window(h: int, w: int) -> np.ndarray:
    wy = np.hanning(h + 2)[1:-1].astype(np.float32)
    wx = np.hanning(w + 2)[1:-1].astype(np.float32)
    return np.outer(wy, wx) + 1e-4


def export_models_to_onnx(
    repair_model,
    colorizer_model,
    repair_onnx_path: str | Path,
    color_onnx_path: str | Path,
    img_size: int = 256,
    opset_version: int = 17,
) -> None:
    if torch is None:
        raise RuntimeError("PyTorch is required to export ONNX models.")

    repair_cpu = repair_model.to("cpu").eval()
    color_cpu = colorizer_model.to("cpu").eval()
    dummy = torch.randn(1, 1, img_size, img_size)

    Path(repair_onnx_path).parent.mkdir(parents=True, exist_ok=True)
    Path(color_onnx_path).parent.mkdir(parents=True, exist_ok=True)

    torch.onnx.export(
        repair_cpu,
        dummy,
        str(repair_onnx_path),
        input_names=["degraded_gray"],
        output_names=["repaired_gray"],
        dynamic_axes={
            "degraded_gray": {0: "batch", 2: "height", 3: "width"},
            "repaired_gray": {0: "batch", 2: "height", 3: "width"},
        },
        opset_version=opset_version,
        dynamo=False,
    )

    torch.onnx.export(
        color_cpu,
        dummy,
        str(color_onnx_path),
        input_names=["L_channel"],
        output_names=["ab_channels"],
        dynamic_axes={
            "L_channel": {0: "batch", 2: "height", 3: "width"},
            "ab_channels": {0: "batch", 2: "height", 3: "width"},
        },
        opset_version=opset_version,
        dynamo=False,
    )
