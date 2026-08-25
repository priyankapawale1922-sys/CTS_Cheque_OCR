# Build Prompt — CTS Cheque OCR Verification, as a ServiceNow Application with an Orchestrating AI Agent

**Audience:** ServiceNow solution architect / developer, or ServiceNow AI Agent Studio.
**Deliverable requested:** a scoped ServiceNow application that owns the end-to-end cheque
clearing verification workflow, plus an AI Agent that orchestrates it and escalates exceptions.
**Source of truth for this prompt:** a working three-tier reference implementation
(`cts-cheque-ocr-integrated`) whose behaviour is described precisely below. Where this document
states a rule, that rule is already implemented and validated — treat it as a requirement, not a
suggestion.

---

## 1. Objective

Rebuild the following inside ServiceNow, so that ServiceNow becomes the **system of record** for
cheque batches, extracted OCR fields, and operator verifications:

1. **Custom tables** mirroring the existing `batch` and `cheque_record` schema.
2. **IntegrationHub / Flow Designer flows** that submit cheque images to the existing OCR engine,
   ingest results, and keep batch state current.
3. **A UI Builder (or Workspace) verification screen** where a clearing operator sees the cheque
   image beside the OCR-extracted account number and confirms it.
4. **An AI Agent** that orchestrates the batch lifecycle, triages low-confidence and failed
   cheques, routes work to the right operator group, answers supervisor questions about batch
   state, and escalates when a batch stalls.

The existing Python OCR engine (PaddleOCR) is **retained as an external service** — do not attempt
to reimplement optical character recognition inside ServiceNow. The existing Java orchestration
layer may either be retained as an integration facade or replaced by ServiceNow flows; both options
are specified in §7.1.

---

## 2. Business context

This is the **Cheque Truncation System (CTS)** clearing workflow used by an Indian bank. The
specific screen being replaced is:

> `Signature Verification → Level 1 → Full A/C No Data Entry`

Cheques arrive as scanned images or PDFs in a clearing batch. An OCR engine reads five fields off
each cheque. Because a misread account number sends money to the wrong account, **every cheque
requires a human to confirm the account number before the batch can clear.** The operator sees the
cheque image, the OCR reading, and a confidence score, and types or copies the confirmed number.

The whole system exists to answer one measurable question: **how accurate is the OCR engine on real
cheques?** Every design rule in §8 follows from that, and several of them are counter-intuitive
enough that they will be "optimised" away by a developer who does not know why they exist. They are
called out explicitly.

### Domain vocabulary

| Term | Meaning |
|---|---|
| Batch | One submission of many cheques. Identified `BATCH-001`, `BATCH-002`… |
| Cheque | One cheque. One input file = one cheque (a multi-page PDF yields one cheque per page). |
| MICR band | The magnetic character band along the bottom edge of a cheque. **Not** the account number. |
| Amount in figures / in words | The two amount representations printed on every cheque; they must agree. |
| Clearing type / Cycle no | Clearing-house metadata. **Not currently sourced from anywhere** — see §9. |
| Needs review | Engine-set flag meaning at least one field was missing or low-confidence. |
| Verification | An operator confirming the account number. Recorded **beside**, never over, the OCR value. |

---

## 3. Current system topology (the reference implementation)

Three processes, started in this order:

```
┌─────────────────────────────┐
│ CTS-Application             │  React 19 + TypeScript + Vite
│ localhost:5173              │  The operator UI (to be replaced by ServiceNow)
└──────────────┬──────────────┘
               │  /api proxied
               ▼
┌─────────────────────────────┐
│ cheque-ocr-sync/backend     │  Spring Boot 3.3.2, Java 17
│ localhost:8080              │  Orchestration, batching, worker pool, H2 persistence
└──────────────┬──────────────┘
               │  HTTP JSON, local file paths
               ▼
┌─────────────────────────────┐
│ cheque-ocr-sync/ocr-service │  FastAPI + PaddleOCR 2.7.3, Python 3.11
│ localhost:8000              │  Rendering + OCR + field extraction
└─────────────────────────────┘
```

**Critical constraint:** the backend and the OCR service **share a filesystem**. The backend saves
each cheque once to `./storage/<batchId>/` and passes the *local file path* to the OCR service —
files are never re-uploaded between the two tiers. If ServiceNow is deployed such that these run on
different hosts, the OCR service must be changed to accept uploaded bytes per call instead. Flag
this as a deployment decision.

**Runtime configuration** lives in `config/ocr-config.properties`, deliberately outside both source
trees, and is read by **both** the Java and Python tiers so they can never drift:

| Property | Current | Meaning |
|---|---|---|
| `ocr.worker.pool-size` | `4` | Cheques OCR'd in parallel. Each is a separate OS **process** holding its own PaddleOCR engine. |
| `ocr.worker.max-pool-size` | `8` | Hard ceiling the UI may request. Guards machine RAM; requires restart to change. |
| `ocr.native.threads` | `2` | OpenMP threads *per engine*. Rule: `pool-size × native.threads ≤ CPU cores`. |
| `ocr.batch.max-cheques` | `0` | `0` = no limit on cheques per request. |
| `ocr.input.allowed-root` | *(empty)* | Confines the "read a server folder" input to one root. **Empty is a security hole — see §11.** |

Workers must be **processes, not threads**: PaddleOCR does not release Python's GIL, so N engines
in N threads take turns rather than running concurrently. Measured on an 8-core box, 20 cheques:

| Configuration | Time |
|---|---|
| 4 engines across threads | 67.0 s (identical to 1 engine — only 0.79/8 cores busy) |
| 1 process, 8 native threads | 38.2 s |
| **4 processes × 2 native threads** | **25.6 s** (4.97/8 cores busy) — current setting |
| 4 processes × 8 native threads | 42.1 s — oversubscribed, *slower* |

Memory measured at ~0.61 GB per worker process. Sustained throughput ≈ **1 cheque/second**.

---

## 4. Data model to create in ServiceNow

Create two tables in a scoped application (suggested scope `x_cts_cheque`). Field types below are
the ServiceNow equivalents of the existing JPA entities.

### 4.1 `x_cts_cheque_batch` — one row per submission

| Field | Type | Notes |
|---|---|---|
| `batch_id` | String (40), unique, read-only after insert | `BATCH-001` format, zero-padded to 3 digits |
| `source_file_name` | String (255), mandatory | Human summary, e.g. `chq_001.pdf (+249 more)` |
| `storage_path` | String (1000), mandatory | Folder the batch's files were written to |
| `total_files` | Integer | Files uploaded in this request |
| `total_cheques` | Integer, mandatory | Cheques produced (== `total_files` unless a PDF had extra pages) |
| `worker_threads` | Integer | Pool size this batch actually ran with |
| `processed_count` | Integer | Null while still processing |
| `failed_count` | Integer | Null while still processing |
| `status` | Choice, mandatory | `PROCESSING`, `COMPLETED` |
| `submitted_at` | Date/Time, read-only after insert | |
| `completed_at` | Date/Time | |
| `processing_time_seconds` | Decimal | |
| `total_amount_in_figures` | Decimal | **Nullable — see §8.3.** Derived, not stored by the engine. |

### 4.2 `x_cts_cheque_record` — one row per cheque

Unique constraint on **(`batch_id`, `cheque_id`)**.

| Field | Type | Notes |
|---|---|---|
| `batch_id` | Reference → batch, mandatory | |
| `cheque_id` | String (100), mandatory | Uploaded file name minus extension. `chq_001.pdf` → `chq_001` |
| `source_file_name` | String (255) | Exactly as received |
| `storage_path` | String (1000) | Absolute path of the saved copy |
| `page_number` | Integer, mandatory | 1-indexed; always 1 for one-cheque-per-file |
| `status` | Choice, mandatory | `PENDING`, `PROCESSING`, `PROCESSED`, `OCR_FAILED` |
| `account_number` | String (100) | **What OCR read. Never overwritten.** |
| `account_number_confidence` | Decimal | 0–100, 1 dp |
| `account_holder_name` | String (255) | |
| `account_holder_confidence` | Decimal | |
| `cheque_date` | String (40) | Stored as read, `DD/MM/YYYY` — deliberately a string, not a date |
| `cheque_date_confidence` | Decimal | |
| `amount_in_words` | String (500) | |
| `amount_in_words_confidence` | Decimal | |
| `amount_in_figures` | String (100) | A **string** as read: `"1,23,456.00"`, `"Rs. 4500/-"` |
| `amount_in_figures_confidence` | Decimal | |
| `needs_review` | True/False | Engine-set |
| `review_reasons` | String (1000) | Semicolon-joined in the source system; **model as a related list or JSON array in ServiceNow** |
| `error_message` | String (1000) | Populated on `OCR_FAILED` |
| `verified_account_number` | String (100) | **Operator's confirmation. Separate column by design — §8.1** |
| `verified_by` | Reference → sys_user | |
| `verified_at` | Date/Time | |
| `worker_thread_name` | String (100) | Diagnostics |
| `ocr_start_time` / `ocr_end_time` | Date/Time | Diagnostics |
| `ocr_duration_ms` | Integer | Drives the "time taken" column |

