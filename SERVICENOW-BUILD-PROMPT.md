# Build Request — CTS Cheque OCR Verification Application + Orchestrating AI Agent, on ServiceNow

**To:** ServiceNow application build team / AI Agent Studio team
**From:** CTS Cheque OCR project team
**Attachment:** `cts-cheque-ocr-integrated.zip` — the complete, running reference implementation
**Date:** 2026-08-23 · **Document version:** 1.0 · **This document is the complete brief. Nothing else is required to start.**

---

## 0. Read this first — how to use this prompt

We are **not** asking you to design a cheque verification system from a written brief.

We have already built one. It works, it has been run against real batches, and its behaviour has
been measured and tuned. The attached ZIP is that system — full source, runnable, with sample
cheques included. It has been checked for machine-specific paths, so it runs wherever you extract
it (§3.6).

**Your task: reproduce this system inside ServiceNow, behaving exactly as the attached code
behaves, and add an AI Agent on top of it.**

Ground rules:

1. **The attached code is the specification.** Where this document and the code disagree,
   **the code wins.** Read the code before you design anything.
2. **Build it as-is.** Do not redesign the workflow, rename fields, merge the confidence scores,
   simplify the data model, or "improve" any rule in §10. Several of those rules look wrong until
   you know why they exist. The reasons are given inline — each one is there because the obvious
   alternative was implemented, tested, and found to be wrong.
3. **If a modification is needed, we will tell you.** Any change to scope, schema, contract or
   behaviour will come from us in writing as a **numbered change note**. Please do not make
   behavioural changes on your own initiative.
4. **If something is unclear, ambiguous, or looks like a defect — ask us, don't decide.** Use the
   question format in §15.
5. **Run the reference implementation before writing a line of ServiceNow code.** §3 tells you how;
   it takes about 30 minutes. Two of the rules in §10 will not make sense until you have seen the
   actual screen and the actual JSON.

Where this document says a rule *is* something, that rule is already implemented and validated.
Treat it as a requirement, not a suggestion.

---

## 1. What you are building

A **scoped ServiceNow application** that becomes the system of record for cheque batches, extracted
OCR fields and operator verifications, with four deliverables:

1. **Custom tables** mirroring the existing `batch` and `cheque_record` schema (§5).
2. **IntegrationHub / Flow Designer flows** that submit cheque images to the existing OCR engine,
   ingest results, and keep batch state current (§8.2).
3. **A UI Builder / Workspace verification screen** where a clearing operator sees the cheque image
   beside the OCR-extracted account number and confirms it (§8.3).
4. **An AI Agent** that orchestrates the batch lifecycle, triages low-confidence and failed cheques,
   routes work to the right operator group, answers supervisor questions about batch state, and
   escalates when a batch stalls (§9).

The existing Python OCR engine (PaddleOCR) is **retained as an external service. Do not attempt to
reimplement optical character recognition inside ServiceNow.**

---

## 2. Business context

This is the **Cheque Truncation System (CTS)** clearing workflow used by an Indian bank. The
specific screen being replaced is:

> `Signature Verification → Level 1 → Full A/C No Data Entry`

Cheques arrive as scanned images or PDFs in a clearing batch. An OCR engine reads five fields off
each cheque and reports a **separate confidence score for each field**. Because a misread account
number sends money to the wrong account, **every cheque requires a human to confirm the account
number before the batch can clear.** The operator sees the cheque image, the OCR reading and the
confidence, and types or copies the confirmed number.

The whole system exists to answer one measurable question: **how accurate is the OCR engine on real
cheques?** Every design rule in §10 follows from that, and several are counter-intuitive enough that
they will be "optimised" away by a developer who does not know why they exist.

### Domain vocabulary

