# CTS Cheque OCR — Complete Technical Specification and ServiceNow Port

Derived by reading every source file in `cts-cheque-ocr-integrated`. Every statement below is
taken from the code, not inferred. File and line references are to the original project.

---

# 1. CURRENT PROJECT UNDERSTANDING

## 1.1 What the application does

A **Cheque Truncation System (CTS) clearing-verification tool** for an Indian bank. It replaces the
screen `Signature Verification → Level 1 → Full A/C No Data Entry`.

An operator submits many cheques at once (one cheque per file, PDF or image). The system:

1. Saves every file to `storage/<batchId>/`
2. Counts pages per file (a multi-page PDF becomes several cheques)
3. Creates one database row per cheque **before any OCR runs**, with its identity fixed
4. OCRs the cheques **N at a time** on a fixed-size worker pool
5. Extracts **five fields**, each with **its own independent confidence**
6. Flags cheques needing human review, with **specific named reasons**
7. Lets an operator view the cheque image and **confirm the account number**
8. Stores that confirmation **beside** the OCR value, never over it

The purpose of the whole system is to **measure how accurate the OCR engine is on real cheques**.
Every unusual design decision follows from that single goal.

## 1.2 The five extracted fields

| Field | Type stored | Example |
|---|---|---|
| `accountNumber` | String | `"50100234567890"` |
| `accountHolderName` | String | `"AARAV AGARWAL"` |
| `chequeDate` | **String, not a date** | `"05/04/2019"` |
| `amountInWords` | String (max 500) | `"Four Thousand Five Hundred Only"` |
| `amountInFigures` | **String, not a number** | `"4,500.00"`, `"Rs. 4500/-"` |

Each carries a separate `*ConfidencePercent` (0–100, 1 decimal place). **There is no blended score
anywhere in the system and one must never be added.**

## 1.3 Three processes

| Tier | Technology | Port | Role |
|---|---|---|---|
| `CTS-Application` | React 19 + TypeScript + Vite | 5173 | Operator UI |
| `cheque-ocr-sync/backend` | Spring Boot 3.3.2, Java 17 | 8080 | Orchestration, batching, worker pool, persistence |
| `cheque-ocr-sync/ocr-service` | FastAPI + PaddleOCR 2.7.3, Python 3.11 | 8000 | Rendering, OCR, field extraction |

The backend and OCR service **share a filesystem**. The backend writes each cheque once and passes
the **absolute local path**; the OCR service opens that path in its own process. Bytes are never
re-uploaded between tiers.

---

# 2. COMPLETE ARCHITECTURE

## 2.1 Component diagram

```
 ┌──────────────────────────────────────────────────────────────┐
 │ CTS-Application (React, :5173)                                │
 │  api/client.ts ── every fetch call, BASE = "" (same-origin)   │
 │  api/adapters.ts ── backend DTO -> UI types                   │
 │  hooks/useChequeBatches.ts, useAccountNumber.ts               │
 └───────────────────────────┬──────────────────────────────────┘
                             │ /api proxied by Vite -> :8080
 ┌───────────────────────────▼──────────────────────────────────┐
 │ Spring Boot backend (:8080)                                   │
 │                                                               │
 │  ChequeProcessController      ChequeQueryController           │
 │      │ POST /process              │ GET /batches              │
 │      │ POST /process/stream       │ GET /batches/{id}         │
 │      │ GET  /config               │ GET .../cheques/{id}      │
 │      │                            │ GET .../image, /file      │
 │      │                            │ PATCH .../cheques/{id}    │
 │      ▼                            ▼                           │
 │  ChequeProcessingService      ChequeQueryService              │
 │      │  prepare()                 │ listBatches/batchDetail   │
 │      │  processBatch()            │ verify()                  │
 │      │  runStreaming()            │ renderImage/originalFile  │
 │      │  processOneCheque()        │ parseAmount()             │
 │      ▼                            ▼                           │
 │  OcrWorkerPoolConfig          OcrServiceClient (WebClient)    │
 │   fixed pool, N threads        /pool/ensure /pdf/page-count   │
 │                                /ocr/page   /render/page       │
 │      ▼                            ▼                           │
 │  BatchRepository / ChequeRecordRepository -> H2 (file)        │
 └───────────────────────────┬──────────────────────────────────┘
                             │ HTTP JSON + shared filesystem paths
 ┌───────────────────────────▼──────────────────────────────────┐
 │ FastAPI OCR service (:8000)                                   │
 │  main.py  ── 5 endpoints, thin                                │
 │  process_pool.py ── N worker PROCESSES + concurrency gate     │
 │  ocr_worker.py   ── one PaddleOCR engine per process          │
 │      render_page -> preprocess_for_ocr -> engine.ocr()        │
 │                  -> extract_fields()                          │
 │  extractor.py    ── all field heuristics (pure text)          │
 │  pdf_utils.py    ── PyMuPDF (PDF) / PIL (images)              │
 │  preprocess.py   ── upscale, grayscale, autocontrast          │
 │  config.py       ── reads config/ocr-config.properties        │
 └──────────────────────────────────────────────────────────────┘
```

## 2.2 End-to-end execution flow (submission)

```
POST /api/cheques/process/stream  (multipart: files / folderPath / workerThreads)
  │
  ├─ ChequeProcessController.processStream()
  │    calls prepare() ON THE REQUEST THREAD (multipart data dies with the request)
  │
  ├─ ChequeProcessingService.prepare()
  │    1. Collect IncomingFile list
  │         UploadedFile  -> will be written into the batch folder
  │         FolderFile    -> already on disk, read where it lies (NOT copied)
  │    2. Reject if empty; reject if count > maxCheques (unless maxCheques <= 0)
  │    3. poolSize = ocrPoolLimits.clamp(requestedThreads)   [server-side clamp]
  │    4. granted = ocrServiceClient.ensureEnginePool(poolSize)
  │         if 0 < granted < poolSize  ->  poolSize = granted   [Python has final say]
  │    5. executor = Executors.newFixedThreadPool(poolSize, "ocr-worker-N")
  │
  ├─ prepareWithPool()
  │    6. batchId = "BATCH-" + %03d of ++batchCounter
  │    7. batchDir = <cheque.storage.dir | ./storage>/<batchId>  (absolute, created)
  │    8. For each file: chequeIdBase = unique(baseName), validate extension,
  │       materialize -> SavedUpload(originalName, chequeIdBase, path, saveError)
  │       A save failure is recorded, NOT thrown  [one bad file must not sink 249]
  │    9. Page counts IN PARALLEL on the same pool (CompletableFuture per file)
  │   10. One ChequeRecord per PAGE:
  │         page 1      -> chequeId = base
  │         page 2..n   -> chequeId = base + "_p%03d"
  │       Identity assigned BEFORE OCR. A worker only ever updates its own row.
  │   11. Save Batch + all ChequeRecords (status PENDING, or OCR_FAILED if unreadable)
  │
  ├─ runStreaming(prepared, sink)
  │   12. emit StreamStart {type:"batch", totalFiles, totalCheques, workerThreads}
  │   13. Pre-failed rows go straight onto the finished queue
  │   14. For each record to OCR: CompletableFuture.runAsync(processOneCheque, executor)
  │         -> exactly poolSize run at once; the rest queue
  │   15. Main thread drains LinkedBlockingQueue, emits StreamCheque per result
  │   16. finish() -> emit StreamDone
  │
  └─ finally: executor.shutdown()   [not shutdownNow: in-flight cheques still persist]
```

## 2.3 Per-cheque flow (`processOneCheque`)

