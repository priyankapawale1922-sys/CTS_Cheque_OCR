# Failed-Cheque OCR — Synchronous Batch POC

One API: `POST /api/cheques/process`. Send **many cheques in a single
request — one cheque per file**, as PDFs or images. The request blocks while
a bounded worker pool runs PaddleOCR across them in parallel, and the full
JSON result comes back in that single response once every cheque is done.
Java Spring Boot + H2, Python + PaddleOCR. There is also a browser UI at
`http://localhost:8080/` over the streaming variant of the same endpoint.

Five things define the contract:

1. **The user chooses concurrency per batch, in the UI** — the "Parallel
   files" control. The backend sizes its worker pool to that number and the
   OCR service grows its engine pool to match, with no restart.
   [`config/ocr-config.properties`](config/ocr-config.properties) sets the
   default that control starts on and the ceiling it can never exceed.
2. **Two ways in, use either** - upload the files, or type a folder path and
   let the server read every cheque sitting in it. Nothing is uploaded in
   that case and nothing in the folder is modified.
3. **A cheque may be a PDF or an image** — `.pdf .png .jpg .jpeg .tif
   .tiff .bmp`. A multi-page PDF or multi-frame TIFF becomes one cheque per
   page/frame.
4. **The file name IS the cheque's unique identifier** —
   `chq_001.pdf` → `chequeId: "chq_001"`.
5. **Every extracted field carries its own confidence** — nothing is
   averaged into one blended score.

## Giving it cheques: upload, or point at a folder

Either works, and they can be combined in one request.

```bash
# upload the files
curl -X POST http://localhost:8080/api/cheques/process \
  -F "files=@/path/to/chq_001.pdf" \
  -F "files=@/path/to/chq_002.jpg"

# or name a folder ON THE SERVER and let it read what is inside
curl -X POST http://localhost:8080/api/cheques/process \
  -F "folderPath=C:\cheques\inbox"
```

Folder rules, all deliberate:

- **Top level only, not recursive.** Pointing at a folder processes what you
  can see in it, rather than quietly walking a deep tree.
- **Non-cheque files are skipped silently.** A `notes.txt` next to the
  cheques is not an error; only the accepted extensions are picked up.
- **Files are read where they lie — not copied.** A 250-cheque folder would
  otherwise be duplicated into `storage/` on every run. Nothing in the
  folder is written to or moved.
- **Names are sorted**, so rerunning the same folder gives the same order.

Because this makes the server read a path the browser chose, there is a
guard — off by default:

```properties
ocr.input.allowed-root=          # empty: any folder the server can read
ocr.input.allowed-root=C:\cheques  # only this folder and below
```

Empty is fine on a single-user machine. **Set it before this goes anywhere
shared**: without it, anyone who can open the page can make the server read
any folder it has access to, and the file names come back in the results.
Uploads are unaffected either way.

## Setting the parallelism

**Per batch:** move the **Parallel files** control in the UI, or send a
`workerThreads` form field to either endpoint. That number is the batch's
worker pool. Nothing to restart.

**The default and the ceiling:** `config/ocr-config.properties` — read by
**both** services, so the Java thread pool and the Python engine count can
never drift apart:

```properties
ocr.worker.pool-size=4      # what the UI's control starts on (and the
                            # default for callers that send no workerThreads)
ocr.worker.max-pool-size=8  # the most the UI/API may ever ask for
ocr.native.threads=1        # native threads per engine (optional, see below)
ocr.batch.max-cheques=250   # max cheques per request
```

| To change | Do this |
|---|---|
| Parallelism, for one batch | Move the UI control, or send `workerThreads` |
| The default everyone starts on | Edit `ocr.worker.pool-size`, restart both services |
| The ceiling | Edit `ocr.worker.max-pool-size`, restart both services |
| Nothing else | — no code edit, no `mvn package`, no env var needed |

