"""
CTS Cheque OCR - FastAPI Service
--------------------------------

The OCR service accepts cheque files in two ways:

1. Local filesystem path
2. Base64 file content

ServiceNow MUST use Base64.

ServiceNow cannot give this Python service a valid local filesystem path,
because ServiceNow and the OCR server are separate machines/processes.

ServiceNow flow:

    Browser
       |
       | JSON + Base64
       v
    ServiceNow
       |
       | sys_attachment
       v
    ServiceNow Base64
       |
       | JSON + Base64
       v
    POST /ocr/page
       |
       v
    temporary local file
       |
       v
    PaddleOCR
       |
       v
    JSON OCR result
"""

import os
import io
import base64
import binascii
import tempfile
import logging
from pathlib import Path

# ---------------------------------------------------------------------------
# Native libraries MUST be configured before importing anything that loads
# Paddle/PaddleOCR.
# ---------------------------------------------------------------------------

from app.native_libs import add_dll_directories

DLL_DIRS = add_dll_directories()

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

LOG_FORMAT = "%(asctime)s [%(levelname)s] %(name)s: %(message)s"


def configure_logging(force: bool = False) -> None:
    logging.basicConfig(
        level=logging.INFO,
        format=LOG_FORMAT,
        force=force,
    )


configure_logging()

logger = logging.getLogger("ocr-service")

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

from app.config import apply_native_thread_limits, load_config

CONFIG = load_config()

NATIVE_THREADS = apply_native_thread_limits(CONFIG)

POOL_SIZE, POOL_SIZE_ORIGIN = CONFIG.resolve_pool_size()

MAX_POOL_SIZE = CONFIG.max_pool_size

# ---------------------------------------------------------------------------
# FastAPI
# ---------------------------------------------------------------------------

from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

from app.pdf_utils import (
    IMAGE_EXTENSIONS,
    page_count,
    render_page,
)

from app.process_pool import get_pool


app = FastAPI(
    title="CTS Cheque OCR",
    version="4.0.0",
)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

SUPPORTED_EXTENSIONS = {
    ".pdf",
    ".png",
    ".jpg",
    ".jpeg",
    ".tif",
    ".tiff",
    ".bmp",
}

MAX_BASE64_CHARS = 50 * 1024 * 1024

# ---------------------------------------------------------------------------
# Folder ingest config
# ---------------------------------------------------------------------------

import shutil

BATCH_ROOT = os.environ.get(
    "BATCH_ROOT",
    "/batch",
)

PROCESSED_DIR = "processed"

MAX_CHUNK = 25

_CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".bmp": "image/bmp",
}


def _batch_dir(batch_id: str) -> str:
    """
    Resolve a batch folder, rejecting path traversal.
    """

    if (
        not batch_id
        or "/" in batch_id
        or "\\" in batch_id
        or ".." in batch_id
    ):
        raise HTTPException(
            status_code=400,
            detail="Invalid batchId",
        )

    return os.path.join(
        BATCH_ROOT,
        batch_id,
    )


def _processed_dir(folder: str) -> str:
    target = os.path.join(
        folder,
        PROCESSED_DIR,
    )

    os.makedirs(
        target,
        exist_ok=True,
    )

    return target


def _is_supported(name: str) -> bool:
    return (
        Path(name).suffix.lower()
        in SUPPORTED_EXTENSIONS
    )


class BatchFileRequest(BaseModel):
    filename: str


class BatchChunkRequest(BaseModel):
    files: list[str]


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class PageCountRequest(BaseModel):
    """
    PDF/image page-count request.

    pdfPath is OPTIONAL.

    ServiceNow should leave pdfPath empty and provide fileContentBase64.
    """

    pdfPath: str | None = None

    fileName: str | None = None

    contentType: str | None = None

    fileContentBase64: str | None = None


class PageCountResponse(BaseModel):
    pageCount: int


class RenderPageRequest(BaseModel):
    """
    Render one page.

    ServiceNow sends Base64.
    """

    pdfPath: str | None = None

    fileName: str | None = None

    contentType: str | None = None

    pageNumber: int = Field(
        default=1,
        ge=1,
    )

    scale: float = Field(
        default=2.5,
        ge=0.5,
        le=6.0,
    )

    fileContentBase64: str | None = None


class OcrPageRequest(BaseModel):
    """
    OCR one page.

    The file can come from:

        pdfPath

    OR:

        fileContentBase64

    ServiceNow MUST use fileContentBase64.
    """

    pdfPath: str | None = None

    fileName: str | None = None

    contentType: str | None = None

    pageNumber: int = Field(
        default=1,
        ge=1,
    )

    fileContentBase64: str | None = None


class OcrPageResponse(BaseModel):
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

    # Set only when OCR itself failed (batch path), so the caller can mark
    # the cheque failed instead of "processed with no fields".
    error: str | None = None


class EnsurePoolRequest(BaseModel):
    size: int = Field(
        default=1,
        ge=1,
    )


class EnsurePoolResponse(BaseModel):
    requested: int
    poolSize: int
    maxPoolSize: int