**Every extracted field carries its own independent confidence. There is deliberately no single
blended score** — a 95% account number must never prop up a 45% holder name in one averaged number
that hides both facts. Do not add a composite confidence field.

---

## 5. The five extracted fields, and how confidence is produced

The OCR engine returns, per cheque:

| Field | Extraction strategy (descending trust) |
|---|---|
| `accountNumber` | 1. `A/c No:` label **and** digits on the same OCR line → tier 0.85<br>2. Label alone on its line, digits within the next 2 lines → 0.80<br>3. No label anywhere: longest bare 9–18 digit run → 0.50 |
| `accountHolderName` | 1. Explicit `A/c Name:` label (same line, or value within next 2 lines) → 0.85<br>2. Name adjacent to the signature block (`Authorised Signatory`) → 0.70<br>3. A `For <NAME>` line (the Indian cheque signature convention) → 0.70<br>4. Blind scan for any name-shaped line → 0.45<br>5. Best-effort single garbled token → 0.20 |
| `chequeDate` | Separated form (`05/04/2019`) → 0.80; boxed digit grid (`0 5 0 4 2 0 1 9`) → 0.60; bare 8-digit → 0.50 |
| `amountInWords` | `Rupees … Only` lead → 0.75; nearby `only` line → 0.35; scale-word search (`Lakh`, `Thousand`, `Crore`) → 0.40 |
| `amountInFigures` | Last currency-shaped match on the page → 0.75, then re-grouped to Indian convention |

**The confidence number surfaced in the API is NOT the tier above.** It is PaddleOCR's *character
recognition score* for the line the field was read from, expressed 0–100 to one decimal place. It
reflects how clearly the text was read, so it moves with image quality. It is `0.0` when the field
was not found at all.

**One deliberate exception:** when the holder name comes from the last-ditch best-effort tier, the
raw score is multiplied by **0.4** before publishing. Rationale, and this must be preserved: on a
396×298 px cheque, PaddleOCR rated `"SUERASHSHVEAS"` (actually `"SUBHASHISH VYAS"`) at 88.4% — it
is confident about characters it read *wrongly*. Publishing 88% beside a wrong name is worse than
publishing nothing, because a reviewer would trust it. Scaling lands it near 35%, which correctly
reads as "check this one".

### 5.1 Extraction rules that exist because of real misreads

Port these as-is if reimplementing; do not "clean them up" without testing against real OCR output.

- **MICR exclusion.** A digit run of **≥ 17 digits with no letters** is the MICR band, not an
  account number. Without this rule the band (`56024002206942330`, 17 digits) beat the real
  14-digit account number simply by being longer. The threshold is 17 and not lower because banks
  do issue 15- and 16-digit account numbers.
- **The payee is not the account holder.** Any line beginning `Pay`, and the line immediately after
  it, are excluded from holder-name search.
- **`For <NAME>` is the holder.** On an Indian cheque the signature block prints
  `For COWRKS RAIDURG-SKYVIEW`. The word `for` is otherwise a disqualifying English function word,
  so it is stripped as a *prefix only* — `FOR SOFTWARE TESTING ONLY` still correctly fails.
- **Hard vs soft rejection.** Function words and document vocabulary (`bearer`, `negotiable`,
  `signatory`, `ifsc`…) are fatal anywhere in a line. Specimen descriptors (`dummy`, `fictional`,
  `trial`, `test`, `data`…) reject the line **only if every token is one** — so `SPECIMEN COPY` is
  rejected but the genuine test-data holder name `NEHA DUMMY` survives.
- **Company names are account holders.** Hyphens, ampersands and apostrophes are valid name
  characters (`R&D LABS`, `ST. MARY'S TRUST`).
- **Amount separators cannot be trusted.** OCR swaps `,` and `.` freely. The correct Indian grouping
  (`XX,XX,XXX.PP` — last group 3 digits, middle groups 2) is rebuilt from *group lengths*, not from
  whatever punctuation OCR printed.

### 5.2 `needsReview` and `reviewReasons`

`needs_review` is true when **any** reason applies. The exact reason strings:

- `account number low confidence or missing` — no value, or tier confidence < 0.55
- `account holder name missing`
- `account holder name is a rough read from a low-quality image — characters are likely wrong, verify against the cheque` *(the best-effort tier)*
- `date missing`
- `amount in words missing`
- `amount in figures missing`

---

## 6. Integration contract — the existing REST API

Base: `http://<backend-host>:8080`. All responses `application/json` unless stated.
**There is currently no authentication on any endpoint. See §11.**

### 6.1 Read endpoints

#### `GET /api/cheques/config`

UI capability discovery. Serve controls from this rather than hardcoding, so the client can never
offer a setting the server would refuse.

