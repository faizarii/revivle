"""Dataset loading, synthetic old-photo degradation, and CIE LAB conversion helpers."""

import glob
import os
import random

import cv2
import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset


def is_valid_color_image(path: str, min_size: int = 256, min_chroma: float = 5.0) -> bool:
    img = cv2.imread(path)
    if img is None:
        return False
    h, w = img.shape[:2]
    if min(h, w) < min_size:
        return False
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    return float(hsv[:, :, 1].mean()) >= min_chroma


def split_dataset_paths(
    dataset_dir: str,
    max_images: int = 5000,
    min_size: int = 256,
    min_chroma: float = 5.0,
    train_ratio: float = 0.8,
    val_ratio: float = 0.1,
    seed: int = 42,
) -> tuple[list[str], list[str], list[str]]:
    all_paths = sorted(glob.glob(os.path.join(dataset_dir, "*.jpg")))[:max_images]
    valid = [p for p in all_paths if is_valid_color_image(p, min_size=min_size, min_chroma=min_chroma)]
    random.Random(seed).shuffle(valid)
    n_total = len(valid)
    n_train = int(train_ratio * n_total)
    n_val = int(val_ratio * n_total)
    return valid[:n_train], valid[n_train : n_train + n_val], valid[n_train + n_val :]


def _bezier_points(p0: np.ndarray, p1: np.ndarray, p2: np.ndarray, num: int = 24) -> np.ndarray:
    t = np.linspace(0.0, 1.0, num)[:, None]
    pts = ((1 - t) ** 2) * p0 + 2 * (1 - t) * t * p1 + (t ** 2) * p2
    return pts.astype(np.int32).reshape((-1, 1, 2))