```
thread = "ocr-worker-K"
 ├─ load ChequeRecord by (batchId, chequeId)   [if missing: log error, return]
 ├─ status = PROCESSING, workerThreadName = thread, ocrStartTime = now  -> SAVE
 ├─ try:
 │    OcrServiceClient.ocrPage(pdfPath, pageNumber)  -> POST :8000/ocr/page
 │      Python: gate.slot() -> executor.submit(run_page) in a worker PROCESS
 │        render_page(path, page, scale=2.5)
 │        extra_scale = 2.0 if image else 1.0
 │        preprocess_for_ocr(image, extra_scale)
 │        engine.ocr(image, cls=True) -> [(text, confidence), ...]
 │        raw_text = "\n".join(texts)
 │        extract_fields(raw_text, confidences)
 │      returns 5 values + 5 OCR confidences + needsReview + reasons
 │    copy all 10 values onto the record
 │    amountInWords truncated to 500; reviewReasons joined "; " truncated to 1000
 │    status = PROCESSED, ocrEndTime, ocrDurationMs
 ├─ catch (ANY exception):
 │    status = OCR_FAILED, errorMessage = ex.getMessage(), needsReview = true
 │    ocrEndTime, ocrDurationMs still set
 │    [the exception is swallowed here — the batch always completes]
 └─ SAVE
```

## 2.4 Batch completion (`finish`)

```
processingTimeSeconds = (now - batchStart) / 1000
throughput            = totalCheques / max(processingTimeSeconds, 0.001)
results               = findByBatchIdOrderByIdAsc(batchId)   [upload order]
processed             = count(status == PROCESSED)
failed                = results.size() - processed           [everything else is failed]
batch.status          = COMPLETED, completedAt, processingTimeSeconds,
                        processedCount, failedCount
```

Both `processingTimeSeconds` and `throughputChequesPerSec` are rounded to 2 decimals.

---

# 3. COMPLETE FILE-BY-FILE BREAKDOWN

## 3.1 Backend — Java (16 files)

| File | Responsibility |
|---|---|
| `CheckOcrApplication.java` | `@SpringBootApplication` entry point. Nothing else. |
| `entity/Batch.java` | One row per submission. Enum `Status {PROCESSING, COMPLETED}`. Fields: id, batchId (unique, non-updatable), sourceFileName, pdfPath (folder, len 1000), totalFiles, totalCheques, workerThreads, processedCount, failedCount, status, submittedAt (default now, non-updatable), completedAt, processingTimeSeconds. |
| `entity/ChequeRecord.java` | One row per cheque. Unique constraint **(batchId, chequeId)**. Enum `Status {PENDING, PROCESSING, PROCESSED, OCR_FAILED}`. 5 value+confidence pairs, needsReview, reviewReasons (len 1000, semicolon-joined), errorMessage, verified* trio, workerThreadName, ocrStartTime/EndTime/DurationMs. |
| `dto/Dtos.java` | `FieldResult` (value + confidencePercent; **confidence forced null when value is null**, rounded to 2dp). `ChequeResultDto` (**only** accountNumber + accountHolderName). `ProcessBatchResponse`. `UiConfig` record. Stream records `StreamStart/StreamCheque/StreamDone` with `getType()` → `"batch"/"cheque"/"done"`. |
| `dto/QueryDtos.java` | Read-side. `BatchSummaryDto` (+ nullable `totalAmountInFigures`). `ChequeDetailDto` (**all five** fields, reviewReasons split on `;`, verified trio, server-built URL-encoded `imageUrl`/`fileUrl`). `BatchDetailDto`. `VerifyChequeRequest`. |
| `repository/BatchRepository.java` | `findAllByOrderByIdDesc()`, `findByBatchId()`. |
| `repository/ChequeRecordRepository.java` | `findByBatchIdOrderByIdAsc()`, `findByBatchIdOrderByPageNumberAsc()`, `findByBatchIdAndChequeId()`, and JPQL `findAmountFigures()` returning only `(batchId, amountInFigures)` pairs. |
| `service/ChequeProcessingService.java` | **The core.** ~713 lines. prepare / prepareWithPool / processBatch / runStreaming / finish / processOneCheque, plus folder scanning, ID generation, helpers. |
| `service/ChequeQueryService.java` | Read side + `verify()` + `parseAmount()`. Never touches the OCR pool. |
| `service/OcrServiceClient.java` | WebClient wrapper: `ensureEnginePool` (never throws), `getPageCount`, `ocrPage`, `renderPage`. `OcrPageResult` DTO. `OcrServiceException`. |
| `config/OcrWorkerPoolConfig.java` | `OcrPoolLimits(defaultSize, maxSize)` with `clamp()`; `OcrWorkerPoolFactory` creating `Executors.newFixedThreadPool(n)` with threads named `ocr-worker-1..N` **restarting at 1 each batch**. Validation + fallbacks (4 / 8). |
| `config/WebClientConfig.java` | Connection pool 50, connect timeout 10 s, **response timeout 2 minutes**, in-memory codec limit **32 MB**. |
| `config/WebCorsConfig.java` | `/api/**`, origins from `cts.ui.allowed-origins`, methods GET/POST/PATCH/PUT/DELETE/OPTIONS, maxAge 3600, credentials off. |
| `exception/GlobalExceptionHandler.java` | `IllegalArgumentException`→400, `MaxUploadSizeExceededException`→413, `OcrServiceException`→502, `Exception`→500 "Unexpected server error". Body always `{timestamp, status, error}`. |
| `controller/ChequeProcessController.java` | `/config`, `/process`, `/process/stream`. Merges `files` + legacy `file`. Writes NDJSON with flush per line. Catches client disconnect and logs it. |
| `controller/ChequeQueryController.java` | 6 read/write endpoints. `clampScale()` → **0.5 to 6.0**. Image cached `private, max-age=1h`. |

## 3.2 OCR service — Python (10 files)

| File | Responsibility |
|---|---|
| `main.py` | FastAPI app. Startup warms the pool. 5 endpoints. `_pct()` converts 0–1 → 0–100 rounded 1dp, **0.0 when None**. Logging re-forced after uvicorn overrides it. |
| `app/config.py` | Parses `config/ocr-config.properties` (walks up 5 parents, then cwd, `OCR_CONFIG_FILE` first). `resolve_pool_size`, `native_threads`, `max_pool_size`, `max_cheques`. `apply_native_thread_limits()` sets OMP/MKL/OPENBLAS/NUMEXPR/CPU_NUM **before paddle imports**. |
| `app/process_pool.py` | `OcrProcessPool` over `ProcessPoolExecutor(max_workers=max_pool_size, mp_context="spawn")`. `_ConcurrencyGate` = resizable semaphore that **only widens**. `ensure(n)` grows workers and blocks until ready. `run_page` takes a gate slot. `BrokenExecutor` → rebuild pool. Timeouts: slot 120 s, task 300 s. |
| `app/ocr_worker.py` | Runs **inside** each worker process. `init_worker` builds one `PaddleOCR(use_angle_cls=True, lang="en", enable_mkldnn=False, use_gpu=False, ir_optim=False)` and increments a shared ready-counter. `hold_for_warmup` occupies a worker until `target` are ready. `run_page` = render → preprocess → ocr → extract, returning primitives only. |
| `app/extractor.py` | **All field heuristics.** Pure text in, structured fields out. No image, no paddle. ~618 lines of regexes and tiered rules. |
| `app/pdf_utils.py` | `IMAGE_EXTENSIONS`, `is_image_file`, `page_count` (PDF via fitz; images via PIL `n_frames`), `render_page` (fitz Matrix(scale,scale) → PNG; images decoded, multi-frame TIFF seek). |
| `app/preprocess.py` | `MAX_DIMENSION = 2800`. Upscale by `extra_scale` capped at 2800 and never downscaled, then grayscale, then `autocontrast`, returns numpy RGB. |
| `app/native_libs.py` | Windows DLL search directories, derived from the interpreter; `OCR_EXTRA_DLL_DIRS` for extras. |
| `app/engine_pool.py` | **DEAD CODE.** Nothing imports it — verified. It is the superseded thread-based design. **Do not port.** |
| `app/__init__.py` | Package marker. |

## 3.3 Frontend — the parts that define behaviour

