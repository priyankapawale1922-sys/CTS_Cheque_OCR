package com.bank.checkocr.repository;

import com.bank.checkocr.entity.Batch;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface BatchRepository extends JpaRepository<Batch, Long> {

    /** Newest first — the batch the operator just ran is the one they want. */
    List<Batch> findAllByOrderByIdDesc();

    Optional<Batch> findByBatchId(String batchId);
}