| Term | Meaning |
|---|---|
| Batch | One submission of many cheques. Identified `BATCH-001`, `BATCH-002`… |
| Cheque | One cheque. One input file = one cheque (a multi-page PDF yields one cheque per page). |
| MICR band | The magnetic character band along the bottom edge of a cheque. **Not** the account number. |
| Amount in figures / in words | The two amount representations printed on every cheque; they must agree. |
| Clearing type / Cycle no | Clearing-house metadata. **Not currently sourced from anywhere** — see §11. |
| Needs review | Engine-set flag meaning at least one field was missing or low-confidence. |
| Verification | An operator confirming the account number. Recorded **beside**, never over, the OCR value. |

---

## 3. The attached ZIP, and how to run it

`cts-cheque-ocr-integrated.zip` — 113 files, ~3 MB unpacked (2.7 MB compressed), no build artefacts, no machine-specific paths.
Everything needed to start is inside the archive; no other file is required.

```
cts-cheque-ocr-integrated/
├── READ-ME-FIRST.txt                 start here — what this package is, in plain text
├── SERVICENOW-BUILD-PROMPT.md        this document (the complete brief)
├── SERVICENOW-BUILD-PROMPT.txt       same document, plain text, opens in any editor
├── INTEGRATION.md                    how the two tiers were wired, and the decisions taken
│
├── CTS-Application/                  React 19 + TypeScript + Vite — the operator UI
│   ├── src/api/                      client.ts, types.ts, adapters.ts   <- the exact wire contract
│   ├── src/components/Workspace/     the verification screen you are replacing
│   ├── src/hooks/useAccountNumber.ts <- verification form behaviour, submit semantics
│   ├── src/config/clearing.ts        clearing-house constants (known gap — see §11)
│   └── package.json, vite.config.ts
│
├── cheque-ocr-sync/
│   ├── backend/                      Spring Boot 3.3.2, Java 17 — orchestration + H2
│   │   └── src/main/java/com/bank/checkocr/
│   │       ├── controller/           ChequeQueryController (reads), ChequeProcessController (writes)
│   │       ├── dto/                  QueryDtos.java, Dtos.java   <- every JSON payload shape
│   │       ├── entity/               Batch.java, ChequeRecord.java   <- the schema to mirror
│   │       ├── service/              ChequeQueryService (verify + amount parser),
│   │       │                         ChequeProcessingService (batching, pool bounding, storage)
│   │       ├── repository/           JPA repositories
│   │       └── exception/            GlobalExceptionHandler   <- the error contract
│   │
│   ├── ocr-service/                  FastAPI + PaddleOCR 2.7.3, Python 3.11
│   │   ├── main.py                   the OCR service API (port 8000)
│   │   ├── app/extractor.py          ** FIELD EXTRACTION HEURISTICS — highest-value file
│   │   ├── app/process_pool.py       worker-process pool + the measurements behind it
│   │   └── requirements.txt
│   │
│   ├── config/ocr-config.properties  ** runtime tuning, read by BOTH tiers, heavily commented
│   └── run.bat.txt / stop.bat.txt    Windows one-click start/stop — rename to .bat to use
│
└── storage/                          sample cheques to run your first batch against
    ├── BATCH-001/  22 cheque PDFs
    └── BATCH-002/   7 cheque PDFs
```

**Excluded on purpose** (regenerate locally, they are not source): `backend/target/`,
`node_modules/`, `ocr-service/venv/`, `__pycache__/`, `.git/`.

**No database ships with this package, by design.** The H2 database is created automatically the
first time you start the backend (`ddl-auto: update` builds the tables), and you populate it by
running one batch — §3.4. See §3.5 for why a pre-seeded database could not be included.

**Data-protection note:** every cheque PDF in `storage/` is a **synthetic specimen generated with
ReportLab**. There is no real customer data in this ZIP — no live account numbers, no real account
holders, no production scans. Use them freely in a development environment.

### 3.1 Prerequisites

| Tool | Version | Notes |
|---|---|---|
| JDK | **17** | `java.version` is pinned to 17 in `pom.xml` |
| Maven | 3.9+ | must be on `PATH` |
| Python | **3.11** | paddlepaddle 2.6.2 / PaddleOCR 2.7.3 are pinned to it; **3.12+ will fail to install** |
| Node.js | 20+ | for the React UI |
| RAM | ~4 GB free | each OCR worker process holds its own model weights, ~0.61 GB measured |
| CPU | 4+ cores | the shipped config assumes 8 — see `ocr-config.properties` |

