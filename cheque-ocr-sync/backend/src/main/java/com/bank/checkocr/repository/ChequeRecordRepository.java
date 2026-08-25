package com.bank.checkocr.repository;

import com.bank.checkocr.entity.ChequeRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface ChequeRecordRepository extends JpaRepository<ChequeRecord, Long> {

    /** Insertion order == the order the files were uploaded, which is what the response should show. */
    List<ChequeRecord> findByBatchIdOrderByIdAsc(String batchId);

    List<ChequeRecord> findByBatchIdOrderByPageNumberAsc(String batchId);

    Optional<ChequeRecord> findByBatchIdAndChequeId(String batchId, String chequeId);

    /**
     * Just the two columns the batch-list totals need, for every batch at once.
     *
     * The batch list shows an amount per batch, and amountInFigures is a
     * per-cheque string. Loading whole ChequeRecord entities for every batch to
     * add up one field would pull every OCR field and error message across with
     * them; this projection is two small columns per row instead. The summing
     * happens in Java because the column is text ("1,23,456.00"), which no
     * portable SQL SUM() can add up.
     */
    @Query("select r.batchId, r.amountInFigures from ChequeRecord r where r.amountInFigures is not null")
    List<Object[]> findAmountFigures();
}
