# Old Photo Restoration & Colorization (2-Stage Deep Learning Project)

Dokumen ini merangkum seluruh konteks, rancangan arsitektur, dataset, metodologi training, evaluasi, dan panduan penggunaan untuk **Project Akhir Semester Deep Learning**: perbaikan kerusakan (*image repairment/restoration*) dan pewarnaan otomatis (*image colorization*) pada foto scan lama berdomain **foto umum**.

---

## 1. Ringkasan Project

| Aspek | Detail |
| :--- | :--- |
| **Tujuan** | Memperbaiki foto scan lama yang rusak (goresan, noda, noise, blur, pudar) lalu mewarnainya secara otomatis menjadi foto RGB yang realistis. |
| **Jenis Project** | Project Akhir Semester (Deep Learning) |
| **Domain Data** | Foto umum (*general photos*: manusia, pemandangan, bangunan, kendaraan, hewan, benda sehari-hari) |
| **Pendekatan** | **2-Stage Modular Pipeline** (Stage 1: Image Repair → Stage 2: Image Colorization) |
| **Environment** | Google Colab Pro (GPU L4 / A100 / T4), PyTorch + CUDA + Mixed Precision (AMP) |
| **File Utama** | [Old_Photo_Repair_and_Colorizer.ipynb](../notebooks/Old_Photo_Repair_and_Colorizer.ipynb) |

---

## 2. Latar Belakang & Pendekatan Solusi

Foto cetak atau hasil scan lama sering mengalami berbagai kerusakan fisik dan degradasi kualitas seperti goresan (*scratches*), lipatan/noda (*blotches*), *film grain/noise*, blur, kontras pudar, serta hanya tersedia dalam format hitam-putih (*grayscale*).

Terdapat dua tantangan utama dalam menyelesaikan masalah ini dengan Deep Learning:
1. **Tidak tersedianya pasangan *ground truth*** pada foto lama asli (tidak ada versi bersih & berwarna dari foto sejarah/lama).
   - **Solusi**: Menggunakan dataset foto umum bersih beresolusi baik, lalu membangun **Synthetic Old Photo Degradation Pipeline** untuk mensimulasikan kerusakan foto lama secara otomatis saat training.
2. **Kompleksitas tugas ganda (restorasi + pewarnaan)** jika digabung dalam satu model sekaligus sering membuat hasil kurang tajam atau warna tidak stabil.
   - **Solusi**: Memisahkan pipeline menjadi **2 tahap terpisah**:
     - **Stage 1** fokus penuh pada restorasi struktur & pembersihan kerusakan pada citra *grayscale*.
     - **Stage 2** fokus penuh pada pewarnaan menggunakan ruang warna **CIE LAB** (input channel `L` dari Stage 1, prediksi channel `ab`), sehingga detail struktural hasil Stage 1 tetap terjaga.

---

## 3. Arsitektur Sistem (2-Stage Pipeline)

```text
[Foto Scan Lama / Grayscale Rusak]
                 │
                 ▼
┌────────────────────────────────────────────────────────┐
│ Stage 1: Image Repair Network (Attention ResUNet)      │
│ • Input  : Grayscale Rusak [1, 256, 256] dalam [-1, 1] │
│ • Output : Grayscale Bersih [1, 256, 256] dalam [-1, 1]│
│ • Loss   : L1 Loss + 0.1 × VGG16 Perceptual Loss       │
└────────────────────────────────────────────────────────┘
                 │  (Konversi ke Channel L pada CIE LAB)
                 ▼
┌────────────────────────────────────────────────────────┐
│ Stage 2: Image Colorizer (ResNet34-UNet + PatchGAN)    │
│ • Input  : Channel L [1, 256, 256] dalam [-1, 1]       │
│ • Output : Channel ab [2, 256, 256] dalam [-1, 1]      │
│ • Loss   : 100 × L1(ab) + 1.0 × PatchGAN BCE Loss      │
└────────────────────────────────────────────────────────┘
                 │  (Gabung L + ab → Konversi LAB ke RGB)
                 ▼
          [Foto Bersih & Berwarna (RGB)]
```

