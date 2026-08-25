package com.bank.checkocr.dto;

import com.bank.checkocr.entity.ChequeRecord;
import lombok.Builder;
import lombok.Data;

import java.util.List;

public class Dtos {

    /**
     * One extracted field and ITS OWN confidence. Nothing is averaged
     * together — each field is judged on its own evidence, so a 95% account
     * number never props up a 45% name (or vice versa) in a single blended
     * number that hides both.
     */
    @Data
    @Builder
    public static class FieldResult {
        private String value;               // null when the field wasn't found
        private Double confidencePercent;   // null when there's no value to be confident about

        static FieldResult of(String value, Double confidencePercent) {
            return FieldResult.builder()
                    .value(value)
                    .confidencePercent(value == null ? null : round(confidencePercent))
                    .build();
        }
    }

    @Data
    @Builder
    public static class ChequeResultDto {
        /** THE unique identifier — derived from the uploaded file name. */
        private String chequeId;
        /** The uploaded file name exactly as received. */
        private String fileName;
        /** Always 1 for the expected one-cheque-per-PDF input. */
        private int pageNumber;
        private String status;              // PROCESSED | OCR_FAILED | PENDING | PROCESSING

        private FieldResult accountNumber;
        private FieldResult accountHolderName;

        private Boolean needsReview;

        private String workerThreadName;    // which of the N worker threads handled it
        private Long ocrDurationMs;
        private String errorMessage;

        public static ChequeResultDto fromEntity(ChequeRecord r) {
            return ChequeResultDto.builder()
                    .chequeId(r.getChequeId())
                    .fileName(r.getSourceFileName())
                    .pageNumber(r.getPageNumber())
                    .status(r.getStatus().name())
                    .accountNumber(FieldResult.of(r.getAccountNumber(), r.getAccountNumberConfidencePercent()))
                    .accountHolderName(FieldResult.of(r.getAccountHolderName(), r.getAccountHolderConfidencePercent()))
                    .needsReview(r.getNeedsReview())
                    .workerThreadName(r.getWorkerThreadName())
                    .ocrDurationMs(r.getOcrDurationMs())
                    .errorMessage(r.getErrorMessage())
                    .build();
        }
    }

    /** Final response — exactly what POST /api/cheques/process returns, once every cheque is done. */
    @Data
    @Builder
    public static class ProcessBatchResponse {
        private String status;              // COMPLETED
        private int totalFiles;
        private int totalCheques;
        private int processedCount;
        private int failedCount;
        private double processingTimeSeconds;
        private double throughputChequesPerSec;
        private List<ChequeResultDto> results;
    }

    // ------------------------------------------------------------------
    // Streaming events — one JSON object per line (NDJSON) on
    // POST /api/cheques/process/stream. "type" tells the client which is which.
    // ------------------------------------------------------------------

    /**
     * What the UI asks for on load so it can build its controls from the
     * server's real limits instead of hardcoding them.
     */
    public record UiConfig(int defaultWorkerThreads,
                           int maxWorkerThreads,
                           int maxCheques,
                           java.util.List<String> acceptedExtensions) {
    }

    /** Sent once, before any OCR: how much work is coming. */
    public record StreamStart(int totalFiles, int totalCheques, int workerThreads) {
        public String getType() {
            return "batch";
        }
    }

    /** Sent the moment a worker finishes one cheque. */
    public record StreamCheque(int done, int total, ChequeResultDto result) {
        public String getType() {
            return "cheque";
        }
    }

    /** Sent last, once every cheque is in. */
    public record StreamDone(String status, int totalFiles, int totalCheques,
                             int processedCount, int failedCount,
                             double processingTimeSeconds, double throughputChequesPerSec) {
        public String getType() {
            return "done";
        }
    }

    static double round(double v) {
        return Math.round(v * 100.0) / 100.0;
    }

    static Double round(Double v) {
        return v == null ? null : round(v.doubleValue());
    }
}