# ---------------------------------------------------------------------------
# Base64 helpers
# ---------------------------------------------------------------------------

def clean_base64(value: str | None) -> str:
    """
    Accept:

        JVBERi0x...
    
    or:

        data:application/pdf;base64,JVBERi0x...

    and return only the raw Base64.
    """

    if value is None:
        return ""

    result = str(value).strip()

    if not result:
        return ""

    # Data URI support.
    marker = "base64,"

    if marker in result:
        result = result.split(marker, 1)[1]

    # Remove whitespace/newlines.
    result = "".join(result.split())

    return result


def decode_base64_file(
    file_base64: str,
    file_name: str | None,
) -> tuple[str, int]:
    """
    Decode Base64 into a temporary file.

    Returns:

        (temporary_path, byte_count)
    """

    cleaned = clean_base64(file_base64)

    if not cleaned:
        raise HTTPException(
            status_code=400,
            detail="No file supplied. Provide fileContentBase64.",
        )

    if len(cleaned) > MAX_BASE64_CHARS:
        raise HTTPException(
            status_code=413,
            detail=(
                "Base64 payload is too large. "
                f"Maximum supported Base64 size is {MAX_BASE64_CHARS} characters."
            ),
        )

    # Base64 strings must have a valid length.
    if len(cleaned) % 4 != 0:
        raise HTTPException(
            status_code=400,
            detail="Invalid Base64: length is not divisible by 4.",
        )

    try:
        raw_bytes = base64.b64decode(
            cleaned,
            validate=True,
        )
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid Base64 file content: {exc}",
        )

    if not raw_bytes:
        raise HTTPException(
            status_code=400,
            detail="Decoded file is empty.",
        )

    # Determine extension from filename.
    suffix = ".pdf"

    if file_name:
        candidate = Path(file_name).suffix.lower()

        if candidate in SUPPORTED_EXTENSIONS:
            suffix = candidate

    temp = tempfile.NamedTemporaryFile(
        mode="wb",
        suffix=suffix,
        delete=False,
    )

    try:
        temp.write(raw_bytes)
        temp.flush()
    finally:
        temp.close()

    logger.info(
        "Decoded Base64 file: name=%s bytes=%d temp=%s",
        file_name or "unknown",
        len(raw_bytes),
        temp.name,
    )

    return temp.name, len(raw_bytes)


def resolve_request_file(
    pdf_path: str | None,
    file_base64: str | None,
    file_name: str | None,
) -> tuple[str, bool]:
    """
    Resolve an incoming file.

    Returns:

        (path, temporary_file)

    temporary_file tells callers whether they need to delete it.
    """

    # Prefer Base64 when supplied.
    #
    # This is intentional.
    #
    # If both pdfPath and Base64 are sent, Base64 wins.
    if file_base64:
        path, _ = decode_base64_file(
            file_base64,
            file_name,
        )

        return path, True

    # Local path fallback.
    if pdf_path:
        candidate = os.path.abspath(pdf_path)

        if os.path.isfile(candidate):
            return candidate, False

    raise HTTPException(
        status_code=400,
        detail="No file supplied. Provide fileContentBase64.",
    )


def cleanup_temp_file(
    path: str,
    temporary_file: bool,
) -> None:
    if not temporary_file:
        return

    try:
        if path and os.path.exists(path):
            os.unlink(path)

            logger.info(
                "Deleted temporary OCR file: %s",
                path,
            )

    except Exception as exc:
        logger.warning(
            "Could not delete temporary OCR file %s: %s",
            path,
            exc,
        )


# ---------------------------------------------------------------------------
# Confidence helper
# ---------------------------------------------------------------------------

def pct(value) -> float:
    """
    Paddle confidence normally arrives as 0.0 -> 1.0.

    API exposes percentage 0 -> 100.
    """

    if value is None:
        return 0.0

    try:
        return round(float(value) * 100.0, 1)
    except (TypeError, ValueError):
        return 0.0


# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------

@app.on_event("startup")
def startup() -> None:
    configure_logging(force=True)

    logger.info("=" * 70)
    logger.info(" CTS Cheque OCR")
    logger.info(" Version: 4.0.0")
    logger.info(" Starting worker processes: %s", POOL_SIZE)
    logger.info(" Pool source: %s", POOL_SIZE_ORIGIN)
    logger.info(" Maximum worker processes: %s", MAX_POOL_SIZE)

    if NATIVE_THREADS is None:
        logger.info(
            " Native threads per Paddle engine: auto"
        )
    else:
        logger.info(
            " Native threads per Paddle engine: %s",
            NATIVE_THREADS,
        )

    logger.info(
        " Base64 file uploads: ENABLED"
    )

    logger.info("=" * 70)

    get_pool(
        POOL_SIZE,
        MAX_POOL_SIZE,
    )



