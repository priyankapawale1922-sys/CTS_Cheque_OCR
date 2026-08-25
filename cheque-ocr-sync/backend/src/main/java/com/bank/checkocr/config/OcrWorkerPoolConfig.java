package com.bank.checkocr.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Builds the FIXED-size thread pool a batch is OCR'd on — exactly N threads,
 * always, no matter how many cheques are queued behind them.
 *
 * N IS CHOSEN PER BATCH, BY THE USER, IN THE UI ("parallel files"). That is
 * why the pool is created per batch here rather than once at startup: the
 * size isn't known until the request carrying it arrives.
 *
 * config/ocr-config.properties (outside the source tree) supplies only the
 * two numbers the UI itself is built from:
 *
 *   ocr.worker.pool-size       the value the control is pre-filled with
 *   ocr.worker.max-pool-size   the ceiling a request can never exceed
 *
 * The ceiling is enforced server-side, not just in the browser — the slider
 * is a convenience, {@link OcrPoolLimits#clamp(Integer)} is the rule. It
 * exists because each unit of concurrency costs another full copy of the OCR
 * model weights on the Python side; an unbounded number from a form field
 * would be an out-of-memory waiting to happen.
 *
 * Deliberately still NOT one thread per cheque and NOT dynamically scaled
 * with load or CPU count — within a batch, Executors.newFixedThreadPool(N)
 * never grows past N.
 */
@Slf4j
@Configuration
public class OcrWorkerPoolConfig {

    /** Fallbacks only — used if the external properties file is missing entirely. */
    private static final int DEFAULT_POOL_SIZE = 4;
    private static final int DEFAULT_MAX_POOL_SIZE = 8;

    @Value("${ocr.worker.pool-size:" + DEFAULT_POOL_SIZE + "}")
    private int poolSize;

    @Value("${ocr.worker.max-pool-size:" + DEFAULT_MAX_POOL_SIZE + "}")
    private int maxPoolSize;

    /**
     * Resolved once at startup and shared: the default the UI opens on, and
     * the ceiling every incoming request is clamped to.
     */
    @Bean
    public OcrPoolLimits ocrPoolLimits() {
        if (poolSize < 1) {
            log.warn("ocr.worker.pool-size={} is invalid (must be >= 1) — falling back to {}",
                    poolSize, DEFAULT_POOL_SIZE);
            poolSize = DEFAULT_POOL_SIZE;
        }
        if (maxPoolSize < 1) {
            log.warn("ocr.worker.max-pool-size={} is invalid (must be >= 1) — falling back to {}",
                    maxPoolSize, DEFAULT_MAX_POOL_SIZE);
            maxPoolSize = DEFAULT_MAX_POOL_SIZE;
        }
        if (maxPoolSize < poolSize) {
            // Otherwise the configured default would be unreachable from the UI.
            log.warn("ocr.worker.max-pool-size={} is below ocr.worker.pool-size={} — raising the ceiling to {}",
                    maxPoolSize, poolSize, poolSize);
            maxPoolSize = poolSize;
        }
        log.info("=======================================================");
        log.info(" OCR worker threads: {} by default, {} maximum", poolSize, maxPoolSize);
        log.info(" The user picks the number per batch in the UI; this is");
        log.info(" only what that control starts on and what it is capped to.");
        log.info(" Exactly that many cheque(s) are OCR'd at a time.");
        log.info(" The Python service reads the same file and grows its");
        log.info(" engine pool to match — no restart needed.");
        log.info("=======================================================");
        return new OcrPoolLimits(poolSize, maxPoolSize);
    }

    /**
     * Creates the pool a single batch runs on. Caller owns it and MUST shut it
     * down when the batch ends — see ChequeProcessingService, which does that
     * in a finally block for both the blocking and streaming paths.
     */
    @Bean
    public OcrWorkerPoolFactory ocrWorkerPoolFactory() {
        return size -> {
            AtomicInteger seq = new AtomicInteger();
            return Executors.newFixedThreadPool(size, r -> {
                // Numbering restarts at 1 for each batch, so "ocr-worker-1..N"
                // in the logs and the results table shows at a glance how many
                // workers that batch actually ran with — i.e. what the user asked for.
                Thread t = new Thread(r, "ocr-worker-" + seq.incrementAndGet());
                t.setDaemon(false);
                return t;
            });
        };
    }

    @FunctionalInterface
    public interface OcrWorkerPoolFactory {
        ExecutorService create(int size);
    }

    /**
     * The configured default and ceiling, injectable anywhere. clamp() is the
     * single place an incoming request's thread count is made safe.
     */
    public record OcrPoolLimits(int defaultSize, int maxSize) {

        /**
         * Turns whatever the client sent into a number we are willing to run.
         * null/absent -> the configured default (so old clients that never
         * send the field keep working exactly as before). Out of range values
         * are clamped rather than rejected: a batch that runs slightly slower
         * or faster than asked is a far better outcome than a failed upload.
         */
        public int clamp(Integer requested) {
            if (requested == null) {
                return defaultSize;
            }
            return Math.max(1, Math.min(requested, maxSize));
        }
    }
}