### Detail Model Stage 1: `RepairResUNet`
- **Arsitektur**: Encoder-Decoder U-Net 4 level (`base_ch=48`) berbasis **Residual Blocks** (`Conv → GroupNorm → SiLU → Conv → GroupNorm`) yang dilengkapi **Squeeze-and-Excitation (SE) Channel Attention**.
- **Global Residual Learning**: Output akhir dihitung sebagai `torch.tanh(x + self.head(d1))`, sehingga model fokus mempelajari *residual* perbaikan kerusakan tanpa merusak area gambar yang sudah bersih.
- **Loss Function**:
  - `L1 Loss` untuk akurasi rekonstruksi piksel.
  - `VGG16 Perceptual Loss` (fitur dari blok awal VGG16 pretrained ImageNet) untuk mempertahankan ketajaman tekstur dan menghindari hasil yang blur.
  - Menyediakan flag `CFG["use_perceptual"]` untuk eksperimen perbandingan (*ablation*).

### Detail Model Stage 2: `ColorizerGenerator` + `PatchDiscriminator`
- **Generator (`ColorizerGenerator`)**:
  - **Encoder**: `resnet34` pretrained ImageNet via `timm` (`features_only=True, in_chans=1`). Penggunaan encoder pretrained sangat krusial untuk foto umum agar model sudah memahami semantik objek (langit, rumput, kulit, bangunan, air) meski dataset berukuran 5.000 gambar.
  - **Decoder**: U-Net Decoder dengan `Bilinear Upsampling + Skip Connections`, menghasilkan 2 channel warna (`a, b`) melalui aktivasi `tanh`.
- **Discriminator (`PatchDiscriminator`)**:
  - PatchGAN menerima pasangan `[L, ab]` (3 channel) dan memprediksi peta real/fake per patch lokal.
  - Mendorong Generator menghasilkan warna yang lebih hidup (*vibrant*) dan mengurangi efek warna pucat/kecokelatan (*desaturated/sepia*) yang sering muncul jika hanya memakai `L1 Loss`.
  - Menyediakan flag `CFG["use_gan"]` untuk eksperimen perbandingan (`L1 only` vs `L1 + PatchGAN`).

---

## 4. Dataset & Synthetic Degradation Pipeline

### Dataset Utama (Default di Notebook)
- **COCO 2017 `val2017`**: 5.000 foto umum (~800 MB), otomatis diunduh langsung di Colab tanpa autentikasi Kaggle.
- **Filtering Otomatis**:
  - Membuang gambar dengan sisi terpendek `< 256px`.
  - Membuang gambar yang sejak awal sudah hitam-putih (`mean HSV saturation < 5.0`) agar seluruh target Stage 2 valid sebagai gambar berwarna.
- **Pembagian Data (Fixed Seed = 42)**:
  - **80% Train** | **10% Validation** | **10% Test**
  - Validasi dan Test menggunakan *deterministic degradation* (seed tetap per indeks gambar) agar evaluasi antar epoch dan antar eksperimen adil (*reproducible*).

### Alternatif Dataset (Opsional)
Jika ingin memperluas skala eksperimen, cukup ubah `DATASET_DIR` dan `CFG["max_images"]` di notebook:
- **Flickr30k** (~31.000 foto umum) — memperkaya variasi warna di Stage 2.
- **DIV2K + Flickr2K** (~3.450 foto high-res) — kualitas detail sangat tajam untuk Stage 1.
- **Places365 (subset)** — jika ingin fokus lebih banyak pada pemandangan & arsitektur.

### Tahapan Synthetic Degradation (`degrade_grayscale`)
Setiap gambar *grayscale* bersih dikenai kombinasi acak dari 6 jenis degradasi:
1. **Gaussian Blur ringan** (`kernel 3×3 / 5×5`) — simulasi scan kurang fokus.
2. **Penurunan Kontras / Fading** — simulasi foto cetak yang memudar.
3. **Random Scratches** (`4–12` goresan polyline acak terang/gelap dengan *anti-aliasing* & *feathering*).
4. **Random Blotches / Holes** (`1–4` noda elips terang/gelap yang di-blur) — simulasi sobekan atau jamur kertas.
5. **Gaussian Noise / Film Grain** (`sigma 5–20`).
6. **JPEG Compression Artifacts** (`quality 25–65`).

---

## 5. Konfigurasi Training (`CFG`)