The ceiling is enforced **server-side**, not just in the browser: a request
asking for more is clamped, not rejected. It exists because each unit of
parallelism is another complete PaddleOCR engine holding its own copy of the
model weights (~1.5-2 GB), so it is the guard between a browser slider and
this machine's RAM — which is exactly why it is not settable from the UI.

Engines are built **on demand** up to that ceiling and then reused, so a high
ceiling costs nothing until somebody actually asks for it. The pool never
shrinks: tearing engines down would mean paying the model-load cost again the
next time the number goes back up.

How Java finds it: `spring.config.import` in `application.yml` looks for
`../config/ocr-config.properties`, then `./config/…`, then `$OCR_CONFIG_FILE`
(later wins). The pool size is deliberately **not** in `application.yml`
anymore, so the external file is the single source of truth. How Python
finds it: [`app/config.py`](ocr-service/app/config.py) walks up to
`<repo>/config/`, or honours `OCR_CONFIG_FILE`.

Confirm what actually loaded — both services announce it at startup, and:

```bash
curl http://localhost:8000/health
# {"status":"ok","workerThreads":4,          <- engines that exist right now
#  "startingWorkerThreads":4,"maxWorkerThreads":8,
#  "acceptedImageExtensions":[".bmp",".jpeg",".jpg",".png",".tif",".tiff"],
#  "nativeThreadsPerEngine":1,"configFile":"..."}

# what the UI builds its controls from
curl http://localhost:8080/api/cheques/config
# {"defaultWorkerThreads":4,"maxWorkerThreads":8,"maxCheques":250,
#  "acceptedExtensions":[".bmp",".jpeg",".jpg",".pdf",".png",".tif",".tiff"]}
```

On the Java side it's in the startup banner (`OCR worker threads: 4`), on
every `BATCH START`/`BATCH COMPLETE` log line, and in `batch.worker_threads`
in H2 — so each benchmark run stays self-documenting without putting thread
internals in the API payload.

**Sizing note**: each PaddleOCR engine loads its own copy of the model
weights — pool size 8 is roughly 8x the memory (and startup time) of pool
size 1. Budget ~1.5–2 GB per unit and pick the number from your free RAM
first, cores second.

**`ocr.native.threads` matters more than it looks.** PaddleOCR spawns its
own native maths threads *on top of* the pool. Uncapped, each engine grabs
one per CPU core — so pool-size 4 on a 4-core box means ~16 threads fighting
over 4 cores, and raising the pool size makes things *slower*. Setting `1`
(the shipped default) keeps the pool size the real bound. Leave the value
empty for the old uncapped behaviour.

## Architecture

```
POST /api/cheques/process   (files=chq_001.pdf, files=chq_002.pdf, ... )
      │  (this call BLOCKS until step 7 finishes)
      ▼
Java Spring Boot
  1. save every uploaded file under storage/<batchId>/ (its own extension)
  2. page-count each PDF (instant — no rendering), across the same pool
  3. create one ChequeRecord row per cheque in H2, chequeId = file name,
     status PENDING — assigned before any OCR runs
      │
      ▼
  4. submit every cheque to a FIXED thread pool
     (size = the batch's workerThreads, clamped to ocr.worker.max-pool-size,
      then to what the OCR service could grant)
  5. pool runs exactly poolSize cheques at once — rest queue, pool never grows
       each task: call Python /ocr/page → update H2 row → log timing
       one cheque's exception → that cheque OCR_FAILED, others unaffected
  6. CompletableFuture.allOf(...).join() — the controller thread waits here
      │
      ▼ (once every task above has finished)
  7. aggregate all results, compute processingTimeSeconds + throughput
  8. return the full JSON — THIS is when the HTTP response finally goes out
      │
      ▼
Python FastAPI (:8000) — internal only
  - /pdf/page-count — instant, just opens the PDF and counts pages
  - /ocr/page — renders ONE page + OCR + extraction, each field with its
    own confidence
    - pool of N independent PaddleOCR engine instances (N = the same value
      from the same file) — a single engine isn't safe for concurrent calls
```

