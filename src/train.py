"""Training losses and pipelines for Stage 1 (repair), Stage 2 (colorization), and Stage 2.5 (E2E fine-tuning)."""

import math
from pathlib import Path

import numpy as np
from skimage.metrics import peak_signal_noise_ratio as compute_psnr
from skimage.metrics import structural_similarity as compute_ssim
import torch
import torch.nn as nn
import torch.nn.functional as F
from tqdm.auto import tqdm

from .data_loader import build_dataloaders, gray_tensor_to_L_tensor, lab_tensors_to_rgb, split_dataset_paths
from .model import ColorizerGenerator, NAFNetRepairGray, PatchDiscriminator
from .utils import export_models_to_onnx, load_config, seed_everything


class SSIMLoss(nn.Module):
    def __init__(self, window_size: int = 11, sigma: float = 1.5):
        super().__init__()
        coords = torch.arange(window_size, dtype=torch.float32) - window_size // 2
        g = torch.exp(-(coords ** 2) / (2 * sigma ** 2))
        g = g / g.sum()
        self.register_buffer("window", (g[:, None] * g[None, :]).unsqueeze(0).unsqueeze(0))
        self.pad = window_size // 2

    def forward(self, pred: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
        x = ((pred.float() + 1.0) * 0.5).clamp(0.0, 1.0)
        y = ((target.float() + 1.0) * 0.5).clamp(0.0, 1.0)
        mu_x = F.conv2d(x, self.window, padding=self.pad)
        mu_y = F.conv2d(y, self.window, padding=self.pad)
        sx = F.conv2d(x * x, self.window, padding=self.pad) - mu_x ** 2
        sy = F.conv2d(y * y, self.window, padding=self.pad) - mu_y ** 2
        sxy = F.conv2d(x * y, self.window, padding=self.pad) - mu_x * mu_y
        c1, c2 = 0.01 ** 2, 0.03 ** 2
        ssim = ((2 * mu_x * mu_y + c1) * (2 * sxy + c2)) / ((mu_x ** 2 + mu_y ** 2 + c1) * (sx + sy + c2) + 1e-8)
        return 1.0 - ssim.mean()


def residual_gradient_loss(pred: torch.Tensor, target: torch.Tensor, eps: float = 1e-3) -> torch.Tensor:
    err = pred.float() - target.float()
    dx = err[:, :, :, 1:] - err[:, :, :, :-1]
    dy = err[:, :, 1:, :] - err[:, :, :-1, :]
    return torch.sqrt(dx * dx + eps * eps).mean() + torch.sqrt(dy * dy + eps * eps).mean()


def mask_weighted_charbonnier_loss(
    pred: torch.Tensor,
    target: torch.Tensor,
    mask: torch.Tensor,
    global_weight: float = 2.0,
    hole_weight: float = 4.0,
    eps: float = 1e-3,
) -> torch.Tensor:
    diff = torch.sqrt((pred.float() - target.float()) ** 2 + eps ** 2)
    global_loss = diff.mean()
    mask_f = mask.float()
    mask_sum = mask_f.sum()
    hole_loss = (diff * mask_f).sum() / mask_sum.clamp(min=1.0) if mask_sum > 0.5 else diff.new_tensor(0.0)
    return global_weight * global_loss + hole_weight * hole_loss


def tv_loss_ab(ab: torch.Tensor) -> torch.Tensor:
    return (
        torch.abs(ab[:, :, 1:, :] - ab[:, :, :-1, :]).mean()
        + torch.abs(ab[:, :, :, 1:] - ab[:, :, :, :-1]).mean()
    )


def train_stage1_repair(model, loaders, cfg: dict, device: torch.device, ckpt_path: Path) -> Path:
    s1 = cfg["stage1_repair"]
    use_bf16 = device.type == "cuda" and torch.cuda.is_bf16_supported()
    amp_dtype = torch.bfloat16 if use_bf16 else torch.float16
    ssim_fn = SSIMLoss().to(device)

    optimizer = torch.optim.AdamW(model.parameters(), lr=s1["lr"], betas=(0.9, 0.9), weight_decay=s1["weight_decay"])
    warmup = s1["warmup_epochs"]
    total = s1["epochs"]

    def _lr_lambda(ep: int) -> float:
        if ep < warmup:
            return 0.1 + 0.9 * ((ep + 1) / max(1, warmup))
        progress = (ep - warmup) / max(1, total - warmup)
        min_ratio = 1e-6 / s1["lr"]
        return min_ratio + 0.5 * (1.0 - min_ratio) * (1.0 + math.cos(math.pi * progress))

    scheduler = torch.optim.lr_scheduler.LambdaLR(optimizer, lr_lambda=_lr_lambda)
    scaler = torch.amp.GradScaler("cuda", enabled=(device.type == "cuda" and not use_bf16))
    best_psnr = 0.0
    ckpt_path.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, total + 1):
        model.train()
        running_loss = 0.0
        for degraded, clean, gt_mask in tqdm(loaders["repair_train"], desc=f"[Stage 1] Epoch {epoch}/{total}", leave=False):
            degraded, clean, gt_mask = degraded.to(device), clean.to(device), gt_mask.to(device)
            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", dtype=amp_dtype, enabled=(device.type == "cuda")):
                pred = model(degraded)
                loss = (
                    mask_weighted_charbonnier_loss(pred, clean, gt_mask, s1["global_weight"], s1["hole_weight"])
                    + s1["grad_weight"] * residual_gradient_loss(pred, clean)
                    + s1["ssim_weight"] * ssim_fn(pred, clean)
                )
            if scaler.is_enabled():
                scaler.scale(loss).backward()
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                scaler.step(optimizer)
                scaler.update()
            else:
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
            running_loss += loss.item()

        scheduler.step()
        model.eval()
        psnrs, ssims = [], []
        with torch.no_grad():
            for degraded, clean, _ in loaders["repair_val"]:
                degraded = degraded.to(device)
                pred = model(degraded)
                pred_np = ((pred.float().cpu().numpy() + 1.0) * 0.5).clip(0, 1)
                clean_np = ((clean.numpy() + 1.0) * 0.5).clip(0, 1)
                for b in range(pred_np.shape[0]):
                    psnrs.append(compute_psnr(clean_np[b, 0], pred_np[b, 0], data_range=1.0))
                    ssims.append(compute_ssim(clean_np[b, 0], pred_np[b, 0], data_range=1.0))
        val_psnr, val_ssim = float(np.mean(psnrs)), float(np.mean(ssims))
        print(f"[Stage 1] Epoch {epoch:02d} | Loss: {running_loss / len(loaders['repair_train']):.4f} | Val PSNR: {val_psnr:.2f} dB | Val SSIM: {val_ssim:.4f}")
        if val_psnr > best_psnr:
            best_psnr = val_psnr
            torch.save(model.state_dict(), ckpt_path)
    return ckpt_path


