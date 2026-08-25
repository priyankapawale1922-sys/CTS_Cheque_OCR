"""
app/preprocess.py
------------------
Same preprocessing as earlier: upscale (capped), grayscale, contrast-stretch.
Operates on an in-memory PIL image now (not file bytes), since pages are
rendered one at a time by the caller.
"""

import numpy as np
from PIL import Image, ImageOps

MAX_DIMENSION = 2800


def preprocess_for_ocr(img: Image.Image, extra_scale: float = 1.0) -> np.ndarray:
    img = img.convert("RGB")
    width, height = img.size

    target_width = width * extra_scale
    if target_width > MAX_DIMENSION:
        target_width = MAX_DIMENSION
    if target_width < width:
        target_width = width
    scale = target_width / width
    if scale != 1.0:
        img = img.resize((int(width * scale), int(height * scale)), Image.LANCZOS)

    gray = ImageOps.grayscale(img)
    contrasted = ImageOps.autocontrast(gray)
    return np.array(contrasted.convert("RGB"))