| File | Responsibility |
|---|---|
| `src/api/client.ts` | All fetch calls. `BASE = import.meta.env.VITE_API_BASE ?? ""`. Error text taken from `body.error`, else status line. |
| `src/api/adapters.ts` | DTO → UI types. **`pending = max(0, totalCheques - processed - failed)`**. `formatAmount(null)` → `"—"`, else `en-IN` with 2 decimals. Failed cheque → `""` and `0` confidence. |
| `src/hooks/useAccountNumber.ts` | `sanitizeDigits` = strip non-digits, **slice to 20**. Copy sets full = ocr. Submit blocked when empty or already submitting. **On failure the tick is not shown**; error is surfaced and the form stays editable. Tick auto-clears after 1500 ms. |
| `src/data/chequeBatches.ts` | `confidenceLevel`: **≥95 high, ≥80 medium, else low**. `batchStatsFor` builds the four stat cards. |
| `src/config/clearing.ts` | `CLEARING_TYPE = "NON-CTS"`, `CYCLE_NO = "06"`, `OPERATOR_ID = "UAT0104"`. **No backend source exists for these.** |

---

# 4. COMPLETE BUSINESS LOGIC

## 4.1 Identity and ID generation

- `batchId` = `"BATCH-" + String.format("%03d", batchCounter.incrementAndGet())`.
  The counter is seeded at startup from `batchRepository.count()`.
  **Known weakness:** deleting rows makes it reissue an existing id. It is not a DB sequence.
- `chequeIdBase` = file name minus extension, with `[^a-zA-Z0-9._-]` → `_`, leading `_` stripped,
  blank → `"cheque"`. Duplicates within one request get `_2`, `_3`, …
- Page 1 keeps the base; later pages get `_p002`, `_p003`, …
- **Identity is assigned before OCR starts**, which is why results can never be attributed to the
  wrong cheque: a worker is handed one row and only ever updates that row.

## 4.2 Accepted input

`.pdf .png .jpg .jpeg .tif .tiff .bmp` — defined in **three places that must agree**:
`ChequeProcessingService.ACCEPTED_EXTENSIONS`, `pdf_utils.IMAGE_EXTENSIONS`, and the UI accept list.

Folder input: **top level only, not recursive**, sorted by name for reproducible ordering,
non-cheque files silently skipped, empty result is an error naming what was looked for.

## 4.3 Concurrency — the exact model

**Java side.** `Executors.newFixedThreadPool(poolSize)`, created **per batch**, shut down in a
`finally`. Threads named `ocr-worker-1..N`, numbering restarting each batch. Exactly `poolSize`
cheques are in OCR at any instant; the rest queue. The pool never grows or shrinks mid-batch.

**Size resolution, in order:**
1. `requestedThreads` from the request (may be absent)
2. `OcrPoolLimits.clamp()` → `null ? defaultSize : max(1, min(requested, maxSize))`
3. `POST :8000/pool/ensure {size}` → if `0 < granted < poolSize`, **poolSize = granted**

**Python side.** Workers are **PROCESSES, not threads**, because PaddleOCR does not release the
GIL. Measured on an 8-core box, 20 cheques:

| Configuration | Time | Cores busy |
|---|---|---|
| 4 engines across threads | 67.0 s | 0.79 / 8 |
| 1 process, 8 native threads | 38.2 s | — |
| **4 processes × 2 native threads** | **25.6 s** | 4.97 / 8 |
| 4 processes × 8 native threads | 42.1 s | oversubscribed |

Rule: `pool-size × native.threads ≤ CPU cores`. Memory ≈ **0.61 GB per worker process**.
The concurrency gate **only ever widens** — narrowing it under a running batch would stall it.

## 4.4 Confidence — how it is produced

`confidencePercent` is **PaddleOCR's character-recognition score for the line the field was read
from**, `round(value * 100, 1)`. It is **not** the extraction tier score.

- `0.0` when the field was not found (Python side)
- The Java/DTO layer then forces `confidencePercent` to **null whenever `value` is null**

**The one deliberate exception:** when the holder name comes from the best-effort tier, the raw
score is multiplied by **0.4** (`BEST_EFFORT_CONF_SCALE`). Rationale from the code: PaddleOCR rated
`"SUERASHSHVEAS"` (actually `"SUBHASHISH VYAS"`) at 88.4% — it is confident about characters it read
**wrongly**. Publishing 88% beside a wrong name is worse than publishing nothing.

**Extraction tier scores** (internal, used only for `needsReview`):

| Field | Tiers |
|---|---|
| accountNumber | label+value same line **0.85** · label alone, value within 2 lines **0.80** · longest bare 9–18 digit run **0.50** |
| holderName | explicit label **0.85** · signature block ±3 lines **0.70** · `For <NAME>` line **0.70** · blind scan **0.45** · best-effort single token **0.20** |
| chequeDate | separated form **0.80** · boxed 8 digits **0.60** · bare 8 digits **0.50** |
| amountInWords | `Rupees…Only` **0.75** · nearby `only` **0.35** · stripped `Rupees` line **0.25** · scale-word search **0.40** |
| amountInFigures | last currency-shaped match **0.75** |

## 4.5 Account number extraction — exact algorithm

```
1. For each line: ACCOUNT_LABEL_RE = (a/?c\.?\s*no\.?|account\s*no\.?|acct\.?\s*no\.?)\s*[:\-]?\s*([0-9Xx*\s]{6,20})
   -> strip [^0-9Xx*] from the capture; conf 0.85; ocrConf = that line. STOP.

2. Else for each line matching ACCOUNT_LABEL_ANY_RE (label only, no value):
     look at the next ACCOUNT_VALUE_LOOKAHEAD = 2 lines
     skip any line that looks_like_micr_band()
     first BARE_ACCOUNT_RE = \b(\d{9,18})\b match wins
   -> conf 0.80; ocrConf = the line the NUMBER was on (not the label). STOP.

3. Else scan all lines, skipping MICR bands, and take the LONGEST \b\d{9,18}\b run.
   -> conf 0.50; ocrConf = that line.
```

**MICR exclusion** (`looks_like_micr_band`): a line with **no letters** whose digit count is
**≥ 17** (`MICR_MIN_DIGITS`). The threshold is 17 and not lower because 15- and 16-digit account
numbers are genuinely issued. Without this rule the band `56024002206942330` (17 digits) beat the
real 14-digit account number purely on length.

The 9-digit floor is what stops a boxed date (`05042019`, 8 digits) or a short branch code being
taken as the account number just because it followed the label.

## 4.6 Account-holder-name extraction — exact algorithm

Blocked first: `payee_line_indexes()` = every line matching `^\s*pay\b` **and the line after it**.

```
1.  NAME_LABEL_RE with value on the same line          -> conf 0.85
1b. NAME_LABEL_ANY_RE, value within next 2 lines       -> conf 0.85
2.  SIGN_CONTEXT_RE line, check offsets 0,-1,+1,-2,+2,-3,+3 -> conf 0.70
2b. A line starting "For " (FOR_HOLDER_RE)             -> conf 0.70
3.  Blind scan, first line that survives cleaning      -> conf 0.45
4.  Best effort, scanning from the BOTTOM UP           -> conf 0.20, ocrConf *= 0.4
```

**`clean_name_candidate()` — the rejection pipeline, in order:**

1. Drop parentheticals `\([^)]*\)?` — `"PRIYA TRIAL (fictional name)"` → `"PRIYA TRIAL"`
2. Remove sign context (`please sign|authorised|authorized|signatory`)
3. Strip `^for\s+` **as a prefix only, once** — so `"For ACME LTD"` → `"ACME LTD"` but
   `"FOR SOFTWARE TESTING ONLY"` still dies on `software`/`testing`/`only`
4. Strip leading/trailing non-letters, collapse whitespace
5. **Reject** if the line matches `^\s*pay\b`, `BANK_KEYWORDS`, or `DATE_RE`
6. **Reject** if `HARD_NON_NAME_RE` matches anywhere — English function words plus document
   vocabulary (`for the and or of to at by on in with only not all any per this that software
   testing negotiable instrument bearer rupees payable clearing transfer branch signatory signature
   sign signed account acc holder name date amount cheque check bank ltd limited drawee drawer payee
   micr ifsc valid upto until crossed order`)