@app.get("/")
async def root():
    return {
        "status": "ok",
        "service": "CTS Cheque OCR",
        "version": "4.0.0",
        "base64": True,
        "endpoints": {
            "ocr": "/ocr/page",
            "pageCount": "/pdf/page-count",
            "render": "/render/page",
            "pool": "/pool/ensure",
            "health": "/health",
        },
    }


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
def health():
    pool = get_pool(
        POOL_SIZE,
        MAX_POOL_SIZE,
    )

    return {
        "status": "ok",
        "service": "CTS Cheque OCR",
        "version": "4.0.0",
        "base64": True,
        "workerThreads": pool.pool_size,
        "startingWorkerThreads": POOL_SIZE,
        "maxWorkerThreads": MAX_POOL_SIZE,
        "acceptedImageExtensions": sorted(
            IMAGE_EXTENSIONS
        ),
        "workerThreadsSource": POOL_SIZE_ORIGIN,
        "nativeThreadsPerEngine": NATIVE_THREADS,
        "configFile": (
            str(CONFIG.source)
            if CONFIG.source
            else None
        ),
        "endpoints": {
            "ocr": "/ocr/page",
            "pageCount": "/pdf/page-count",
            "render": "/render/page",
            "pool": "/pool/ensure",
            "health": "/health",
        },
    }


# ---------------------------------------------------------------------------
# Pool
# ---------------------------------------------------------------------------

@app.post(
    "/pool/ensure",
    response_model=EnsurePoolResponse,
)
def ensure_pool(
    req: EnsurePoolRequest,
):
    pool = get_pool(
        POOL_SIZE,
        MAX_POOL_SIZE,
    )

    granted = pool.ensure(
        req.size
    )

    if granted < req.size:
        logger.warning(
            "Requested %d OCR workers but ceiling is %d. "
            "Using %d workers.",
            req.size,
            MAX_POOL_SIZE,
            granted,
        )

    return EnsurePoolResponse(
        requested=req.size,
        poolSize=granted,
        maxPoolSize=MAX_POOL_SIZE,
    )


# ---------------------------------------------------------------------------
# PDF page count
# ---------------------------------------------------------------------------

@app.post(
    "/pdf/page-count",
    response_model=PageCountResponse,
)
def get_page_count(
    req: PageCountRequest,
):
    target_path = None
    temporary_file = False

    try:
        target_path, temporary_file = resolve_request_file(
            req.pdfPath,
            req.fileContentBase64,
            req.fileName,
        )

        count = page_count(
            target_path
        )

        logger.info(
            "Page count: file=%s pages=%d",
            req.fileName or target_path,
            count,
        )

        return PageCountResponse(
            pageCount=count
        )

    except HTTPException:
        raise

    except Exception as exc:
        logger.exception(
            "Failed to read document"
        )

        raise HTTPException(
            status_code=400,
            detail=f"Failed to read document: {exc}",
        )

    finally:
        if target_path:
            cleanup_temp_file(
                target_path,
                temporary_file,
            )


# ---------------------------------------------------------------------------
# Render
# ---------------------------------------------------------------------------

@app.post("/render/page")
def render_page_endpoint(
    req: RenderPageRequest,
):
    target_path = None
    temporary_file = False

    try:
        target_path, temporary_file = resolve_request_file(
            req.pdfPath,
            req.fileContentBase64,
            req.fileName,
        )

        image = render_page(
            target_path,
            req.pageNumber,
            scale=req.scale,
        )

        buffer = io.BytesIO()

        image.save(
            buffer,
            format="PNG",
        )

        logger.info(
            "Rendered page: file=%s page=%d",
            req.fileName or target_path,
            req.pageNumber,
        )

        return Response(
            content=buffer.getvalue(),
            media_type="image/png",
        )

    except HTTPException:
        raise

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )

    except Exception as exc:
        logger.exception(
            "Render failed"
        )

        raise HTTPException(
            status_code=500,
            detail=f"Render failed: {exc}",
        )

    finally:
        if target_path:
            cleanup_temp_file(
                target_path,
                temporary_file,
            )


@app.post("/render/page-base64")
def render_page_base64_endpoint(
    req: RenderPageRequest,
):
    target_path = None
    temporary_file = False

    try:
        target_path, temporary_file = resolve_request_file(
            req.pdfPath,
            req.fileContentBase64,
            req.fileName,
        )

        image = render_page(
            target_path,
            req.pageNumber,
            scale=req.scale,
        )

        buffer = io.BytesIO()
        image.save(buffer, format="PNG")

        return {
            "imageBase64": base64.b64encode(
                buffer.getvalue()
            ).decode("ascii")
        }

    except HTTPException:
        raise

    except Exception as exc:
        logger.exception("Render base64 failed")
        raise HTTPException(
            status_code=500,
            detail=f"Render failed: {exc}",
        )

    finally:
        if target_path:
            cleanup_temp_file(target_path, temporary_file)

# ---------------------------------------------------------------------------
# OCR
# ---------------------------------------------------------------------------

