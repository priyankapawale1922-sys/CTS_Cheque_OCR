package com.bank.checkocr.controller;

import com.bank.checkocr.dto.QueryDtos;
import com.bank.checkocr.service.ChequeQueryService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.time.Duration;
import java.util.List;

/**
 * The read half of the API, added for the CTS verification screen. Sits on the
 * same /api/cheques prefix as the processing endpoints so the UI has one base
 * URL and one proxy rule.
 *
 *   GET   /api/cheques/batches                                  BatchListView
 *   GET   /api/cheques/batches/{batchId}                        PdfListView + BatchStats
 *   GET   /api/cheques/batches/{batchId}/cheques/{chequeId}     ChequeArea + AccountFields
 *   GET   .../cheques/{chequeId}/image                          ChequeViewer  (PNG)
 *   GET   .../cheques/{chequeId}/file                           download the original
 *   PATCH .../cheques/{chequeId}                                useAccountNumber submit
 *
 * All of these are additive. POST /process and POST /process/stream are not
 * changed by any of this.
 */
@RestController
@RequestMapping("/api/cheques")
@RequiredArgsConstructor
public class ChequeQueryController {

    private final ChequeQueryService chequeQueryService;

    @GetMapping("/batches")
    public List<QueryDtos.BatchSummaryDto> batches() {
        return chequeQueryService.listBatches();
    }

    @GetMapping("/batches/{batchId}")
    public QueryDtos.BatchDetailDto batch(@PathVariable String batchId) {
        return chequeQueryService.batchDetail(batchId);
    }

    @GetMapping("/batches/{batchId}/cheques/{chequeId}")
    public QueryDtos.ChequeDetailDto cheque(@PathVariable String batchId,
                                            @PathVariable String chequeId) {
        return chequeQueryService.cheque(batchId, chequeId);
    }

    /**
     * scale is the render zoom handed to PyMuPDF. 2.5 matches what the OCR
     * path itself renders at, so what the operator sees is what the engine
     * read — deliberately the default rather than something prettier.
     *
     * The response is cacheable because a stored cheque page never changes
     * once written; without it every zoom click in ChequeViewer would re-render
     * the page server-side.
     */
    @GetMapping("/batches/{batchId}/cheques/{chequeId}/image")
    public ResponseEntity<byte[]> image(@PathVariable String batchId,
                                        @PathVariable String chequeId,
                                        @RequestParam(defaultValue = "2.5") double scale) {
        byte[] png = chequeQueryService.renderImage(batchId, chequeId, clampScale(scale));
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_PNG)
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .body(png);
    }

    @GetMapping("/batches/{batchId}/cheques/{chequeId}/file")
    public ResponseEntity<byte[]> file(@PathVariable String batchId,
                                       @PathVariable String chequeId) throws IOException {
        ChequeQueryService.StoredFile stored = chequeQueryService.originalFile(batchId, chequeId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(stored.contentType()))
                .header("Content-Disposition",
                        ContentDisposition.inline().filename(stored.fileName()).toString())
                .body(stored.bytes());
    }

    @PatchMapping("/batches/{batchId}/cheques/{chequeId}")
    public QueryDtos.ChequeDetailDto verify(@PathVariable String batchId,
                                            @PathVariable String chequeId,
                                            @RequestBody QueryDtos.VerifyChequeRequest body) {
        return chequeQueryService.verify(batchId, chequeId,
                body.getVerifiedAccountNumber(), body.getVerifiedBy());
    }

    /**
     * A render at scale 20 is ~64x the pixels of one at 2.5 and would sit in
     * Java heap as a byte[]. Clamped rather than rejected, for the same reason
     * workerThreads is clamped rather than rejected.
     */
    private double clampScale(double requested) {
        return Math.max(0.5, Math.min(requested, 6.0));
    }
}
