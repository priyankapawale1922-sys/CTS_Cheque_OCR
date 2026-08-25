"""
main.py
-------
Internal OCR microservice, called only by the Java backend (never directly
by end users). Two endpoints, deliberately split by cost:

  POST /pool/ensure      — grow the worker-process pool to the size a batch needs
  POST /pdf/page-count   — instant, no rendering
  POST /ocr/page         — renders + OCRs exactly one page; this is what
                            the Java bounded worker pool calls N-at-a-time

Cheques may arrive as PDFs or as images (.png .jpg .jpeg .tif .tiff .bmp).
Both go through the same two endpoints — see app/pdf_utils.py, which is
where the format difference begins and ends.

Both take a LOCAL FILE PATH, not a re-uploaded file — Java saves each cheque
PDF once to disk and both services read from that same path (they're assumed
to run on the same machine for this POC). See README if you ever need to
split these across different machines — you'd switch this to accept uploaded
bytes per call instead of a shared path.

Run with:  uvicorn main:app --host 0.0.0.0 --port 8000

CONCURRENCY IS CHOSEN PER BATCH, IN THE UI. The user sets "parallel files",
the Java backend bounds its worker pool to that number and calls
/pool/ensure with it, and the worker-process pool here grows to match — so
the two halves apply the same bound without a restart.

Each worker is a separate PROCESS holding one PaddleOCR engine. It has to
be a process: PaddleOCR does not release Python's GIL, so N engines called
from N threads in one process take turns rather than running at once. See
app/process_pool.py for the measurements.

    <repo>/config/ocr-config.properties
        ocr.worker.pool-size       the value the UI starts pre-filled with
        ocr.worker.max-pool-size   the ceiling the UI can never exceed

Both services read that same file, so the starting point and the ceiling
can never drift apart. Changing the CEILING still needs a restart — it
guards this machine's RAM, so it is deliberately not settable from a
browser.

Every extracted field is returned with its OWN confidence. Nothing is
averaged into a single blended score.
"""
import os

# Must happen before anything pulls in paddle. These moved to
# app/native_libs.py because each OCR worker is now its own PROCESS, and a
# spawned child never runs this file — it has to add the same directories
# for itself. See app/process_pool.py.
from app.native_libs import add_dll_directories

DLL_DIRS = add_dll_directories()

import logging

LOG_FORMAT = "%(asctime)s [%(levelname)s] %(name)s: %(message)s"


def _configure_logging(force: bool = False) -> None:
    """
    uvicorn installs its own logging config AFTER this module is imported,
    which drops the root handler and silences our loggers. Calling this again
    from the startup event with force=True puts ours back — otherwise the
    worker banner and "Worker pool ready" never reach the console, and
    those are exactly the lines you need to confirm your config took effect.
    """
    logging.basicConfig(level=logging.INFO, format=LOG_FORMAT, force=force)


_configure_logging()
logger = logging.getLogger("ocr-service")

# Config is read, and the native-thread caps applied, BEFORE anything that
# pulls in paddle — those settings only take effect pre-import.
from app.config import apply_native_thread_limits, load_config

CONFIG = load_config()
NATIVE_THREADS = apply_native_thread_limits(CONFIG)
POOL_SIZE, POOL_SIZE_ORIGIN = CONFIG.resolve_pool_size()
MAX_POOL_SIZE = CONFIG.max_pool_size

import io

from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

# Rendering, preprocessing and extraction now happen INSIDE the worker
# process (app/ocr_worker.py) rather than here — sending a rendered 2800px
# page across the process boundary would cost more than the OCR saves. This
# module is left holding only the cheap, no-paddle work: counting pages.
#
# render_page is the one exception, added for the CTS viewer. It is a
# rasterize-and-return with no paddle involved, so it stays here and runs
# inline rather than consuming a worker process a live batch is waiting on.
from app.pdf_utils import IMAGE_EXTENSIONS, page_count, render_page
from app.process_pool import get_pool

app = FastAPI(title="Cheque OCR Engine (PaddleOCR) — internal", version="3.0.0")