@app.post(
    "/ocr/page",
    response_model=OcrPageResponse,
)
def ocr_page(
    req: OcrPageRequest,
):
    target_path = None
    temporary_file = False

    try:
        target_path, temporary_file = resolve_request_file(
            req.pdfPath,
            req.fileContentBase64,
            req.fileName,
        )

        logger.info(
            "OCR request: file=%s page=%d base64=%s",
            req.fileName or target_path,
            req.pageNumber,
            bool(req.fileContentBase64),
        )

        pool = get_pool(
            POOL_SIZE,
            MAX_POOL_SIZE,
        )

        fields = pool.run_page(
            target_path,
            req.pageNumber,
        )

        result = OcrPageResponse(
            pageNumber=req.pageNumber,

            accountNumber=fields.get(
                "accountNumber"
            ),

            accountNumberConfidencePercent=pct(
                fields.get(
                    "accountNumberOcrConf"
                )
            ),

            accountHolderName=fields.get(
                "accountHolderName"
            ),

            accountHolderConfidencePercent=pct(
                fields.get(
                    "accountHolderOcrConf"
                )
            ),

            chequeDate=fields.get(
                "chequeDate"
            ),

            chequeDateConfidencePercent=pct(
                fields.get(
                    "chequeDateOcrConf"
                )
            ),

            amountInWords=fields.get(
                "amountInWords"
            ),

            amountInWordsConfidencePercent=pct(
                fields.get(
                    "amountInWordsOcrConf"
                )
            ),

            amountInFigures=fields.get(
                "amountInFigures"
            ),

            amountInFiguresConfidencePercent=pct(
                fields.get(
                    "amountInFiguresOcrConf"
                )
            ),

            needsReview=bool(
                fields.get(
                    "needsReview",
                    False,
                )
            ),

            reviewReasons=list(
                fields.get(
                    "reviewReasons",
                    [],
                ) or []
            ),

            rawTextLines=list(
                fields.get(
                    "rawTextLines",
                    [],
                ) or []
            ),

            ocrDurationMs=int(
                fields.get(
                    "ocrDurationMs",
                    0,
                ) or 0
            ),
        )

        logger.info(
            "OCR completed: file=%s page=%d",
            req.fileName or target_path,
            req.pageNumber,
        )

        return result

    except HTTPException:
        raise

    except Exception as exc:
        logger.exception(
            "OCR failed for file=%s page=%d",
            req.fileName or "unknown",
            req.pageNumber,
        )

        raise HTTPException(
            status_code=500,
            detail=f"OCR failed: {exc}",
        )

    finally:
        if target_path:
            cleanup_temp_file(
                target_path,
                temporary_file,
            )

# ---------------------------------------------------------------------------
# Folder ingest
# ---------------------------------------------------------------------------

@app.get("/batches/pending")
def list_batch_folders():
    """
    List batch folders that still have unprocessed files.
    """

    if not os.path.isdir(BATCH_ROOT):
        logger.warning(
            "[ingest] BATCH_ROOT does not exist: %s",
            BATCH_ROOT,
        )

        return {
            "batches": [],
            "rootExists": False,
        }

    names = []

    for name in sorted(os.listdir(BATCH_ROOT)):
        folder = os.path.join(BATCH_ROOT, name)

        if not os.path.isdir(folder):
            continue

        if name == PROCESSED_DIR:
            continue

        try:
            processed = os.path.join(folder, PROCESSED_DIR)

            done = (
                set(os.listdir(processed))
                if os.path.isdir(processed)
                else set()
            )

            has_work = any(
                os.path.isfile(os.path.join(folder, f))
                and _is_supported(f)
                and f not in done
                for f in os.listdir(folder)
            )

        except OSError as exc:
            logger.error(
                "[ingest] cannot read %s: %s",
                folder,
                exc,
            )
            continue

        if has_work:
            names.append(name)

    logger.info(
        "[ingest] %d batch folder(s) with pending work",
        len(names),
    )

    return {
        "batches": names,
        "rootExists": True,
    }


@app.get("/batch/{batch_id}/pending")
def list_pending_files(batch_id: str):
    """
    List files in a batch folder that are not yet in processed/.
    """

    folder = _batch_dir(batch_id)

    if not os.path.isdir(folder):
        logger.warning(
            "[ingest] batch=%s folder missing: %s",
            batch_id,
            folder,
        )

        return {
            "batchId": batch_id,
            "files": [],
            "folderExists": False,
        }

    processed = _processed_dir(folder)

    done = {
        f
        for f in os.listdir(processed)
        if os.path.isfile(os.path.join(processed, f))
    }

    files = []
    skipped = []
    already = 0

    # Non-recursive by design.
    for name in sorted(os.listdir(folder)):
        full = os.path.join(folder, name)

        # Skips the processed/ directory itself.
        if not os.path.isfile(full):
            continue

        if not _is_supported(name):
            skipped.append(name)
            continue

        if name in done:
            already += 1
            continue

        files.append(name)

    if skipped:
        logger.info(
            "[ingest] batch=%s unsupported skipped: %s",
            batch_id,
            skipped,
        )

    logger.info(
        "[ingest] batch=%s pending=%d alreadyDone=%d skipped=%d",
        batch_id,
        len(files),
        already,
        len(skipped),
    )

    return {
        "batchId": batch_id,
        "files": files,
        "folderExists": True,
    }