## Why this matches every requirement

- **Threads configured outside the code** — chosen per batch in the UI, with
  the default and ceiling in one properties file read by both services. No
  rebuild either way.
- **One POST does everything, end to end** — receive many cheques, parallel
  OCR, save, wait, return. No second endpoint needed for results.
- **Bounded, user-configurable, no thread-per-cheque, no dynamic scaling** —
  `Executors.newFixedThreadPool(poolSize)`, built per batch and shut down
  when it ends. Upload 250 cheques with Parallel files = 4 and exactly 4 are
  in flight at any instant.
- **250 cheques, no cross-contamination** — `chequeId` (the file name) is
  assigned at row-creation, before OCR starts; each worker updates only its
  own row. Duplicate file names in one request get `_2`, `_3` suffixes so
  ids stay unique.
- **One failure doesn't stop the batch** — try/catch lives inside each
  cheque's task; `OCR_FAILED` is a normal outcome for that one cheque, and
  `allOf().join()` still completes normally afterward. A file that isn't a
  readable cheque — or isn't an accepted type at all — is reported as a
  failed cheque, not a failed request, so one stray file can't sink the
  other 249.
- **100 concurrent users** — Tomcat's thread pool (200) can hold 100
  concurrent *blocked* requests fine; what's genuinely bounded is OCR
  throughput itself, via the small worker pool. See the honest caveat below.

## Run it

```bash
# Terminal 1 — Python + PaddleOCR
cd ocr-service
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000

# Terminal 2 — Java backend
cd backend
mvn spring-boot:run
```

Neither command takes a thread setting — both read
`config/ocr-config.properties`.

## Test it

```bash
# many cheques, one request - the "files" field repeats.
# PDFs and images can be mixed freely in the same batch.
curl -X POST http://localhost:8080/api/cheques/process \
  -F "files=@/path/to/chq_001.pdf" \
  -F "files=@/path/to/chq_002.jpg" \
  -F "files=@/path/to/chq_003.png"

# choose the parallelism for this batch (the same field the UI sends).
# Omit it for the configured default; out-of-range values are clamped,
# not rejected.
curl -X POST http://localhost:8080/api/cheques/process \
  -F "files=@/path/to/chq_001.pdf" \
  -F "files=@/path/to/chq_002.pdf" \
  -F "workerThreads=6"

# whole folder (bash)
curl -X POST http://localhost:8080/api/cheques/process \
  $(for f in /path/to/cheques/*.pdf; do echo -n "-F files=@$f "; done)
```

```powershell
# PowerShell equivalent
$files = Get-ChildItem C:\cheques\*.pdf | ForEach-Object { "files=@$($_.FullName)" }
curl.exe -X POST http://localhost:8080/api/cheques/process @($files | ForEach-Object { "-F"; $_ })
```

`file=` (singular) is still accepted so older one-PDF clients keep working.

This call will simply hang (no response yet) for as long as OCR takes —
that's expected. On Postman, bump the request timeout (Settings → General →
Request Timeout) to 0/unlimited before testing 250 files, or Postman will
cut the connection client-side even though the server's still working fine.
Also raise Postman's own file-count limit expectations — 250 attachments on
one `files` key is fine for the server (`max-request-size: 600MB`).

### Exact response shape