@app.on_event("startup")
def warm_up_pool():
    # Created at startup, not on first request — so the first real request
    # isn't the one paying the (slow) model-loading cost.
    _configure_logging(force=True)
    logger.info("=" * 60)
    logger.info(f" OCR worker PROCESSES (1 engine each): {POOL_SIZE}")
    logger.info(f" Source: {POOL_SIZE_ORIGIN}")
    logger.info(f" Native threads per engine: "
                f"{NATIVE_THREADS if NATIVE_THREADS is not None else 'auto (uncapped)'}")
    logger.info(f" Ceiling the UI may request: {MAX_POOL_SIZE} process(es)")
    logger.info(f" This is the STARTING size — each batch asks for the number")
    logger.info(f" chosen in the UI, and the pool grows to it (never past the")
    logger.info(f" ceiling above).")
    logger.info(f" Workers are PROCESSES, not threads: PaddleOCR does not")
    logger.info(f" release the GIL, so threads in one process take turns.")
    logger.info("=" * 60)
    get_pool(POOL_SIZE, MAX_POOL_SIZE)


class PageCountRequest(BaseModel):
    pdfPath: str


class PageCountResponse(BaseModel):
    pageCount: int


class RenderPageRequest(BaseModel):
    pdfPath: str
    pageNumber: int = 1  # 1-indexed
    # Same default the OCR path renders at, so the operator is looking at the
    # same pixels the engine read. Bounded here as well as on the Java side —
    # this service has to be safe even if something else calls it.
    scale: float = Field(default=2.5, ge=0.5, le=6.0)


class OcrPageRequest(BaseModel):
    pdfPath: str
    pageNumber: int  # 1-indexed


class OcrPageResponse(BaseModel):
    """
    One field, one confidence — five independent pairs. A strong account
    number must never prop up a weak name (or vice versa) by being averaged
    into one number that hides both facts.
    """
    pageNumber: int

    accountNumber: str | None
    accountNumberConfidencePercent: float

    accountHolderName: str | None
    accountHolderConfidencePercent: float

    chequeDate: str | None
    chequeDateConfidencePercent: float

    amountInWords: str | None
    amountInWordsConfidencePercent: float

    amountInFigures: str | None
    amountInFiguresConfidencePercent: float

    needsReview: bool
    reviewReasons: list[str]
    rawTextLines: list[str]
    ocrDurationMs: int


def _pct(value: float | None) -> float:
    """
    Confidence as 0-100, taken from PaddleOCR's CHARACTER recognition score for
    the line the field was read from. It reflects how clearly the text was read,
    so it moves with image quality — unlike the old fixed rule-score ladder,
    which returned the same number for a crisp scan and a blurry one.

    0.0 when the field wasn't found at all (nothing was recognised to score).
    """
    return 0.0 if value is None else round(value * 100, 1)


class EnsurePoolRequest(BaseModel):
    size: int


class EnsurePoolResponse(BaseModel):
    requested: int
    poolSize: int      # worker processes that exist now == the real concurrency bound
    maxPoolSize: int


@app.post("/pool/ensure", response_model=EnsurePoolResponse)
def ensure_pool(req: EnsurePoolRequest):
    """
    Called by the Java backend at the START of a batch, carrying the number
    the user picked in the UI. Starts any worker processes still missing so the model
    load is paid here rather than by the first cheque of the batch.

    Asking for more than the ceiling is not an error — it is clamped, and the
    response says what was actually granted, which is what the backend then
    bounds its own thread pool to. That keeps the two sides in step without
    either needing to re-read the config file mid-run.
    """
    pool = get_pool(POOL_SIZE, MAX_POOL_SIZE)
    granted = pool.ensure(req.size)
    if granted < req.size:
        logger.info(f"Batch asked for {req.size} worker(s); ceiling is {MAX_POOL_SIZE} — running with {granted}")
    return EnsurePoolResponse(requested=req.size, poolSize=granted, maxPoolSize=MAX_POOL_SIZE)