@app.post("/batch/{batch_id}/mark-processed")
def mark_file_processed(
    batch_id: str,
    req: BatchFileRequest,
):
    """
    Copy a file into processed/. The original stays in place.
    """

    folder = _batch_dir(batch_id)

    name = os.path.basename(req.filename)

    source = os.path.join(folder, name)

    if not os.path.isfile(source):
        logger.warning(
            "[ingest] batch=%s source missing: %s",
            batch_id,
            name,
        )

        raise HTTPException(
            status_code=404,
            detail="File not found",
        )

    target = os.path.join(
        _processed_dir(folder),
        name,
    )

    if os.path.isfile(target):
        logger.info(
            "[ingest] batch=%s already marked: %s",
            batch_id,
            name,
        )

        return {
            "marked": True,
            "filename": name,
            "alreadyMarked": True,
        }

    try:
        shutil.copy2(source, target)

    except Exception as exc:
        logger.exception(
            "[ingest] batch=%s copy failed: %s",
            batch_id,
            name,
        )

        raise HTTPException(
            status_code=500,
            detail=f"Copy failed: {exc}",
        )

    logger.info(
        "[ingest] batch=%s copied to processed/: %s",
        batch_id,
        name,
    )

    return {
        "marked": True,
        "filename": name,
        "alreadyMarked": False,
    }


@app.post("/batch/{batch_id}/process")
def process_batch_chunk(
    batch_id: str,
    req: BatchChunkRequest,
):
    """
    OCR every page of every file in the chunk, using the existing pool.
    """

    folder = _batch_dir(batch_id)

    if not os.path.isdir(folder):
        raise HTTPException(
            status_code=404,
            detail="Batch folder not found",
        )

    names = [
        os.path.basename(f)
        for f in req.files
    ][:MAX_CHUNK]

    if not names:
        return {
            "batchId": batch_id,
            "results": [],
        }

    pool = get_pool(
        POOL_SIZE,
        MAX_POOL_SIZE,
    )

    logger.info(
        "[ingest] batch=%s chunk files=%d pool=%d",
        batch_id,
        len(names),
        pool.pool_size,
    )

    results = []

    for name in names:
        path = os.path.join(folder, name)

        if not os.path.isfile(path):
            results.append({
                "filename": name,
                "pageNumber": 1,
                "status": "OCR_FAILED",
                "error": "File disappeared before processing",
            })
            continue

        try:
            pages = page_count(path)

        except Exception as exc:
            logger.exception(
                "[ingest] batch=%s page-count failed: %s",
                batch_id,
                name,
            )

            results.append({
                "filename": name,
                "pageNumber": 1,
                "status": "OCR_FAILED",
                "error": f"Page count failed: {exc}",
            })
            continue

        for page in range(1, pages + 1):
            try:
                fields = pool.run_page(path, page)

                results.append({
                    "filename": name,
                    "pageNumber": page,
                    "status": "PROCESSED",

                    "accountNumber": fields.get("accountNumber"),
                    "accountNumberConfidencePercent": pct(
                        fields.get("accountNumberOcrConf")
                    ),

                    "accountHolderName": fields.get("accountHolderName"),
                    "accountHolderConfidencePercent": pct(
                        fields.get("accountHolderOcrConf")
                    ),

                    "chequeDate": fields.get("chequeDate"),
                    "chequeDateConfidencePercent": pct(
                        fields.get("chequeDateOcrConf")
                    ),

                    "amountInWords": fields.get("amountInWords"),
                    "amountInWordsConfidencePercent": pct(
                        fields.get("amountInWordsOcrConf")
                    ),

                    "amountInFigures": fields.get("amountInFigures"),
                    "amountInFiguresConfidencePercent": pct(
                        fields.get("amountInFiguresOcrConf")
                    ),

                    "needsReview": bool(
                        fields.get("needsReview", False)
                    ),

                    "reviewReasons": list(
                        fields.get("reviewReasons", []) or []
                    ),

                    "ocrDurationMs": int(
                        fields.get("ocrDurationMs", 0) or 0
                    ),
                })

            except Exception as exc:
                logger.exception(
                    "[ingest] batch=%s OCR failed file=%s page=%d",
                    batch_id,
                    name,
                    page,
                )

                results.append({
                    "filename": name,
                    "pageNumber": page,
                    "status": "OCR_FAILED",
                    "error": str(exc),
                })

    ok = sum(
        1
        for r in results
        if r["status"] == "PROCESSED"
    )

    logger.info(
        "[ingest] batch=%s chunk done ok=%d failed=%d",
        batch_id,
        ok,
        len(results) - ok,
    )

    return {
        "batchId": batch_id,
        "results": results,
    }


@app.get("/batch/{batch_id}/file-base64")
def get_file_base64(
    batch_id: str,
    filename: str,
):
    """
    Return one batch file as Base64, so ServiceNow can attach the original.
    """

    folder = _batch_dir(batch_id)

    name = os.path.basename(filename)

    path = os.path.join(folder, name)

    if not os.path.isfile(path):
        logger.warning(
            "[ingest] batch=%s file-base64 missing: %s",
            batch_id,
            name,
        )

        raise HTTPException(
            status_code=404,
            detail="File not found",
        )

    with open(path, "rb") as handle:
        raw = handle.read()

    content_type = _CONTENT_TYPES.get(
        Path(name).suffix.lower(),
        "application/octet-stream",
    )

    logger.info(
        "[ingest] batch=%s file-base64 %s bytes=%d",
        batch_id,
        name,
        len(raw),
    )

    return {
        "filename": name,
        "contentType": content_type,
        "fileContentBase64": base64.b64encode(raw).decode("ascii"),
    }