```json
{
  "batchId": "BATCH-001",
  "status": "COMPLETED",
  "totalFiles": 250,
  "totalCheques": 250,
  "processedCount": 249,
  "failedCount": 1,
  "processingTimeSeconds": 52.4,
  "throughputChequesPerSec": 4.77,
  "results": [
    {
      "chequeId": "chq_001",
      "fileName": "chq_001.pdf",
      "pageNumber": 1,
      "status": "PROCESSED",
      "accountNumber":     { "value": "501234567890",    "confidencePercent": 85.0 },
      "accountHolderName": { "value": "PRIYANKA PAWALE", "confidencePercent": 70.0 },
      "needsReview": false,
      "workerThreadName": "ocr-worker-3",
      "ocrDurationMs": 1180,
      "errorMessage": null
    },
    {
      "chequeId": "chq_002",
      "fileName": "chq_002.pdf",
      "pageNumber": 1,
      "status": "OCR_FAILED",
      "accountNumber":     { "value": null, "confidencePercent": null },
      "accountHolderName": { "value": null, "confidencePercent": null },
      "needsReview": true,
      "workerThreadName": "ocr-worker-1",
      "ocrDurationMs": 240,
      "errorMessage": "OCR call failed for page 1"
    }
  ]
}
```

**Confidences are per field, never blended.** The old single `confidence`
number (an average of account number + holder name) is gone: a 95% account
number no longer props up a 45% name behind one figure that hid both facts.
`confidencePercent` is `null` exactly when `value` is `null` — there's
nothing to be confident about.

**Extracted but deliberately not in the response**: cheque date, amount in
words, amount in figures, the per-cheque review reasons, and the pool size
the batch ran with. The Python service still extracts all of them and they
are still written to H2 with their own confidence columns — they're just
kept out of the API payload. Query them in the H2 console, or read them off
the `OCR END` log line, which prints every field's confidence. The pool size
is in `batch.worker_threads` and in both services' startup banners.

**Identifier**: `chequeId` is the uploaded file name minus `.pdf`. If a PDF
unexpectedly carries more than one page, page 1 keeps the plain name and
each extra page becomes its own cheque — `chq_007`, `chq_007_p002`,
`chq_007_p003` — so nothing is silently dropped.

## Logs

Every cheque:
```
2026-08-17 10:15:03 INFO OCR START batchId=BATCH-001 chequeId=chq_001 page=1 thread=ocr-worker-3 startTime=2026-08-17T10:15:03Z
2026-08-17 10:15:04 INFO OCR END   batchId=BATCH-001 chequeId=chq_001 page=1 thread=ocr-worker-3 durationMs=1180 status=PROCESSED accountNumberConf=85.0 accountHolderConf=70.0 dateConf=80.0 amountWordsConf=75.0 amountFiguresConf=75.0
```
Once the whole batch finishes:
```
2026-08-17 10:15:55 INFO BATCH COMPLETE batchId=BATCH-001 totalCheques=250 processed=249 failed=1 workerThreads=4 processingTimeSeconds=52.40 throughputChequesPerSec=4.77
```
Worker thread names are `ocr-worker-1 … ocr-worker-N`, so a `GROUP BY
worker_thread_name` in H2 shows at a glance how many workers really ran.

## Benchmarking 2 / 4 / 8 workers

1. Edit **one line** in `config/ocr-config.properties`:
   `ocr.worker.pool-size=2` (then 4, then 8)
2. Restart both services (Python reloads N engine instances — this takes
   longer as N grows, budget more startup time at 8)
3. Submit the same set of PDFs and read `processingTimeSeconds` and
   `throughputChequesPerSec` straight from the response — no extra tooling
   needed. Which pool size produced the number is in the startup banner, the
   `BATCH COMPLETE` log line, and `batch.worker_threads` in H2

Keep `ocr.native.threads=1` while benchmarking, otherwise the native thread
oversubscription described above muddies the comparison.

## Dummy DB — H2

File-based (`./data/chequedb`), survives restarts. Browse at
`http://localhost:8080/h2-console` — JDBC URL `jdbc:h2:file:./data/chequedb`,
user `sa`, blank password. Schema is `ddl-auto: update`, so the new columns
below are added to an existing DB automatically.

