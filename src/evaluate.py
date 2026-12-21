"""Quantitative evaluation (PSNR, SSIM, LPIPS) and ONNX sanity checks."""

import random

import cv2
import numpy as np
import onnxruntime as ort
from skimage.metrics import peak_signal_noise_ratio as compute_psnr
from skimage.metrics import structural_similarity as compute_ssim

from .utils import load_config


def check_onnx_flat_stability(onnx_path: str, values: tuple[float, ...] = (-0.9, -0.5, 0.0, 0.5, 0.9)) -> list[dict]:
    sess = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
    report = []
    for val in values:
        inp = np.full((1, 1, 128, 128), val, dtype=np.float32)
        out = sess.run(["repaired_gray"], {"degraded_gray": inp})[0][0, 0]
        report.append(
            {
                "input": val,
                "mean": float(out.mean()),
                "std": float(out.std()),
                "pct_clipped_white": float((out >= 0.99).mean() * 100.0),
            }
        )
    return report


def evaluate_pytorch_models(repair_model, color_G, test_paths: list[str], img_size: int = 256, device="cpu") -> dict:
    import lpips
    import torch

    from .data_loader import center_crop_and_resize, degrade_grayscale, gray_tensor_to_L_tensor, lab_tensors_to_rgb, rgb_to_lab_tensors

    repair_model.eval()
    color_G.eval()
    lpips_fn = lpips.LPIPS(net="alex").to(device).eval()

    def _lpips(a: np.ndarray, b: np.ndarray) -> float:
        if a.ndim == 2:
            a = np.repeat(a[:, :, None], 3, axis=2)
            b = np.repeat(b[:, :, None], 3, axis=2)
        t1 = torch.from_numpy(a.transpose(2, 0, 1)).unsqueeze(0).float().to(device) * 2.0 - 1.0
        t2 = torch.from_numpy(b.transpose(2, 0, 1)).unsqueeze(0).float().to(device) * 2.0 - 1.0
        with torch.no_grad():
            return float(lpips_fn(t1, t2).item())

    metrics = {
        "stage1_repair": {"psnr": [], "ssim": [], "lpips": []},
        "stage2_color_rgb": {"psnr": [], "ssim": [], "lpips": []},
        "end2end_rgb": {"psnr": [], "ssim": [], "lpips": []},
    }

    for idx, path in enumerate(test_paths):
        rgb = center_crop_and_resize(cv2.cvtColor(cv2.imread(path), cv2.COLOR_BGR2RGB), img_size)
        rgb_01 = rgb.astype(np.float32) / 255.0
        clean_gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        clean_gray_01 = clean_gray.astype(np.float32) / 255.0

        random.seed(idx + 9999)
        np.random.seed(idx + 9999)
        deg_gray, _ = degrade_grayscale(clean_gray)
        deg_t = torch.from_numpy((deg_gray.astype(np.float32) / 127.5) - 1.0).unsqueeze(0).unsqueeze(0).to(device)

        with torch.no_grad():
            rep_t = repair_model(deg_t)
            L_clean_t, _ = rgb_to_lab_tensors(rgb)
            L_clean_t = L_clean_t.unsqueeze(0).to(device)
            ab_oracle = color_G(L_clean_t)
            L_rep_t = gray_tensor_to_L_tensor(rep_t)
            ab_e2e = color_G(L_rep_t)

        rep_01 = ((rep_t[0, 0].float().cpu().numpy() + 1.0) * 0.5).clip(0, 1)
        rgb_s2 = lab_tensors_to_rgb(L_clean_t[0], ab_oracle[0])
        rgb_e2e = lab_tensors_to_rgb(L_rep_t[0], ab_e2e[0])

        metrics["stage1_repair"]["psnr"].append(compute_psnr(clean_gray_01, rep_01, data_range=1.0))
        metrics["stage1_repair"]["ssim"].append(compute_ssim(clean_gray_01, rep_01, data_range=1.0))
        metrics["stage1_repair"]["lpips"].append(_lpips(clean_gray_01, rep_01))

        metrics["stage2_color_rgb"]["psnr"].append(compute_psnr(rgb_01, rgb_s2, data_range=1.0))
        metrics["stage2_color_rgb"]["ssim"].append(compute_ssim(rgb_01, rgb_s2, data_range=1.0, channel_axis=-1))
        metrics["stage2_color_rgb"]["lpips"].append(_lpips(rgb_01, rgb_s2))

        metrics["end2end_rgb"]["psnr"].append(compute_psnr(rgb_01, rgb_e2e, data_range=1.0))
        metrics["end2end_rgb"]["ssim"].append(compute_ssim(rgb_01, rgb_e2e, data_range=1.0, channel_axis=-1))
        metrics["end2end_rgb"]["lpips"].append(_lpips(rgb_01, rgb_e2e))

    return {
        k: {m: float(np.mean(v)) for m, v in vals.items()}
        for k, vals in metrics.items()
    }


if __name__ == "__main__":
    cfg = load_config()
    for row in check_onnx_flat_stability(cfg["paths"]["stage1_onnx"]):
        print(row)