# ---------------------------------------------------------------------------
# BATCH OCR (Multiple cheques in parallel)
# ---------------------------------------------------------------------------

from concurrent.futures import ThreadPoolExecutor, as_completed
import time


class OcrBatchRequest(BaseModel):
    """
    Process multiple cheques in parallel.
    ServiceNow sends this.
    """
    batch_id: str
    cheques: list[OcrPageRequest]
    # How many cheques to OCR at the same time. Defaults to all of them,
    # bounded by the worker pool (MAX_POOL_SIZE).
    worker_threads: int | None = None


class OcrBatchResponse(BaseModel):
    """
    Batch results.
    """
    success: bool
    batch_id: str
    processed: int
    failed: int
    results: list[OcrPageResponse]
    processing_time_seconds: float


@app.post(
    "/ocr/batch",
    response_model=OcrBatchResponse,
)
def ocr_batch(req: OcrBatchRequest):
    """
    Process multiple cheques in PARALLEL.

    The ServiceNow background processor sends `worker_threads` cheques per
    call; they run concurrently on the OCR worker pool and come back in the
    same order they were sent.
    """
    
    start_time = time.time()
    batch_id = req.batch_id
    cheques = req.cheques
    
    if not cheques:
        return OcrBatchResponse(
            success=False,
            batch_id=batch_id,
            processed=0,
            failed=0,
            results=[],
            processing_time_seconds=0.0,
        )
    
    logger.info(
        "[BATCH] Starting batch OCR: batch=%s cheques=%d",
        batch_id,
        len(cheques),
    )
    
    # Results go back in REQUEST order: the caller matches result[i] to
    # cheque[i], and the response carries no other identifier.
    workers = req.worker_threads or len(cheques)
    workers = max(1, min(workers, len(cheques), MAX_POOL_SIZE))

    # Start the worker processes up front; the pool's gate caps real
    # concurrency at the number of READY workers.
    get_pool(POOL_SIZE, MAX_POOL_SIZE).ensure(workers)

    results: list[OcrPageResponse | None] = [None] * len(cheques)
    done = 0

    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = {
            executor.submit(process_single_cheque_from_request, cheque): index
            for index, cheque in enumerate(cheques)
        }

        for future in as_completed(futures):
            index = futures[future]
            done += 1
            try:
                result = future.result()
            except Exception as e:
                result = failed_ocr_response(cheques[index].pageNumber or 1, str(e))
            results[index] = result
            logger.info(
                "[BATCH] [%d/%d] %s %s | Confidence: %.1f%% | Time: %.1fs",
                done,
                len(cheques),
                "FAILED" if result.error else "OK",
                cheques[index].fileName or "unknown",
                result.accountNumberConfidencePercent or 0,
                time.time() - start_time,
            )

    elapsed = time.time() - start_time
    failed = len([r for r in results if r.error])
    successful = len(results) - failed
    
    logger.info(
        "[BATCH] Batch completed: batch=%s | Successful: %d | Failed: %d | Time: %.1fs",
        batch_id,
        successful,
        failed,
        elapsed,
    )
    
    return OcrBatchResponse(
        success=True,
        batch_id=batch_id,
        processed=successful,
        failed=failed,
        results=results,
        processing_time_seconds=round(elapsed, 1),
    )


def failed_ocr_response(page_number: int, message: str) -> OcrPageResponse:
    return OcrPageResponse(
        pageNumber=page_number,
        accountNumber=None,
        accountNumberConfidencePercent=0.0,
        accountHolderName=None,
        accountHolderConfidencePercent=0.0,
        chequeDate=None,
        chequeDateConfidencePercent=0.0,
        amountInWords=None,
        amountInWordsConfidencePercent=0.0,
        amountInFigures=None,
        amountInFiguresConfidencePercent=0.0,
        needsReview=True,
        reviewReasons=[message],
        rawTextLines=[],
        ocrDurationMs=0,
        error=message,
    )