7. **Reject only if EVERY token** matches `SOFT_DESCRIPTOR_RE` (`specimen sample void cancelled
   duplicate copy original dummy fictional fake demo mockup placeholder practice trial test example
   data`) — so `"SPECIMEN COPY"` is rejected but `"NEHA DUMMY"` survives
8. Shape test `NAME_LIKE_RE` — 2 to 4 tokens, **case-sensitive**, each Title Case or ALL CAPS,
   allowing `.` `&` `'` `-` because holders are often companies (`R&D LABS`, `ST. MARY'S TRUST`,
   `COWRKS RAIDURG-SKYVIEW`)
9. **Reject** unless at least one token has ≥ 3 letters (stops `"A B"`)

**Best-effort tier (4):** `^[A-Za-z]{5,20}$`, scanned bottom-up (the signature block is the lowest
printed thing above the MICR band). Rejects `^[DMY]+$` (the `DDMMYYYY` date template), MICR bands,
bank keywords, hard non-names, and soft descriptors. Sets `holder_best_effort = True`.

## 4.7 Date extraction

1. `DATE_RE` — `\b(\d{1,2}[/\-.\s]\d{1,2}[/\-.\s]\d{2,4}|\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2})\b` → 0.80
2. `BOXED_DATE_RE` — 8 space-separated digits; accepted only if `dd ≤ 31 and mm ≤ 12`;
   formatted `dd/mm/yyyy` → 0.60
3. `BARE_8DIGIT_RE` — accepted only if `1 ≤ dd ≤ 31`, `1 ≤ mm ≤ 12`, `1990 ≤ yyyy ≤ 2099` → 0.50

Stored **as a string**, never parsed to a date type.

## 4.8 Amount extraction

**In words:** `(?:rupees|inr)\s+(.+?)(?:\s+only\b|$)` → collapse spaces, append `" Only"`, 0.75.
Fallbacks as listed in 4.4, ending with `NUM_WORD_RE` scale-word search (`Lakh|Lac|Thousand|Hundred|
Crore|Million`) which may append a short following line.

**In figures:** `AMOUNT_NUMERIC_RE` collects every match on every line; **the LAST one wins**, then
`normalize_indian_amount()`.

**`normalize_indian_amount`** rebuilds grouping from **group lengths, not from OCR's punctuation**
(OCR swaps `,` and `.` freely): split on `[.,]`, then the last group joins with `.` if it is exactly
2 digits, otherwise `,`; any trailing `/`, `-`, `~` is preserved.

## 4.9 The amount parser (Java, batch totals) — a documented trap

`ChequeQueryService.parseAmount()`:

```
1. Strip everything except [0-9.,]
2. Remove ALL commas  (en-IN: a comma always groups, never decimalises)
3. If several dots remain, the LAST is the decimal point; earlier ones are misread grouping
   "1.234.00" -> "1234.00"
4. Strip LEADING dots   ("Rs. 4500/-" cleans to ".4500" which would parse as 0.45)
5. Strip a trailing dot
6. Empty or unparseable -> NULL, never 0.0
```

`totalAmountInFigures` is the sum of every parseable value, or **null when nothing parsed**. The UI
renders null as `"—"`. "No cheque had a readable amount" and "the amounts total zero" are different
facts.

## 4.10 needsReview and the exact reason strings

`needs_review = len(reasons) > 0`. Reasons, verbatim:

- `account number low confidence or missing` — no value **or** tier confidence `< 0.55`
- `account holder name missing`
- `account holder name is a rough read from a low-quality image — characters are likely wrong, verify against the cheque`
- `date missing`
- `amount in words missing`
- `amount in figures missing`

Stored semicolon-joined (`"; "`), truncated to 1000 chars, split back on `;` for the API.

## 4.11 Verification

```
PATCH .../cheques/{chequeId}   { verifiedAccountNumber, verifiedBy }

if verifiedAccountNumber is null or blank -> 400 "verifiedAccountNumber is required"
verifiedAccountNumber = trim(value)
verifiedBy            = blank ? "operator" : trim(value)
verifiedAt            = now
needsReview           = false
accountNumber         = UNCHANGED
```

## 4.12 Error and failure handling

| Layer | Behaviour |
|---|---|
| Bad file save | Recorded as `saveError`, becomes an `OCR_FAILED` row. Batch continues. |
| Page count fails | `"Could not read PDF: <msg>"` → `OCR_FAILED` row. Batch continues. |
| Zero pages | `"PDF has no pages"` → `OCR_FAILED` row. |
| OCR call fails | Caught **inside** `processOneCheque`. Row → `OCR_FAILED`, `errorMessage`, `needsReview = true`. **The batch always completes.** |
| Record vanished | Logged as error, cheque skipped. |
| Python worker dies | `BrokenExecutor` → pool rebuilt; **this** request fails, the next gets a healthy pool. |
| Client disconnects | Logged; workers continue; every result still persisted. |
| Unknown batch/cheque | `IllegalArgumentException` → 400. |

**There is no retry anywhere.** A failed cheque stays failed until the batch is re-run. This is
deliberate and must be preserved unless explicitly changed.

## 4.13 Logging

| Event | Format |
|---|---|
| Batch start | `BATCH START batchId= files= totalCheques= workerThreads=` |
| OCR start | `OCR START batchId= chequeId= page= thread= startTime=` |
| OCR end (ok) | `OCR END ... durationMs= status=PROCESSED accountNumberConf= accountHolderConf= dateConf= amountWordsConf= amountFiguresConf=` |
| OCR end (fail) | `OCR END ... status=OCR_FAILED error=` (WARN) |
| Batch complete | `BATCH COMPLETE batchId= totalCheques= processed= failed= workerThreads= processingTimeSeconds= throughputChequesPerSec=` |
| Verification | `CHEQUE VERIFIED batchId= chequeId= ocrRead= operatorConfirmed= by=` |
| Folder input | `FOLDER INPUT path= matched= file(s)` |

Confidences are logged to 1 decimal, `"n/a"` when null.

---

# 5. SERVICENOW MAPPING

## 5.1 The one thing that cannot be reproduced natively — read this first

> **CURRENT:** PaddleOCR 2.7.3 running on Python 3.11 in N spawned OS processes, each holding
> ~0.61 GB of model weights, driven by PyMuPDF rasterisation at scale 2.5.
>
> **SERVICENOW EQUIVALENT:** none. ServiceNow does not execute Python, cannot load native ML
> binaries, cannot spawn OS processes, and Rhino server-side JavaScript cannot rasterise a PDF.
> There is no configuration that makes PaddleOCR run inside the platform.
>
> **REQUIRED IMPLEMENTATION:** the raster→text step must come from one of these, and the choice is
> a decision the project owner must make:
>
> | Option | What it is | Consequence |
> |---|---|---|
> | **A. ServiceNow Document Intelligence** (recommended) | Platform capability that OCRs an attachment and returns text with per-value confidence | No external service. **Separately licensed.** Extraction heuristics still ported as a Script Include (§5.4). Confidence semantics differ from PaddleOCR, so absolute numbers will not match. |
> | **B. Keep the existing Python service, called over REST** | ServiceNow calls `/ocr/page` through IntegrationHub / MID Server | Byte-identical results. Contradicts "no separate external service". |
> | **C. Third-party OCR API** (Azure/Google/AWS) | REST call from a Script Include | External dependency, per-page cost, data leaves the bank. |
>
> **Everything else in this specification is reproducible in ServiceNow.** Only this one step is not.

## 5.2 Component mapping table

