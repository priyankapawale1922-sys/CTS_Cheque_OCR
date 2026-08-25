package com.bank.checkocr.service;

import com.bank.checkocr.dto.QueryDtos;
import com.bank.checkocr.entity.Batch;
import com.bank.checkocr.entity.ChequeRecord;
import com.bank.checkocr.repository.BatchRepository;
import com.bank.checkocr.repository.ChequeRecordRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Everything the CTS screen READS, kept apart from ChequeProcessingService so
 * the OCR pipeline is untouched. Nothing here submits work, sizes a pool, or
 * calls an OCR endpoint. The one call it makes into Python is /render/page,
 * which only rasterizes a page for display and never goes near an engine.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ChequeQueryService {

    private final BatchRepository batchRepository;
    private final ChequeRecordRepository chequeRecordRepository;
    private final OcrServiceClient ocrServiceClient;

    /** Newest batch first — the operator almost always wants what just ran. */
    @Transactional(readOnly = true)
    public List<QueryDtos.BatchSummaryDto> listBatches() {
        Map<String, Double> amounts = totalAmountsByBatch();
        return batchRepository.findAllByOrderByIdDesc().stream()
                .map(b -> QueryDtos.BatchSummaryDto.fromEntity(b, amounts.get(b.getBatchId())))
                .toList();
    }

    @Transactional(readOnly = true)
    public QueryDtos.BatchDetailDto batchDetail(String batchId) {
        Batch batch = batchRepository.findByBatchId(batchId)
                .orElseThrow(() -> new IllegalArgumentException("No such batch: " + batchId));

        // Insertion order == upload order, the same order the process response
        // uses, so a cheque sits in the same place in both views.
        List<ChequeRecord> records = chequeRecordRepository.findByBatchIdOrderByIdAsc(batchId);

        Double total = null;
        for (ChequeRecord r : records) {
            Double parsed = parseAmount(r.getAmountInFigures());
            if (parsed != null) total = (total == null ? 0.0 : total) + parsed;
        }

        return QueryDtos.BatchDetailDto.builder()
                .batch(QueryDtos.BatchSummaryDto.fromEntity(batch, total))
                .cheques(records.stream().map(QueryDtos.ChequeDetailDto::fromEntity).toList())
                .build();
    }

    @Transactional(readOnly = true)
    public QueryDtos.ChequeDetailDto cheque(String batchId, String chequeId) {
        return QueryDtos.ChequeDetailDto.fromEntity(require(batchId, chequeId));
    }

    /**
     * Records what the operator confirmed. The OCR values are NOT overwritten —
     * accountNumber keeps whatever the engine read, and the correction lands in
     * its own column beside it. Losing the original would destroy the only
     * evidence of how well OCR actually did, which is the thing this POC is
     * being measured on.
     */
    @Transactional
    public QueryDtos.ChequeDetailDto verify(String batchId, String chequeId,
                                            String verifiedAccountNumber, String verifiedBy) {
        ChequeRecord record = require(batchId, chequeId);

        if (verifiedAccountNumber == null || verifiedAccountNumber.isBlank()) {
            throw new IllegalArgumentException("verifiedAccountNumber is required");
        }

        record.setVerifiedAccountNumber(verifiedAccountNumber.trim());
        record.setVerifiedBy(verifiedBy == null || verifiedBy.isBlank() ? "operator" : verifiedBy.trim());
        record.setVerifiedAt(Instant.now());
        // Confirmed by a human — it no longer needs one.
        record.setNeedsReview(false);
        chequeRecordRepository.save(record);

        log.info("CHEQUE VERIFIED batchId={} chequeId={} ocrRead={} operatorConfirmed={} by={}",
                batchId, chequeId, record.getAccountNumber(),
                record.getVerifiedAccountNumber(), record.getVerifiedBy());

        return QueryDtos.ChequeDetailDto.fromEntity(record);
    }

    /**
     * A PNG of this cheque, for the viewer.
     *
     * The path is read back out of the row rather than taken from the request,
     * so a caller cannot steer this at an arbitrary file on the server — the
     * only paths reachable are ones the processing pipeline itself wrote.
     */
    @Transactional(readOnly = true)
    public byte[] renderImage(String batchId, String chequeId, double scale) {
        ChequeRecord record = require(batchId, chequeId);
        if (record.getPdfPath() == null) {
            throw new IllegalArgumentException("No stored file for cheque " + chequeId);
        }
        return ocrServiceClient.renderPage(record.getPdfPath(), record.getPageNumber(), scale);
    }

    /** The original upload, untouched — same path-safety argument as above. */
    @Transactional(readOnly = true)
    public StoredFile originalFile(String batchId, String chequeId) throws IOException {
        ChequeRecord record = require(batchId, chequeId);
        Path path = Paths.get(record.getPdfPath());
        if (!Files.isRegularFile(path)) {
            throw new IllegalArgumentException("Stored file is missing: " + path);
        }
        String probed = Files.probeContentType(path);
        return new StoredFile(
                Files.readAllBytes(path),
                probed != null ? probed : "application/octet-stream",
                record.getSourceFileName() != null ? record.getSourceFileName() : path.getFileName().toString());
    }

    public record StoredFile(byte[] bytes, String contentType, String fileName) {
    }

    // ------------------------------------------------------------------

    private ChequeRecord require(String batchId, String chequeId) {
        return chequeRecordRepository.findByBatchIdAndChequeId(batchId, chequeId)
                .orElseThrow(() -> new IllegalArgumentException(
                        "No such cheque: " + chequeId + " in batch " + batchId));
    }

    private Map<String, Double> totalAmountsByBatch() {
        Map<String, Double> totals = new HashMap<>();
        for (Object[] row : chequeRecordRepository.findAmountFigures()) {
            Double parsed = parseAmount((String) row[1]);
            if (parsed != null) {
                totals.merge((String) row[0], parsed, Double::sum);
            }
        }
        return totals;
    }

    /**
     * amountInFigures is whatever OCR read off the cheque — "1,23,456.00",
     * "Rs. 4500/-", sometimes nonsense. Strip to digits and a single decimal
     * point and parse what's left.
     *
     * Returns null rather than 0.0 when nothing usable is there. A cheque whose
     * amount could not be read must not quietly contribute a zero to the
     * batch total and make it look complete.
     */
    private Double parseAmount(String raw) {
        if (raw == null || raw.isBlank()) return null;

        String cleaned = raw.replaceAll("[^0-9.,]", "");

        // These are Indian-format cheques and the UI formats with en-IN, so the
        // convention is unambiguous: ',' always groups, '.' always separates
        // the decimal. Dropping commas outright beats guessing per-string.
        cleaned = cleaned.replace(",", "");

        // OCR sometimes doubles the separator ("1.234.00"). The LAST dot is the
        // decimal one; earlier ones are misread grouping.
        int lastDot = cleaned.lastIndexOf('.');
        if (lastDot >= 0) {
            cleaned = cleaned.substring(0, lastDot).replace(".", "") + cleaned.substring(lastDot);
        }

        // A LEADING dot is debris from a currency prefix, not a decimal point:
        // "Rs. 4500/-" cleans to ".4500", which would otherwise parse as 0.45
        // and quietly understate the batch total by four orders of magnitude.
        while (cleaned.startsWith(".")) {
            cleaned = cleaned.substring(1);
        }
        if (cleaned.endsWith(".")) {
            cleaned = cleaned.substring(0, cleaned.length() - 1);
        }

        if (cleaned.isEmpty()) return null;
        try {
            return Double.parseDouble(cleaned);
        } catch (NumberFormatException ex) {
            return null;
        }
    }
}
