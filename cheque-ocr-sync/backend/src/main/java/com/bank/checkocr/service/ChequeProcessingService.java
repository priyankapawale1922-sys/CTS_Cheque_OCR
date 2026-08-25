package com.bank.checkocr.service;

import com.bank.checkocr.config.OcrWorkerPoolConfig.OcrPoolLimits;
import com.bank.checkocr.config.OcrWorkerPoolConfig.OcrWorkerPoolFactory;
import com.bank.checkocr.dto.Dtos;
import com.bank.checkocr.entity.Batch;
import com.bank.checkocr.entity.ChequeRecord;
import com.bank.checkocr.repository.BatchRepository;
import com.bank.checkocr.repository.ChequeRecordRepository;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The whole flow lives here: receive MANY cheque files (one cheque per file,
 * PDF or image) -> save them -> parallelize OCR across the bounded pool ->
 * collect results.
 *
 * Two ways to consume it, sharing ALL of the same setup and worker code:
 *
 *   processBatch(...)          blocks until every cheque is done, returns one
 *                              combined response. The original contract.
 *   runStreaming(...)          emits each cheque the moment its worker finishes,
 *                              so a UI can fill in live instead of staring at a
 *                              spinner for the whole batch.
 *
 * Both start from prepare(), which must run on the request thread — it consumes
 * the uploaded multipart data, and that data is gone once the request returns.
 *
 * Concurrency comes entirely from a fixed pool sized PER BATCH, from the
 * number the user picked in the UI (clamped to the configured ceiling, then
 * to whatever the Python service could grant). Upload 250 cheques with 4
 * parallel files and exactly 4 are OCR'd at any instant; the other 246 wait
 * in the queue. The pool is created in prepare() and shut down when the batch
 * ends, so no batch's threads outlive it.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ChequeProcessingService {

    private final BatchRepository batchRepository;
    private final ChequeRecordRepository chequeRecordRepository;
    private final OcrServiceClient ocrServiceClient;
    private final OcrWorkerPoolFactory ocrWorkerPoolFactory;
    private final OcrPoolLimits ocrPoolLimits;

    /**
     * What a cheque may arrive as. Anything else is rejected per-file, so one
     * stray .docx in a 250-file drop doesn't sink the other 249.
     * Keep in step with IMAGE_EXTENSIONS in ocr-service/app/pdf_utils.py and
     * the accept= list in static/index.html — same contract, three places.
     */
    private static final Set<String> ACCEPTED_EXTENSIONS = Set.of(
            ".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp");

    /** From config/ocr-config.properties — how many cheques one request may carry. */
    @Value("${ocr.batch.max-cheques:250}")
    private int maxCheques;

    /**
     * Optional: confines the "folder on this machine" input to one root.
     * Empty (the default) means any folder the server can read — see
     * assertFolderAllowed().
     */
    @Value("${ocr.input.allowed-root:}")
    private String allowedInputRoot;

    // Seeded from existing batch count at startup so restarts don't reissue
    // the same "BATCH-001" id — a POC-level simplification, not a DB sequence.
    private final AtomicLong batchCounter = new AtomicLong();

    @PostConstruct
    void initCounter() {
        batchCounter.set(batchRepository.count());
    }

    /** The batch-size limit, so the UI can show it before a rejection happens. */
    public int maxCheques() {
        return maxCheques;
    }

    /**
     * True when no per-request cap applies, i.e. ocr.batch.max-cheques is 0 or
     * negative. Kept as one method so both guards above, and anything added
     * later, agree on what "no limit" means.
     *
     * Note this removes only the COUNT check. A batch still has to fit in
     * memory and finish in one request, so a very large folder is bounded by
     * the machine, not by a number in a properties file.
     */
    private boolean unlimited() {
        return maxCheques <= 0;
    }

    /** The file types a cheque may be uploaded as, sorted, for the UI's accept list. */
    public static java.util.List<String> acceptedExtensions() {
        return ACCEPTED_EXTENSIONS.stream().sorted().toList();
    }

    /** Receives one event at a time; whatever is on the other end decides what to do with it. */
    @FunctionalInterface
    public interface EventSink {
        void send(Object event) throws IOException;
    }

    /**
     * One incoming cheque, whichever way the user supplied it. Everything after
     * this point is identical for both, which is the whole point: uploads and
     * folder files differ only in how they reach the disk.
     */
    private interface IncomingFile {
        /** The name shown to the user and used to derive the chequeId. */
        String name();

        /**
         * Put the file where OCR can read it, and return that path.
         * An upload is written into the batch folder. A file the user pointed
         * at is ALREADY on disk, so it is read where it lies rather than
         * copied — a 250-cheque folder would otherwise be duplicated on every
         * run, and it is the user's own folder either way. Nothing writes to
         * it; the batch only ever reads.
         */
        Path materialize(Path batchDir, String targetFileName) throws IOException;
    }

    private record UploadedFile(MultipartFile file) implements IncomingFile {
        @Override
        public String name() {
            return file.getOriginalFilename() == null ? "unnamed.pdf" : file.getOriginalFilename();
        }

        @Override
        public Path materialize(Path batchDir, String targetFileName) throws IOException {
            Path target = batchDir.resolve(targetFileName);
            file.transferTo(target);
            return target;
        }
    }

    private record FolderFile(Path path) implements IncomingFile {
        @Override
        public String name() {
            return path.getFileName().toString();
        }

        @Override
        public Path materialize(Path batchDir, String targetFileName) {
            return path;   // already on disk, at a path the OCR service can read
        }
    }

    /** One saved upload, its identifier fixed before any OCR runs. */
    private record SavedUpload(String originalFileName, String chequeIdBase, Path pdfPath, String saveError) {
        boolean failed() {
            return saveError != null;
        }
    }

    /**
     * Everything settled before OCR begins: files on disk, rows in the DB, ids
     * assigned. Handed from the request thread to whichever consumer runs the
     * OCR, so the uploads are safely on disk before the request can end.
     */
    public record Prepared(String batchId,
                           Batch batch,
                           List<ChequeRecord> allRecords,
                           List<ChequeRecord> toOcr,
                           int fileCount,
                           int poolSize,
                           ExecutorService executor,
                           Instant batchStart) {
    }

    // ------------------------------------------------------------------
    // 1. Setup — runs on the request thread, consumes the multipart upload
    // ------------------------------------------------------------------

    /**
     * Two ways in, and a caller may use either (or both, which simply adds up):
     * upload the files, or name a folder on this machine and let the server
     * pick up every cheque in it.
     *
     * @param folderPath       a folder on the SERVER to read cheques from, or
     *                         null/blank for upload-only.
     * @param requestedThreads how many cheques to OCR at once, straight from the
     *                         UI's "parallel files" control. null when the caller
     *                         doesn't care, which falls back to the configured
     *                         default. Always clamped to the configured ceiling.
     */
    public Prepared prepare(List<MultipartFile> uploads, String folderPath, Integer requestedThreads)
            throws IOException {
        Instant batchStart = Instant.now();

        List<IncomingFile> files = new ArrayList<>();
        if (uploads != null) {
            uploads.stream().filter(f -> f != null && !f.isEmpty()).map(UploadedFile::new).forEach(files::add);
        }
        if (folderPath != null && !folderPath.isBlank()) {
            scanFolder(folderPath).stream().map(FolderFile::new).forEach(files::add);
        }

        if (files.isEmpty()) {
            throw new IllegalArgumentException(
                    "No cheques given — attach files as the 'files' form field, "
                            + "or send 'folderPath' naming a folder on this machine");
        }
        // maxCheques <= 0 means NO LIMIT — see unlimited() and the note on
        // ocr.batch.max-cheques in config/ocr-config.properties.
        if (!unlimited() && files.size() > maxCheques) {
            throw new IllegalArgumentException(
                    files.size() + " files given — max " + maxCheques
                            + " per request (raise ocr.batch.max-cheques in config/ocr-config.properties,"
                            + " or set it to 0 for no limit)");
        }

        // ---- Settle this batch's concurrency BEFORE anything runs ----
        // Clamped here, server-side: the browser's slider is a convenience, not
        // the rule. Then the Python service is grown to match and gets the last
        // word, because its engine count is the real bound — a Java pool of 8
        // against 4 engines would just queue on engine checkout and mislead
        // everyone about what actually ran.
        int poolSize = ocrPoolLimits.clamp(requestedThreads);
        int granted = ocrServiceClient.ensureEnginePool(poolSize);
        if (granted > 0 && granted < poolSize) {
            log.info("Requested {} worker(s); the OCR service granted {} engine(s) — running with {}",
                    poolSize, granted, granted);
            poolSize = granted;
        }
        ExecutorService executor = ocrWorkerPoolFactory.create(poolSize);

        try {
            return prepareWithPool(files, poolSize, executor, batchStart);
        } catch (RuntimeException | IOException ex) {
            // Nothing was submitted yet, so nothing is lost by dropping the pool.
            executor.shutdownNow();
            throw ex;
        }
    }

    /**
     * Every acceptable cheque sitting directly in {@code folderPath}.
     *
     * Top level only, deliberately — not recursive. Pointing at a folder that
     * happens to contain a deep tree should process what you can see in it, not
     * quietly walk thousands of files out of sight. Names are sorted so a rerun
     * of the same folder produces the same order, and anything that isn't a
     * cheque type is simply not picked up (no per-file error for the user's
     * unrelated notes.txt sitting alongside).
     */
    private List<Path> scanFolder(String folderPath) throws IOException {
        Path folder;
        try {
            folder = Paths.get(folderPath.trim()).toAbsolutePath().normalize();
        } catch (Exception ex) {
            throw new IllegalArgumentException("Not a usable folder path: " + folderPath);
        }
        if (!Files.exists(folder)) {
            throw new IllegalArgumentException("Folder not found on this machine: " + folder);
        }
        if (!Files.isDirectory(folder)) {
            throw new IllegalArgumentException("Not a folder (point at the folder, not a file): " + folder);
        }
        assertFolderAllowed(folder);

        List<Path> found = new ArrayList<>();
        try (java.util.stream.Stream<Path> entries = Files.list(folder)) {
            entries.filter(Files::isRegularFile)
                    .filter(f -> ACCEPTED_EXTENSIONS.contains(extensionOf(f.getFileName().toString())))
                    .sorted()
                    .forEach(found::add);
        } catch (java.nio.file.AccessDeniedException ex) {
            throw new IllegalArgumentException("No permission to read that folder: " + folder);
        }

        if (found.isEmpty()) {
            throw new IllegalArgumentException(
                    "No cheque files in " + folder + " — looked for " + acceptedList()
                            + " directly inside it (subfolders are not searched)");
        }
        log.info("FOLDER INPUT path={} matched={} file(s)", folder, found.size());
        return found;
    }

    /**
     * Optional guard: with ocr.input.allowed-root set, only folders inside it
     * may be read. Left empty (the default) any readable folder is allowed,
     * which is fine for a single-user machine but means anyone who can reach
     * the page can read any folder the server process can — set the root
     * before putting this anywhere shared.
     */
    private void assertFolderAllowed(Path folder) {
        if (allowedInputRoot == null || allowedInputRoot.isBlank()) {
            return;
        }
        Path root = Paths.get(allowedInputRoot.trim()).toAbsolutePath().normalize();
        if (!folder.startsWith(root)) {
            throw new IllegalArgumentException(
                    "Folder is outside the allowed input root (" + root + "): " + folder);
        }
    }

    private Prepared prepareWithPool(List<IncomingFile> files, int poolSize,
                                     ExecutorService executor, Instant batchStart) throws IOException {
        // ---- Save every upload; identifier = its file name ----
        String batchId = "BATCH-" + String.format("%03d", batchCounter.incrementAndGet());
        String storageRoot = System.getProperty("cheque.storage.dir", "./storage");
        Path batchDir = Paths.get(storageRoot, batchId).toAbsolutePath().normalize();
        Files.createDirectories(batchDir);

        Set<String> usedIds = new HashSet<>();
        List<SavedUpload> saved = new ArrayList<>();
        for (IncomingFile file : files) {
            String originalName = file.name();
            String chequeIdBase = uniqueId(baseName(originalName), usedIds);
            String extension = extensionOf(originalName);
            // Kept under its OWN extension, not forced to .pdf — the Python
            // side decides how to open it from exactly this suffix.
            String targetName = chequeIdBase + (extension.isEmpty() ? ".pdf" : extension);
            Path pdfPath = batchDir.resolve(targetName);
            try {
                if (!ACCEPTED_EXTENSIONS.contains(extension)) {
                    throw new IllegalArgumentException(
                            "unsupported file type '" + (extension.isEmpty() ? originalName : extension)
                                    + "' — accepted: " + acceptedList());
                }
                pdfPath = file.materialize(batchDir, targetName);
                saved.add(new SavedUpload(originalName, chequeIdBase, pdfPath, null));
            } catch (Exception ex) {
                // One bad upload must never sink the other 249.
                log.warn("Could not save upload {} in batch {}: {}", originalName, batchId, ex.getMessage());
                saved.add(new SavedUpload(originalName, chequeIdBase, pdfPath, "Upload rejected: " + ex.getMessage()));
            }
        }

        // ---- Page count per PDF — near-instant, no rendering, run across the
        //      same bounded pool so 250 files stay quick ----
        List<CompletableFuture<PageCount>> countFutures = new ArrayList<>();
        for (SavedUpload upload : saved) {
            countFutures.add(CompletableFuture.supplyAsync(() -> pageCountOf(upload), executor));
        }
        List<PageCount> pageCounts = countFutures.stream().map(CompletableFuture::join).toList();

        // ---- One row per cheque, chequeId assigned before any OCR runs ----
        List<ChequeRecord> allRecords = new ArrayList<>();
        List<ChequeRecord> toOcr = new ArrayList<>();
        for (PageCount pc : pageCounts) {
            SavedUpload upload = pc.upload();

            if (pc.error() != null) {
                allRecords.add(failedRecord(batchId, upload, pc.error()));
                continue;
            }
            // Expected input is one cheque per PDF. If a PDF does carry more
            // pages, every extra page becomes its own cheque: "<name>_p002"...
            if (pc.pages() > 1) {
                log.info("BATCH {} file={} has {} pages — treating each page as its own cheque",
                        batchId, upload.originalFileName(), pc.pages());
            }
            for (int page = 1; page <= pc.pages(); page++) {
                ChequeRecord record = new ChequeRecord();
                record.setBatchId(batchId);
                record.setChequeId(page == 1
                        ? upload.chequeIdBase()
                        : upload.chequeIdBase() + String.format("_p%03d", page));
                record.setSourceFileName(upload.originalFileName());
                record.setPdfPath(upload.pdfPath().toString());
                record.setPageNumber(page);
                allRecords.add(record);
                toOcr.add(record);
            }
        }

        int totalCheques = allRecords.size();
        if (totalCheques == 0) {
            throw new IllegalArgumentException("None of the uploaded files could be read as a cheque document");
        }
        if (!unlimited() && totalCheques > maxCheques) {
            throw new IllegalArgumentException(
                    "Uploaded files contain " + totalCheques + " cheques — max " + maxCheques
                            + " per request (raise ocr.batch.max-cheques in config/ocr-config.properties,"
                            + " or set it to 0 for no limit)");
        }

        Batch batch = new Batch();
        batch.setBatchId(batchId);
        batch.setSourceFileName(summarise(files));
        batch.setPdfPath(batchDir.toString());
        batch.setTotalFiles(files.size());
        batch.setTotalCheques(totalCheques);
        batch.setWorkerThreads(poolSize);
        batchRepository.save(batch);
        chequeRecordRepository.saveAll(allRecords);

        log.info("BATCH START batchId={} files={} totalCheques={} workerThreads={}",
                batchId, files.size(), totalCheques, poolSize);

        return new Prepared(batchId, batch, allRecords, toOcr, files.size(), poolSize, executor, batchStart);
    }

    // ------------------------------------------------------------------
    // 2a. Blocking mode — the original contract, one response at the end
    // ------------------------------------------------------------------

    public Dtos.ProcessBatchResponse processBatch(List<MultipartFile> uploads, String folderPath,
                                                 Integer requestedThreads) throws IOException {
        Prepared p = prepare(uploads, folderPath, requestedThreads);
        try {
            List<CompletableFuture<Void>> futures = new ArrayList<>();
            for (ChequeRecord record : p.toOcr()) {
                futures.add(CompletableFuture.runAsync(
                        () -> processOneCheque(p.batchId(), record.getChequeId(), record.getPageNumber(), record.getPdfPath()),
                        p.executor()));
            }

            // BLOCK here until every cheque has finished. processOneCheque() catches
            // its own exceptions, so none of these ever complete exceptionally.
            CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();

            return finish(p);
        } finally {
            // The pool belongs to this batch alone — nothing else can use it,
            // so its threads must not outlive the batch.
            p.executor().shutdown();
        }
    }

    // ------------------------------------------------------------------
    // 2b. Streaming mode — emit each cheque the instant its worker finishes
    // ------------------------------------------------------------------

    /**
     * Same pool, same workers, same per-cheque logic as processBatch — the only
     * difference is WHEN results leave the building. Each worker drops its
     * finished cheque on a queue; this thread drains that queue and pushes each
     * one out immediately, so the caller sees cheque 1 while cheque 7 is still
     * being read.
     */
    public void runStreaming(Prepared p, EventSink sink) throws IOException {
        try {
            runStreamingInternal(p, sink);
        } finally {
            // shutdown(), not shutdownNow(): cheques already handed to a worker
            // still finish and still reach H2 even if the browser has gone away.
            p.executor().shutdown();
        }
    }

    private void runStreamingInternal(Prepared p, EventSink sink) throws IOException {
        sink.send(new Dtos.StreamStart(p.fileCount(), p.allRecords().size(), p.poolSize()));

        BlockingQueue<Dtos.ChequeResultDto> finished = new LinkedBlockingQueue<>();

        // Cheques that never reach OCR (unreadable file) are already final.
        for (ChequeRecord record : p.allRecords()) {
            if (record.getStatus() == ChequeRecord.Status.OCR_FAILED) {
                finished.add(Dtos.ChequeResultDto.fromEntity(record));
            }
        }

        for (ChequeRecord record : p.toOcr()) {
            CompletableFuture.runAsync(() -> {
                processOneCheque(p.batchId(), record.getChequeId(), record.getPageNumber(), record.getPdfPath());
                // Re-read so the emitted DTO carries exactly what was persisted.
                chequeRecordRepository.findByBatchIdAndChequeId(p.batchId(), record.getChequeId())
                        .map(Dtos.ChequeResultDto::fromEntity)
                        .ifPresent(finished::add);
            }, p.executor());
        }

        int expected = p.allRecords().size();
        int done = 0;
        while (done < expected) {
            Dtos.ChequeResultDto result;
            try {
                result = finished.take();
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                log.warn("Streaming batch {} interrupted after {}/{} cheques", p.batchId(), done, expected);
                return;
            }
            done++;
            sink.send(new Dtos.StreamCheque(done, expected, result));
        }

        Dtos.ProcessBatchResponse summary = finish(p);
        sink.send(new Dtos.StreamDone(
                summary.getStatus(), summary.getTotalFiles(), summary.getTotalCheques(),
                summary.getProcessedCount(), summary.getFailedCount(),
                summary.getProcessingTimeSeconds(), summary.getThroughputChequesPerSec()));
    }

    // ------------------------------------------------------------------
    // 3. Wrap-up, shared by both modes
    // ------------------------------------------------------------------

    private Dtos.ProcessBatchResponse finish(Prepared p) {
        Instant batchEnd = Instant.now();
        double processingTimeSeconds = (batchEnd.toEpochMilli() - p.batchStart().toEpochMilli()) / 1000.0;
        int totalCheques = p.allRecords().size();
        double throughput = totalCheques / Math.max(processingTimeSeconds, 0.001);

        List<Dtos.ChequeResultDto> results = chequeRecordRepository
                .findByBatchIdOrderByIdAsc(p.batchId())
                .stream().map(Dtos.ChequeResultDto::fromEntity).toList();

        int processed = (int) results.stream()
                .filter(r -> ChequeRecord.Status.PROCESSED.name().equals(r.getStatus())).count();
        int failed = results.size() - processed;

        Batch batch = p.batch();
        batch.setStatus(Batch.Status.COMPLETED);
        batch.setCompletedAt(batchEnd);
        batch.setProcessingTimeSeconds(processingTimeSeconds);
        batch.setProcessedCount(processed);
        batch.setFailedCount(failed);
        batchRepository.save(batch);

        log.info("BATCH COMPLETE batchId={} totalCheques={} processed={} failed={} workerThreads={} "
                        + "processingTimeSeconds={} throughputChequesPerSec={}",
                p.batchId(), totalCheques, processed, failed, p.poolSize(),
                String.format("%.2f", processingTimeSeconds), String.format("%.2f", throughput));

        return Dtos.ProcessBatchResponse.builder()
                .status("COMPLETED")
                .totalFiles(p.fileCount())
                .totalCheques(totalCheques)
                .processedCount(processed)
                .failedCount(failed)
                .processingTimeSeconds(round(processingTimeSeconds))
                .throughputChequesPerSec(round(throughput))
                .results(results)
                .build();
    }

    private record PageCount(SavedUpload upload, int pages, String error) {
    }

    private PageCount pageCountOf(SavedUpload upload) {
        if (upload.failed()) {
            return new PageCount(upload, 0, upload.saveError());
        }
        try {
            int pages = ocrServiceClient.getPageCount(upload.pdfPath().toString());
            if (pages == 0) {
                return new PageCount(upload, 0, "PDF has no pages");
            }
            return new PageCount(upload, pages, null);
        } catch (Exception ex) {
            return new PageCount(upload, 0, "Could not read PDF: " + ex.getMessage());
        }
    }

    /** A cheque that never reached OCR — recorded so it still appears in the response. */
    private ChequeRecord failedRecord(String batchId, SavedUpload upload, String error) {
        ChequeRecord record = new ChequeRecord();
        record.setBatchId(batchId);
        record.setChequeId(upload.chequeIdBase());
        record.setSourceFileName(upload.originalFileName());
        record.setPdfPath(upload.pdfPath().toString());
        record.setPageNumber(1);
        record.setStatus(ChequeRecord.Status.OCR_FAILED);
        record.setErrorMessage(error);
        record.setNeedsReview(true);
        record.setReviewReasons(error);
        return record;
    }

    /**
     * Runs on a pool thread (one of exactly poolSize threads, ever). Any
     * exception is caught right here — it marks just this cheque OCR_FAILED
     * and returns normally, so the other cheques in the batch are completely
     * unaffected and the batch still completes.
     */
    private void processOneCheque(String batchId, String chequeId, int pageNumber, String pdfPath) {
        String threadName = Thread.currentThread().getName();
        Instant start = Instant.now();
        log.info("OCR START batchId={} chequeId={} page={} thread={} startTime={}",
                batchId, chequeId, pageNumber, threadName, start);

        ChequeRecord record = chequeRecordRepository.findByBatchIdAndChequeId(batchId, chequeId).orElse(null);
        if (record == null) {
            log.error("Record vanished for batchId={} chequeId={} — skipping", batchId, chequeId);
            return;
        }
        record.setStatus(ChequeRecord.Status.PROCESSING);
        record.setWorkerThreadName(threadName);
        record.setOcrStartTime(start);
        chequeRecordRepository.save(record);

        try {
            OcrServiceClient.OcrPageResult result = ocrServiceClient.ocrPage(pdfPath, pageNumber);

            // Each field keeps its OWN confidence — nothing is averaged.
            record.setAccountNumber(result.getAccountNumber());
            record.setAccountNumberConfidencePercent(result.getAccountNumberConfidencePercent());
            record.setAccountHolderName(result.getAccountHolderName());
            record.setAccountHolderConfidencePercent(result.getAccountHolderConfidencePercent());
            record.setChequeDate(result.getChequeDate());
            record.setChequeDateConfidencePercent(result.getChequeDateConfidencePercent());
            record.setAmountInWords(truncate(result.getAmountInWords(), 500));
            record.setAmountInWordsConfidencePercent(result.getAmountInWordsConfidencePercent());
            record.setAmountInFigures(result.getAmountInFigures());
            record.setAmountInFiguresConfidencePercent(result.getAmountInFiguresConfidencePercent());
            record.setNeedsReview(result.isNeedsReview());
            record.setReviewReasons(truncate(joinReasons(result.getReviewReasons()), 1000));
            record.setStatus(ChequeRecord.Status.PROCESSED);

            Instant end = Instant.now();
            record.setOcrEndTime(end);
            long durationMs = end.toEpochMilli() - start.toEpochMilli();
            record.setOcrDurationMs(durationMs);

            log.info("OCR END batchId={} chequeId={} page={} thread={} durationMs={} status=PROCESSED "
                            + "accountNumberConf={} accountHolderConf={} dateConf={} amountWordsConf={} amountFiguresConf={}",
                    batchId, chequeId, pageNumber, threadName, durationMs,
                    fmt(result.getAccountNumberConfidencePercent()),
                    fmt(result.getAccountHolderConfidencePercent()),
                    fmt(result.getChequeDateConfidencePercent()),
                    fmt(result.getAmountInWordsConfidencePercent()),
                    fmt(result.getAmountInFiguresConfidencePercent()));

        } catch (Exception ex) {
            Instant end = Instant.now();
            record.setStatus(ChequeRecord.Status.OCR_FAILED);
            record.setErrorMessage(ex.getMessage());
            record.setNeedsReview(true);
            record.setOcrEndTime(end);
            long durationMs = end.toEpochMilli() - start.toEpochMilli();
            record.setOcrDurationMs(durationMs);

            log.warn("OCR END batchId={} chequeId={} page={} thread={} durationMs={} status=OCR_FAILED error={}",
                    batchId, chequeId, pageNumber, threadName, durationMs, ex.getMessage());
        }

        chequeRecordRepository.save(record);
    }

    // ---- small helpers ----

    /** "chq_001.pdf" / "chq_001.jpg" -> "chq_001", filesystem-unsafe chars replaced. */
    private String baseName(String fileName) {
        String name = Paths.get(fileName).getFileName().toString();
        String extension = extensionOf(name);
        if (!extension.isEmpty() && name.length() > extension.length()) {
            name = name.substring(0, name.length() - extension.length());
        }
        String cleaned = name.replaceAll("[^a-zA-Z0-9._-]", "_").replaceAll("^_+", "");
        return cleaned.isBlank() ? "cheque" : cleaned;
    }

    /** ".PDF" -> ".pdf"; "" when the name has no extension at all. */
    private String extensionOf(String fileName) {
        String name = Paths.get(fileName).getFileName().toString();
        int dot = name.lastIndexOf('.');
        return dot <= 0 ? "" : name.substring(dot).toLowerCase();
    }

    /** ".pdf, .png, ..." — for error messages, so the user is told what IS allowed. */
    private String acceptedList() {
        return ACCEPTED_EXTENSIONS.stream().sorted().collect(java.util.stream.Collectors.joining(", "));
    }

    /** Two uploads can share a name in one request; ids must still be unique. */
    private String uniqueId(String base, Set<String> used) {
        String candidate = base;
        int suffix = 2;
        while (!used.add(candidate)) {
            candidate = base + "_" + suffix++;
        }
        return candidate;
    }

    private String summarise(List<IncomingFile> files) {
        String first = files.get(0).name();
        return files.size() == 1 ? first : first + " (+" + (files.size() - 1) + " more)";
    }

    private String joinReasons(List<String> reasons) {
        return reasons == null || reasons.isEmpty() ? null : String.join("; ", reasons);
    }

    private String truncate(String value, int max) {
        if (value == null) return null;
        return value.length() <= max ? value : value.substring(0, max);
    }

    private String fmt(Double v) {
        return v == null ? "n/a" : String.format("%.1f", v);
    }

    private double round(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