| Current component | ServiceNow component | Implementation details |
|---|---|---|
| `Batch` entity | Table `x_cts_cheque_batch` | Fields per §6.2. `batch_id` unique, read-only after insert. |
| `ChequeRecord` entity | Table `x_cts_cheque_record` | Reference to batch. Unique index on (batch, cheque_id) enforced by Business Rule (§5.5). |
| `BatchRepository` / `ChequeRecordRepository` | `GlideRecord` queries inside Script Includes | `orderByDesc('sys_created_on')` for batch list; `orderBy('sys_created_on')` for upload order. |
| `ChequeProcessingService.prepare()` | Script Include `ChequeBatchSubmitter` | Runs synchronously on submit; creates batch + all cheque rows before any OCR. |
| `processOneCheque()` | Script Include `ChequeOcrProcessor.processOne(chequeSysId)` | Called by the worker job. Catches everything. |
| `extract_fields()` (extractor.py) | Script Include `ChequeFieldExtractor` | **Direct port.** Pure text → fields. All regexes translate to JS. |
| `parseAmount()` (Java) | Script Include `ChequeAmountParser` | Direct port, 6 steps, returns null not 0. |
| `normalize_indian_amount()` | Method on `ChequeFieldExtractor` | Direct port. |
| Fixed thread pool | **Scheduled Job workers + a claim Business Rule** | §5.3 |
| `OcrWorkerPoolConfig` limits | `sys_properties` | `x_cts_cheque.worker.pool_size` (4), `.max_pool_size` (8), `.batch.max_cheques` (0) |
| `config/ocr-config.properties` | `sys_properties` | Same names, same defaults, same clamp logic. |
| `POST /process`, `/process/stream` | Scripted REST API `cheque_process` | §6.4. Streaming NDJSON → **not supported**; see §5.6. |
| Read endpoints | Scripted REST API `cheque_query` | §6.4. Identical JSON shapes. |
| `GET .../image` | Attachment link + `sn_attachment` | The rendered PNG becomes an attachment on the cheque record; the API returns its sys_id URL. |
| `GET .../file` | Original attachment | Stored on the cheque record at submit. |
| `PATCH .../cheques/{id}` | Scripted REST PATCH + Business Rule | Business Rule enforces §5.5 rule 1. |
| `GlobalExceptionHandler` | Script Include `ChequeApiError` | Uniform `{timestamp, status, error}` body, same status codes. |
| React verification screen | UI Builder page / Workspace | §6.6 |
| SLF4J logging | `gs.info` / `gs.warn` with the same message formats | Keep the literal prefixes — they are how the batch is traced. |
| `engine_pool.py` | **Nothing — dead code, do not port** | Verified: no module imports it. |

## 5.3 CURRENT → SERVICENOW: the thread pool

> **CURRENT:** `Executors.newFixedThreadPool(N)` created per batch, threads named `ocr-worker-1..N`,
> exactly N cheques in OCR at any instant, the rest queued, pool shut down when the batch ends.
>
> **SERVICENOW EQUIVALENT:** ServiceNow has no user-controllable thread pool. The nearest faithful
> construct is **N concurrent Scheduled Job executions competing for work rows**, with the database
> enforcing the bound instead of an executor.
>
> **REQUIRED IMPLEMENTATION:**
>
> 1. Create **N Scheduled Jobs** named `CTS OCR Worker 1` … `CTS OCR Worker N`, where
>    N = `x_cts_cheque.worker.max_pool_size` (8). Each runs on a short interval.
> 2. Each job calls `ChequeOcrWorker.claimAndProcess(workerName)`.
> 3. **Claiming is the concurrency bound.** In one atomic step:
>    ```
>    gr = new GlideRecord('x_cts_cheque_record');
>    gr.addQuery('status', 'PENDING');
>    gr.addQuery('batch.status', 'PROCESSING');
>    gr.addQuery('batch.worker_threads', '>=', workerIndex);   // <-- the bound
>    gr.orderBy('sys_created_on');
>    gr.setLimit(1);
>    gr.query();
>    // then update status PENDING -> PROCESSING with an optimistic check
>    ```
>    A worker whose index exceeds the batch's `worker_threads` **finds nothing and idles**. That
>    reproduces "exactly `worker_threads` cheques at a time" without a thread pool.
> 4. `worker_thread_name` = `"ocr-worker-" + workerIndex` — preserving the existing log and UI value.
> 5. The optimistic update is mandatory: re-query the row, verify it is still `PENDING`, then set
>    `PROCESSING`. Two workers must never claim the same cheque.
>
> **What is preserved:** the bound, the per-batch sizing, the queueing, the worker naming, the
> guarantee that a worker only ever touches the row it claimed.
> **What differs:** work is pulled, not pushed; latency is the job interval rather than immediate
> dispatch. Do **not** replace this with a single sequential loop.

## 5.4 CURRENT → SERVICENOW: field extraction

> **CURRENT:** `extractor.py`, 618 lines of Python regex over OCR text lines plus a parallel array
> of per-line confidences.
>
> **SERVICENOW EQUIVALENT:** a Script Include, essentially one-to-one. The extractor touches no
> image, no model and no filesystem — it is pure string processing, so it ports cleanly.
>
> **REQUIRED IMPLEMENTATION:** port `ChequeFieldExtractor.extract(rawText, lineConfidences)`
> preserving every rule in §4.5–§4.10. JavaScript regex differences to handle:
> - Python `re.IGNORECASE` → JS `i` flag. **`NAME_LIKE_RE` and `NUM_WORD_RE` must stay
>   case-SENSITIVE** — that is what rejects lowercase OCR garbage.
> - Python `\b` and character classes behave the same; no lookbehind is used except the fixed-width
>   `(?<!\d)` in `AMOUNT_NUMERIC_RE`, which modern JS supports.
> - `re.sub(count=1)` → `String.replace(regex_without_g, ...)`.
> - Keep `MICR_MIN_DIGITS = 17`, `ACCOUNT_VALUE_LOOKAHEAD = 2`, `NAME_VALUE_LOOKAHEAD = 2`,
>   `BEST_EFFORT_CONF_SCALE = 0.4`, `MAX_DIMENSION = 2800` as named constants.

## 5.5 Business Rules required

| # | Rule | Table | When | Logic |
|---|---|---|---|---|
| 1 | **Never overwrite the OCR value** | cheque_record | before update | If `account_number` changed and the row is not being populated by OCR (`status != PROCESSING`), abort with an error. |
| 2 | **verified_by is server-side** | cheque_record | before update | Always set `verified_by = gs.getUserID()`. **Ignore any client-supplied value.** Closes the spoofing defect. |
| 3 | Verification side-effects | cheque_record | before update | When `verified_account_number` becomes non-empty: set `verified_at = now`, `needs_review = false`. |
| 4 | Unique cheque id | cheque_record | before insert | Abort if (batch, cheque_id) already exists. |
| 5 | Batch counters | cheque_record | after update (async) | Recompute `processed_count` and `failed_count` on the parent batch; when every row is terminal set `status = COMPLETED`, `completed_at`, `processing_time_seconds`. |
| 6 | Batch total amount | batch | on demand | `total_amount_in_figures` = sum of parsed amounts, **null when none parsed**. |

## 5.6 CURRENT → SERVICENOW: the NDJSON stream

> **CURRENT:** `POST /process/stream` holds one HTTP request open for the whole batch and writes
> `{"type":"batch"…}`, one `{"type":"cheque"…}` per result, then `{"type":"done"…}`, flushing each
> line, with Spring's async timeout set to `-1`.
>
> **SERVICENOW EQUIVALENT:** Scripted REST APIs cannot hold a streaming response open for an hour
> and cannot flush incrementally.
>
> **REQUIRED IMPLEMENTATION:** replace with submit-then-poll, preserving the same information:
> 1. `POST /api/x_cts/cheque/process` returns **immediately** with the `StreamStart` payload:
>    `{ "type": "batch", "batchId", "totalFiles", "totalCheques", "workerThreads" }`
> 2. The client polls `GET /api/x_cts/cheque/batches/{batchId}` on an interval of about
>    `totalCheques / workerThreads` seconds.
> 3. The batch response already carries `processedCount`, `failedCount` and every cheque's status,
>    so progress is fully derivable.
> 4. When `status == "COMPLETED"`, the `StreamDone` fields are all present on the batch record.
>
> **What is preserved:** every field, the same progress information, the same completion semantics.
> **What differs:** the client polls instead of reading a stream. This is the correct trade in
> ServiceNow and is not a loss of functionality.