@app.post("/pdf/page-count", response_model=PageCountResponse)
def get_page_count(req: PageCountRequest):
    if not os.path.exists(req.pdfPath):
        raise HTTPException(status_code=400, detail=f"File not found: {req.pdfPath}")
    try:
        count = page_count(req.pdfPath)
        return PageCountResponse(pageCount=count)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read document: {e}")


@app.post("/render/page")
def render_page_endpoint(req: RenderPageRequest):
    """
    Rasterize ONE page/frame to PNG, for display in the CTS cheque viewer.

    No OCR runs here and no worker process is taken. Rendering is cheap and
    stateless, so it runs inline on the FastAPI thread — a viewer refresh must
    never slow down a batch that is mid-flight.
    """
    if not os.path.exists(req.pdfPath):
        raise HTTPException(status_code=400, detail=f"File not found: {req.pdfPath}")

    try:
        image = render_page(req.pdfPath, req.pageNumber, scale=req.scale)
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        return Response(content=buffer.getvalue(), media_type="image/png")
    except ValueError as e:
        # Page out of range — the caller's mistake, not a server fault.
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.exception(f"Render failed for page {req.pageNumber} of {req.pdfPath}")
        raise HTTPException(status_code=500, detail=f"Render failed: {e}")


@app.post("/ocr/page", response_model=OcrPageResponse)
def ocr_page(req: OcrPageRequest):
    if not os.path.exists(req.pdfPath):
        raise HTTPException(status_code=400, detail=f"File not found: {req.pdfPath}")

    try:
        # The whole job — render, preprocess, OCR, extract — happens in one
        # hop into a worker process. Only the path goes in and a small dict of
        # fields comes back, so nothing large is ever pickled.
        pool = get_pool(POOL_SIZE, MAX_POOL_SIZE)
        fields = pool.run_page(req.pdfPath, req.pageNumber)

        return OcrPageResponse(
            pageNumber=req.pageNumber,
            accountNumber=fields["accountNumber"],
            accountNumberConfidencePercent=_pct(fields["accountNumberOcrConf"]),
            accountHolderName=fields["accountHolderName"],
            accountHolderConfidencePercent=_pct(fields["accountHolderOcrConf"]),
            chequeDate=fields["chequeDate"],
            chequeDateConfidencePercent=_pct(fields["chequeDateOcrConf"]),
            amountInWords=fields["amountInWords"],
            amountInWordsConfidencePercent=_pct(fields["amountInWordsOcrConf"]),
            amountInFigures=fields["amountInFigures"],
            amountInFiguresConfidencePercent=_pct(fields["amountInFiguresOcrConf"]),
            needsReview=fields["needsReview"],
            reviewReasons=fields["reviewReasons"],
            rawTextLines=fields["rawTextLines"],
            ocrDurationMs=fields["ocrDurationMs"],
        )
    except Exception as e:
        logger.exception(f"OCR failed for page {req.pageNumber} of {req.pdfPath}")
        raise HTTPException(status_code=500, detail=f"OCR failed: {e}")


@app.get("/health")
def health():
    pool = get_pool(POOL_SIZE, MAX_POOL_SIZE)
    return {
        "status": "ok",
        # Field names kept for the Java client and UI; the unit is now a
        # worker PROCESS rather than an engine-in-a-thread.
        "workerThreads": pool.pool_size,      # worker processes that exist right now
        "startingWorkerThreads": POOL_SIZE,
        "maxWorkerThreads": MAX_POOL_SIZE,
        "acceptedImageExtensions": sorted(IMAGE_EXTENSIONS),
        "workerThreadsSource": POOL_SIZE_ORIGIN,
        "nativeThreadsPerEngine": NATIVE_THREADS,
        "configFile": str(CONFIG.source) if CONFIG.source else None,
    }


if __name__ == "__main__":
    # Lets you just hit Run on this file in the IDE. Identical to:
    #   uvicorn main:app --host 0.0.0.0 --port 8000
    # Make sure the working directory is ocr-service/, otherwise the "app"
    # package imports above won't resolve.
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