def train_stage2_colorizer(color_G, color_D, loaders, cfg: dict, device: torch.device, ckpt_path: Path) -> Path:
    s2 = cfg["stage2_colorizer"]
    opt_G = torch.optim.AdamW(color_G.parameters(), lr=s2["lr_g"], betas=(0.5, 0.999))
    opt_D = torch.optim.AdamW(color_D.parameters(), lr=s2["lr_d"], betas=(0.5, 0.999))
    sched_G = torch.optim.lr_scheduler.CosineAnnealingLR(opt_G, T_max=s2["epochs"])
    sched_D = torch.optim.lr_scheduler.CosineAnnealingLR(opt_D, T_max=max(1, s2["epochs"] - s2["gan_warmup_epochs"]))
    bce = nn.BCEWithLogitsLoss()
    best_psnr = 0.0
    ckpt_path.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, s2["epochs"] + 1):
        color_G.train()
        color_D.train()
        gan_active = epoch > s2["gan_warmup_epochs"]
        for L, ab_real in tqdm(loaders["color_train"], desc=f"[Stage 2] Epoch {epoch}/{s2['epochs']}", leave=False):
            L, ab_real = L.to(device), ab_real.to(device)
            if gan_active:
                opt_D.zero_grad(set_to_none=True)
                with torch.no_grad():
                    ab_det = color_G(L)
                pr = color_D(torch.cat([L, ab_real], dim=1))
                pf = color_D(torch.cat([L, ab_det], dim=1))
                loss_d = 0.5 * (bce(pr, torch.full_like(pr, 0.9)) + bce(pf, torch.zeros_like(pf)))
                loss_d.backward()
                opt_D.step()

            opt_G.zero_grad(set_to_none=True)
            ab_fake = color_G(L)
            loss_g = F.l1_loss(ab_fake, ab_real) * s2["l1_weight"] + tv_loss_ab(ab_fake) * s2["tv_weight"] * 100.0
            if gan_active:
                pfg = color_D(torch.cat([L, ab_fake], dim=1))
                loss_g = loss_g + bce(pfg, torch.ones_like(pfg)) * s2["gan_weight"]
            loss_g.backward()
            opt_G.step()

        sched_G.step()
        if gan_active:
            sched_D.step()

        color_G.eval()
        psnrs = []
        with torch.no_grad():
            for L, ab_real in loaders["color_val"]:
                ab_pred = color_G(L.to(device))
                rgb_p, rgb_r = lab_tensors_to_rgb(L, ab_pred), lab_tensors_to_rgb(L, ab_real)
                for b in range(rgb_p.shape[0]):
                    psnrs.append(compute_psnr(rgb_r[b], rgb_p[b], data_range=1.0))
        val_psnr = float(np.mean(psnrs))
        print(f"[Stage 2] Epoch {epoch:02d} | Val PSNR: {val_psnr:.2f} dB")
        if val_psnr > best_psnr:
            best_psnr = val_psnr
            torch.save(color_G.state_dict(), ckpt_path)
    return ckpt_path


