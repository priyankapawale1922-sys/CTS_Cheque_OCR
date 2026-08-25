package com.bank.checkocr.controller;

import com.bank.checkocr.config.OcrWorkerPoolConfig.OcrPoolLimits;
import com.bank.checkocr.dto.Dtos;
import com.bank.checkocr.service.ChequeProcessingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Send MANY cheques in a single request — one cheque per file (PDF or image),
 * the file name being that cheque's unique identifier. Two endpoints over the
 * same engine:
 *
 *   POST /api/cheques/process          blocks, then returns one combined JSON.
 *                                      Simplest to call from curl/Postman.
 *   POST /api/cheques/process/stream   returns NDJSON — one line per cheque, the
 *                                      moment that cheque finishes. What the UI
 *                                      uses so rows appear live.
 *
 * Same worker pool, same results either way.
 *
 * Cheques arrive one of two ways, and either is fine:
 *   files=@...        the files themselves, uploaded
 *   folderPath=...    a folder ON THIS MACHINE; every cheque directly inside
 *                     it is picked up, nothing uploaded
 *
 * Both endpoints also accept an optional "workerThreads" form field — how many
 * cheques to OCR at once, chosen by the user in the UI. Omit it and the
 * configured default applies, so existing callers are unaffected.
 */
@Slf4j
@RestController
@RequestMapping("/api/cheques")
@RequiredArgsConstructor
public class ChequeProcessController {

    private final ChequeProcessingService chequeProcessingService;
    private final ObjectMapper objectMapper;
    private final OcrPoolLimits ocrPoolLimits;

    /**
     * What the UI needs to build its own controls: the "parallel files" default
     * and ceiling, the batch limit, and the file types to accept. Served rather
     * than hardcoded in the page so the browser can never offer a setting the
     * server would refuse.
     */
    @GetMapping("/config")
    public Dtos.UiConfig config() {
        return new Dtos.UiConfig(
                ocrPoolLimits.defaultSize(),
                ocrPoolLimits.maxSize(),
                chequeProcessingService.maxCheques(),
                ChequeProcessingService.acceptedExtensions());
    }

    /**
     * "files" is the parameter to use. "file" is still accepted so older
     * single-upload clients keep working, and both may be sent together.
     */
    @PostMapping(value = "/process", consumes = "multipart/form-data")
    public ResponseEntity<Dtos.ProcessBatchResponse> process(
            @RequestParam(value = "files", required = false) MultipartFile[] files,
            @RequestParam(value = "file", required = false) MultipartFile[] legacySingle,
            @RequestParam(value = "folderPath", required = false) String folderPath,
            @RequestParam(value = "workerThreads", required = false) Integer workerThreads) throws Exception {

        return ResponseEntity.ok(
                chequeProcessingService.processBatch(collect(files, legacySingle), folderPath, workerThreads));
    }

    /**
     * Newline-delimited JSON: a "batch" line, then one "cheque" line per result
     * as it lands, then a "done" line with the totals.
     *
     * prepare() runs HERE, on the request thread, before the streaming body is
     * handed back — the uploaded multipart data is only valid for the duration
     * of the request, so the files must be on disk before we return. Validation
     * errors therefore still surface as a normal 400 via the exception handler.
     */
    @PostMapping(value = "/process/stream", consumes = "multipart/form-data")
    public ResponseEntity<StreamingResponseBody> processStream(
            @RequestParam(value = "files", required = false) MultipartFile[] files,
            @RequestParam(value = "file", required = false) MultipartFile[] legacySingle,
            @RequestParam(value = "folderPath", required = false) String folderPath,
            @RequestParam(value = "workerThreads", required = false) Integer workerThreads) throws Exception {

        ChequeProcessingService.Prepared prepared =
                chequeProcessingService.prepare(collect(files, legacySingle), folderPath, workerThreads);

        StreamingResponseBody body = (OutputStream out) -> {
            Writer writer = new OutputStreamWriter(out, StandardCharsets.UTF_8);
            try {
                chequeProcessingService.runStreaming(prepared, event -> {
                    writer.write(objectMapper.writeValueAsString(event));
                    writer.write("\n");
                    writer.flush();   // push each line out now, not at the end
                });
            } catch (IOException ex) {
                // Client navigated away or closed the tab mid-batch. The workers
                // keep going and every result is still saved to H2.
                log.info("Streaming client for batch {} disconnected: {}",
                        prepared.batchId(), ex.getMessage());
            }
        };

        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/x-ndjson"))
                .header("Cache-Control", "no-cache")
                .header("X-Accel-Buffering", "no")   // stops proxies holding the stream back
                .body(body);
    }

    private List<MultipartFile> collect(MultipartFile[] files, MultipartFile[] legacySingle) {
        List<MultipartFile> uploads = new ArrayList<>();
        if (files != null) uploads.addAll(List.of(files));
        if (legacySingle != null) uploads.addAll(List.of(legacySingle));
        return uploads;
    }
}