### 3.2 Start the three tiers, in this order

```bash
# 1. OCR engine — start FIRST, it is slow to boot (loads one model per worker)
cd cheque-ocr-sync/ocr-service
python -m venv venv
venv/Scripts/pip install -r requirements.txt        # Linux/macOS: venv/bin/pip
venv/Scripts/python -m uvicorn main:app --host 0.0.0.0 --port 8000

# 2. Orchestration backend
cd cheque-ocr-sync/backend
mvn spring-boot:run                                  # serves on :8080

# 3. Operator UI
cd CTS-Application
npm install
npm run dev                                          # http://localhost:5173
```

On Windows there is a one-click launcher that does steps 1 and 2, waits for each to become healthy,
and opens the browser. It ships as **`cheque-ocr-sync/run.bat.txt`** because mail systems refuse to
deliver `.bat` files, even inside a ZIP. To use it, rename the two files back:

```
cheque-ocr-sync/run.bat.txt   ->  cheque-ocr-sync/run.bat
cheque-ocr-sync/stop.bat.txt  ->  cheque-ocr-sync/stop.bat
```

They are plain text and unmodified — you can read them before renaming. The launcher is a
convenience only; the three commands above do exactly the same thing on any platform.

### 3.3 Confirm both services are up

```bash
curl http://localhost:8000/health                    # pool size, ceiling, config source
curl http://localhost:8080/api/cheques/batches       # returns [] until you run §3.4
```

An empty array is correct at this point — the database has just been created and holds no batches
yet.

### 3.4 Seed it: run one batch

This populates the database on **your** machine, and is how you see the verification screen with
real data. Point the folder input at the sample cheques shipped in `storage/`:

```bash
# Use the ABSOLUTE path to the extracted folder on your machine.
# Windows example:
curl -F "folderPath=D:\work\cts-cheque-ocr-integrated\storage\BATCH-001" ^
     http://localhost:8080/api/cheques/process

# Linux/macOS example:
curl -F "folderPath=/home/you/cts-cheque-ocr-integrated/storage/BATCH-001" \
     http://localhost:8080/api/cheques/process
```

Or do the same through the submit page the backend serves at `http://localhost:8080/`.

Expect roughly **1 cheque per second** on an 8-core machine at the shipped 4-worker setting, so
BATCH-001 (22 cheques) takes about 25 seconds once the OCR engines have loaded. **First run is
slower:** PaddleOCR downloads its model weights on first use, which needs internet access.

Then open `http://localhost:5173`, pick the batch, open a cheque, and verify it. The whole operator
workflow is now live against data your own machine produced.

### 3.5 Why no database is shipped — and what it means for your design

This is worth understanding before you build the integration, because it explains a constraint you
will hit yourself.

When the backend saves a cheque it records an **absolute** path for the file, and it must: the Java
tier hands that path string to the Python OCR service over HTTP (`pdfPath`), and the Python service
opens it in **its own process, with its own working directory**. A relative path would resolve to
two different places in the two tiers, so the absolute path is load-bearing, not an oversight.

A pre-seeded database would therefore carry this laptop's absolute paths, and every cheque image
and file download would fail on yours. Shipping the sample cheques and letting you generate the
database locally is the only portable option that does not change the application's behaviour.

**The design consequence for ServiceNow:** this is the same shared-filesystem constraint described
in §4. Any deployment that separates the two tiers must address it — see §4 and the decision we are
asking you for in §15.

### 3.6 Configuration — nothing is pinned to a particular machine

This package has been checked for machine-specific paths. Every location the system uses is either
relative to the project, derived at runtime, or settable from outside. Nothing needs editing to run
it somewhere new; the table below is the full set of knobs if you want to move something.