def process_single_cheque_from_request(req: OcrPageRequest) -> OcrPageResponse:
    """
    Process ONE cheque from batch request (runs in thread pool).
    """
    target_path = None
    temporary_file = False
    start_time = time.time()
    
    try:
        target_path, temporary_file = resolve_request_file(
            req.pdfPath,
            req.fileContentBase64,
            req.fileName,
        )
        
        pool = get_pool(POOL_SIZE, MAX_POOL_SIZE)
        
        fields = pool.run_page(
            target_path,
            req.pageNumber,
        )
        
        result = OcrPageResponse(
            pageNumber=req.pageNumber,
            accountNumber=fields.get("accountNumber"),
            accountNumberConfidencePercent=pct(
                fields.get("accountNumberOcrConf")
            ),
            accountHolderName=fields.get("accountHolderName"),
            accountHolderConfidencePercent=pct(
                fields.get("accountHolderOcrConf")
            ),
            chequeDate=fields.get("chequeDate"),
            chequeDateConfidencePercent=pct(
                fields.get("chequeDateOcrConf")
            ),
            amountInWords=fields.get("amountInWords"),
            amountInWordsConfidencePercent=pct(
                fields.get("amountInWordsOcrConf")
            ),
            amountInFigures=fields.get("amountInFigures"),
            amountInFiguresConfidencePercent=pct(
                fields.get("amountInFiguresOcrConf")
            ),
            needsReview=bool(fields.get("needsReview", False)),
            reviewReasons=list(fields.get("reviewReasons", []) or []),
            rawTextLines=list(fields.get("rawTextLines", []) or []),
            ocrDurationMs=int(fields.get("ocrDurationMs", 0) or 0),
        )
        
        return result
        
    except Exception as exc:
        logger.exception(
            "Batch cheque OCR failed: file=%s page=%d",
            req.fileName or "unknown",
            req.pageNumber,
        )
        
        return failed_ocr_response(req.pageNumber, str(exc))
    
    finally:
        if target_path:
            cleanup_temp_file(target_path, temporary_file)

# ---------------------------------------------------------------------------
# Inbox folder bridge — polled by the ServiceNow scheduled job
# ---------------------------------------------------------------------------
#
# ServiceNow runs in the cloud and cannot open a folder on this machine, so
# these three endpoints are its hands: list the inbox, read one file, copy
# finished files to the processed folder. ServiceNow decides WHICH files are
# new (it keeps the ledger); this side never moves or deletes anything.

from fastapi import Header

INBOX_DIR = (CONFIG.get("ocr.inbox.dir") or os.environ.get("OCR_INBOX_DIR") or "").strip()
INBOX_PROCESSED_DIR = (
    CONFIG.get("ocr.inbox.processed-dir") or os.environ.get("OCR_INBOX_PROCESSED_DIR") or ""
).strip()
# A file modified this recently may still be being copied in — skip it until
# the next poll rather than OCR half a file.
INBOX_SETTLE_SECONDS = CONFIG.get_int("ocr.inbox.settle-seconds", 30)
# Shared secret ServiceNow sends as X-Api-Key. The ngrok URL is public, so
# without it anyone who finds the URL could list and download cheque images.
BRIDGE_API_KEY = (CONFIG.get("ocr.bridge.api-key") or os.environ.get("OCR_BRIDGE_API_KEY") or "").strip()


class InboxFileRequest(BaseModel):
    name: str
    # Batch sub-folder the file is in; "" for a file directly in the inbox.
    folder: str = ""


class InboxCopyRequest(BaseModel):
    batchId: str
    names: list[str]
    folder: str = ""


def _require_key(x_api_key: str | None) -> None:
    if not BRIDGE_API_KEY:
        logger.warning("[inbox] ocr.bridge.api-key is not set — inbox endpoints are unprotected")
        return
    if (x_api_key or "") != BRIDGE_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-Api-Key")


def _require_inbox() -> str:
    if not INBOX_DIR:
        raise HTTPException(status_code=503, detail="ocr.inbox.dir is not configured")
    return INBOX_DIR


def _single_segment(value: str, what: str, allow_empty: bool) -> str:
    """One plain path segment — anything that could climb out of a folder is refused."""
    if value == "" and allow_empty:
        return ""
    base = os.path.basename(value or "")
    if not base or base != value or base in (".", ".."):
        raise HTTPException(status_code=400, detail=f"Invalid {what}")
    return base


def _inbox_path(name: str, folder: str = "") -> str:
    """inbox/<folder>/<name>, both single segments."""
    folder = _single_segment(folder, "folder", allow_empty=True)
    name = _single_segment(name, "file name", allow_empty=False)
    return os.path.join(_require_inbox(), folder, name) if folder else os.path.join(_require_inbox(), name)


def _is_processed_dir(path: str) -> bool:
    return bool(INBOX_PROCESSED_DIR) and os.path.normcase(os.path.abspath(path)) == os.path.normcase(
        os.path.abspath(INBOX_PROCESSED_DIR))