```json
{
  "defaultWorkerThreads": 4,
  "maxWorkerThreads": 8,
  "maxCheques": 0,
  "acceptedExtensions": [".bmp", ".jpeg", ".jpg", ".pdf", ".png", ".tif", ".tiff"]
}
```

#### `GET /api/cheques/batches`

Newest batch first. **No paging** — fine at ~18 batches, needs a `Pageable` at a few thousand.

```json
[{
  "batchId": "BATCH-018",
  "sourceFileName": "chq_001.pdf (+249 more)",
  "totalFiles": 250,
  "totalCheques": 250,
  "processedCount": 248,
  "failedCount": 2,
  "workerThreads": 4,
  "status": "COMPLETED",
  "submittedAt": "2026-08-20T09:14:03.221Z",
  "completedAt": "2026-08-20T09:18:31.884Z",
  "processingTimeSeconds": 268.66,
  "totalAmountInFigures": 1422276.00
}]
```

#### `GET /api/cheques/batches/{batchId}`

Batch header **plus** every cheque in it — one call, not two. Returns
`{ "batch": <BatchSummary>, "cheques": [<ChequeDetail>…] }`. Cheques are in upload order.

#### `GET /api/cheques/batches/{batchId}/cheques/{chequeId}`

```json
{
  "batchId": "BATCH-018",
  "chequeId": "chq_007",
  "fileName": "chq_007.pdf",
  "pageNumber": 1,
  "status": "PROCESSED",
  "accountNumber":     { "value": "50100234567890", "confidencePercent": 96.4 },
  "accountHolderName": { "value": "AARAV AGARWAL",  "confidencePercent": 91.2 },
  "chequeDate":        { "value": "05/04/2019",     "confidencePercent": 88.0 },
  "amountInWords":     { "value": "Four Thousand Five Hundred Only", "confidencePercent": 84.5 },
  "amountInFigures":   { "value": "4,500.00",       "confidencePercent": 92.1 },
  "needsReview": false,
  "reviewReasons": [],
  "verifiedAccountNumber": null,
  "verifiedBy": null,
  "verifiedAt": null,
  "workerThreadName": "ocr-worker-2",
  "ocrDurationMs": 11840,
  "errorMessage": null,
  "imageUrl": "/api/cheques/batches/BATCH-018/cheques/chq_007/image",
  "fileUrl":  "/api/cheques/batches/BATCH-018/cheques/chq_007/file"
}
```

`confidencePercent` is `null` **precisely when** `value` is `null` — there is nothing to be
confident about. `imageUrl` and `fileUrl` are server-built and already URL-encoded; **never
construct these paths by hand**, because a `chequeId` may contain characters needing escaping.

#### `GET …/cheques/{chequeId}/image?scale=2.5` → `image/png`

Rendered PNG of that exact page. `scale` is clamped server-side to **0.5–6.0**; a scale-20 render is
~64× the pixels and would sit in heap as a byte array. Default 2.5 matches what the OCR path itself
renders at, **so the operator is looking at the same pixels the engine read** — deliberately chosen
over something prettier. Response carries `Cache-Control: private, max-age=3600`, because a stored
page never changes once written; without it every zoom click re-renders server-side.

#### `GET …/cheques/{chequeId}/file`

The original upload, `Content-Disposition: inline`, content type probed from disk.

### 6.2 Write endpoints

#### `PATCH /api/cheques/batches/{batchId}/cheques/{chequeId}`

The verification. Body:

```json
{ "verifiedAccountNumber": "50100234567890", "verifiedBy": "UAT0104" }
```

`verifiedAccountNumber` is **mandatory and non-blank** → `400` otherwise. `verifiedBy` defaults to
`"operator"` when omitted. The call sets `verifiedAt`, sets `needs_review = false`, and returns the
updated `ChequeDetail`. **It does not touch `accountNumber`.**

#### `POST /api/cheques/process` (`multipart/form-data`)

Blocking. Returns one combined JSON when every cheque is done.

| Part | Meaning |
|---|---|
| `files` | The cheque files themselves (repeatable) |
| `file` | Legacy single-upload alias; may be sent alongside `files` |
| `folderPath` | A folder **on the server**; every accepted file directly inside it is picked up, nothing uploaded |
| `workerThreads` | Optional per-batch concurrency; omitted → configured default |