def finetune_e2e(repair_model, color_G, loaders, cfg: dict, device: torch.device, ckpt_path: Path) -> Path:
    s2 = cfg["stage2_colorizer"]
    e2e = cfg["stage2_5_e2e_finetune"]
    repair_model.eval()
    for p in repair_model.parameters():
        p.requires_grad = False

    opt = torch.optim.AdamW(color_G.parameters(), lr=e2e["lr"], weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=e2e["epochs"])
    best_psnr = 0.0

    for epoch in range(1, e2e["epochs"] + 1):
        color_G.train()
        for deg_gray, _, ab_real in tqdm(loaders["e2e_train"], desc=f"[Stage 2.5 E2E] Epoch {epoch}/{e2e['epochs']}", leave=False):
            deg_gray, ab_real = deg_gray.to(device), ab_real.to(device)
            opt.zero_grad(set_to_none=True)
            with torch.no_grad():
                L_rep = gray_tensor_to_L_tensor(repair_model(deg_gray))
            ab_pred = color_G(L_rep)
            loss = F.l1_loss(ab_pred, ab_real) * s2["l1_weight"] + tv_loss_ab(ab_pred) * s2["tv_weight"] * 100.0
            loss.backward()
            opt.step()
        sched.step()

        color_G.eval()
        psnrs = []
        with torch.no_grad():
            for deg_gray, L_real, ab_real in loaders["e2e_val"]:
                L_rep = gray_tensor_to_L_tensor(repair_model(deg_gray.to(device)))
                ab_pred = color_G(L_rep)
                rgb_p, rgb_r = lab_tensors_to_rgb(L_rep, ab_pred), lab_tensors_to_rgb(L_real, ab_real)
                for b in range(rgb_p.shape[0]):
                    psnrs.append(compute_psnr(rgb_r[b], rgb_p[b], data_range=1.0))
        val_psnr = float(np.mean(psnrs))
        print(f"[Stage 2.5 E2E] Epoch {epoch:02d} | Val E2E PSNR: {val_psnr:.2f} dB")
        if val_psnr > best_psnr:
            best_psnr = val_psnr
            torch.save(color_G.state_dict(), ckpt_path)
    return ckpt_path


def main(config_path: str = "config/config.yaml", pretrained_nafnet: str | None = None) -> None:
    cfg = load_config(config_path)
    seed_everything(cfg["project"]["seed"])
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    ds = cfg["dataset"]
    train_p, val_p, _ = split_dataset_paths(
        cfg["paths"]["raw_data_dir"],
        max_images=ds["max_images"],
        min_size=ds["img_size"],
        min_chroma=ds["min_chroma"],
        train_ratio=ds["train_ratio"],
        val_ratio=ds["val_ratio"],
        seed=cfg["project"]["seed"],
    )
    loaders = build_dataloaders(train_p, val_p, ds["img_size"], ds["batch_size"], ds["num_workers"])

    models_dir = Path(cfg["paths"]["models_dir"])
    repair_model = NAFNetRepairGray(pretrained_path=pretrained_nafnet).to(device)
    color_G = ColorizerGenerator().to(device)
    color_D = PatchDiscriminator().to(device)

    s1_ckpt = train_stage1_repair(repair_model, loaders, cfg, device, models_dir / "best_repair_nafnet_v4.pt")
    s2_ckpt = train_stage2_colorizer(color_G, color_D, loaders, cfg, device, models_dir / "best_colorizer_G_v4.pt")

    repair_model.load_state_dict(torch.load(s1_ckpt, map_location=device))
    color_G.load_state_dict(torch.load(s2_ckpt, map_location=device))
    e2e_ckpt = finetune_e2e(repair_model, color_G, loaders, cfg, device, models_dir / "best_colorizer_G_e2e_v4.pt")

    color_G.load_state_dict(torch.load(e2e_ckpt, map_location="cpu"))
    export_models_to_onnx(
        repair_model,
        color_G,
        cfg["paths"]["stage1_onnx"],
        cfg["paths"]["stage2_onnx"],
        img_size=ds["img_size"],
    )


if __name__ == "__main__":
    main()