| What | How to change it | Default |
|---|---|---|
| OCR concurrency, ceiling, native threads, batch cap, folder-input root | `cheque-ocr-sync/config/ocr-config.properties` — plain text, read by **both** tiers, no rebuild | pool 4, ceiling 8, 2 native threads |
| Location of that properties file | `OCR_CONFIG_FILE` env var | found automatically by walking up from the source tree |
| Where cheque files are written | `-Dcheque.storage.dir=<path>` on the backend | `./storage`, relative to the backend's working directory |
| Database location | `spring.datasource.url` in `application.yml`, or `SPRING_DATASOURCE_URL` | `jdbc:h2:file:./data/chequedb`, relative |
| OCR service address | `OCR_SERVICE_URL` env var | `http://localhost:8000` |
| Allowed browser origins | `cts.ui.allowed-origins` property | `http://localhost:5173,http://127.0.0.1:5173` |
| Frontend API base | `VITE_API_BASE` env var | empty — same-origin, proxied in dev |
| Extra native library directories (Windows DLL search path) | `OCR_EXTRA_DLL_DIRS`, `;`-separated | empty; the Python and Paddle library directories are derived from the running interpreter |

Two things follow from "relative to the working directory": the backend creates `data/` and
`storage/` **wherever it is started from**. The launcher starts it from `cheque-ocr-sync/backend/`, so
they appear there. That is consistent and portable — just be aware the folder you pass to
`folderPath` is a separate, explicitly-given absolute path and is not affected by this.

---

## 4. Current topology and runtime configuration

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

**Critical deployment constraint.** The backend and the OCR service **share a filesystem.** The
backend saves each cheque once to `./storage/<batchId>/` and passes the *local file path* to the OCR
service — bytes are never re-uploaded between the two tiers. If your target deployment puts these on
different hosts, the OCR service must be changed to accept uploaded bytes per call. **Raise this
with us as a deployment decision before you build around either assumption.**

**Runtime configuration** lives in `config/ocr-config.properties`, deliberately outside both source
trees, and is read by **both** the Java and Python tiers so they can never drift:

| Property | Current | Meaning |
|---|---|---|
| `ocr.worker.pool-size` | `4` | Cheques OCR'd in parallel. Each is a separate OS **process** holding its own PaddleOCR engine. |
| `ocr.worker.max-pool-size` | `8` | Hard ceiling the UI may request. Guards machine RAM; requires restart to change. |
| `ocr.native.threads` | `2` | OpenMP threads *per engine*. Rule: `pool-size × native.threads ≤ CPU cores`. |
| `ocr.batch.max-cheques` | `0` | `0` = no limit on cheques per request. |
| `ocr.input.allowed-root` | *(empty)* | Confines the "read a server folder" input to one root. **Empty is a security hole — see §13.** |

Workers must be **processes, not threads**: PaddleOCR does not release Python's GIL, so N engines in
N threads take turns rather than running concurrently. Measured on an 8-core box, 20 cheques:

| Configuration | Time |
|---|---|
| 4 engines across threads | 67.0 s (identical to 1 engine — only 0.79/8 cores busy) |
| 1 process, 8 native threads | 38.2 s |
| **4 processes × 2 native threads** | **25.6 s** (4.97/8 cores busy) — current setting |
| 4 processes × 8 native threads | 42.1 s — oversubscribed, *slower* |

Memory measured at ~0.61 GB per worker process. Sustained throughput ≈ **1 cheque/second**.

---

## 5. Data model to create in ServiceNow

Two tables in a scoped application (suggested scope `x_cts_cheque`). Field types below are the
ServiceNow equivalents of the existing JPA entities.

### 5.1 `x_cts_cheque_batch` — one row per submission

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
| `total_amount_in_figures` | Decimal | **Nullable — see §10.3.** Derived, not stored by the engine. |

