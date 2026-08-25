"""
app/process_pool.py
--------------------
The replacement for app/engine_pool.py. Same contract from the outside —
ensure(n), pool_size, one call per page — but the N concurrent units are
now PROCESSES, each owning a single PaddleOCR engine, instead of N engines
sharing one process.

The reason is in app/ocr_worker.py: PaddleOCR does not release the GIL, so
N threads in one process ran strictly one-at-a-time no matter how many
engines they had to choose from. 20 cheques on this 8-core box went 67.0s
(threads, any setting) -> 25.6s (4 processes x 2 native threads), with CPU
going from 0.79 of 8 cores busy to 4.97.

N IS STILL CHOSEN PER BATCH, FROM THE UI, with no restart — that is why
the executor is built once at MAX_POOL_SIZE and workers are started on
demand underneath it, rather than sized to whatever the first batch asked
for. ensure(n) starts any workers still missing and widens the gate; a
later, smaller batch does not tear them down.

WHAT GROWS AND WHAT DOESN'T
---------------------------
Workers are started on demand and then kept — exactly as engines were.
They are never stopped between batches, because stopping one means paying
the model load again the next time the number goes back up, and the memory
is already committed.

The concurrency gate only ever WIDENS, for the same reason the old engine
count only ever grew: two batches can overlap, and narrowing the gate under
a batch that is already running would stall it. The per-batch number the
user picked is enforced by the Java worker pool, which is bounded to
exactly that; this gate is the backstop for anything calling the HTTP API
directly.

MEMORY
------
Each worker is a whole Python process with its own copy of Paddle and its
own model weights. Measured on this machine: 0.61 GB per worker, so four
of them is ~2.7 GB. ocr.worker.max-pool-size is the guard, and it should be
set from free RAM before CPU cores.
"""

import logging
import multiprocessing
import threading
from concurrent.futures import BrokenExecutor, ProcessPoolExecutor
from contextlib import contextmanager

from app import ocr_worker

logger = logging.getLogger("ocr-process-pool")

# How long a page may wait for a free worker, and then for the OCR itself.
# The Java client gives up at 2 minutes, so these only ever fire when
# something is genuinely wedged.
SLOT_TIMEOUT_SECONDS = 120.0
TASK_TIMEOUT_SECONDS = 300.0


class _ConcurrencyGate:
    """
    A semaphore whose limit can be raised while it is in use — which a
    threading.Semaphore cannot do, and which /pool/ensure needs because the
    user can pick a bigger number for the very next batch.

    Only ever raised, never lowered; see the module docstring.
    """

    def __init__(self) -> None:
        self._cv = threading.Condition()
        self._limit = 0
        self._in_use = 0

    def raise_limit_to(self, limit: int) -> None:
        with self._cv:
            if limit > self._limit:
                self._limit = limit
                self._cv.notify_all()

    @property
    def limit(self) -> int:
        with self._cv:
            return self._limit

    @contextmanager
    def slot(self, timeout: float):
        with self._cv:
            if not self._cv.wait_for(lambda: self._in_use < self._limit, timeout=timeout):
                raise TimeoutError(
                    f"No OCR worker became free within {timeout:.0f}s "
                    f"({self._in_use} of {self._limit} busy)"
                )
            self._in_use += 1
        try:
            yield
        finally:
            with self._cv:
                self._in_use -= 1
                self._cv.notify()