```json
{
  "status": "COMPLETED",
  "totalFiles": 250,
  "totalCheques": 250,
  "processedCount": 248,
  "failedCount": 2,
  "processingTimeSeconds": 268.66,
  "throughputChequesPerSec": 0.93,
  "results": [{
    "chequeId": "chq_001",
    "fileName": "chq_001.pdf",
    "pageNumber": 1,
    "status": "PROCESSED",
    "accountNumber":     { "value": "50100234567890", "confidencePercent": 96.4 },
    "accountHolderName": { "value": "AARAV AGARWAL",  "confidencePercent": 91.2 },
    "needsReview": false,
    "workerThreadName": "ocr-worker-1",
    "ocrDurationMs": 11840,
    "errorMessage": null
  }]
}
```

**Note the asymmetry:** the *process* response carries only account number and holder name. Cheque
date and both amount fields are exposed only on the *read* endpoints. That was a deliberate split —
the process endpoint is a throughput benchmark, while the read endpoints feed a verification screen
where withholding three of five extracted fields would make the screen unable to do its job.

#### `POST /api/cheques/process/stream` (`multipart/form-data`) → `application/x-ndjson`

Same inputs, same engine. Emits newline-delimited JSON so rows appear live:

```
{"type":"batch","totalFiles":250,"totalCheques":250,"workerThreads":4}
{"type":"cheque","done":1,"total":250,"result":{…ChequeResultDto…}}
…
{"type":"done","status":"COMPLETED","totalFiles":250,"totalCheques":250,"processedCount":248,"failedCount":2,"processingTimeSeconds":268.66,"throughputChequesPerSec":0.93}
```

Sent with `Cache-Control: no-cache` and `X-Accel-Buffering: no` to stop proxies holding the stream
back. **This request stays open for the entire batch** — 250 cheques at ~12 s each on 4 workers is
over an hour, so Spring's async request timeout is set to `-1`. Any ServiceNow-side integration
consuming this must be built for a long-lived connection, or must poll the read endpoints instead
(see §7.2). If the client disconnects mid-batch, workers keep going and every result is still
persisted.

### 6.3 Error contract

Every error returns the same shape:

```json
{ "timestamp": "2026-08-20T09:14:03.221Z", "status": 400, "error": "No such batch: BATCH-999" }
```

| Status | Cause |
|---|---|
| `400` | Unknown batch/cheque, blank `verifiedAccountNumber`, unreadable file, folder outside allowed root, page out of range |
| `413` | Uploaded file exceeds 10 MB (per file; no combined-size ceiling) |
| `502` | The OCR service call failed |
| `500` | Anything else — message is deliberately generic |

### 6.4 The OCR service API (internal, port 8000)

Called only by the orchestration tier, never by end users.

| Endpoint | Purpose |
|---|---|
| `POST /pool/ensure` `{size}` | Grow the worker-process pool before a batch. Over-asking is **clamped, not rejected** — the response says what was granted, and the caller bounds itself to that. |
| `POST /pdf/page-count` `{pdfPath}` | Instant, no rendering |
| `POST /ocr/page` `{pdfPath, pageNumber}` | Render + preprocess + OCR + extract, one page, in one worker process |
| `POST /render/page` `{pdfPath, pageNumber, scale}` | Rasterize to PNG for display. **No OCR, takes no worker process** — runs inline so a viewer refresh never slows a live batch. |
| `GET /health` | Pool size, ceiling, config source, accepted extensions |

---

## 7. What to build in ServiceNow

### 7.1 Choose an integration posture

**Option A — retain the Java tier as a facade (recommended for phase 1).**
ServiceNow talks only to `:8080` over the REST contract in §6. Lowest risk; the validated batching,
worker-pool bounding and NDJSON streaming stay where they are. ServiceNow owns the workflow, tasks,
UI, and agent.

**Option B — ServiceNow replaces the Java tier.**
Flows call `:8000` directly. This means reimplementing, in ServiceNow: per-batch pool sizing via
`/pool/ensure`, a bounded concurrency model matching the granted pool size, page counting and
per-page dispatch, the batch/cheque state machine, and the amount parser in §8.3. Only choose this
with the §3 concurrency measurements in hand — a naive sequential implementation will be ~2.6×
slower than the current configuration.

State the chosen option explicitly in the design, because everything below differs slightly between
them.

### 7.2 Flows to build

1. **Submit Batch** — accept files (attachment or a server folder path), create the batch record,
   call `POST /api/cheques/process/stream`, and insert cheque records as NDJSON lines arrive.
   If a long-lived connection is not viable from ServiceNow, fall back to: call the non-streaming
   `POST /api/cheques/process` asynchronously, then **poll `GET /api/cheques/batches/{batchId}`**
   on an interval sized to the batch (≈ `totalCheques` seconds ÷ `workerThreads`).
2. **Ingest Results** — upsert on (`batch_id`, `cheque_id`). Idempotent: re-running must not
   duplicate rows or clobber an existing verification.
