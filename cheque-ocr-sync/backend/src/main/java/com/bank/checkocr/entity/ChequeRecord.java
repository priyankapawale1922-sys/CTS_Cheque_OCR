package com.bank.checkocr.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * One row per cheque. Input contract: ONE PDF = ONE cheque, so the
 * uploaded file name IS the cheque's unique identifier ("chq_001.pdf" ->
 * chequeId "chq_001"). If a PDF does turn out to have extra pages, each
 * later page becomes its own cheque, suffixed "_p002", "_p003"...
 *
 * chequeId, sourceFileName and pageNumber are all assigned when the row is
 * created, before any OCR runs — a worker only ever updates the one row it
 * was handed, so results can never be attributed to the wrong cheque.
 *
 * Every extracted field carries its OWN confidence. There is deliberately
 * no single blended score: a solid account number next to a shaky name
 * must not average out into one number that hides both facts.
 */
@Entity
@Table(name = "cheque_record",
       uniqueConstraints = @UniqueConstraint(columnNames = {"batchId", "chequeId"}))
@Getter
@Setter
@NoArgsConstructor
public class ChequeRecord {

    public enum Status { PENDING, PROCESSING, PROCESSED, OCR_FAILED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String batchId;

    /** THE unique identifier — derived from the uploaded file name. Unique within its batch. */
    @Column(nullable = false)
    private String chequeId;

    /** The uploaded file name exactly as received, e.g. "chq_001.pdf". */
    private String sourceFileName;

    /** Absolute path of the saved copy this worker OCR'd. */
    @Column(length = 1000)
    private String pdfPath;

    /** 1-indexed. Always 1 for the expected one-cheque-per-PDF input. */
    @Column(nullable = false)
    private int pageNumber;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.PENDING;

    // ---- Extracted fields, each with its own independent confidence ----

    private String accountNumber;
    private Double accountNumberConfidencePercent;

    private String accountHolderName;
    private Double accountHolderConfidencePercent;

    private String chequeDate;
    private Double chequeDateConfidencePercent;

    @Column(length = 500)
    private String amountInWords;
    private Double amountInWordsConfidencePercent;

    private String amountInFigures;
    private Double amountInFiguresConfidencePercent;

    private Boolean needsReview;

    /** Semicolon-joined; split back into a list for the API response. */
    @Column(length = 1000)
    private String reviewReasons;

    private String errorMessage;

    // ---- What a HUMAN confirmed, kept separate from what OCR read ----
    //
    // Deliberately not an overwrite of accountNumber. The point of this POC is
    // measuring how well OCR did; overwriting the engine's reading with the
    // operator's correction would destroy the only record of that, and the
    // accuracy numbers would silently become 100%.

    private String verifiedAccountNumber;
    private String verifiedBy;
    private Instant verifiedAt;

    // Logging/metrics fields
    private String workerThreadName;
    private Instant ocrStartTime;
    private Instant ocrEndTime;
    private Long ocrDurationMs;
}