class OcrProcessPool:
    def __init__(self, pool_size: int, max_pool_size: int):
        self.max_pool_size = max(1, max_pool_size)
        # Windows has spawn only, and spawn is what we want anyway: a fresh
        # interpreter per worker, no inherited state from the web process.
        self._ctx = multiprocessing.get_context("spawn")
        # Incremented by each worker's initializer once its engine is built,
        # so pool_size reports workers that are actually READY, not merely
        # requested.
        self._live_workers = self._ctx.Value("i", 0)
        self._executor = None
        self._gate = _ConcurrencyGate()
        # Held only while STARTING workers, never while OCR runs — otherwise
        # growing the pool would serialize the concurrency it provides.
        self._grow_lock = threading.Lock()
        self.ensure(pool_size)

    # ------------------------------------------------------------------
    # Growing
    # ------------------------------------------------------------------

    def _new_executor(self) -> ProcessPoolExecutor:
        return ProcessPoolExecutor(
            max_workers=self.max_pool_size,
            mp_context=self._ctx,
            initializer=ocr_worker.init_worker,
            initargs=(self._live_workers,),
        )

    def ensure(self, size: int) -> int:
        """
        Guarantee at least `size` worker processes exist, each with its model
        already loaded (capped at max_pool_size). Returns how many are ready
        afterwards.

        Called before a batch starts, so the model-loading cost is paid up
        front rather than by the first cheques of the batch.
        """
        target = max(1, min(int(size), self.max_pool_size))
        with self._grow_lock:
            if self._executor is None:
                self._executor = self._new_executor()

            ready = self._ready_count()
            if target > ready:
                logger.info(f"Growing worker pool {ready} -> {target} "
                            f"(ceiling {self.max_pool_size}) — this can take a while...")
                self._start_workers(target)
                ready = self._ready_count()
                logger.info(f"Worker pool ready — {ready} process(es) available")

            self._gate.raise_limit_to(ready)
            return ready

    def _start_workers(self, target: int) -> None:
        """
        ProcessPoolExecutor starts a worker only when a task arrives and no
        worker is idle, so growing the pool means keeping every existing
        worker BUSY until the new ones have been created.

        That is what ocr_worker.hold_for_warmup does: each task parks in its
        worker until `target` workers report ready. Note we submit `target`
        tasks, not just the missing ones — the workers that already exist
        have to be occupied too, or the executor hands every task to them and
        never spawns anything new.

        Waiting for all of them is the point — it is what makes the model
        load happen here instead of inside the first few cheques, and what
        lets ensure() return a number that is actually true.
        """
        if target <= self._ready_count():
            return
        futures = [self._executor.submit(ocr_worker.hold_for_warmup, target)
                   for _ in range(target)]
        pids = set()
        for future in futures:
            try:
                pids.add(future.result(timeout=TASK_TIMEOUT_SECONDS))
            except Exception as e:
                logger.warning(f"A worker process failed to start: {e}")
        logger.info(f"Warm-up ran across {len(pids)} distinct worker process(es)")

    def _ready_count(self) -> int:
        with self._live_workers.get_lock():
            return self._live_workers.value

    @property
    def pool_size(self) -> int:
        """Worker processes with a loaded model — i.e. the real concurrency bound."""
        return max(self._ready_count(), self._gate.limit)

    # ------------------------------------------------------------------
    # Using
    # ------------------------------------------------------------------

    def run_page(self, pdf_path: str, page_number: int) -> dict:
        """
        Hands one page to one worker process and waits for its fields.

        The gate is what bounds concurrency; the executor would otherwise
        happily start a worker for every request that arrives.
        """
        with self._gate.slot(SLOT_TIMEOUT_SECONDS):
            try:
                future = self._executor.submit(ocr_worker.run_page, pdf_path, page_number)
                return future.result(timeout=TASK_TIMEOUT_SECONDS)
            except BrokenExecutor:
                # One worker dying poisons the whole executor permanently, so
                # a single bad page would take the service down until restart.
                # Rebuild instead, and let this request fail with a clear
                # message — the next one gets a healthy pool.
                self._rebuild_after_break()
                raise

    def _rebuild_after_break(self) -> None:
        with self._grow_lock:
            wanted = max(self._gate.limit, 1)
            logger.error(f"Worker pool broke — rebuilding {wanted} process(es)")
            old, self._executor = self._executor, None
            if old is not None:
                old.shutdown(wait=False, cancel_futures=True)
            with self._live_workers.get_lock():
                self._live_workers.value = 0
            self._executor = self._new_executor()
            self._start_workers(wanted)

    def shutdown(self) -> None:
        with self._grow_lock:
            if self._executor is not None:
                self._executor.shutdown(wait=False, cancel_futures=True)
                self._executor = None


_pool_instance = None
_instance_lock = threading.Lock()


def get_pool(pool_size: int, max_pool_size=None) -> OcrProcessPool:
    """
    The one shared pool. First call builds it; later calls just return it —
    use pool.ensure(n) to raise the worker count for a batch that asked for
    more parallelism.
    """
    global _pool_instance
    if _pool_instance is None:
        with _instance_lock:
            if _pool_instance is None:
                ceiling = max_pool_size if max_pool_size is not None else pool_size
                _pool_instance = OcrProcessPool(pool_size, ceiling)
    return _pool_instance