3. **Create Verification Tasks** — one task per cheque requiring an operator. Assign to the clearing
   operator group. Prioritise by `needs_review`, then ascending `account_number_confidence`.
4. **Record Verification** — on operator submit, write `verified_account_number`, `verified_by`,
   `verified_at`; set `needs_review = false`; in Option A also `PATCH` back to the Java tier so both
   systems agree.
5. **Batch Completion** — when every cheque is `PROCESSED`/`OCR_FAILED` **and** every
   `needs_review` cheque is verified, mark the batch cleared and notify the supervisor.
6. **Stall Detection** — a batch `PROCESSING` with no new cheque row for > 10 minutes is stalled;
   raise an incident against the OCR service.

### 7.3 The verification screen

Reproduce the existing operator workflow exactly — it is muscle memory for the clearing team.

- **Batch list** — cards showing `Batch Count / Amount`, `Processed / Pending`, `Clearing Type`,
  `Cycle No`. Labels are the real batch identifiers (`BATCH-001`), **not** friendly names like
  "Batch 1" — that is the string an operator quotes in a support ticket.
- **Cheque list** — one row per cheque: Unique ID, File Name, Account Number + confidence,
  Account Name + confidence, Time Taken (seconds, from `ocr_duration_ms / 1000`).
- **Cheque viewer** — the rendered PNG with zoom, beside two fields:
  - *OCR Extracted Account Number* — **read-only**, pre-filled from `account_number`
  - *Full Account Number* — always editable, empty by default
  - a **Copy** button that copies OCR → Full (this is the common path: the operator glances at the
    image, confirms it matches, and copies)
  - a **Submit** button, disabled while empty or saving
  - Input sanitisation on both fields: **digits only, maximum 20 characters**
  - The success tick must appear **only after the save actually succeeds.** On failure, show the
    error and leave the form editable.
- **Confidence tiers** (colour bands): `≥ 95` high · `≥ 80` medium · `< 80` low.

### 7.4 The AI Agent

**Role.** Orchestrate the cheque clearing batch lifecycle and act as the first line of triage for
exceptions, so operators spend their time on cheques that genuinely need a human eye.

**Tools to expose** (Option A signatures):

| Tool | Call | Use |
|---|---|---|
| `listBatches` | `GET /api/cheques/batches` | Current state of all batches |
| `getBatch` | `GET /api/cheques/batches/{batchId}` | Batch header + all cheques |
| `getCheque` | `GET …/cheques/{chequeId}` | One cheque, all five fields + reasons |
| `getChequeImage` | `GET …/cheques/{chequeId}/image` | The rendered cheque, for a vision-capable model or for attaching to a task |
| `verifyCheque` | `PATCH …/cheques/{chequeId}` | Record a confirmation — **see guardrails** |
| `submitBatch` | `POST /api/cheques/process/stream` | Start a batch |
| `getEngineHealth` | `GET :8000/health` | Diagnose a stall |
| ServiceNow-native | table APIs | Create/assign/close verification tasks, raise incidents |

**Agent instructions.**

1. Batches are processed newest-first; an operator almost always wants what just ran.
2. Triage every completed batch: split cheques into *clean* (`needs_review = false`), *review*
   (`needs_review = true`), and *failed* (`status = OCR_FAILED`).
3. For each review cheque, create a task whose description names the **specific** review reasons
   from §5.2 — never a generic "OCR confidence low". Attach the rendered cheque image.
4. Route by reason: missing or low-confidence account number → clearing operator group; a
   best-effort holder name → the same group with a note that characters are likely wrong;
   `OCR_FAILED` → the scanning team, with `error_message` quoted, because the usual cause is an
   unreadable scan rather than an engine fault.
5. Answer supervisor questions from live tool calls — never from memory of an earlier turn. Batch
   state changes continuously while a batch is processing.
6. When asked "is this batch ready to clear?", the answer is yes only when every cheque is
   `PROCESSED` or `OCR_FAILED` **and** every `needs_review` cheque has a `verified_account_number`.
7. If a batch is `PROCESSING` and stalled, call `getEngineHealth`, and report `workerThreads`,
   `maxWorkerThreads` and `configFile` in the incident — those three explain most stalls.

**Guardrails — non-negotiable.**

- **The agent must never call `verifyCheque` on its own judgement.** Verification is the human
  control in this workflow; an agent confirming an account number defeats the entire purpose of the
  screen. The agent may pre-fill a *suggestion* on the task, clearly labelled as a suggestion, and
  only a human may submit it.
- **The agent must never present an OCR value as confirmed.** Always show the value **and** its
  confidence together. A value without its confidence is misleading.
- **The agent must not average confidences** across fields or cheques into a single "batch
  confidence" score. Report the distribution, or the minimum, instead.