## 5.7 CURRENT → SERVICENOW: files, paths and page counting

> **CURRENT:** files written to `storage/<batchId>/`, an **absolute path** stored per cheque, and
> `page_count()` via PyMuPDF / PIL `n_frames`.
>
> **SERVICENOW EQUIVALENT:** the ServiceNow **Attachment** table. There are no server paths.
>
> **REQUIRED IMPLEMENTATION:**
> - Each uploaded cheque becomes an attachment on its `x_cts_cheque_record` row.
>   `storage_path` becomes the attachment `sys_id`. **The shared-filesystem constraint disappears
>   entirely** — this is the one place the ServiceNow port is strictly better.
> - `page_number` is retained.
> - **Multi-page PDF splitting cannot be done in server-side JavaScript.** Options:
>   (a) Document Intelligence reports page count and per-page results — use it;
>   (b) require one cheque per file at intake and reject multi-page PDFs with a clear message.
>   **State which was chosen. Do not silently drop the multi-page rule.**
> - The image the operator sees: with Document Intelligence, display the original attachment. The
>   `scale=2.5` render exists so the operator sees the same pixels the engine read — if the OCR
>   engine changes, this guarantee changes with it and that must be stated in the UI.

## 5.8 Configuration mapping

| Current | ServiceNow `sys_properties` | Default |
|---|---|---|
| `ocr.worker.pool-size` | `x_cts_cheque.worker.pool_size` | `4` |
| `ocr.worker.max-pool-size` | `x_cts_cheque.worker.max_pool_size` | `8` |
| `ocr.batch.max-cheques` | `x_cts_cheque.batch.max_cheques` | `0` (no limit) |
| `ocr.native.threads` | **n/a** — no native engine to tune | — |
| `ocr.input.allowed-root` | **n/a** — no folder input in ServiceNow | — |
| Confidence bands 95/80 | `x_cts_cheque.confidence.high` / `.medium` | `95` / `80` |
| `CLEARING_TYPE` / `CYCLE_NO` | `x_cts_cheque.clearing.type` / `.cycle_no` | `NON-CTS` / `06` |

---

# 6. COMPLETE SERVICENOW IMPLEMENTATION PROMPT

*(Self-contained. Everything needed is below — no access to the original source is required.)*

## 6.1 What you are building

A scoped ServiceNow application, scope `x_cts_cheque`, that performs cheque OCR verification for an
Indian bank's CTS clearing workflow. Operators submit batches of cheque images; the system OCRs
five fields per cheque with an independent confidence for each, flags cheques needing review with
specific reasons, and lets an operator confirm the account number against the cheque image.

**The purpose of the system is to measure OCR accuracy against human confirmation.** Several rules
below exist only because of that, and each is marked. Do not optimise them away.

## 6.2 Tables

**`x_cts_cheque_batch`** — one row per submission

| Column | Type | Notes |
|---|---|---|
| `batch_id` | String(40), unique, read-only after insert | `BATCH-001`, zero-padded to 3 |
| `source_file_name` | String(255), mandatory | `chq_001.pdf (+249 more)` |
| `storage_path` | String(1000) | Attachment container reference |
| `total_files` | Integer | Files submitted |
| `total_cheques` | Integer, mandatory | Cheques produced (= total_files unless a PDF had extra pages) |
| `worker_threads` | Integer | Concurrency this batch runs with |
| `processed_count` | Integer | **Empty while PROCESSING** |
| `failed_count` | Integer | **Empty while PROCESSING** |
| `status` | Choice, mandatory | `PROCESSING`, `COMPLETED` |
| `submitted_at` | Date/Time, read-only after insert | |
| `completed_at` | Date/Time | |
| `processing_time_seconds` | Decimal | 2 dp |
| `total_amount_in_figures` | Decimal | **Nullable — see rule R3** |

**`x_cts_cheque_record`** — one row per cheque. Unique on (`batch_id`, `cheque_id`).

| Column | Type | Notes |
|---|---|---|
| `batch_id` | Reference → batch, mandatory | |
| `cheque_id` | String(100), mandatory | File name minus extension |
| `source_file_name` | String(255) | Exactly as received |
| `storage_path` | String(1000) | Attachment sys_id |
| `page_number` | Integer, mandatory | 1-indexed |
| `status` | Choice, mandatory | `PENDING`, `PROCESSING`, `PROCESSED`, `OCR_FAILED` |
| `account_number` | String(100) | **What OCR read. NEVER overwritten — rule R1** |
| `account_number_confidence` | Decimal | 0–100, 1 dp |
| `account_holder_name` | String(255) | |
| `account_holder_confidence` | Decimal | |
| `cheque_date` | **String(40)** | Stored as read — **not a date field** |
| `cheque_date_confidence` | Decimal | |
| `amount_in_words` | String(500) | Truncate at 500 |
| `amount_in_words_confidence` | Decimal | |
| `amount_in_figures` | **String(100)** | `"1,23,456.00"`, `"Rs. 4500/-"` — **not a number** |
| `amount_in_figures_confidence` | Decimal | |
| `needs_review` | True/False | |
| `review_reasons` | String(1000) | Semicolon-joined, or a related list |
| `error_message` | String(1000) | Set on OCR_FAILED |
| `verified_account_number` | String(100) | **Separate column — rule R1** |
| `verified_by` | Reference → sys_user | **Server-side identity only — rule R6** |
| `verified_at` | Date/Time | |
| `worker_thread_name` | String(100) | `ocr-worker-1`..`N` |
| `ocr_start_time` / `ocr_end_time` | Date/Time | |
| `ocr_duration_ms` | Integer | Drives "time taken" |

**No composite/blended confidence column may be added — rule R4.**

## 6.3 Script Includes

| Name | Responsibility |
|---|---|
| `ChequeBatchSubmitter` | Creates the batch and all cheque rows before OCR. Generates ids. Validates extensions. |
| `ChequeOcrWorker` | `claimAndProcess(workerIndex)` — the concurrency model of §5.3. |
| `ChequeOcrProcessor` | `processOne(sysId)` — calls OCR, maps results, catches everything. |
| `ChequeFieldExtractor` | The port of §4.5–§4.10. Pure text in, fields out. |
| `ChequeAmountParser` | The 6-step parser of §4.9. Returns null, never 0. |
| `ChequeApiError` | Uniform error body and status codes. |

**Accepted extensions** (one constant, used everywhere):
`.pdf .png .jpg .jpeg .tif .tiff .bmp`

**ID generation:**
```
batch_id   = "BATCH-" + zeroPad(nextCounter(), 3)
cheque_id  = fileName minus extension,
             [^a-zA-Z0-9._-] -> "_", leading "_" stripped, blank -> "cheque"
             duplicates in one request -> "_2", "_3", ...
page 1 keeps the base; later pages get "_p002", "_p003", ...
```
Assign every id **before OCR runs**. A worker must only ever update the row it claimed — this is
what guarantees results are never attributed to the wrong cheque.

## 6.4 Scripted REST APIs

Base: `/api/x_cts/cheque`. All errors return
`{ "timestamp": "<ISO>", "status": <code>, "error": "<message>" }` with these codes:
**400** unknown batch/cheque, blank `verifiedAccountNumber`, unreadable file, page out of range ·
**413** file too large · **502** OCR call failed · **500** anything else, message deliberately generic.

### `GET /config`
```json
{ "defaultWorkerThreads": 4, "maxWorkerThreads": 8, "maxCheques": 0,
  "acceptedExtensions": [".bmp",".jpeg",".jpg",".pdf",".png",".tif",".tiff"] }
```

