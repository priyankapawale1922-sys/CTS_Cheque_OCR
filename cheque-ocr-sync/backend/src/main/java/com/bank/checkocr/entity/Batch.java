package com.bank.checkocr.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * One row per upload request. A request now carries MANY cheque PDFs
 * (one cheque per PDF), so a batch no longer maps to a single file —
 * sourceFileName holds a human summary and pdfPath the folder the batch's
 * files were saved into.
 */
@Entity
@Table(name = "batch")
@Getter
@Setter
@NoArgsConstructor
public class Batch {

    public enum Status { PROCESSING, COMPLETED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, updatable = false)
    private String batchId; // "BATCH-001" style

    /** Human summary, e.g. "chq_001.pdf (+249 more)". Kept non-null for the existing schema. */
    @Column(nullable = false)
    private String sourceFileName;

    /** Folder the batch's PDFs were saved into. Kept non-null for the existing schema. */
    @Column(nullable = false, length = 1000)
    private String pdfPath;

    /** How many PDFs were uploaded in this request. */
    private Integer totalFiles;

    /** How many cheques resulted (== totalFiles unless some PDF had extra pages). */
    @Column(nullable = false)
    private int totalCheques;

    /** The pool size this batch actually ran with — from config/ocr-config.properties. */
    private Integer workerThreads;

    private Integer processedCount;
    private Integer failedCount;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.PROCESSING;

    @Column(nullable = false, updatable = false)
    private Instant submittedAt = Instant.now();

    private Instant completedAt;

    private Double processingTimeSeconds;
}