### 5.2 `x_cts_cheque_record` — one row per cheque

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
| `verified_account_number` | String (100) | **Operator's confirmation. Separate column by design — §10.1** |
| `verified_by` | Reference → sys_user | **Server-side identity, never client-supplied — §13** |
| `verified_at` | Date/Time | |
| `worker_thread_name` | String (100) | Diagnostics |
| `ocr_start_time` / `ocr_end_time` | Date/Time | Diagnostics |
| `ocr_duration_ms` | Integer | Drives the "time taken" column |

**Every extracted field carries its own independent confidence. There is deliberately no single
blended score** — a 95% account number must never prop up a 45% holder name in one averaged number
that hides both facts. **Do not add a composite confidence field.**

---

## 6. The five extracted fields, and how confidence is produced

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

**One deliberate exception, which must be preserved:** when the holder name comes from the
last-ditch best-effort tier, the raw score is multiplied by **0.4** before publishing. On a
396×298 px cheque, PaddleOCR rated `"SUERASHSHVEAS"` (actually `"SUBHASHISH VYAS"`) at 88.4% — it is
confident about characters it read *wrongly*. Publishing 88% beside a wrong name is worse than
publishing nothing, because a reviewer would trust it. Scaling lands it near 35%, which correctly
reads as "check this one".

### 6.1 Extraction rules that exist because of real misreads

Port these as-is if reimplementing; do not "clean them up" without testing against real OCR output.

- **MICR exclusion.** A digit run of **≥ 17 digits with no letters** is the MICR band, not an account
  number. Without this rule the band (`56024002206942330`, 17 digits) beat the real 14-digit account
  number simply by being longer. The threshold is 17 and not lower because banks do issue 15- and
  16-digit account numbers.
- **The payee is not the account holder.** Any line beginning `Pay`, and the line immediately after
  it, are excluded from holder-name search.
- **`For <NAME>` is the holder.** On an Indian cheque the signature block prints
  `For COWRKS RAIDURG-SKYVIEW`. The word `for` is otherwise a disqualifying English function word, so
  it is stripped as a *prefix only* — `FOR SOFTWARE TESTING ONLY` still correctly fails.
- **Hard vs soft rejection.** Function words and document vocabulary (`bearer`, `negotiable`,
  `signatory`, `ifsc`…) are fatal anywhere in a line. Specimen descriptors (`dummy`, `fictional`,
  `trial`, `test`, `data`…) reject the line **only if every token is one** — so `SPECIMEN COPY` is
  rejected but the genuine test-data holder name `NEHA DUMMY` survives.
- **Company names are account holders.** Hyphens, ampersands and apostrophes are valid name
  characters (`R&D LABS`, `ST. MARY'S TRUST`).
- **Amount separators cannot be trusted.** OCR swaps `,` and `.` freely. The correct Indian grouping
  (`XX,XX,XXX.PP` — last group 3 digits, middle groups 2) is rebuilt from *group lengths*, not from
  whatever punctuation OCR printed.

`cheque-ocr-sync/ocr-service/app/extractor.py` is the highest-value file in the system. Its regexes
look strange on purpose — each was built around a specific real misread. **If any extraction logic is
reimplemented, port it line for line and test against real raw OCR text before changing anything.**

### 6.2 `needs_review` and `review_reasons`

`needs_review` is true when **any** reason applies. The exact reason strings:

- `account number low confidence or missing` — no value, or tier confidence < 0.55
- `account holder name missing`
- `account holder name is a rough read from a low-quality image — characters are likely wrong, verify against the cheque` *(the best-effort tier)*
- `date missing`
- `amount in words missing`
- `amount in figures missing`

---

## 7. Integration contract — the existing REST API

Base: `http://<backend-host>:8080`. All responses `application/json` unless stated.
**There is currently no authentication on any endpoint. See §13.**

### 7.1 Read endpoints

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

Newest batch first. **No paging** — fine at the current batch count, needs a `Pageable` at a few
thousand.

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

`confidencePercent` is `null` **precisely when** `value` is `null` — there is nothing to be confident
about. `imageUrl` and `fileUrl` are server-built and already URL-encoded; **never construct these
paths by hand**, because a `chequeId` may contain characters needing escaping.

