"""
app/ocr_worker.py
------------------
The code that runs INSIDE each OCR worker process. The web layer never
calls these functions directly — app/process_pool.py hands them to a
ProcessPoolExecutor, and Python re-imports this module in every child.

WHY A PROCESS AND NOT A THREAD
------------------------------
The old design kept N PaddleOCR engines in one process and called them
from N threads. The engines were genuinely independent, so the code looked
parallel — but it wasn't. PaddleOCR does not release Python's GIL across
an .ocr() call, so those N threads took turns on one interpreter.

Measured on this 8-core box, 20 cheques:

    threads, 4 engines, native=1 :  1 parallel 67.0s | 4 parallel 67.0s
    processes, 4 x native=2      :                     4 parallel 25.6s

CPU tells the same story more plainly — cores busy went from 0.79 of 8
(the machine 90% idle while "4 files in parallel" ran) to 4.97 of 8.

One engine per PROCESS gives each engine its own interpreter and its own
GIL, so N really is N.

ONE ENGINE PER PROCESS, NOT A POOL
----------------------------------
There is deliberately no pool in here. A process handles exactly one page
at a time, so a second engine in the same process could never be busy — it
would only duplicate the model weights. Concurrency is the number of
PROCESSES now; see app/process_pool.py.

IMPORT ORDER IN THIS FILE IS LOAD-BEARING. The DLL directories and the
native-thread caps both have to be in place before `paddleocr` is imported,
and a spawned child does not run main.py — so it is done again here.
"""

import logging
import os
import time

from app.native_libs import add_dll_directories

add_dll_directories()

from app.config import apply_native_thread_limits, load_config

# The same two settings main.py applies, re-applied here because this module
# is the entry point in a worker process. ocr.native.threads caps the OpenMP
# threads PaddleOCR spawns internally; with one engine per process it is what
# decides how many cores EACH worker takes. Keep it in step with the worker
# count: workers x native-threads should not exceed the core count.
os.environ["FLAGS_use_mkldnn"] = "0"
_CONFIG = load_config()
_NATIVE_THREADS = apply_native_thread_limits(_CONFIG)

from paddleocr import PaddleOCR

from app.extractor import extract_fields
from app.pdf_utils import is_image_file, render_page
from app.preprocess import preprocess_for_ocr

logger = logging.getLogger("ocr-worker")

# The single engine this process owns. Built by init_worker() when the
# process starts, so it is warm before the first cheque is handed to it.
_ENGINE = None

# The parent's shared "how many workers are ready" counter, kept here so
# hold_for_warmup() can read it without it being passed per task (raw
# multiprocessing primitives can be inherited at spawn, but not pickled
# through the executor's task queue).
_LIVE_WORKERS = None


def init_worker(live_worker_count) -> None:
    """
    ProcessPoolExecutor initializer — runs once, at the top of each new
    worker process, BEFORE that process accepts any work.

    Loading the model here (rather than on the first cheque) is what makes
    /pool/ensure meaningful: by the time ensure() returns, every process it
    caused to exist has already paid the model-load cost.

    `live_worker_count` is a shared counter the parent reads to know how
    many workers actually came up — see OcrProcessPool.pool_size.
    """
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    global _ENGINE, _LIVE_WORKERS
    _LIVE_WORKERS = live_worker_count
    start = time.time()
    _ENGINE = _build_engine()
    with live_worker_count.get_lock():
        live_worker_count.value += 1
        nth = live_worker_count.value
    logger.info(
        f"Worker process {os.getpid()} ready in {time.time() - start:.1f}s "
        f"(worker {nth}, native threads "
        f"{_NATIVE_THREADS if _NATIVE_THREADS is not None else 'auto'})"
    )


def hold_for_warmup(target: int, timeout: float = 180.0) -> int:
    """
    Occupies this worker until `target` workers are ready across the pool.

    This is how ensure() forces the pool to actually GROW. A trivial task
    would not: ProcessPoolExecutor only starts a new process when a task
    arrives and no worker is idle, so one fast worker would swallow all the
    warm-up tasks and the rest would never be created. Worse, ensure() would
    then report 1 while three more processes were still loading, and the Java
    side would bound its whole batch to 1.

    By blocking here until the shared counter reaches `target`, every worker
    that takes one of these tasks stays busy, which is precisely what makes
    the executor spawn the next one — and it also makes ensure() return only
    once the workers are genuinely ready.

    The timeout is a safety valve: if a sibling fails to start we release
    rather than hanging the batch forever.
    """
    deadline = time.time() + timeout
    while time.time() < deadline:
        with _LIVE_WORKERS.get_lock():
            if _LIVE_WORKERS.value >= target:
                break
        time.sleep(0.05)
    return os.getpid()


