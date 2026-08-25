"""
app/pdf_utils.py
-----------------
Reads the two document kinds a cheque can arrive as, behind ONE pair of
functions so callers never branch on format:

  - PDFs      -> PyMuPDF (fitz), rasterized on demand
  - Images    -> PIL (.png .jpg .jpeg .tif .tiff .bmp)

Two very different costs, kept as two separate functions on purpose:

- page_count(): how many cheques this file holds. For a PDF it reads the
  page count without rasterizing anything — near-instant even for 250
  pages. For an image it's 1, except multi-frame TIFFs, where each frame
  is its own cheque. Safe to call synchronously inside the submission
  window.

- render_page(): produces exactly ONE page/frame as a PIL image. This is
  the (comparatively) expensive part for PDFs — never called for all 250
  pages at once; each worker calls it for just the page it's handling.
  For a plain image it's a decode, which is cheap.
"""

import io
import os

import fitz  # PyMuPDF
from PIL import Image

# Everything the UI and the Java backend agree to accept. Keep this list and
# ACCEPTED_EXTENSIONS on the Java side in step — they are the same contract.
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp"}


def is_image_file(path: str) -> bool:
    """Format is decided by extension — the Java side already validated it."""
    return os.path.splitext(path)[1].lower() in IMAGE_EXTENSIONS


def page_count(path: str) -> int:
    if is_image_file(path):
        with Image.open(path) as img:
            # Multi-frame TIFFs really do carry several cheques; every other
            # image format reports a single frame.
            return int(getattr(img, "n_frames", 1) or 1)

    doc = fitz.open(path)
    count = len(doc)
    doc.close()
    return count


def render_page(path: str, page_number: int, scale: float = 2.5) -> Image.Image:
    """page_number is 1-indexed, matching how it's presented everywhere else."""
    if is_image_file(path):
        return _render_image_frame(path, page_number)

    doc = fitz.open(path)
    try:
        if page_number < 1 or page_number > len(doc):
            raise ValueError(f"Page {page_number} out of range (document has {len(doc)} pages)")
        page = doc.load_page(page_number - 1)
        pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale))
        return Image.open(io.BytesIO(pix.tobytes("png")))
    finally:
        doc.close()


def _render_image_frame(path: str, page_number: int) -> Image.Image:
    """
    An already-rasterized cheque. Nothing is scaled here — preprocess_for_ocr
    upscales it, so that decision stays in one place for both formats.
    """
    img = Image.open(path)
    frames = int(getattr(img, "n_frames", 1) or 1)
    if page_number < 1 or page_number > frames:
        raise ValueError(f"Frame {page_number} out of range (image has {frames} frame(s))")
    if frames > 1:
        img.seek(page_number - 1)
    # copy() so the returned image survives the file handle being reused/closed.
    return img.convert("RGB").copy()