- The agent may not change `ocr.worker.*` settings. Pool sizing guards machine RAM and is
  deliberately not settable from a client.
- No PII beyond what the task requires. Account numbers and holder names are customer data; they
  must not be sent to any external service that is not part of this system.

---

## 8. Business rules that MUST be preserved

These are the rules a well-meaning developer is most likely to "fix". Each one is here because the
obvious alternative was tried and was wrong.

### 8.1 The operator's correction is stored *beside* the OCR value, never over it

`verified_account_number` is a separate column. `account_number` keeps whatever the engine read,
forever. Overwriting is the obvious implementation and it is a trap: it erases the only evidence of
how well OCR actually did, and the accuracy numbers silently become 100%. The entire purpose of this
system is measuring OCR accuracy against human ground truth — an overwrite destroys the measurement.

### 8.2 A failed cheque is finished-badly, not pending

```
pending = max(0, total_cheques − processed_count − failed_count)
```

Counting a failure as pending would leave a batch with one unreadable file sitting at "9 / 1"
forever, looking like it never completed.

### 8.3 An unreadable amount contributes `null`, not `0.0`

`total_amount_in_figures` is the sum of every parseable `amount_in_figures` in the batch, or **null**
when nothing in it parsed. "No cheque in this batch had a readable amount" and "the amounts add up
to zero" are different facts and must render differently — the UI shows `—` for null.

**The amount parser is a genuine trap.** A first implementation stripped everything except digits and
dots, so `"Rs. 4500/-"` cleaned to `".4500"` and parsed as **0.45**, understating the batch total by
four orders of magnitude. The correct algorithm, validated against 18 realistic OCR outputs
(`"₹ 2500"`, `"INR 1,00,000.50"`, `"**5000**"`, `"abc"`, `"..."`):

1. Strip everything except digits, `,` and `.`
2. Remove all `,` — in this en-IN context a comma always groups, never decimalises
3. If multiple `.` remain, the **last** is the decimal point; earlier ones are misread grouping
   (`"1.234.00"` → `1234.00`)
4. Strip **leading** dots — they are currency-prefix debris, not a decimal point
5. Strip a trailing dot
6. Empty or unparseable → **null**, never `0.0`

### 8.4 Confidence is per-field and never blended

Already stated in §4.2 and §5. Repeated because it is the single most likely thing to be
"simplified" into one number.

### 8.5 The operator sees the pixels the engine read

Default render scale 2.5 matches the OCR render scale. Do not substitute a prettier or
higher-resolution render for the verification view — if the operator and the engine are looking at
different images, a disagreement between them means nothing.

---

## 9. Known gaps in the source system — decide, don't inherit

**`Clearing Type` and `Cycle No` have no backend source.** Nothing in `batch` or `cheque_record` can
supply them; the OCR system processes images and extracts fields, and knows nothing about clearing
cycles. In the reference implementation they are hardcoded constants (`NON-CTS`, `06`) in a single
file, deliberately, rather than invented per-batch values the server never sent.
**In ServiceNow these should become real data.** Either source them from the clearing-house feed, or
model them as batch fields populated at submission. Do not carry the hardcoded constants forward
into a system of record.

**There is no upload path in the operator UI** — the reference UI only browses batches; submission
happens through a separate legacy page. The ServiceNow build should decide deliberately whether
operators submit batches or only review them.

**A cheque that failed OCR renders as a blank account number and `0.00%`.** Honest, but it looks like
a bug to an operator. Give `OCR_FAILED` an explicit visual treatment and surface `error_message`.

**`GET /batches` has no paging.** Add pagination before this holds a realistic volume of batches.

---

## 10. Non-functional requirements

| Concern | Requirement |
|---|---|
| Throughput | ≈ 1 cheque/second at `pool-size=4` on an 8-core host. Size expectations from this, not from single-cheque latency. |
| Batch duration | 1,000 cheques ≈ 17 min · 30,000 ≈ 8.5 h · 100,000 ≈ 28 h. A long batch holds one request open for its whole duration. |
| Memory | ~0.61 GB per OCR worker process. `max-pool-size=8` can reach ~5 GB. The Python side grows ~1.7 MB per page and does not reclaim it until restart — **restart the OCR service between very large runs.** |
| Concurrency bound | Fixed per batch. Exactly `workerThreads` cheques process in parallel, never more, however many files are submitted. It never grows or shrinks mid-batch. |
| File size | 10 MB per cheque file. No combined-request ceiling. |
| Accepted types | `.pdf .png .jpg .jpeg .tif .tiff .bmp` — anything else in a folder is skipped, so a stray `.docx` in a 250-file drop doesn't sink the other 249. |
| Large batches | Prefer the **folder input** over uploading — folder files are read where they lie, so nothing is copied and no multipart request has to carry them. |
| Resilience | A client disconnecting mid-stream must not abort the batch. Workers continue; every result is persisted. |