| Parameter | Nilai Default | Keterangan |
| :--- | :---: | :--- |
| `img_size` | `256` | Resolusi training (`256×256` center-crop + resize) |
| `max_images` | `5000` | Jumlah maksimal gambar dari dataset |
| `batch_size` | `32` | Ideal untuk Colab Pro L4/A100 (ubah ke `16` jika pakai T4) |
| `repair_epochs` | `25` | Epoch Stage 1 (`AdamW`, `lr=2e-4`, `CosineAnnealingLR`) |
| `use_perceptual` | `True` | Toggle VGG16 Perceptual Loss (`weight=0.1`) |
| `color_epochs` | `25` | Epoch Stage 2 (`AdamW`, `lr=2e-4`, `betas=(0.5, 0.999)`) |
| `use_gan` | `True` | Toggle PatchGAN (`l1_weight=100.0`, `gan_weight=1.0`) |
| `USE_GOOGLE_DRIVE` | `True` | Auto-save checkpoint & gambar hasil ke Google Drive |

Checkpoint terbaik otomatis disimpan berdasarkan **Validation PSNR tertinggi**:
- `checkpoints/best_repair_net.pt`
- `checkpoints/best_colorizer_G.pt`

---

## 6. Evaluasi & Materi Laporan Akhir Semester

### Metrik Kuantitatif (Test Set)
Notebook secara otomatis menghitung 3 metrik standar literatur restorasi citra:
- **PSNR (↑)** — akurasi rekonstruksi piksel (dB).
- **SSIM (↑)** — kesamaan struktur, kontras, dan luminansi (`0–1`).
- **LPIPS (↓)** — jarak perseptual berbasis AlexNet (lebih mencerminkan penilaian mata manusia dibanding PSNR).

Evaluasi dijalankan pada 4 skenario sekaligus dalam satu tabel ringkasan:
1. `degraded_vs_clean_gray` — Baseline input rusak sebelum diperbaiki.
2. `stage1_repair_gray` — Performa Stage 1 (perbaikan kerusakan grayscale).
3. `stage2_color_rgb` — Performa Stage 2 pada input grayscale bersih (*oracle*).
4. `end2end_rgb` — Performa penuh pipeline (`Degraded → Stage 1 → Stage 2 → RGB`).

### Ide Mini Eksperimen (Ablation Study) untuk Laporan
Agar analisis laporan lebih mendalam, kamu bisa menjalankan 2 perbandingan cepat cukup dengan mengubah flag di `CFG`:
1. **Stage 1**: `use_perceptual=False` (L1 only) vs `use_perceptual=True` (L1 + VGG Perceptual) → bandingkan ketajaman tekstur & LPIPS.
2. **Stage 2**: `use_gan=False` (L1 only) vs `use_gan=True` (L1 + PatchGAN) → bandingkan keaktifan/saturasi warna secara visual dan LPIPS.

---

## 7. Inference Foto Asli & Demo Interaktif (Gradio)

- Fungsi `restore_and_colorize(pil_image)` menerima foto scan lama asli dengan ukuran dan rasio aspek bebas.
- Prosesnya:
  1. Konversi ke grayscale & resize ke `256×256` → jalankan Stage 1 (`repair_model`).
  2. Prediksi channel `ab` lewat Stage 2 (`color_G`).
  3. Upsample hasil repair (`L`) dan prediksi warna (`ab`) kembali ke resolusi asli foto, lalu konversi ke RGB.
- Antarmuka **Gradio** (`demo.launch(share=True)`) menghasilkan tautan publik sementara yang bisa langsung dipakai saat presentasi UAS untuk menguji foto lama secara *live*.

---

## 8. Struktur Direktori & Cara Menjalankan

### Struktur Lokal

Notebook eksperimen ada di [`notebooks/`](../notebooks/). Lihat [README](../README.md) untuk struktur repositori dan cara menjalankan aplikasi web.

### Struktur Output di Google Drive (Saat Dijalankan di Colab)
```text
/content/drive/MyDrive/OldPhoto_Repair_Colorizer/
├── checkpoints/
│   ├── best_repair_net.pt
│   └── best_colorizer_G.pt
└── results/
    └── end2end_comparison.png
```

### Langkah Menjalankan di Google Colab Pro
1. Upload `notebooks/Old_Photo_Repair_and_Colorizer.ipynb` ke Google Colab.
2. Buka menu **Runtime → Change runtime type → Hardware accelerator: GPU (L4 atau A100)**.
3. Jalankan cell secara berurutan dari Section 1 hingga Section 8.
4. Jika menggunakan GPU T4 dan menemui *CUDA Out of Memory*, ubah `CFG["batch_size"] = 16` pada Section 1.