#### `GET …/cheques/{chequeId}/image?scale=2.5` → `image/png`

Rendered PNG of that exact page. `scale` is clamped server-side to **0.5–6.0**; a scale-20 render is
~64× the pixels and would sit in heap as a byte array. Default 2.5 matches what the OCR path itself
renders at, **so the operator is looking at the same pixels the engine read** — deliberately chosen
over something prettier. Response carries `Cache-Control: private, max-age=3600`, because a stored
page never changes once written; without it every zoom click re-renders server-side.

#### `GET …/cheques/{chequeId}/file`

The original upload, `Content-Disposition: inline`, content type probed from disk.

### 7.2 Write endpoints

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
(§8.2). If the client disconnects mid-batch, workers keep going and every result is still persisted.

### 7.3 Error contract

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

### 7.4 The OCR service API (internal, port 8000)

Called only by the orchestration tier, never by end users.

| Endpoint | Purpose |
|---|---|
| `POST /pool/ensure` `{size}` | Grow the worker-process pool before a batch. Over-asking is **clamped, not rejected** — the response says what was granted, and the caller bounds itself to that. |
| `POST /pdf/page-count` `{pdfPath}` | Instant, no rendering |
| `POST /ocr/page` `{pdfPath, pageNumber}` | Render + preprocess + OCR + extract, one page, in one worker process |
| `POST /render/page` `{pdfPath, pageNumber, scale}` | Rasterize to PNG for display. **No OCR, takes no worker process** — runs inline so a viewer refresh never slows a live batch. |
| `GET /health` | Pool size, ceiling, config source, accepted extensions |

---

## 8. What to build in ServiceNow

### 8.1 Integration posture — we have already chosen

**Build Option A: retain the existing Java tier as an integration facade.** ServiceNow talks only to
`:8080` over the REST contract in §7. Lowest risk; the validated batching, worker-pool bounding and
NDJSON streaming stay where they are. ServiceNow owns the workflow, tasks, UI and agent.

*Option B — ServiceNow replaces the Java tier* — would mean reimplementing, in ServiceNow: per-batch
pool sizing via `/pool/ensure`, a bounded concurrency model matching the granted pool size, page
counting and per-page dispatch, the batch/cheque state machine, and the amount parser in §10.3. A
naive sequential implementation will be ~2.6× slower than the current configuration.
**Do not build Option B without a written change note from us.**

The Python OCR engine is retained as an external service in either case.

### 8.2 Flows to build

1. **Submit Batch** — accept files (attachment or a server folder path), create the batch record,
   call `POST /api/cheques/process/stream`, and insert cheque records as NDJSON lines arrive.
   If a long-lived connection is not viable from ServiceNow, fall back to: call the non-streaming
   `POST /api/cheques/process` asynchronously, then **poll `GET /api/cheques/batches/{batchId}`** on
   an interval sized to the batch (≈ `totalCheques` seconds ÷ `workerThreads`).
   **Tell us which of the two you chose.**
2. **Ingest Results** — upsert on (`batch_id`, `cheque_id`). Idempotent: re-running must not
   duplicate rows or clobber an existing verification.
3. **Create Verification Tasks** — one task per cheque requiring an operator. Assign to the clearing
   operator group. Prioritise by `needs_review`, then ascending `account_number_confidence`.
4. **Record Verification** — on operator submit, write `verified_account_number`, `verified_by`,
   `verified_at`; set `needs_review = false`; in Option A also `PATCH` back to the Java tier so both
   systems agree.
5. **Batch Completion** — when every cheque is `PROCESSED`/`OCR_FAILED` **and** every `needs_review`
   cheque is verified, mark the batch cleared and notify the supervisor.
6. **Stall Detection** — a batch `PROCESSING` with no new cheque row for > 10 minutes is stalled;
   raise an incident against the OCR service.

### 8.3 The verification screen

Reproduce the existing operator workflow exactly — it is muscle memory for the clearing team.

