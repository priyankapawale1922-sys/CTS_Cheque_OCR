"""
app/config.py
--------------
Reads the SAME hand-edited properties file as the Java backend:

    <repo>/config/ocr-config.properties

That file lives outside both services' source trees so an operator can
retune concurrency and restart, with nothing recompiled and no code
touched. Reading one shared file is what stops the Java pool size and the
Python engine count from silently drifting apart.

Nothing here imports paddle — this module must stay importable BEFORE
paddle is loaded, because the native-thread settings it resolves have to be
in os.environ by the time paddle's core initializes.
"""

import logging
import os
from pathlib import Path
from typing import Dict, Optional

logger = logging.getLogger("ocr-config")

CONFIG_FILE_NAME = "ocr-config.properties"

DEFAULT_POOL_SIZE = 4
DEFAULT_MAX_CHEQUES = 250

# Ceiling on what the UI may ask for when the properties file does not say.
# Deliberately modest: each extra engine is another full copy of the model
# weights in RAM.
DEFAULT_MAX_POOL_SIZE = 8


def _candidate_paths() -> list[Path]:
    """Explicit env path first, then <repo>/config/ walking up from this file, then cwd."""
    candidates: list[Path] = []

    explicit = os.environ.get("OCR_CONFIG_FILE")
    if explicit:
        candidates.append(Path(explicit))

    here = Path(__file__).resolve()
    for parent in list(here.parents)[:5]:
        candidates.append(parent / "config" / CONFIG_FILE_NAME)

    candidates.append(Path.cwd() / "config" / CONFIG_FILE_NAME)
    return candidates


def _parse(path: Path) -> Dict[str, str]:
    values: Dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or line.startswith("!"):
            continue
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


class OcrConfig:
    """Resolved configuration. `source` is the file it came from, or None if defaults."""

    def __init__(self, values: Dict[str, str], source: Optional[Path]):
        self._values = values
        self.source = source

    # -- raw access ----------------------------------------------------
    def get(self, key: str) -> Optional[str]:
        value = self._values.get(key)
        return value if value not in (None, "") else None

    def get_int(self, key: str, default: Optional[int]) -> Optional[int]:
        raw = self.get(key)
        if raw is None:
            return default
        try:
            return int(raw)
        except ValueError:
            logger.warning(f"{key}='{raw}' in {self.source} is not a whole number — using {default}")
            return default

    # -- the settings that matter --------------------------------------
    def resolve_pool_size(self) -> tuple[int, str]:
        """
        How many cheques are OCR'd at once == how many PaddleOCR engines exist.
        The properties file is authoritative; OCR_WORKER_POOL_SIZE is only a
        fallback for when the file has no entry (so the two can't disagree).

        Returns (size, where_it_came_from) so startup can log it plainly.
        """
        size = self.get_int("ocr.worker.pool-size", None)
        origin = str(self.source) if self.source else CONFIG_FILE_NAME

        if size is None:
            env = os.environ.get("OCR_WORKER_POOL_SIZE", "").strip()
            if env:
                try:
                    size, origin = int(env), "OCR_WORKER_POOL_SIZE env var"
                except ValueError:
                    logger.warning(f"OCR_WORKER_POOL_SIZE='{env}' is not a whole number — ignoring")

        if size is None:
            size, origin = DEFAULT_POOL_SIZE, "built-in default"
        elif size < 1:
            logger.warning(f"pool size {size} is invalid (must be >= 1) — using {DEFAULT_POOL_SIZE}")
            size, origin = DEFAULT_POOL_SIZE, "built-in default"

        return size, origin

    @property
    def pool_size(self) -> int:
        return self.resolve_pool_size()[0]

    @property
    def native_threads(self) -> Optional[int]:
        """Native (OpenMP) threads per engine. None = let PaddleOCR decide."""
        value = self.get_int("ocr.native.threads", None)
        if value is not None and value < 1:
            logger.warning(f"ocr.native.threads={value} is invalid — ignoring")
            return None
        return value

    @property
    def max_pool_size(self) -> int:
        """
        The most engines that may ever exist — the hard stop on what the UI's
        "parallel files" control is allowed to request. Never below the
        starting pool size, or the configured default would be unreachable.
        """
        value = self.get_int("ocr.worker.max-pool-size", None)
        if value is None:
            value = max(DEFAULT_MAX_POOL_SIZE, self.pool_size)
        elif value < 1:
            logger.warning(f"ocr.worker.max-pool-size={value} is invalid — using {DEFAULT_MAX_POOL_SIZE}")
            value = DEFAULT_MAX_POOL_SIZE
        return max(value, self.pool_size)

    @property
    def max_cheques(self) -> int:
        return self.get_int("ocr.batch.max-cheques", DEFAULT_MAX_CHEQUES)


_config: Optional[OcrConfig] = None


def load_config() -> OcrConfig:
    """Loads (once) and returns the shared configuration."""
    global _config
    if _config is not None:
        return _config

    for path in _candidate_paths():
        try:
            if path.is_file():
                _config = OcrConfig(_parse(path), path)
                logger.info(f"Loaded configuration from {path}")
                return _config
        except OSError as e:
            logger.warning(f"Could not read {path}: {e}")

    logger.warning(
        f"No {CONFIG_FILE_NAME} found (looked in <repo>/config/) — using built-in defaults. "
        f"Create it to control the worker thread count."
    )
    _config = OcrConfig({}, None)
    return _config


def apply_native_thread_limits(config: OcrConfig) -> Optional[int]:
    """
    MUST be called before paddle is imported.

    Without this, EVERY engine grabs as many native maths threads as there
    are CPU cores, so pool-size=4 on a 4-core box means ~16 threads fighting
    over 4 cores and the whole thing gets slower as you add workers. Setting
    these caps the native side so the pool size above is the real bound.
    """
    threads = config.native_threads
    if threads is None:
        return None
    for var in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS",
                "NUMEXPR_NUM_THREADS", "CPU_NUM"):
        os.environ[var] = str(threads)
    return threads