```sql
CREATE TABLE batch (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  batch_id VARCHAR UNIQUE NOT NULL,       -- "BATCH-001"
  source_file_name VARCHAR NOT NULL,      -- "chq_001.pdf (+249 more)"
  pdf_path VARCHAR NOT NULL,              -- the batch's storage folder
  total_files INT,
  total_cheques INT NOT NULL,
  worker_threads INT,                     -- pool size this batch ran with
  processed_count INT,
  failed_count INT,
  status VARCHAR NOT NULL,                -- PROCESSING | COMPLETED
  submitted_at TIMESTAMP NOT NULL,
  completed_at TIMESTAMP,
  processing_time_seconds DOUBLE
);

CREATE TABLE cheque_record (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  batch_id VARCHAR NOT NULL,
  cheque_id VARCHAR NOT NULL,             -- the file name, e.g. "chq_001"
  source_file_name VARCHAR,               -- as uploaded, e.g. "chq_001.pdf"
  pdf_path VARCHAR,
  page_number INT NOT NULL,
  status VARCHAR NOT NULL,                -- PENDING|PROCESSING|PROCESSED|OCR_FAILED
  account_number VARCHAR,
  account_number_confidence_percent DOUBLE,
  account_holder_name VARCHAR,
  account_holder_confidence_percent DOUBLE,
  cheque_date VARCHAR,
  cheque_date_confidence_percent DOUBLE,
  amount_in_words VARCHAR,
  amount_in_words_confidence_percent DOUBLE,
  amount_in_figures VARCHAR,
  amount_in_figures_confidence_percent DOUBLE,
  needs_review BOOLEAN,
  review_reasons VARCHAR,
  error_message VARCHAR,
  worker_thread_name VARCHAR,
  ocr_start_time TIMESTAMP,
  ocr_end_time TIMESTAMP,
  ocr_duration_ms BIGINT,
  UNIQUE (batch_id, cheque_id)
);
```

## Honest caveat: what "blocking" means under real 100-user load

This design means the HTTP response genuinely waits for all OCR to finish.
If 100 users each submit 250 cheques at once, they're all competing for the
*same* small worker pool (e.g. 4 workers) — the 25,000 cheques get processed
4-at-a-time regardless of how many users are waiting, so later-arriving
requests will have much longer response times, potentially minutes. This
isn't a bug — it's the direct, correct consequence of "bounded pool, no
dynamic scaling, wait for the full result." Raising `ocr.worker.pool-size`
raises throughput only as far as your RAM and cores allow; past that it
makes things worse, not better. If per-request latency under heavy load
matters more than "one blocking call is simple to test," the async
submit-and-poll design is the alternative — worth knowing both exist and
which tradeoff you actually want in production.

## What this POC deliberately doesn't do

- No auth on the endpoint
- No retry if the Python service is briefly down mid-batch
- No hot-reload of the config file — it's read once at startup, so a change
  needs a restart (deliberate: engines and pools are built once)
- No horizontal scaling — one Java instance, one Python instance, pool size
  is a per-machine hardware bound
- `pdfPath` is a local filesystem path shared between Java and Python —
  fine on one machine, breaks if split across hosts
- No signature-image detection: the confidences above come from *text*
  extraction heuristics, not from finding a signature on the cheque

## Troubleshooting

**Pool size change had no effect** — both services read the file only at
startup; restart them. Then check `curl localhost:8000/health` and the Java
startup banner (`OCR worker threads: N`) to see what each one actually
loaded, and `configFile` to see *which* file it read.

**Request hangs forever / times out** — check the Python terminal for
errors; if that process died mid-batch, in-flight calls will hang until
Java's WebClient timeout (2 min) rather than fail fast.

**"OCR call failed" for many cheques** — confirm the Python service actually
finished loading (startup logs show "Engine pool ready" before it can serve
requests) and that both sides report the same pool size: `curl
localhost:8000/health` for Python, the startup banner for Java.

**Adding workers made it slower** — set `ocr.native.threads=1` and retest;
see the note in the configuration section.