- **Batch list** — cards showing `Batch Count / Amount`, `Processed / Pending`, `Clearing Type`,
  `Cycle No`. Labels are the real batch identifiers (`BATCH-001`), **not** friendly names like
  "Batch 1" — that is the string an operator quotes in a support ticket.
- **Cheque list** — one row per cheque: Unique ID, File Name, Account Number + confidence, Account
  Name + confidence, Time Taken (seconds, from `ocr_duration_ms / 1000`).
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

---

## 9. The AI Agent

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
3. For each review cheque, create a task whose description names the **specific** review reasons from
   §6.2 — never a generic "OCR confidence low". Attach the rendered cheque image.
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

**Guardrails — non-negotiable. Enforce these in the agent's configuration, not merely in its
instruction text.**

- **The agent must never call `verifyCheque` on its own judgement.** Verification is *the* human
  control in this workflow; an agent confirming an account number defeats the entire purpose of the
  screen. The agent may pre-fill a *suggestion* on the task, clearly labelled as a suggestion, and
  only a human may submit it.
- **The agent must never present an OCR value as confirmed.** Always show the value **and** its
  confidence together. A value without its confidence is misleading.
- **The agent must not average confidences** across fields or cheques into a single "batch
  confidence" score. Report the distribution, or the minimum, instead.
- **The agent may not change `ocr.worker.*` settings.** Pool sizing guards machine RAM and is
  deliberately not settable from a client.
- **No PII beyond what the task requires.** Account numbers and holder names are customer data; they
  must not be sent to any external service that is not part of this system.

---

## 10. Business rules that MUST be preserved

These are the rules a well-meaning developer is most likely to "fix". Each is here because the
obvious alternative was tried and was wrong.

### 10.1 The operator's correction is stored *beside* the OCR value, never over it

`verified_account_number` is a separate column. `account_number` keeps whatever the engine read,
forever. Overwriting is the obvious implementation and it is a trap: it erases the only evidence of
how well OCR actually did, and the accuracy numbers silently become 100%. The entire purpose of this
system is measuring OCR accuracy against human ground truth — an overwrite destroys the measurement.

### 10.2 A failed cheque is finished-badly, not pending

```
pending = max(0, total_cheques − processed_count − failed_count)
```

Counting a failure as pending would leave a batch with one unreadable file sitting at "9 / 1"
forever, looking like it never completed.

### 10.3 An unreadable amount contributes `null`, not `0.0`

`total_amount_in_figures` is the sum of every parseable `amount_in_figures` in the batch, or **null**
when nothing in it parsed. "No cheque in this batch had a readable amount" and "the amounts add up to
zero" are different facts and must render differently — the UI shows `—` for null.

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

### 10.4 Confidence is per-field and never blended

Already stated in §5.2 and §6. Repeated because it is the single most likely thing to be "simplified"
into one number.

### 10.5 The operator sees the pixels the engine read

Default render scale 2.5 matches the OCR render scale. Do not substitute a prettier or
higher-resolution render for the verification view — if the operator and the engine are looking at
different images, a disagreement between them means nothing.

---

## 11. Known gaps in the source system — decide, don't inherit

**`Clearing Type` and `Cycle No` have no backend source.** Nothing in `batch` or `cheque_record` can
supply them; the OCR system processes images and extracts fields, and knows nothing about clearing
cycles. In the reference implementation they are hardcoded constants (`NON-CTS`, `06`) in a single
file, deliberately, rather than invented per-batch values the server never sent. **In ServiceNow
these should become real data.** Either source them from the clearing-house feed, or model them as
batch fields populated at submission. **Do not carry the hardcoded constants forward into a system of
record, and do not invent per-batch values.**

**There is no upload path in the operator UI** — the reference UI only browses batches; submission
happens through a separate legacy page. The ServiceNow build should decide deliberately whether
operators submit batches or only review them. **Tell us which you chose.**

**A cheque that failed OCR renders as a blank account number and `0.00%`.** Honest, but it looks like
a bug to an operator. Give `OCR_FAILED` an explicit visual treatment and surface `error_message`.

