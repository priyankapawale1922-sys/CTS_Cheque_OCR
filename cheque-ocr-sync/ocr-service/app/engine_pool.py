"""
app/engine_pool.py
-------------------
A single PaddleOCR engine instance is NOT safe to call concurrently from
multiple threads — internal buffers/state aren't designed for that. So
instead of one global engine, this holds a pool of N independent engine
instances. Each concurrent request checks one out, uses it, returns it.
This is what makes "bounded parallel OCR" both correct and actually
bounded: at most N cheques are ever in an engine at once.

N IS CHOSEN PER BATCH, FROM THE UI. The properties file supplies only the
starting value and the hard ceiling:

    ocr.worker.pool-size       -> what the UI's control is pre-filled with
    ocr.worker.max-pool-size   -> the most the UI is ever allowed to ask for

So the pool GROWS on demand: ask for 8 when 4 engines exist and four more
are built, once, and then reused by every later batch. It never shrinks —
tearing engines down would mean paying the model-load cost again the next
time the number goes back up, and the memory is already committed.

Trade-off worth knowing: each engine holds its own copy of the model
weights, so 8 engines is ~8x the memory of one. That is exactly why
max-pool-size exists — it is the guard between a UI slider and the box's
RAM. Pick the ceiling from free RAM, not CPU cores; see README.
"""

import logging
import os
import queue
import threading
import time

from app.config import apply_native_thread_limits, load_config

# Everything in this block must happen BEFORE `from paddleocr import PaddleOCR`
# — Paddle reads these when its core is first initialized, so setting them
# afterwards has no effect.
os.environ["FLAGS_use_mkldnn"] = "0"
_NATIVE_THREADS = apply_native_thread_limits(load_config())

from paddleocr import PaddleOCR

logger = logging.getLogger("ocr-engine-pool")


class EnginePool:
    def __init__(self, pool_size: int, max_pool_size: int):
        self.max_pool_size = max(1, max_pool_size)
        self.native_threads = _NATIVE_THREADS
        # Unbounded queue: it only ever holds engines this pool built, and
        # `_created` (not the queue) is what caps that number.
        self._pool: "queue.Queue[PaddleOCR]" = queue.Queue()
        self._created = 0
        # Held only while BUILDING engines, never while OCR runs — otherwise
        # growing the pool would serialize the very concurrency it provides.
        self._grow_lock = threading.Lock()
        self.ensure(pool_size)

    # ------------------------------------------------------------------
    # Growing
    # ------------------------------------------------------------------

    def ensure(self, size: int) -> int:
        """
        Guarantee at least `size` engines exist (capped at max_pool_size).
        Returns how many exist afterwards. Called before a batch starts, so
        the model-loading cost is paid up front rather than by the first
        cheque unlucky enough to find the pool empty.
        """
        target = max(1, min(int(size), self.max_pool_size))
        with self._grow_lock:
            if target <= self._created:
                return self._created
            logger.info(f"Growing engine pool {self._created} -> {target} "
                        f"(ceiling {self.max_pool_size}) — this can take a while...")
            while self._created < target:
                start = time.time()
                engine = PaddleOCR(use_angle_cls=True, lang="en", show_log=False,
                                   enable_mkldnn=False, use_gpu=False, ir_optim=False)
                self._pool.put(engine)
                self._created += 1
                logger.info(f"Engine {self._created}/{target} ready in {time.time() - start:.1f}s")
            logger.info(f"Engine pool ready — {self._created} instance(s) available")
            return self._created

    @property
    def pool_size(self) -> int:
        """How many engines currently exist — i.e. the real concurrency bound."""
        return self._created

    # ------------------------------------------------------------------
    # Using
    # ------------------------------------------------------------------

    def acquire(self, timeout: float = 120.0) -> PaddleOCR:
        return self._pool.get(timeout=timeout)

    def release(self, engine: PaddleOCR) -> None:
        self._pool.put(engine)

    def image_to_lines(self, image, timeout: float = 120.0) -> list[tuple[str, float]]:
        """
        Checks out an engine, runs OCR, always returns the engine to the pool.

        Returns (text, confidence) per recognised line. That confidence is
        PaddleOCR's own certainty about the CHARACTERS it read — 0.0-1.0, and
        it genuinely varies with image quality.
        """
        engine = self.acquire(timeout=timeout)
        try:
            result = engine.ocr(image, cls=True)
            lines: list[tuple[str, float]] = []
            for page in result:
                if not page:
                    continue
                for _box, (text, confidence) in page:
                    lines.append((text, float(confidence)))
            return lines
        finally:
            self.release(engine)

    def image_to_text(self, image, timeout: float = 120.0) -> str:
        """Text only, confidences dropped — kept for callers that don't need them."""
        return "\n".join(text for text, _ in self.image_to_lines(image, timeout=timeout))


_pool_instance: EnginePool | None = None
_instance_lock = threading.Lock()


def get_pool(pool_size: int, max_pool_size: int | None = None) -> EnginePool:
    """
    The one shared pool. First call builds it; later calls just return it —
    use pool.ensure(n) to raise the engine count for a batch that asked for
    more parallelism.
    """
    global _pool_instance
    if _pool_instance is None:
        with _instance_lock:
            if _pool_instance is None:
                ceiling = max_pool_size if max_pool_size is not None else pool_size
                _pool_instance = EnginePool(pool_size, ceiling)
    return _pool_instance