@app.get("/inbox/files")
def inbox_files(x_api_key: str | None = Header(default=None)):
    """
    Every supported file in the inbox: directly inside it (folder "") and one
    level down in batch sub-folders (folder "BATCH_1"). Size and modified time
    let ServiceNow recognise files it has already taken.

    A sub-folder with ANY file modified in the last settle seconds is listed
    in `settlingFolders` and its files are held back, so a batch still being
    copied in is taken whole on a later poll instead of split in two.
    """
    _require_key(x_api_key)
    root = _require_inbox()
    if not os.path.isdir(root):
        logger.warning("[inbox] folder does not exist: %s", root)
        return {"inboxDir": root, "exists": False, "files": [], "settling": 0, "settlingFolders": []}

    now = time.time()
    files, settling_folders, settling = [], [], 0

    def scan(folder_rel: str, folder_abs: str) -> None:
        nonlocal settling
        found, busy = [], False
        for name in sorted(os.listdir(folder_abs)):
            full = os.path.join(folder_abs, name)
            if not os.path.isfile(full) or not _is_supported(name):
                continue
            stat = os.stat(full)
            if now - stat.st_mtime < INBOX_SETTLE_SECONDS:
                busy = True
                settling += 1
                continue
            found.append({"folder": folder_rel, "name": name, "size": stat.st_size,
                          "modifiedMs": int(stat.st_mtime * 1000)})
        if busy and folder_rel:
            settling_folders.append(folder_rel)   # hold the whole batch folder back
        else:
            files.extend(found)

    scan("", root)
    for entry in sorted(os.listdir(root)):
        sub = os.path.join(root, entry)
        if os.path.isdir(sub) and not _is_processed_dir(sub):
            scan(entry, sub)

    logger.info("[inbox] %d ready, %d settling (folders still copying: %s) in %s",
                len(files), settling, settling_folders or "none", root)
    return {"inboxDir": root, "exists": True, "files": files,
            "settling": settling, "settlingFolders": settling_folders}


@app.post("/inbox/file")
def inbox_file(req: InboxFileRequest, x_api_key: str | None = Header(default=None)):
    """One inbox file as Base64. Read-only: the file stays where it is."""
    _require_key(x_api_key)
    path = _inbox_path(req.name, req.folder)
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="File not found")
    with open(path, "rb") as handle:
        raw = handle.read()
    encoded = base64.b64encode(raw).decode("ascii")
    if len(encoded) > MAX_BASE64_CHARS:
        raise HTTPException(status_code=413, detail="File too large")
    return {
        "folder": req.folder,
        "name": req.name,
        "size": len(raw),
        "contentType": _CONTENT_TYPES.get(Path(req.name).suffix.lower(), "application/octet-stream"),
        "fileContentBase64": encoded,
    }


@app.post("/inbox/copy-processed")
def inbox_copy_processed(req: InboxCopyRequest, x_api_key: str | None = Header(default=None)):
    """
    COPIES finished files to <processed-dir>/<batch folder>/ — the same folder
    name they had in the inbox (or <batchId>/ for files that were loose in
    the inbox root). The originals are never moved or deleted.
    """
    _require_key(x_api_key)
    if not INBOX_PROCESSED_DIR:
        raise HTTPException(status_code=503, detail="ocr.inbox.processed-dir is not configured")
    batch = _single_segment(req.batchId, "batchId", allow_empty=False)
    folder = _single_segment(req.folder, "folder", allow_empty=True)

    target_dir = os.path.join(INBOX_PROCESSED_DIR, folder or batch)
    os.makedirs(target_dir, exist_ok=True)

    results = []
    for name in req.names:
        try:
            source = _inbox_path(name, folder)
            target = os.path.join(target_dir, os.path.basename(name))
            if not os.path.isfile(source):
                results.append({"name": name, "copied": False, "error": "Source file not found"})
                continue
            # Same name already there from an earlier pass: refresh it, so the
            # backup always matches the file that was just processed.
            shutil.copy2(source, target)
            results.append({"name": name, "copied": True})
        except HTTPException as exc:
            results.append({"name": name, "copied": False, "error": str(exc.detail)})
        except Exception as exc:
            logger.exception("[inbox] copy failed: %s", name)
            results.append({"name": name, "copied": False, "error": str(exc)})

    copied = sum(1 for r in results if r["copied"])
    logger.info("[inbox] batch=%s copied %d/%d to %s", batch, copied, len(results), target_dir)
    return {"batchId": batch, "processedDir": target_dir, "copied": copied, "results": results}


class InboxJsonRequest(BaseModel):
    batchId: str
    folder: str = ""
    # The exact JSON text ServiceNow attached to its CTS OCR Output row.
    content: str


@app.post("/inbox/save-json")
def inbox_save_json(req: InboxJsonRequest, x_api_key: str | None = Header(default=None)):
    """
    Backup of the batch's OCR JSON, saved beside its processed cheques:
    <processed-dir>/<batch folder>/<batchId>.json. The ServiceNow copy is
    the primary; this one survives if the instance is unreachable.
    """
    _require_key(x_api_key)
    if not INBOX_PROCESSED_DIR:
        raise HTTPException(status_code=503, detail="ocr.inbox.processed-dir is not configured")
    batch = _single_segment(req.batchId, "batchId", allow_empty=False)
    folder = _single_segment(req.folder, "folder", allow_empty=True)

    target_dir = os.path.join(INBOX_PROCESSED_DIR, folder or batch)
    os.makedirs(target_dir, exist_ok=True)
    target = os.path.join(target_dir, batch + ".json")
    with open(target, "w", encoding="utf-8") as handle:
        handle.write(req.content)

    logger.info("[inbox] batch=%s JSON saved to %s", batch, target)
    return {"batchId": batch, "path": target, "bytes": len(req.content.encode("utf-8"))}


# ---------------------------------------------------------------------------
# Direct execution
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app,
        host="0.0.0.0",
        port=8000,
    )