---

## 11. Security — must be closed before production

The reference implementation is a proof of concept and is explicit about this. None of these are
acceptable in a ServiceNow production deployment handling real cheques:

1. **No authentication on any endpoint,** including the verification `PATCH`. Any caller can record
   a verification as any operator. The operator ID in the reference UI is a *display constant, not
   an identity*. In ServiceNow, `verified_by` must be the authenticated `sys_user`, enforced
   server-side, and never accepted from the client.
2. **`ocr.input.allowed-root` is empty.** Anyone who can reach the page can make the server read any
   folder it has access to, and the file names come back in the response. Set this before the system
   is shared.
3. **No authorisation model.** Add ACLs: operators verify cheques in batches assigned to their
   group; only supervisors clear a batch; nobody edits `account_number` or a recorded verification.
4. **Cheque images and account numbers are customer PII.** Apply the bank's retention policy to
   `storage/`, encrypt at rest, and audit every read of a cheque image.
5. **CORS is currently open to the dev server.** In production the reference build serves the UI and
   API from one origin so CORS is a no-op; ensure the ServiceNow deployment does not reintroduce a
   permissive policy.
6. **The H2 console is enabled at `/h2-console`** with user `sa` and an empty password. This must not
   exist in any shared environment.
7. **H2 file database** (`./data/chequedb`) is a POC choice. Migrate to the ServiceNow instance
   database, or to a managed RDBMS if the Java tier is retained.

---

## 12. Acceptance criteria

The build is complete when all of the following hold:

1. Submitting a folder of 20 cheques creates one batch record and 20 cheque records, with
   `total_cheques = 20` and per-cheque `status`, five extracted fields and five independent
   confidences populated.
2. `processed_count + failed_count + pending = total_cheques` at every point during processing.
3. A cheque with an unreadable amount leaves the batch total as `—`, not `0.00`.
4. `"Rs. 4500/-"` contributes **4500.00** to the batch total, not 0.45.
5. A cheque whose MICR band is the longest digit run on the page still yields the printed account
   number, not the band.
6. Verifying a cheque writes `verified_account_number`, `verified_by`, `verified_at`, sets
   `needs_review = false`, and leaves `account_number` **byte-identical** to what OCR read.
7. The success tick appears only after a successful save; a failed save shows the error and leaves
   the form editable.
8. The account-number inputs accept digits only, maximum 20 characters.
9. Confidence bands render at exactly ≥ 95 / ≥ 80 / < 80.
10. The agent creates one task per review cheque, naming the specific review reasons, routed by
    reason as specified in §7.4.
11. The agent refuses to verify a cheque itself, and says why, when asked to.
12. A batch reports "ready to clear" only when every cheque is terminal **and** every review cheque
    is verified.
13. Killing the client mid-batch does not lose results already computed.
14. `verified_by` cannot be spoofed by a client-supplied value.

---

## 13. Reference implementation — where to look

| Concern | File |
|---|---|
| REST read contract | `cheque-ocr-sync/backend/…/controller/ChequeQueryController.java` |
| REST write/process contract | `cheque-ocr-sync/backend/…/controller/ChequeProcessController.java` |
| Wire payloads | `…/dto/QueryDtos.java`, `…/dto/Dtos.java` |
| Persistence schema | `…/entity/Batch.java`, `…/entity/ChequeRecord.java` |
| Verification + amount parser | `…/service/ChequeQueryService.java` |
| Batching, pool bounding, storage layout | `…/service/ChequeProcessingService.java` |
| Error contract | `…/exception/GlobalExceptionHandler.java` |
| OCR service API | `cheque-ocr-sync/ocr-service/main.py` |
| **Field extraction heuristics** | `cheque-ocr-sync/ocr-service/app/extractor.py` |
| Worker-process pool + measurements | `cheque-ocr-sync/ocr-service/app/process_pool.py` |
| Runtime tuning, with rationale | `cheque-ocr-sync/config/ocr-config.properties` |
| UI data mapping | `CTS-Application/src/api/adapters.ts` |
| Verification form behaviour | `CTS-Application/src/hooks/useAccountNumber.ts` |
| Known gaps and decisions | `INTEGRATION.md` |

`extractor.py` is the highest-value file in the system. Its regexes look strange on purpose — each
one was built around a specific real OCR misread. If any extraction logic is reimplemented, port it
line for line and test against real raw OCR text before changing anything.