**`GET /batches` has no paging.** Add pagination before this holds a realistic volume of batches, and
design the ServiceNow list view so it can be added without a contract break.

---

## 12. Non-functional requirements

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

## 13. Security — must be closed before production

The reference implementation is a proof of concept and is explicit about this. None of these are
acceptable in a ServiceNow production deployment handling real cheques:

1. **No authentication on any endpoint,** including the verification `PATCH`. Any caller can record a
   verification as any operator. The operator ID in the reference UI is a *display constant, not an
   identity*. In ServiceNow, `verified_by` must be the authenticated `sys_user`, enforced
   server-side, and **never accepted from the client.** Propose the ServiceNow-side auth approach
   (MID Server, mutual TLS, OAuth) — do not ship without one.
2. **`ocr.input.allowed-root` is empty.** Anyone who can reach the page can make the server read any
   folder it has access to, and the file names come back in the response. Set this before the system
   is shared.
3. **No authorisation model.** Add ACLs: operators verify cheques in batches assigned to their group;
   only supervisors clear a batch; nobody edits `account_number` or a recorded verification.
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

## 14. Acceptance criteria

The build is complete when all of the following hold:

1. Submitting a folder of 20 cheques creates one batch record and 20 cheque records, with
   `total_cheques = 20` and per-cheque `status`, five extracted fields and five independent
   confidences populated.
2. `processed_count + failed_count + pending = total_cheques` **at every point during processing**,
   not just at the end.
3. A cheque with an unreadable amount leaves the batch total as `—`, not `0.00`.
4. `"Rs. 4500/-"` contributes **4500.00** to the batch total, not 0.45.
5. A cheque whose MICR band is the longest digit run on the page still yields the **printed account
   number**, not the band.
6. Verifying a cheque writes `verified_account_number`, `verified_by`, `verified_at`, sets
   `needs_review = false`, and leaves `account_number` **byte-identical** to what OCR read.
7. The success tick appears only after a successful save; a failed save shows the error and leaves
   the form editable.
8. The account-number inputs accept digits only, maximum 20 characters.
9. Confidence bands render at exactly ≥ 95 / ≥ 80 / < 80.
10. The agent creates one task per review cheque, naming the specific review reasons, routed by
    reason as specified in §9.
11. The agent refuses to verify a cheque itself, and says why, when asked to.
12. A batch reports "ready to clear" only when every cheque is terminal **and** every review cheque
    is verified.
13. Killing the client mid-batch does not lose results already computed.
14. `verified_by` cannot be spoofed by a client-supplied value.

---

## 15. Questions and change control

Please do not resolve ambiguity by deciding. Send us a numbered list in this format:

```
Q<n>. <one-sentence question>
  Context : <file:line in the ZIP, or the section of this document, that prompted it>
  Options : <the readings you can see>
  Blocking: yes / no — and what is blocked
```

We will reply with either a clarification or a **numbered change note**. A change note is the only
thing that authorises a deviation from the attached code. Anything not covered by one should be
built to match the reference implementation.

**Decisions we are expecting back from you:** the shared-filesystem deployment question (§4), stream
vs poll (§8.2), whether operators submit batches or only review them (§11), and the authentication
approach (§13).

We can also provide, on request:

- a walkthrough session on the running reference implementation,
- additional cheque batches or edge-case samples,
- raw OCR output for specific cheques, for testing an extraction port,
- the target deployment topology, once the shared-filesystem decision is settled.

---

## 16. Where to look in the attached code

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

---

## 17. Summary of the request

> Build a scoped ServiceNow application, plus an orchestrating AI Agent, that reproduces the attached
> working system's data model, integration contract, verification screen and business rules exactly
> as implemented — using the existing Python OCR engine as an external service and the existing Java
> tier as an integration facade (Option A). Run the reference implementation first. Do not redesign
> the rules in §10. Raise questions in the §15 format rather than deciding; any modification will be
> issued by us as a written change note.
