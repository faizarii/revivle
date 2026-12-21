from email import policy
from email.parser import BytesParser
from io import BytesIO

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import ROOT
from app.app import app
from app.model_loader import MAX_BYTES, decode, model_input


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as session:
        yield session


def encode(image, fmt="PNG", **kwargs):
    buffer = BytesIO()
    image.save(buffer, format=fmt, **kwargs)
    return buffer.getvalue()


def read_pngs(response):
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    header = f'Content-Type: {response.headers["content-type"]}\r\n\r\n'.encode()
    message = BytesParser(policy=policy.default).parsebytes(header + response.content)
    images = {}
    for part in message.iter_parts():
        assert part.get_content_type() == "image/png"
        image = Image.open(BytesIO(part.get_payload(decode=True)))
        assert image.format == "PNG" and not image.getexif()
        images[part.get_param("name", header="content-disposition")] = np.asarray(image)
    return images


def test_preprocessing_uses_rgb_orientation_and_dynamic_padding():
    image = Image.new("RGB", (20, 10), "red")
    image.paste("blue", (0, 0, 10, 10))
    exif = Image.Exif()
    exif[274] = 6
    gray = decode(encode(image, "WEBP", lossless=True, exif=exif))
    assert gray.shape == (20, 10)
    assert gray[0, 0] == 29 and gray[-1, -1] == 76
    frame = np.zeros((100, 200), dtype=np.uint8)
    frame[:, 100:] = 255
    frame[0, 0] = 255
    x = model_input(frame)
    assert x.shape == (1, 1, 128, 224) and x.dtype == np.float32
    assert x.min() == -1 and x.max() == 1
    assert x[0, 0, 0, 0] == pytest.approx(1.0)
    assert x[0, 0, 99, 199] == pytest.approx(1.0)
    # Small images where padding exceeds side length use replicate fallback without error.
    small_x = model_input(np.full((10, 14), 128, dtype=np.uint8))
    assert small_x.shape == (1, 1, 32, 32)


def test_both_and_repair_only_match(client):
    data = (ROOT / "app/frontend/public/examples/portrait.jpg").read_bytes()
    both = read_pngs(client.post("/api/restore", content=data))
    repair = read_pngs(client.post("/api/restore?mode=repair", content=data))
    assert both.keys() == {"repaired", "colorized"}
    assert repair.keys() == {"repaired"}
    assert both["repaired"].shape == (720, 1080)
    assert both["colorized"].shape == (720, 1080, 3)
    np.testing.assert_array_equal(both["repaired"], repair["repaired"])
    assert both["repaired"].std() > 20
    assert np.ptp(both["colorized"], axis=2).mean() > 5


def test_colorize_keeps_original_high_frequency_detail(client):
    gray = np.tile(np.array([75, 180], dtype=np.uint8), (334, 353))
    result = read_pngs(client.post("/api/restore?mode=colorize", content=encode(Image.fromarray(gray))))
    assert result.keys() == {"colorized"}
    actual = cv2.cvtColor(result["colorized"], cv2.COLOR_RGB2GRAY)
    # LAB-to-sRGB gamut clipping can shift saturated pixels slightly while preserving 1px stripes.
    np.testing.assert_allclose(actual, gray, atol=10)
    assert np.abs(actual.astype(np.float32) - gray.astype(np.float32)).mean() < 5.0
    assert abs(float(actual[:, 1::2].mean()) - float(actual[:, 0::2].mean())) > 95.0


def test_color_jpeg_loses_color_and_metadata(client):
    image = Image.new("RGB", (75, 125), "orange")
    exif = Image.Exif()
    exif[274] = 8
    exif[315] = "Confidential"
    data = encode(image, "JPEG", exif=exif)
    output = read_pngs(client.post("/api/restore?mode=repair", content=data))
    assert output["repaired"].shape == (75, 125)


@pytest.mark.parametrize("data,status", [
    (b"", 400),
    (b"not a jpeg", 422),
    (b"\xff\xd8\xff\xe0" + b"x" * 30, 422),
    (encode(Image.new("RGB", (10, 10)), exif=b"Exif\x00\x00II*\x00\x08\x00"), 422),
    (encode(Image.new("L", (10, 10)), "GIF"), 422),
    (encode(Image.new("L", (8193, 5))), 422),
    (encode(Image.new("L", (4001, 4000))), 422),
    (encode(Image.new("L", (2, 2)), save_all=True,
            append_images=[Image.new("L", (2, 2), 255)]), 422),
])
def test_invalid_photo(client, data, status):
    response = client.post("/api/restore", content=data, headers={"content-type": "image/jpeg"})
    assert response.status_code == status
    assert response.json()["detail"]


def test_chunked_upload_and_unknown_mode(client):
    body = iter([b"x" * MAX_BYTES, b"x"])
    assert client.post("/api/restore", content=body).status_code == 413
    assert client.post("/api/restore?mode=other", content=b"x").status_code == 422


def test_health_and_cors(client):
    response = client.get("/api/health", headers={"Origin": "https://revivle.vercel.app"})
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["access-control-allow-origin"] == "*"