### `GET /batches` — newest first
```json
[{ "batchId":"BATCH-018", "sourceFileName":"chq_001.pdf (+249 more)",
   "totalFiles":250, "totalCheques":250, "processedCount":248, "failedCount":2,
   "workerThreads":4, "status":"COMPLETED",
   "submittedAt":"2026-08-20T09:14:03.221Z", "completedAt":"2026-08-20T09:18:31.884Z",
   "processingTimeSeconds":268.66, "totalAmountInFigures":1422276.00 }]
```

### `GET /batches/{batchId}`
`{ "batch": <BatchSummary>, "cheques": [<ChequeDetail>…] }` — cheques in **upload order**.

### `GET /batches/{batchId}/cheques/{chequeId}`
```json
{ "batchId":"BATCH-018", "chequeId":"chq_007", "fileName":"chq_007.pdf",
  "pageNumber":1, "status":"PROCESSED",
  "accountNumber":     { "value":"50100234567890", "confidencePercent":96.4 },
  "accountHolderName": { "value":"AARAV AGARWAL",  "confidencePercent":91.2 },
  "chequeDate":        { "value":"05/04/2019",     "confidencePercent":88.0 },
  "amountInWords":     { "value":"Four Thousand Five Hundred Only", "confidencePercent":84.5 },
  "amountInFigures":   { "value":"4,500.00",       "confidencePercent":92.1 },
  "needsReview": false, "reviewReasons": [],
  "verifiedAccountNumber": null, "verifiedBy": null, "verifiedAt": null,
  "workerThreadName":"ocr-worker-2", "ocrDurationMs":11840, "errorMessage":null,
  "imageUrl":"<attachment url>", "fileUrl":"<attachment url>" }
```

**`confidencePercent` MUST be null exactly when `value` is null — rule R5.**
`imageUrl` / `fileUrl` are server-built and URL-encoded; the client must never construct them.

### `PATCH /batches/{batchId}/cheques/{chequeId}`
Body `{ "verifiedAccountNumber": "50100234567890" }`.
Blank or missing → **400** `"verifiedAccountNumber is required"`.
Sets `verified_at`, `needs_review = false`, `verified_by` **from the session**.
**Does not touch `account_number`.** Returns the updated ChequeDetail.

### `POST /process`
Accepts attachments plus optional `workerThreads`. Creates the batch and cheque rows, sets batch
`status = PROCESSING`, and returns immediately:
```json
{ "type":"batch", "batchId":"BATCH-019", "totalFiles":250,
  "totalCheques":250, "workerThreads":4 }
```
`workerThreads` resolution: `null → default(4)`, else `max(1, min(requested, max_pool_size))`.
**Clamp, never reject** — a batch running slightly slower than asked beats a failed submission.

## 6.5 The processing algorithm

```
For each claimed cheque row:
  1. status = PROCESSING, worker_thread_name, ocr_start_time = now, save
  2. try:
       text lines + per-line confidences = <OCR engine>
       fields = ChequeFieldExtractor.extract(rawText, lineConfidences)
       copy 5 values + 5 confidences
       needs_review, review_reasons (join "; ", truncate 1000)
       amount_in_words truncate 500
       status = PROCESSED
     catch (anything):
       status = OCR_FAILED
       error_message = exception message
       needs_review = true
  3. ocr_end_time = now; ocr_duration_ms = end - start
  4. save
```
**Step 2's catch must swallow every exception.** One unreadable cheque must never fail the batch.

**Confidence:** `round(engineScore * 100, 1)`; `0.0` when the field was not found; then the API
layer forces it to `null` whenever the value is null.

**The best-effort holder-name exception:** when the name came from the last-ditch single-token tier,
multiply its confidence by **0.4** before publishing, and add the review reason
`account holder name is a rough read from a low-quality image — characters are likely wrong, verify against the cheque`.
Reason: OCR is confident about characters it read wrongly (an observed 88.4% on a name that was
completely wrong). An unscaled 88% beside a wrong name is worse than no value at all.

**Full extraction rules: implement §4.5 through §4.10 exactly.**

## 6.6 The verification screen

- **Batch list** — cards showing `Batch Count / Amount`, `Processed / Pending`, `Clearing Type`,
  `Cycle No`. Labels are the real ids (`BATCH-001`), never "Batch 1".
  **`pending = max(0, total_cheques − processed − failed)`** — rule R2.
  Amount formatted `en-IN` with 2 decimals; **null renders as `—`, never `0.00`** — rule R3.
- **Cheque list** — Unique ID, File Name, Account Number + confidence, Account Name + confidence,
  Time Taken (`ocr_duration_ms / 1000`). A failed cheque shows empty values and 0% but **still
  appears as a row**, with `error_message` surfaced.
- **Cheque viewer** — the cheque image beside:
  - *OCR Extracted Account Number* — **read-only**, pre-filled from `account_number`
  - *Full Account Number* — always editable, empty by default
  - **Copy** button: copies OCR → Full (the common path)
  - **Submit** button: disabled while empty or saving
  - Both inputs: **digits only, maximum 20 characters**
  - The success tick appears **only after the save succeeds**; on failure show the error and leave
    the form editable. Tick clears after 1500 ms.
- **Confidence bands:** `≥ 95` high · `≥ 80` medium · `< 80` low.

## 6.7 Concurrency

Implement §5.3 exactly: N Scheduled Job workers, claim-based dispatch bounded by
`batch.worker_threads`, optimistic PENDING→PROCESSING claim, `worker_thread_name = "ocr-worker-" + index`.
**Do not replace this with a single sequential loop.**

## 6.8 Logging

Use these exact prefixes — they are how a batch is traced in support:
`BATCH START` · `OCR START` · `OCR END` (with `status=PROCESSED` or `status=OCR_FAILED`) ·
`BATCH COMPLETE` · `CHEQUE VERIFIED`.
Log all five confidences on `OCR END`, 1 decimal, `n/a` when null.

## 6.9 The eight rules that must not be changed

| | Rule | Why |
|---|---|---|
| **R1** | The operator's correction is stored **beside** the OCR value, never over it | Overwriting destroys the only evidence of OCR accuracy; the measurement silently becomes 100% |
| **R2** | A failed cheque is finished-badly, **not pending** | Otherwise a batch with one unreadable file sits at "9 / 1" forever |
| **R3** | An unreadable amount contributes **null, not 0.0** | `"Rs. 4500/-"` must contribute 4500.00, not 0.45; and "none readable" ≠ "totals zero" |
| **R4** | Confidence is **per-field, never blended** | A blended score hides a high-confidence name beside a low-confidence account number |
| **R5** | `confidencePercent` is null **exactly when** value is null | There is nothing to be confident about |
| **R6** | `verified_by` comes from the **session**, never the request body | The current system is spoofable; this closes it |
| **R7** | MICR threshold stays at **17 digits** | Lower loses genuine 15/16-digit account numbers; without it the band wins on length |
| **R8** | Best-effort holder confidence is scaled by **0.4** | OCR is confident about characters it read wrongly |

---

# 7. VALIDATION / TEST PLAN

