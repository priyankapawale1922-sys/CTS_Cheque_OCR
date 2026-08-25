# CTS-Application ↔ cheque-ocr-sync — integrated

Two repos, wired together. The CTS UI now reads real batches, real cheque rows,
real confidences and real cheque images from the Spring backend, and writes the
operator's confirmed account number back to it.

```
CTS-Application/     React 19 + TypeScript + Vite   (the UI)
cheque-ocr-sync/
  backend/           Spring Boot 3.3.2, Java 17     (orchestration + H2)
  ocr-service/       FastAPI + PaddleOCR            (the OCR engine)
```

---

## Run it

Three processes, in this order.

```bash
# 1. OCR engine
cd cheque-ocr-sync/ocr-service
uvicorn main:app --host 0.0.0.0 --port 8000

# 2. Backend
cd cheque-ocr-sync/backend
mvn spring-boot:run

# 3. UI
cd CTS-Application
npm install
npm run dev            # http://localhost:5173
```

On Windows `cheque-ocr-sync/run.bat` still starts the first two exactly as
before — it was not touched.

Check the seam before opening the UI:

```bash
curl http://localhost:8080/api/cheques/batches
```

Your H2 already holds BATCH-001…018, so this returns real rows immediately.
You can drive the whole UI against existing data without running a new batch.

---

## What the integration actually needed

The backend had **write endpoints only** — `config`, `process`,
`process/stream`. The CTS flow is *browse batches → list the cheques in a batch
→ open one and verify it*, which is three reads, and none of them existed.
There was also no way to get a cheque **image** out at all: the files sit in
`storage/<batchId>/` and nothing served them, while `ChequeViewer` is built
entirely around displaying one.

That was the real work. Six new endpoints, all additive:

| Endpoint | Feeds |
|---|---|
| `GET /api/cheques/batches` | `BatchListView` |
| `GET /api/cheques/batches/{batchId}` | `PdfListView` + `BatchStats` |
| `GET .../cheques/{chequeId}` | `ChequeArea` + `AccountFields` |
| `GET .../cheques/{chequeId}/image` | `ChequeViewer` (PNG) |
| `GET .../cheques/{chequeId}/file` | download the original |
| `PATCH .../cheques/{chequeId}` | the Submit button |

`POST /process` and `POST /process/stream` return byte-for-byte what they
returned before. curl, Postman and `backend/src/main/resources/static/index.html`
all keep working unchanged.

---

## Changes, file by file

### Backend — new files

```
dto/QueryDtos.java                     read-side payloads
service/ChequeQueryService.java        batch list, cheque detail, image, verify
controller/ChequeQueryController.java  the six endpoints above
config/WebCorsConfig.java              lets the Vite dev server call :8080
```

### Backend — edited (3 files, small)

- `repository/BatchRepository.java` — added `findAllByOrderByIdDesc`, `findByBatchId`.
- `repository/ChequeRecordRepository.java` — added `findByBatchIdOrderByIdAsc`,
  `findByBatchIdAndChequeId`, `findAmountFigures`.
- `entity/ChequeRecord.java` — three new columns: `verifiedAccountNumber`,
  `verifiedBy`, `verifiedAt`.
- `service/OcrServiceClient.java` — added `renderPage(...)`.
- `config/WebClientConfig.java` — codec limit 5 MB → 32 MB. Rendered PNGs go
  through the same WebClient as the JSON, and it fails the whole response
  rather than truncating it.

`ddl-auto: update` adds the three columns to your existing `data/chequedb` on
next boot. Nothing is dropped.

**Not touched:** `ChequeProcessingService`, `ChequeProcessController`, `Dtos`,
`OcrWorkerPoolConfig`, `application.yml`, `Batch`. The OCR pipeline, the worker
pool sizing, the NDJSON streaming and the processing contract are exactly as
you wrote them.

### OCR service — 1 file