def _detection_settings() -> dict:
    """
    PaddleOCR shrinks the image to det_limit_side_len (default 960 px) before
    looking for text. Our preprocessed cheques are ~2560 px wide, so at 960
    small printed text vanished — on a real HDFC cheque that was the account
    holder's name under the signature. Unclip ratio widens each found box so
    its last letter is not cut off ("PAWAL" for "PAWALE").
    """
    limit = _CONFIG.get_int("ocr.det.limit-side-len", 2000)
    unclip = _CONFIG.get("ocr.det.unclip-ratio")
    try:
        unclip = float(unclip) if unclip else 2.0
    except ValueError:
        unclip = 2.0
    return {"det_limit_side_len": limit, "det_db_unclip_ratio": unclip}


def _build_engine():
    return PaddleOCR(use_angle_cls=True, lang="en", show_log=False,
                     enable_mkldnn=False, use_gpu=False, ir_optim=False,
                     **_detection_settings())


def _engine():
    """
    Normally a no-op — init_worker() already built it. The lazy branch only
    matters if this module is ever driven directly (a test, a REPL) without
    the initializer having run.
    """
    global _ENGINE
    if _ENGINE is None:
        _ENGINE = _build_engine()
    return _ENGINE


def _ocr_raw(image) -> list:
    """Exactly what PaddleOCR.ocr() returns for the image, untouched."""
    return _engine().ocr(image, cls=True)


def _raw_to_lines(raw) -> list:
    """(text, confidence) per recognised line, straight from PaddleOCR."""
    lines = []
    for page in raw:
        if not page:
            continue
        for _box, (text, confidence) in page:
            lines.append((text, float(confidence)))
    return lines


def _image_to_lines(image) -> list:
    return _raw_to_lines(_ocr_raw(image))


def run_page(pdf_path: str, page_number: int) -> dict:
    """
    The whole per-page job — render, preprocess, OCR, extract — done in one
    hop into this process.

    Deliberately NOT split across the process boundary: sending a rendered
    2800px page back and forth would cost more in pickling than the OCR
    saves. Only the path goes in and a small dict of fields comes out.

    Returns primitives only, so the result pickles cheaply back to the
    parent. main.py maps this onto OcrPageResponse.
    """
    start = time.time()
    page_image = render_page(pdf_path, page_number, scale=2.5)
    # A PDF page arrives already rasterized at 2.5x, so it needs no further
    # scaling. An uploaded image arrives at whatever resolution it was
    # scanned/photographed at, which is often too small for reliable OCR —
    # so it gets upscaled here instead. preprocess_for_ocr caps the result
    # at MAX_DIMENSION either way, so a large photo is not blown up further.
    extra_scale = 2.0 if is_image_file(pdf_path) else 1.0
    processed = preprocess_for_ocr(page_image, extra_scale=extra_scale)

    raw = _ocr_raw(processed)
    ocr_lines = _raw_to_lines(raw)
    raw_text = "\n".join(text for text, _ in ocr_lines)
    # Boxes in the same order as ocr_lines, for position-based rules.
    boxes = [box for page in raw if page for box, _ in page]
    fields = extract_fields(raw_text, [conf for _, conf in ocr_lines], boxes)

    return {
        "accountNumber": fields.account_number,
        "accountNumberOcrConf": fields.account_number_ocr_conf,
        "accountHolderName": fields.holder_name,
        "accountHolderOcrConf": fields.holder_ocr_conf,
        "chequeDate": fields.date,
        "chequeDateOcrConf": fields.date_ocr_conf,
        "amountInWords": fields.amount_words,
        "amountInWordsOcrConf": fields.amount_words_ocr_conf,
        "amountInFigures": fields.amount_figures,
        "amountInFiguresOcrConf": fields.amount_figures_ocr_conf,
        "needsReview": fields.needs_review,
        "reviewReasons": list(fields.reasons),
        "rawTextLines": [l for l in (fields.raw_text or "").split("\n") if l],
        "ocrDurationMs": int((time.time() - start) * 1000),
        "workerPid": os.getpid(),
    }
