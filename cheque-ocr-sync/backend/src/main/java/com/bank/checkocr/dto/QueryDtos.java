package com.bank.checkocr.dto;

import com.bank.checkocr.entity.Batch;
import com.bank.checkocr.entity.ChequeRecord;
import lombok.Builder;
import lombok.Data;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;

/**
 * READ-side payloads, added for the CTS verification UI.
 *
 * The processing contract in {@link Dtos} is untouched: POST /process and
 * POST /process/stream still return exactly what they returned before, with
 * cheque date and the two amount fields deliberately kept out (see README).
 *
 * These DTOs are a different job. The CTS screen is a *verification* screen —
 * an operator looks at the cheque image and confirms what OCR read — so it
 * genuinely needs every extracted field and every review reason. Exposing
 * them here rather than widening the process response keeps that decision
 * reversible and leaves existing callers (curl, Postman, the old
 * static/index.html page) byte-for-byte unaffected.
 */
public class QueryDtos {

    /** One card in BatchListView. */
    @Data
    @Builder
    public static class BatchSummaryDto {
        private String batchId;
        private String sourceFileName;      // "chq_001.pdf (+249 more)"
        private Integer totalFiles;
        private int totalCheques;
        private Integer processedCount;
        private Integer failedCount;
        private Integer workerThreads;
        private String status;              // PROCESSING | COMPLETED
        private Instant submittedAt;
        private Instant completedAt;
        private Double processingTimeSeconds;

        /**
         * Sum of every parseable amountInFigures in the batch, or null when
         * nothing in it parsed. Null rather than 0.0 on purpose: "no cheque in
         * this batch had a readable amount" and "the amounts add up to zero"
         * are different facts, and the UI renders them differently.
         */
        private Double totalAmountInFigures;

        public static BatchSummaryDto fromEntity(Batch b, Double totalAmount) {
            return BatchSummaryDto.builder()
                    .batchId(b.getBatchId())
                    .sourceFileName(b.getSourceFileName())
                    .totalFiles(b.getTotalFiles())
                    .totalCheques(b.getTotalCheques())
                    .processedCount(b.getProcessedCount())
                    .failedCount(b.getFailedCount())
                    .workerThreads(b.getWorkerThreads())
                    .status(b.getStatus().name())
                    .submittedAt(b.getSubmittedAt())
                    .completedAt(b.getCompletedAt())
                    .processingTimeSeconds(b.getProcessingTimeSeconds())
                    .totalAmountInFigures(totalAmount)
                    .build();
        }
    }

    /**
     * Everything the cheque viewer needs for ONE cheque.
     *
     * Every field still carries its own confidence — nothing is blended, same
     * rule as the process response. imageUrl/fileUrl are handed to the client
     * ready-made so the UI never has to build a path out of a chequeId that
     * might contain characters needing escaping.
     */
    @Data
    @Builder
    public static class ChequeDetailDto {
        private String batchId;
        private String chequeId;
        private String fileName;
        private int pageNumber;
        private String status;              // PENDING | PROCESSING | PROCESSED | OCR_FAILED

        private Dtos.FieldResult accountNumber;
        private Dtos.FieldResult accountHolderName;
        private Dtos.FieldResult chequeDate;
        private Dtos.FieldResult amountInWords;
        private Dtos.FieldResult amountInFigures;

        private Boolean needsReview;
        private List<String> reviewReasons;

        /** What the operator confirmed. Null until they hit Submit. */
        private String verifiedAccountNumber;
        private String verifiedBy;
        private Instant verifiedAt;

        private String workerThreadName;
        private Long ocrDurationMs;
        private String errorMessage;

        /** Rendered PNG of this exact page — what ChequeViewer displays. */
        private String imageUrl;
        /** The original PDF/image as uploaded, for download. */
        private String fileUrl;

        public static ChequeDetailDto fromEntity(ChequeRecord r) {
            String base = "/api/cheques/batches/" + enc(r.getBatchId())
                    + "/cheques/" + enc(r.getChequeId());
            return ChequeDetailDto.builder()
                    .batchId(r.getBatchId())
                    .chequeId(r.getChequeId())
                    .fileName(r.getSourceFileName())
                    .pageNumber(r.getPageNumber())
                    .status(r.getStatus().name())
                    .accountNumber(Dtos.FieldResult.of(
                            r.getAccountNumber(), r.getAccountNumberConfidencePercent()))
                    .accountHolderName(Dtos.FieldResult.of(
                            r.getAccountHolderName(), r.getAccountHolderConfidencePercent()))
                    .chequeDate(Dtos.FieldResult.of(
                            r.getChequeDate(), r.getChequeDateConfidencePercent()))
                    .amountInWords(Dtos.FieldResult.of(
                            r.getAmountInWords(), r.getAmountInWordsConfidencePercent()))
                    .amountInFigures(Dtos.FieldResult.of(
                            r.getAmountInFigures(), r.getAmountInFiguresConfidencePercent()))
                    .needsReview(r.getNeedsReview())
                    .reviewReasons(splitReasons(r.getReviewReasons()))
                    .verifiedAccountNumber(r.getVerifiedAccountNumber())
                    .verifiedBy(r.getVerifiedBy())
                    .verifiedAt(r.getVerifiedAt())
                    .workerThreadName(r.getWorkerThreadName())
                    .ocrDurationMs(r.getOcrDurationMs())
                    .errorMessage(r.getErrorMessage())
                    .imageUrl(base + "/image")
                    .fileUrl(base + "/file")
                    .build();
        }

        /** Stored semicolon-joined by ChequeProcessingService.joinReasons(). */
        private static List<String> splitReasons(String joined) {
            if (joined == null || joined.isBlank()) return List.of();
            return Arrays.stream(joined.split(";"))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .toList();
        }

        private static String enc(String segment) {
            return java.net.URLEncoder.encode(segment, java.nio.charset.StandardCharsets.UTF_8)
                    .replace("+", "%20");
        }
    }

    /** Batch header + its cheques, so PdfListView needs one call, not two. */
    @Data
    @Builder
    public static class BatchDetailDto {
        private BatchSummaryDto batch;
        private List<ChequeDetailDto> cheques;
    }

    /** Body of PATCH .../cheques/{chequeId} — the operator's confirmation. */
    @Data
    public static class VerifyChequeRequest {
        private String verifiedAccountNumber;
        private String verifiedBy;
    }
}
