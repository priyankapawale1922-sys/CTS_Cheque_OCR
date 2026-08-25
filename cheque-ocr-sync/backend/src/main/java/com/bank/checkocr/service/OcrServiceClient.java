package com.bank.checkocr.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;

import java.util.List;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class OcrServiceClient {

    private final WebClient ocrServiceWebClient;

    /**
     * Tells the OCR service how many cheques this batch wants to run at once,
     * so it can build that many engines BEFORE the batch starts — otherwise
     * the first few cheques would each pay the model-loading cost.
     *
     * Returns the number actually granted (the service clamps to its own
     * ceiling), or 0 if it could not be asked. Deliberately never throws:
     * failing to PRE-warm is not a reason to fail the batch — the engines
     * would still be built on demand by the first cheques to arrive. If the
     * service is genuinely down, the page-count call right after this one
     * reports it properly.
     */
    public int ensureEnginePool(int size) {
        try {
            Map<?, ?> response = ocrServiceWebClient.post()
                    .uri("/pool/ensure")
                    .bodyValue(Map.of("size", size))
                    .retrieve()
                    .bodyToMono(Map.class)
                    .block();
            Object granted = response == null ? null : response.get("poolSize");
            return granted instanceof Number n ? n.intValue() : 0;
        } catch (Exception ex) {
            log.warn("Could not pre-warm the OCR engine pool to {} — continuing anyway: {}",
                    size, ex.getMessage());
            return 0;
        }
    }

    public int getPageCount(String pdfPath) {
        Map<?, ?> response = ocrServiceWebClient.post()
                .uri("/pdf/page-count")
                .bodyValue(Map.of("pdfPath", pdfPath))
                .retrieve()
                .bodyToMono(Map.class)
                .onErrorMap(ex -> new OcrServiceException("Failed to read the document — is the Python OCR service running?", ex))
                .block();
        return ((Number) response.get("pageCount")).intValue();
    }

    public OcrPageResult ocrPage(String pdfPath, int pageNumber) {
        return ocrServiceWebClient.post()
                .uri("/ocr/page")
                .bodyValue(Map.of("pdfPath", pdfPath, "pageNumber", pageNumber))
                .retrieve()
                .bodyToMono(OcrPageResult.class)
                .onErrorMap(ex -> new OcrServiceException("OCR call failed for page " + pageNumber, ex))
                .block();
    }

    /**
     * A PNG of one page, for the viewer. Display only — this never enters the
     * OCR worker pool on the Python side, so opening a cheque in the UI can
     * never slow down a batch that is mid-flight.
     */
    public byte[] renderPage(String pdfPath, int pageNumber, double scale) {
        return ocrServiceWebClient.post()
                .uri("/render/page")
                .bodyValue(Map.of("pdfPath", pdfPath, "pageNumber", pageNumber, "scale", scale))
                .accept(org.springframework.http.MediaType.IMAGE_PNG)
                .retrieve()
                .bodyToMono(byte[].class)
                .onErrorMap(ex -> new OcrServiceException(
                        "Could not render page " + pageNumber + " for preview", ex))
                .block();
    }

    /**
     * Mirrors the Python service's OcrPageResponse. Every field carries its
     * own confidence — they are never combined on either side of the wire.
     */
    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class OcrPageResult {
        private int pageNumber;

        private String accountNumber;
        private Double accountNumberConfidencePercent;

        private String accountHolderName;
        private Double accountHolderConfidencePercent;

        private String chequeDate;
        private Double chequeDateConfidencePercent;

        private String amountInWords;
        private Double amountInWordsConfidencePercent;

        private String amountInFigures;
        private Double amountInFiguresConfidencePercent;

        private boolean needsReview;
        private List<String> reviewReasons;
        private List<String> rawTextLines;
        private long ocrDurationMs;
    }

    public static class OcrServiceException extends RuntimeException {
        public OcrServiceException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
