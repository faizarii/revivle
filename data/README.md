# Data Directory

Folder ini berisi informasi sumber dataset untuk proyek **Revivle**. Dataset mentah tidak di-commit ke Git karena ukurannya besar (~800 MB).

## Isi Folder

- [`dataset_source.txt`](dataset_source.txt): Tautan sumber dataset dari Kaggle / COCO 2017 (`val2017`) beserta cara unduh dan ekstraknya.
- `README.md`: Ringkasan spesifikasi dataset, pembagian split, dan pipeline degradasi.

## Ringkasan Dataset & Split

| Properti | Keterangan |
| --- | --- |
| Sumber | COCO 2017 (`val2017`, 5.000 gambar, tersedia di Kaggle & cocodataset.org) |
| Filter valid | Resolusi minimum `256 px` dan rata-rata saturasi HSV `>= 5.0` (~4.816 gambar) |
| Split (seed 42) | 80% Train (3.852) / 10% Validation (481) / 10% Test (483) |
| Degradasi sintetis | Goresan Bezier & retakan bercabang, lipatan kertas, noda organik, debu/jamur, blur *low-DPI*/Gaussian/motion, *fading*, *film grain*, kompresi JPEG, serta ~12% sampel bersih |