| # | Case | Input | Expected |
|---|---|---|---|
| 1 | **Single cheque** | 1 clean PDF | 1 batch, 1 cheque row, `total_cheques=1`, status PROCESSED, 5 values + 5 confidences, `worker_thread_name="ocr-worker-1"` |
| 2 | **Multiple cheques** | 20 files | 20 rows, ids from file names, upload order preserved in `GET /batches/{id}` |
| 3 | **Large batch** | 250 files | `processed + failed + pending = 250` **at every poll**, not just at the end |
| 4 | **OCR failure** | 1 corrupt + 19 valid | corrupt → `OCR_FAILED` + `error_message` + `needs_review=true`; **other 19 PROCESSED**; batch COMPLETED |
| 5 | **Unsupported file** | `notes.docx` in a folder of 10 | Skipped or rejected per-file; the other 10 process normally |
| 6 | **MICR trap** | Cheque whose MICR band is the longest digit run | Returns the **printed** account number, not the 17-digit band |
| 7 | **Invalid account number** | `PATCH` with `""` or missing | **400** `"verifiedAccountNumber is required"`; nothing written |
| 8 | **Account number never overwritten** | Verify a cheque | `verified_account_number` set; `account_number` **byte-identical**; `needs_review=false`; `verified_at` set |
| 9 | **verified_by not spoofable** | `PATCH` with `"verifiedBy":"someone_else"` | Stored value is the **session user**, not the supplied string |
| 10 | **Missing holder name** | Cheque with no readable name | `account_holder_name=null`, confidence `null`, reason `account holder name missing`, `needs_review=true` |
| 11 | **Low confidence / best effort** | Poor scan, single-token name | Confidence ≈ raw × 0.4; reason is the full best-effort string; **not** the raw 88% |
| 12 | **Payee is not the holder** | Cheque with `Pay JOHN SMITH` | `JOHN SMITH` is **never** returned as account holder |
| 13 | **Specimen filter** | Lines `SPECIMEN COPY` and `NEHA DUMMY` | `SPECIMEN COPY` rejected; `NEHA DUMMY` accepted |
| 14 | **Company holder** | `For COWRKS RAIDURG-SKYVIEW` | Returned as `COWRKS RAIDURG-SKYVIEW` |
| 15 | **Amount parser** | `"Rs. 4500/-"` | Contributes **4500.00**, not 0.45 |
| 16 | **Amount parser edge cases** | `"₹ 2500"`, `"INR 1,00,000.50"`, `"**5000**"`, `"1.234.00"`, `"abc"`, `"..."` | 2500 · 100000.50 · 5000 · 1234.00 · null · null |
| 17 | **Null total** | Batch where no amount parsed | `total_amount_in_figures = null`; UI shows `—`, not `0.00` |
| 18 | **Concurrent processing** | Batch with `workerThreads=4` | At most 4 rows in `PROCESSING` at any sampled instant; `worker_thread_name` spans `ocr-worker-1..4` |
| 19 | **Concurrency bound respected** | `workerThreads=2` on a 20-cheque batch | Never more than 2 concurrent; workers 3–8 idle |
| 20 | **Clamping** | `workerThreads=999` | Clamped to `max_pool_size` (8), **request succeeds** |
| 21 | **No double claim** | 8 workers, 1 pending cheque | Exactly one worker processes it; no duplicate row, no double OCR |
| 22 | **Retry scenario** | Re-run a batch containing an already-verified cheque | Upsert on (batch, cheque_id) — **no duplicate row, existing verification not clobbered** |
| 23 | **Batch completion gate** | Batch with 1 unverified review cheque | Not "ready to clear" until every cheque is terminal **and** every review cheque verified |
| 24 | **Submit failure UX** | Force the PATCH to fail | Tick does **not** appear; error shown; form stays editable |
| 25 | **Digits-only input** | Type `12ab34` into either field | Renders `1234`; more than 20 digits truncated at 20 |
| 26 | **Confidence bands** | Confidences 96 / 85 / 60 | high / medium / low exactly at ≥95, ≥80, <80 |
| 27 | **Final JSON validation** | `GET .../cheques/{id}` | Field names, nesting and null semantics match §6.4 byte-for-byte |
| 28 | **Performance** | 250 cheques at `workerThreads=4` | Completes; `processing_time_seconds` and throughput recorded; monitor against the ~1 cheque/sec reference |

---

# 8. IMPORTANT WARNINGS

## 8.1 Must not be changed

1. **Do not overwrite `account_number` with the operator's value.** (R1) This is the single most
   likely "improvement" and it destroys the system's entire purpose.
2. **Do not count a failed cheque as pending.** (R2)
3. **Do not let an unparseable amount contribute 0.0.** (R3)
4. **Do not add a blended confidence score.** (R4)
5. **Do not report a confidence for a null value.** (R5)
6. **Do not accept `verifiedBy` from the request body.** (R6)
7. **Do not lower the MICR threshold below 17 digits.** (R7)
8. **Do not publish the raw confidence for a best-effort holder name.** (R8)
9. **Do not replace the bounded concurrent processing with a sequential loop.** The whole
   performance model depends on it — measured 67.0 s → 25.6 s for 20 cheques.
10. **Do not store `cheque_date` as a date or `amount_in_figures` as a number.** They hold whatever
    OCR read, including unparseable text. Typing them will silently lose data.
11. **Do not "clean up" the extraction regexes.** Each odd-looking rule was built around a specific
    real misread. Port them and test against real OCR text before touching anything.
12. **Do not make the extraction case-insensitive.** `NAME_LIKE_RE` and `NUM_WORD_RE` are
    case-sensitive on purpose — that is what rejects lowercase OCR garbage.
13. **Do not let one bad cheque fail a batch.** Every failure path records the failure and continues.
14. **Do not port `app/engine_pool.py`.** It is dead code — nothing imports it.

## 8.2 Defects in the current system — fix these, do not carry them forward

| Issue | Detail |
|---|---|
| **No authentication anywhere** | Every endpoint, including the verification PATCH, is open. Must be closed in ServiceNow. |
| **`verified_by` is spoofable** | Client-supplied; defaults to the literal `"operator"`. Use the session user. |
| **`ocr.input.allowed-root` empty** | Any folder the server can read is readable via the API. No equivalent in ServiceNow — the risk disappears. |
| **`batchCounter` is not a sequence** | Seeded from `count()`; deleting rows makes it reissue an existing `BATCH-nnn`. Use a proper ServiceNow number-maintenance record. |
| **No paging on `GET /batches`** | Fine at ~18 batches; add paging before real volume. |
| **H2 console enabled** at `/h2-console`, user `sa`, empty password | Must not exist anywhere shared. |
| **No retry** | A failed cheque stays failed. If retry is wanted, it is **new** functionality — ask first. |
| **`Clearing Type` / `Cycle No` are hardcoded constants** | `NON-CTS` / `06` in `clearing.ts`. No backend source. In a system of record these should be real data — do not carry the constants forward silently. |

## 8.3 Deployment, security and email/upload issues found

| Finding | Detail |
|---|---|
| **`.bat` files block Gmail delivery** | `run.bat` and `stop.bat` are refused by Gmail even inside a ZIP. Ship them as `.txt` and rename on arrival. |
| **Absolute paths in the H2 database** | The seeded DB stores machine-specific absolute paths, so it cannot be moved between machines. In ServiceNow this problem disappears entirely — attachments replace paths. |
| **`__pycache__` bytecode embeds absolute source paths** | Exclude from any distribution. |
| **A hardcoded developer JDK path** was present in `app/native_libs.py` | Removed; use `OCR_EXTRA_DLL_DIRS` instead. |
| **Python 3.11 only** | `paddlepaddle==2.6.2` / `paddleocr==2.7.3` will not install on 3.12+. |
| **~0.61 GB RAM per OCR worker** | `max_pool_size = 8` can reach ~5 GB. Size the ceiling from free RAM before CPU cores. |
| **Python memory grows ~1.7 MB per page** and is not reclaimed until restart | Restart the OCR service between very large runs. |
| **CORS is open to the dev server** | Same-origin in production makes it a no-op; do not reintroduce a permissive policy. |
| **Cheque images and account numbers are customer PII** | Apply retention, encrypt at rest, audit every image read. |

## 8.4 The decision that must be made before implementation starts

**How does ServiceNow obtain OCR text?** §5.1 sets out the three options. The recommendation is
**ServiceNow Document Intelligence** because it keeps everything inside the platform, which is the
stated goal. Note two consequences and confirm they are acceptable:

1. **It is separately licensed.** Verify entitlement before committing to the design.
2. **Confidence numbers will not match PaddleOCR's.** The *semantics* are preserved — per-field,
   never blended, null when absent — but absolute values will differ, so the 95/80 bands may need
   recalibrating against real cheques. This is expected and is not a defect.

Everything else in this specification is reproducible in ServiceNow with no external service.