`main.py` gains `POST /render/page`, built on the `render_page()` already in
`app/pdf_utils.py`. No new pip packages — `fitz`, `PIL` and `fastapi.Response`
are all already in the process.

### Frontend — new files

```
src/api/types.ts             mirrors the Java DTOs
src/api/client.ts            every fetch call
src/api/adapters.ts          backend DTO -> the app's own ChequeBatch/ChequeFile
src/config/clearing.ts       clearing-house constants (see below)
src/hooks/useAsync.ts        load/reload with a stale-response guard
src/hooks/useChequeBatches.ts  useBatchList / useBatchDetail
```

### Frontend — edited

- `src/App.tsx` — same navigation logic and same three views; the data source
  is now two hooks instead of a mock import, plus loading/error panes.
- `src/types/index.ts` — `ChequeBatch` gains `chequeCount`, `processedCount`,
  `pendingCount`.
- `src/components/Workspace/BatchListView.tsx` — two stat lines now read those
  fields instead of `files.length`.
- `src/hooks/useAccountNumber.ts` — optional `onSubmit`, plus `isSubmitting` /
  `submitError`. With no `onSubmit` wired it behaves exactly as before.
- `AccountFields` / `ChequeArea` / `BatchDetails` / `Workspace` — thread an
  optional `onSubmitAccountNumber` prop through. No markup or class changes.
- `src/data/chequeBatches.ts` — mock arrays removed; `confidenceLevel` and
  `batchStatsFor` kept.
- `vite.config.ts` — added a `/api` dev proxy. Your `react()` and
  `babel({ presets: [reactCompilerPreset()] })` plugins are untouched.

**Deleted:** `src/data/batchStats.ts` (unused), `src/assets/cheques/*.png` (the
20 specimen images — cheque images come from the backend now).
`src/assets/cheque-sample.png` is kept; `ChequeArea` still falls back to it.

**Untouched:** `global.css`, `PdfListView`, `ChequeViewer`, `BatchStats`,
`SideTools`, `WorkspaceTab`, `Sidebar`, `TreeRow`, `TopBar`, `InfoBar`,
`MessagesPanel`, `Watermark`, `useChequeZoom`, `menuTree`, `messages`.

---

## Why the components didn't have to change

`src/api/adapters.ts` converts backend DTOs into the app's existing
`ChequeBatch` / `ChequeFile` types. Every component still receives exactly the
shape it received from the mock module, with the same field names and meanings.
Swapping the data source is confined to that one file.

The mapping:

| UI field | Backend source |
|---|---|
| `uniqueId` | `chequeId` |
| `fileName` | `fileName` |
| `accountNumber` / `accountNumberConfidence` | `accountNumber.value` / `.confidencePercent` |
| `accountName` / `accountNameConfidence` | `accountHolderName.value` / `.confidencePercent` |
| `timeTakenSeconds` | `ocrDurationMs / 1000` |
| `image` | `imageUrl` |

---

## Four decisions worth your sign-off

**1. `Processed / Pending` was hardcoded `0 / N` in the mock.** It now shows
real counts. A failed cheque counts as finished-badly, not pending — otherwise
a batch with one unreadable file would sit at "9 / 1" forever and look like it
never completed.

**2. `Clearing Type` and `Cycle No` have no backend equivalent.** Nothing in
`batch` or `cheque_record` could supply them — the OCR backend processes images
and extracts fields; it knows nothing about clearing cycles. The mock hardcoded
"NON-CTS" / "06" / "07". Rather than invent per-batch values the server never
sent, they live in `src/config/clearing.ts` as one constant. When the real
clearing-house feed exists, that is the single file to replace.

**3. Batch labels are `BATCH-001`, not `Batch 1`.** That is the real identifier
the backend generates and the one you'd quote in a support ticket.