def add_curved_scratches_and_cracks(
    gray_img: np.ndarray, mask_acc: np.ndarray, num_scratches: tuple[int, int] = (3, 12)
) -> tuple[np.ndarray, np.ndarray]:
    h, w = gray_img.shape
    out = gray_img.copy().astype(np.float32)
    for _ in range(random.randint(num_scratches[0], num_scratches[1])):
        p0 = np.array([random.randint(0, w - 1), random.randint(0, h - 1)], dtype=np.float32)
        p2 = np.clip(
            p0 + np.array([random.randint(-w // 2, w // 2), random.randint(-h // 2, h // 2)]),
            [0, 0],
            [w - 1, h - 1],
        )
        p1 = np.clip(
            0.5 * (p0 + p2) + np.array([random.randint(-w // 5, w // 5), random.randint(-h // 5, h // 5)]),
            [0, 0],
            [w - 1, h - 1],
        )
        pts = _bezier_points(p0, p1, p2, num=random.randint(15, 30))

        m = np.zeros((h, w), dtype=np.float32)
        thickness = random.choices([1, 2, 3, 4, 5, 6], weights=[0.35, 0.25, 0.16, 0.12, 0.07, 0.05])[0]
        cv2.polylines(m, [pts], False, 1.0, thickness=thickness, lineType=cv2.LINE_AA)

        if random.random() < 0.35:
            branch_start = pts[random.randint(2, len(pts) - 3), 0].astype(np.float32)
            branch_end = np.clip(
                branch_start + np.array([random.randint(-w // 6, w // 6), random.randint(-h // 6, h // 6)]),
                [0, 0],
                [w - 1, h - 1],
            )
            branch_mid = 0.5 * (branch_start + branch_end) + np.random.randint(-12, 13, size=2)
            b_pts = _bezier_points(branch_start, branch_mid, branch_end, num=12)
            cv2.polylines(m, [b_pts], False, 1.0, thickness=max(1, thickness - 1), lineType=cv2.LINE_AA)

        if random.random() < 0.5:
            m = cv2.GaussianBlur(m, (3, 3), 0)

        val = random.uniform(210, 255) if random.random() < 0.72 else random.uniform(0, 45)
        alpha = random.uniform(0.55, 1.0)
        out = out * (1.0 - alpha * m) + val * (alpha * m)
        mask_acc = np.maximum(mask_acc, (m * alpha > 0.15).astype(np.float32))

    return np.clip(out, 0, 255).astype(np.uint8), mask_acc


def add_paper_creases(
    gray_img: np.ndarray, mask_acc: np.ndarray, num_creases: tuple[int, int] = (1, 2)
) -> tuple[np.ndarray, np.ndarray]:
    h, w = gray_img.shape
    out = gray_img.copy().astype(np.float32)
    for _ in range(random.randint(num_creases[0], num_creases[1])):
        if random.random() < 0.5:
            p0 = np.array([random.randint(0, w - 1), 0], dtype=np.float32)
            p2 = np.array([random.randint(0, w - 1), h - 1], dtype=np.float32)
        else:
            p0 = np.array([0, random.randint(0, h - 1)], dtype=np.float32)
            p2 = np.array([w - 1, random.randint(0, h - 1)], dtype=np.float32)
        p1 = 0.5 * (p0 + p2) + np.random.randint(-20, 21, size=2)
        pts = _bezier_points(p0, p1, p2, num=32)

        m_light = np.zeros((h, w), dtype=np.float32)
        cv2.polylines(m_light, [pts], False, 1.0, thickness=random.randint(2, 5), lineType=cv2.LINE_AA)
        m_light = cv2.GaussianBlur(m_light, (5, 5), 0)

        alpha = random.uniform(0.35, 0.80)
        val = random.uniform(215, 255)
        out = out * (1.0 - alpha * m_light) + val * (alpha * m_light)
        mask_acc = np.maximum(mask_acc, (m_light * alpha > 0.12).astype(np.float32))

        if random.random() < 0.55:
            shift = np.array([random.choice([-3, -2, 2, 3]), random.choice([-2, -1, 1, 2])], dtype=np.int32)
            pts_dark = np.clip(pts + shift.reshape(1, 1, 2), [0, 0], [w - 1, h - 1])
            m_dark = np.zeros((h, w), dtype=np.float32)
            cv2.polylines(m_dark, [pts_dark], False, 1.0, thickness=random.randint(2, 4), lineType=cv2.LINE_AA)
            m_dark = cv2.GaussianBlur(m_dark, (5, 5), 0)
            a_dark = random.uniform(0.20, 0.50)
            out = out * (1.0 - a_dark * m_dark) + random.uniform(10, 55) * (a_dark * m_dark)
            mask_acc = np.maximum(mask_acc, (m_dark * a_dark > 0.12).astype(np.float32))

    return np.clip(out, 0, 255).astype(np.uint8), mask_acc


def add_organic_blotches_and_dust(
    gray_img: np.ndarray, mask_acc: np.ndarray, num_blotches: tuple[int, int] = (1, 4)
) -> tuple[np.ndarray, np.ndarray]:
    h, w = gray_img.shape
    out = gray_img.copy().astype(np.float32)

    for _ in range(random.randint(num_blotches[0], num_blotches[1])):
        cx, cy = random.randint(0, w - 1), random.randint(0, h - 1)
        n_verts = random.randint(5, 10)
        angles = np.sort(np.random.uniform(0, 2 * np.pi, n_verts))
        radii = np.random.uniform(4, 18, n_verts)
        poly = np.clip(
            np.stack([cx + radii * np.cos(angles), cy + radii * np.sin(angles)], axis=1),
            [0, 0],
            [w - 1, h - 1],
        ).astype(np.int32)

        m = np.zeros((h, w), dtype=np.float32)
        cv2.fillPoly(m, [poly], 1.0)
        k = random.choice([3, 5, 7])
        m = cv2.GaussianBlur(m, (k, k), 0)

        val = random.uniform(200, 255) if random.random() < 0.65 else random.uniform(15, 75)
        alpha = random.uniform(0.45, 0.95)
        out = out * (1.0 - alpha * m) + val * (alpha * m)
        mask_acc = np.maximum(mask_acc, (m * alpha > 0.15).astype(np.float32))

    if random.random() < 0.75:
        m_dust = np.zeros((h, w), dtype=np.float32)
        heavy_speckles = random.random() < 0.35
        n_dots = random.randint(80, 220) if heavy_speckles else random.randint(10, 50)
        for _ in range(n_dots):
            r = 1 if heavy_speckles else random.choice([1, 1, 2])
            cv2.circle(m_dust, (random.randint(0, w - 1), random.randint(0, h - 1)), r, 1.0, -1)
        if heavy_speckles and random.random() < 0.5:
            m_dust = cv2.GaussianBlur(m_dust, (3, 3), 0)
        val = random.uniform(210, 255)
        a_dust = random.uniform(0.55, 0.90)
        out = out * (1.0 - a_dust * m_dust) + val * (a_dust * m_dust)
        mask_acc = np.maximum(mask_acc, (m_dust * a_dust > 0.18).astype(np.float32))

    return np.clip(out, 0, 255).astype(np.uint8), mask_acc


def add_motion_or_gaussian_blur(img: np.ndarray) -> np.ndarray:
    r = random.random()
    if r < 0.50:
        k = random.choice([3, 5])
        return cv2.GaussianBlur(img, (k, k), random.uniform(0.4, 1.5))
    if r < 0.80:
        h, w = img.shape[:2]
        scale = random.uniform(0.55, 0.85)
        small = cv2.resize(img, (max(16, int(w * scale)), max(16, int(h * scale))), interpolation=cv2.INTER_AREA)
        interp = random.choice([cv2.INTER_LINEAR, cv2.INTER_CUBIC])
        return cv2.resize(small, (w, h), interpolation=interp)
    k = random.choice([3, 5])
    kernel = np.zeros((k, k), dtype=np.float32)
    if random.random() < 0.5:
        kernel[k // 2, :] = 1.0 / k
    else:
        kernel[:, k // 2] = 1.0 / k
    return cv2.filter2D(img, -1, kernel)


def degrade_grayscale(clean_gray: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    h, w = clean_gray.shape
    img = clean_gray.copy()
    mask = np.zeros((h, w), dtype=np.float32)

    if random.random() < 0.12:
        if random.random() < 0.5:
            noise = np.random.normal(0, random.uniform(2.0, 6.0), img.shape).astype(np.float32)
            img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
        return img, mask

    if random.random() < 0.60:
        img = add_motion_or_gaussian_blur(img)
    if random.random() < 0.60:
        alpha = random.uniform(0.70, 1.12)
        beta = random.uniform(-15, 25)
        img = np.clip(img.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8)
    if random.random() < 0.90:
        img, mask = add_curved_scratches_and_cracks(img, mask, num_scratches=(3, 12))
    if random.random() < 0.45:
        img, mask = add_paper_creases(img, mask, num_creases=(1, 2))
    if random.random() < 0.75:
        img, mask = add_organic_blotches_and_dust(img, mask, num_blotches=(1, 4))
    if random.random() < 0.85:
        noise = np.random.normal(0, random.uniform(4.0, 22.0), img.shape).astype(np.float32)
        img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    if random.random() < 0.55:
        _, enc = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), random.randint(25, 75)])
        img = cv2.imdecode(enc, cv2.IMREAD_GRAYSCALE)
    if mask.max() > 0:
        mask = cv2.dilate(mask, np.ones((3, 3), np.uint8), iterations=1)

    return img, mask.astype(np.float32)


def rgb_to_lab_tensors(rgb_uint8: np.ndarray) -> tuple[torch.Tensor, torch.Tensor]:
    rgb_f32 = rgb_uint8.astype(np.float32) / 255.0
    lab = cv2.cvtColor(rgb_f32, cv2.COLOR_RGB2LAB)
    L = (lab[:, :, 0:1] / 50.0) - 1.0
    ab = lab[:, :, 1:3] / 128.0
    return torch.from_numpy(L.transpose(2, 0, 1)).float(), torch.from_numpy(ab.transpose(2, 0, 1)).float()


def lab_tensors_to_rgb(L_t: torch.Tensor, ab_t: torch.Tensor) -> np.ndarray:
    single = L_t.ndim == 3
    if single:
        L_t, ab_t = L_t.unsqueeze(0), ab_t.unsqueeze(0)
    L_np = ((L_t.detach().float().cpu().numpy() + 1.0) * 50.0).clip(0, 100)
    ab_np = (ab_t.detach().float().cpu().numpy() * 128.0).clip(-127, 127)
    lab_np = np.concatenate([L_np, ab_np], axis=1).transpose(0, 2, 3, 1)
    rgbs = np.stack(
        [np.clip(cv2.cvtColor(lab_np[i].astype(np.float32), cv2.COLOR_LAB2RGB), 0.0, 1.0) for i in range(lab_np.shape[0])],
        axis=0,
    )
    return rgbs[0] if single else rgbs


def gray_tensor_to_L_tensor(gray_t: torch.Tensor) -> torch.Tensor:
    g = ((gray_t.float() + 1.0) * 0.5).clamp(0.0, 1.0)
    g_lin = torch.where(g <= 0.04045, g / 12.92, ((g + 0.055) / 1.055).clamp(min=1e-6) ** 2.4)
    L = torch.where(g_lin > 0.008856, 116.0 * (g_lin.clamp(min=1e-6) ** (1.0 / 3.0)) - 16.0, 903.3 * g_lin)
    return (L / 50.0) - 1.0


def center_crop_and_resize(rgb: np.ndarray, size: int) -> np.ndarray:
    h, w = rgb.shape[:2]
    m = min(h, w)
    y0, x0 = (h - m) // 2, (w - m) // 2
    return cv2.resize(rgb[y0 : y0 + m, x0 : x0 + m], (size, size), interpolation=cv2.INTER_AREA)


class RepairDataset(Dataset):
    def __init__(self, paths: list[str], img_size: int = 256, is_train: bool = True):
        self.paths, self.img_size, self.is_train = paths, img_size, is_train

    def __len__(self) -> int:
        return len(self.paths)

    def __getitem__(self, idx: int):
        bgr = cv2.imread(self.paths[idx])
        rgb = center_crop_and_resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), self.img_size)
        if self.is_train:
            if random.random() < 0.5:
                rgb = cv2.flip(rgb, 1)
            if random.random() < 0.25:
                rgb = cv2.rotate(
                    rgb,
                    random.choice([cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_180, cv2.ROTATE_90_COUNTERCLOCKWISE]),
                )
        clean_gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        if not self.is_train:
            state_py, state_np = random.getstate(), np.random.get_state()
            random.seed(idx + 1000)
            np.random.seed(idx + 1000)
            degraded, mask = degrade_grayscale(clean_gray)
            random.setstate(state_py)
            np.random.set_state(state_np)
        else:
            degraded, mask = degrade_grayscale(clean_gray)

        inp = (degraded.astype(np.float32) / 127.5) - 1.0
        tgt = (clean_gray.astype(np.float32) / 127.5) - 1.0
        return (
            torch.from_numpy(inp).unsqueeze(0),
            torch.from_numpy(tgt).unsqueeze(0),
            torch.from_numpy(mask).unsqueeze(0),
        )


class ColorizationDataset(Dataset):
    def __init__(self, paths: list[str], img_size: int = 256, is_train: bool = True):
        self.paths, self.img_size, self.is_train = paths, img_size, is_train

    def __len__(self) -> int:
        return len(self.paths)

    def __getitem__(self, idx: int):
        bgr = cv2.imread(self.paths[idx])
        rgb = center_crop_and_resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), self.img_size)
        if self.is_train and random.random() < 0.5:
            rgb = cv2.flip(rgb, 1)
        return rgb_to_lab_tensors(rgb)


class EndToEndDataset(Dataset):
    def __init__(self, paths: list[str], img_size: int = 256, is_train: bool = True):
        self.paths, self.img_size, self.is_train = paths, img_size, is_train

    def __len__(self) -> int:
        return len(self.paths)

    def __getitem__(self, idx: int):
        bgr = cv2.imread(self.paths[idx])
        rgb = center_crop_and_resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), self.img_size)
        if self.is_train and random.random() < 0.5:
            rgb = cv2.flip(rgb, 1)
        clean_gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        if not self.is_train:
            state_py, state_np = random.getstate(), np.random.get_state()
            random.seed(idx + 1000)
            np.random.seed(idx + 1000)
            degraded, _ = degrade_grayscale(clean_gray)
            random.setstate(state_py)
            np.random.set_state(state_np)
        else:
            degraded, _ = degrade_grayscale(clean_gray)

        deg_t = torch.from_numpy((degraded.astype(np.float32) / 127.5) - 1.0).unsqueeze(0)
        L_real_t, ab_real_t = rgb_to_lab_tensors(rgb)
        return deg_t, L_real_t, ab_real_t


def build_dataloaders(
    train_paths: list[str],
    val_paths: list[str],
    img_size: int = 256,
    batch_size: int = 16,
    num_workers: int = 2,
) -> dict[str, DataLoader]:
    kwargs = dict(num_workers=num_workers, pin_memory=True, persistent_workers=num_workers > 0)
    return {
        "repair_train": DataLoader(RepairDataset(train_paths, img_size, True), batch_size=batch_size, shuffle=True, drop_last=True, **kwargs),
        "repair_val": DataLoader(RepairDataset(val_paths, img_size, False), batch_size=batch_size, shuffle=False, **kwargs),
        "color_train": DataLoader(ColorizationDataset(train_paths, img_size, True), batch_size=batch_size, shuffle=True, drop_last=True, **kwargs),
        "color_val": DataLoader(ColorizationDataset(val_paths, img_size, False), batch_size=batch_size, shuffle=False, **kwargs),
        "e2e_train": DataLoader(EndToEndDataset(train_paths, img_size, True), batch_size=batch_size, shuffle=True, drop_last=True, **kwargs),
        "e2e_val": DataLoader(EndToEndDataset(val_paths, img_size, False), batch_size=batch_size, shuffle=False, **kwargs),
    }