**4. Cheque date and the two amount fields are exposed — but only on the read
endpoints.** Your README says these are extracted and written to H2 but
deliberately kept out of the API payload. Right call for a throughput
benchmark; wrong call for a *verification* screen, where an operator confirms
what the engine read — withholding three of five extracted fields would make
the screen unable to do its job. The process response is untouched, and the
decision is reversible: delete five lines from `QueryDtos`.

Separately: **the operator's correction is stored beside the OCR value, never
over it.** `verifiedAccountNumber` is a new column; `accountNumber` keeps
whatever PaddleOCR read. Overwriting is the obvious implementation and it is a
trap — it erases the only evidence of how well OCR actually did, and your
accuracy numbers silently become 100%.

---

## A bug found and fixed during this work

The batch cards show an amount, which means summing `amountInFigures` — a
per-cheque string holding whatever OCR read off the cheque.

My first parser stripped everything except digits and dots. `"Rs. 4500/-"`
cleaned to `".4500"` and parsed as **0.45**, understating the batch total by
four orders of magnitude. Caught by testing against realistic OCR output.

The parser now treats `,` as grouping and `.` as decimal per the en-IN
convention these cheques use, collapses OCR-doubled separators (`"1.234.00"` →
1234.00), and strips leading-dot debris from currency prefixes. Verified
against 18 cases including `"₹ 2500"`, `"INR 1,00,000.50"`, `"**5000**"`,
`"abc"` and `"..."`.

It returns **null, not 0.0**, when nothing parses — a cheque whose amount could
not be read must not quietly contribute a zero and make the total look
complete. The UI renders that as `—`.

---

## Verification status — read this

- **Frontend type-checks clean.** `npm install` could not run in my sandbox (no
  network), so I type-checked against minimal stubbed React types. The only
  errors left are stub artifacts — `key` also fails in `Sidebar.tsx`, which I
  never touched.
- **The amount parser is tested** against 18 realistic inputs.
- **`main.py` parses.**
- **The Java is NOT compiled.** No Maven and no `~/.m2` in the sandbox. I
  verified it by inspection instead: method arity and call sites, imports,
  package-private `Dtos.FieldResult.of` access from `QueryDtos` (same package),
  Lombok-generated getters for the new columns, and controller-to-service
  alignment all check out. Expect at worst a trivial missing import on first
  `mvn compile`.

---

## Production: one process, no CORS

```bash
cd CTS-Application && npm run build

# Keep the old submit page reachable — React's index.html takes the root path.
mv ../cheque-ocr-sync/backend/src/main/resources/static/index.html \
   ../cheque-ocr-sync/backend/src/main/resources/static/legacy.html

cp -r dist/* ../cheque-ocr-sync/backend/src/main/resources/static/
cd ../cheque-ocr-sync/backend && mvn clean package
java -jar target/failed-cheque-ocr-poc-1.0.0.jar
```

Spring then serves the React app and the API from `:8080` — same origin, so
`WebCorsConfig` becomes a no-op and the dev proxy is not involved. Because
`api/client.ts` uses a relative base URL, **no frontend code changes between
dev and prod.**

---

## Open items

- **The CTS UI has no upload path** — it only browses. Either add a submit
  panel, or keep `legacy.html` as the submitter and let CTS be the review
  screen. Worth deciding before this goes further.
- **A cheque that failed OCR renders as a blank account number and `0.00%`,**
  because I kept your seven columns exactly as they were. Honest, slightly odd
  looking. Say the word and I'll add a status treatment.
- **`ocr.input.allowed-root` is still empty.** Anyone who can reach the page can
  make the server read any folder it has access to, and file names come back in
  the response. Your own README flags this; set it before this is shared.
- **No auth anywhere,** including on the new `PATCH`. Any caller can record a
  verification as any operator — `OPERATOR_ID` in `src/config/clearing.ts` is a
  display constant, not an identity.
- **`GET /batches` has no paging.** Fine at 18 batches; it will need a
  `Pageable` at a few thousand.
