# Build Request to ServiceNow — CTS Cheque OCR Verification Application + AI Agent

**From:** CTS Cheque OCR project team
**To:** ServiceNow application build team / AI Agent Studio team
**Attachment:** `cts-cheque-ocr-integrated.zip` — the complete, running reference implementation
**Date:** 2026-08-23
**Document version:** 1.0

---

## 0. Read this section first

We are **not** asking you to design a cheque verification system from a written brief.

We have already built one. It works, it has been run against real batches, and its behaviour has
been measured and tuned. The attached ZIP is that system — full source, runnable, with a seeded
database and sample cheques included.

**Your task is to reproduce this system inside ServiceNow, behaving exactly as the attached code
behaves, and to add an AI Agent on top of it.**

So the ground rules are:

1. **The attached code is the specification.** Where this document, the detailed spec, and the code
   disagree, **the code wins**. Read it before you design anything.
2. **Build it as-is.** Do not redesign the workflow, rename the fields, merge the confidence
   scores, simplify the data model, or "improve" any of the rules in §6 below. Several of those
   rules look wrong until you know why they exist — the reasons are documented, and each one is
   there because the obvious alternative was tried and failed.
3. **If a modification is needed, we will tell you.** Any change to scope, schema, contract or
   behaviour will come from us in writing, as a numbered change note. Please do not make
   behavioural changes on your own initiative.
4. **If something is unclear, ambiguous, or looks like a defect — ask us, don't decide.** Use the
   question format in §9. We will answer, and if the answer is "yes, change it", you will get that
   as a written change note.

Run the reference implementation before you write a line of ServiceNow code. §3 tells you how; it
takes about 30 minutes end to end. Everything after that will make far more sense once you have
seen the actual screen and the actual JSON.

---

## 1. What the system does (one paragraph)

This is the **Cheque Truncation System (CTS)** clearing workflow for an Indian bank — specifically
the screen `Signature Verification -> Level 1 -> Full A/C No Data Entry`. Cheques arrive as scanned
images or PDFs in a clearing batch. An OCR engine reads five fields off every cheque (account
number, account holder name, cheque date, amount in words, amount in figures) and reports a
**separate confidence score for each field**. Because a misread account number sends money to the
wrong account, **every cheque requires a human operator to confirm the account number before the
batch can clear.** The operator sees the cheque image, the OCR reading and the confidence, and
types or copies the confirmed number. The whole system exists to answer one measurable question:
**how accurate is the OCR engine on real cheques?** Every design rule follows from that.

---

## 2. What is in the attached ZIP

`cts-cheque-ocr-integrated.zip` — 113 files, ~3 MB unpacked (2.7 MB compressed), no build artefacts.

```
cts-cheque-ocr-integrated/
├── SERVICENOW-AGENT-PROMPT.md      ** THE DETAILED SPECIFICATION — 13 sections, read in full
├── SERVICENOW-HANDOVER-PROMPT.md     this document
├── INTEGRATION.md                    how the two tiers were wired, and the decisions taken
│
├── CTS-Application/                  React 19 + TypeScript + Vite — the operator UI
│   ├── src/api/                      client.ts, types.ts, adapters.ts  <- the exact wire contract
│   ├── src/components/Workspace/     the verification screen you are replacing
│   ├── src/hooks/useAccountNumber.ts <- verification form behaviour, submit semantics
│   ├── src/config/clearing.ts        clearing-house constants (see §7 — known gap)
│   └── package.json, vite.config.ts
│
├── cheque-ocr-sync/
│   ├── backend/                      Spring Boot 3.3.2, Java 17 — orchestration + H2
│   │   ├── src/main/java/com/bank/checkocr/
│   │   │   ├── controller/           ChequeQueryController (reads), ChequeProcessController (writes)
│   │   │   ├── dto/                  QueryDtos.java, Dtos.java  <- every JSON payload shape
│   │   │   ├── entity/               Batch.java, ChequeRecord.java  <- the schema to mirror
│   │   │   ├── service/              ChequeQueryService (verify + amount parser),
│   │   │   │                         ChequeProcessingService (batching, pool bounding, storage)
│   │   │   ├── repository/           JPA repositories
│   │   │   └── exception/            GlobalExceptionHandler  <- the error contract
│   │   ├── src/main/resources/application.yml   <- timeouts, multipart limits, H2 config
│   │   └── pom.xml
│   │
│   ├── ocr-service/                  FastAPI + PaddleOCR 2.7.3, Python 3.11
│   │   ├── main.py                   the OCR service API (port 8000)
│   │   ├── app/extractor.py          ** FIELD EXTRACTION HEURISTICS — highest-value file
│   │   ├── app/process_pool.py       worker-process pool + the measurements behind it
│   │   ├── app/preprocess.py, pdf_utils.py, engine_pool.py, ocr_worker.py, native_libs.py
│   │   └── requirements.txt
│   │
│   ├── config/ocr-config.properties  ** runtime tuning, read by BOTH tiers, heavily commented
│   ├── run.bat / stop.bat            Windows one-click start/stop
│   └── README.md
│
├── data/chequedb.mv.db               seeded H2 database — BATCH-001 and BATCH-002, ready to browse
└── storage/
    ├── BATCH-001/  22 cheque PDFs
    └── BATCH-002/   7 cheque PDFs
```

**Deliberately excluded from the ZIP** (regenerate them locally, they are not source):
`backend/target/`, `CTS-Application/node_modules/`, `ocr-service/venv/`, `__pycache__/`, `.git/`,
and the H2 lock file.

**Data-protection note:** every cheque PDF in `storage/` is a **synthetic specimen generated with
ReportLab**. There is no real customer data anywhere in this ZIP — no live account numbers, no real
account holders, no production scans. You may use these freely in a development environment.

---

## 3. Milestone 0 — run the reference implementation before designing anything

This is a required first step, not a suggestion. Two of the rules in §6 will not make sense to you
until you have seen the screen.

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| JDK | **17** | `java.version` is pinned to 17 in `pom.xml` |
| Maven | 3.9+ | must be on `PATH` |
| Python | **3.11** | PaddleOCR 2.7.3 / paddlepaddle 2.6.2 are pinned to it; 3.12+ will fail to install |
| Node.js | 20+ | for the React UI |
| RAM | ~4 GB free | each OCR worker process holds its own model weights, ~0.61 GB measured |
| CPU | 4+ cores | the shipped config assumes 8; see `ocr-config.properties` |

### Start the three tiers, in this order

```bash
# 1. OCR engine — start this FIRST, it is slow to boot (loads one model per worker)
cd cheque-ocr-sync/ocr-service
python -m venv venv
venv/Scripts/pip install -r requirements.txt      # Linux/macOS: venv/bin/pip
venv/Scripts/python -m uvicorn main:app --host 0.0.0.0 --port 8000

# 2. Orchestration backend
cd cheque-ocr-sync/backend
mvn spring-boot:run                                # serves on :8080

# 3. Operator UI
cd CTS-Application
npm install
npm run dev                                        # http://localhost:5173
```

On Windows, `cheque-ocr-sync/run.bat` does steps 1 and 2 for you, waits for each to become
healthy, and opens the browser.

### Confirm it works

```bash
curl http://localhost:8000/health                  # pool size, ceiling, config source
curl http://localhost:8080/api/cheques/batches     # should return BATCH-002 then BATCH-001
```

The bundled H2 database at `data/chequedb.mv.db` already holds **BATCH-001 (22 cheques)** and
**BATCH-002 (7 cheques)**, and the matching cheque files are in `storage/`. So the read endpoints,
the images and the whole verification screen work immediately — **you do not need to run an OCR
batch to explore the system.** Open `http://localhost:5173`, pick a batch, open a cheque, and
verify it.

### Then, once, run a real batch

Submit `storage/BATCH-001` through the UI's folder input, or:

```bash
curl -F "folderPath=<abs-path>/storage/BATCH-001" http://localhost:8080/api/cheques/process
```

Expect roughly **1 cheque per second** on an 8-core machine with the shipped 4-worker config. Watch
`processed_count` and `failed_count` move. This is the throughput ServiceNow must be built to
tolerate — see §7.

---

## 4. What we are asking you to build in ServiceNow

Full detail is in **`SERVICENOW-AGENT-PROMPT.md` inside the ZIP** — 13 sections, including the
complete data model (§4), the full REST contract with real payloads (§6), the ServiceNow build
breakdown (§7), the non-negotiable business rules (§8), and the acceptance criteria (§12). Treat
that document as the contract. What follows is only the shape of it.

### 4.1 Scoped application, four deliverables

1. **Custom tables** mirroring the existing `batch` and `cheque_record` schema
   (`SERVICENOW-AGENT-PROMPT.md` §4, and the JPA entities in `entity/`). ServiceNow becomes the
   system of record for batches, extracted fields and operator verifications.
2. **IntegrationHub / Flow Designer flows** that submit cheques to the OCR engine, ingest results,
   and keep batch state current (spec §7.2).
3. **A UI Builder / Workspace verification screen** — cheque image beside the OCR values, per-field
   confidence bands, one confirmed account number submitted per cheque (spec §7.3).
4. **An AI Agent** that orchestrates the batch lifecycle and triages exceptions (spec §7.4, and §5
   below).

### 4.2 Integration posture — we have already chosen

**Build Option A: retain the existing Java tier as an integration facade.** ServiceNow talks only to
`http://<backend-host>:8080` over the REST contract in spec §6. The validated batching, worker-pool
bounding and streaming stay where they are; ServiceNow owns the workflow, the tasks, the UI and the
agent.

Option B (ServiceNow replaces the Java tier) is documented in the spec for completeness. **Do not
build Option B without a written change note from us.**

The Python OCR engine is **retained as an external service in both options.** Do not attempt to
reimplement optical character recognition inside ServiceNow.

### 4.3 The deployment constraint you must design around

The backend and the OCR service **share a filesystem today.** The backend saves each cheque once to
`./storage/<batchId>/` and passes the *local file path* to the OCR service — bytes are never
re-uploaded between the two tiers. If your target deployment puts these on different hosts, the OCR
service must be changed to accept uploaded bytes per call. **Raise this with us as a deployment
decision before you build around either assumption.**

---

## 5. The AI Agent — role and hard guardrails

Full detail in `SERVICENOW-AGENT-PROMPT.md` §7.4.

**Role.** Orchestrate the cheque clearing batch lifecycle and act as first-line triage for
exceptions, so operators spend their time only on cheques that genuinely need a human eye. It
triages every completed batch into *clean* / *needs review* / *failed*, raises one task per review
cheque naming the **specific** review reason, routes by reason, answers supervisor questions about
batch state from live tool calls, and escalates a stalled batch with the engine health readings that
explain most stalls.

**These guardrails are non-negotiable and must be enforced in the agent's configuration, not merely
written into its instructions:**

- **The agent must never verify a cheque itself.** Verification is *the* human control in this
  workflow. An agent confirming an account number defeats the entire purpose of the screen. The
  agent may pre-fill a **suggestion** on a task, clearly labelled as a suggestion; only a human may
  submit it.
- **The agent must never present an OCR value without its confidence.** A value shown alone is
  misleading.
- **The agent must not average confidences** across fields or cheques into a single "batch
  confidence" number. Report the distribution, or the minimum.
- **The agent may not change any `ocr.worker.*` setting.** Pool sizing is a machine-RAM guard and is
  deliberately not settable from a client.
- **No customer data leaves this system.** Account numbers and holder names must not be sent to any
  external service that is not part of this application.

---

## 6. Behaviours that must be reproduced exactly — do not "fix" these

Each of these is here because the obvious alternative was implemented, tested, and found wrong.
Rationale in `SERVICENOW-AGENT-PROMPT.md` §8.

| # | Rule | Why it is not a bug |
|---|---|---|
| 1 | **The operator's correction is stored *beside* the OCR value, never over it.** `verified_account_number` is a separate field; `account_number` keeps whatever the engine read, forever. | Overwriting erases the only evidence of how well OCR performed. Accuracy silently becomes 100%, and the system's entire purpose is destroyed. |
| 2 | **A failed cheque is finished-badly, not pending.** `pending = max(0, total − processed − failed)`. | Counting a failure as pending leaves a batch with one unreadable file stuck at "9 / 1" forever, looking like it never completed. |
| 3 | **An unreadable amount contributes `null`, not `0.0`.** The UI renders it as an em dash. | A zero makes an incomplete total look complete and correct. `"Rs. 4500/-"` must contribute **4500.00**, not 0.45 — see the parser in `ChequeQueryService.java`, tested against 18 real OCR outputs. |
| 4 | **Confidence is per-field and never blended.** Five fields, five independent scores. | A single blended score hides exactly the case that matters: a high-confidence name next to a low-confidence account number. |
| 5 | **The operator sees the same pixels the engine read.** The image is rendered at `scale=2.5`, matching the OCR render path — chosen over something prettier on purpose. | If the operator sees a cleaner image than the engine did, they cannot judge whether a misread was reasonable. |

Two more, from the same section: `confidencePercent` is `null` **precisely when** `value` is null;
and `imageUrl` / `fileUrl` are **server-built and already URL-encoded — never construct those paths
by hand**, because a `chequeId` can contain characters needing escaping.

**On the extraction logic:** `cheque-ocr-sync/ocr-service/app/extractor.py` is the highest-value
file in the system. Its regexes look strange on purpose — each one was built around a specific real
OCR misread (the MICR band being the longest digit run on the page is the classic one). **If any
extraction logic is reimplemented, port it line for line and test against real raw OCR text before
changing anything.**

---

## 7. Known gaps — these are already decided, do not invent solutions

These are documented in `SERVICENOW-AGENT-PROMPT.md` §9 and §11. We list them here so you do not
spend time rediscovering them or, worse, silently filling them in.

| Gap | Status | What we need from you |
|---|---|---|
| **No authentication on any endpoint.** The REST API at `:8080` is completely open today. | Known. Acceptable in the current single-machine POC, **must be closed before production.** | Propose the ServiceNow-side auth approach (MID Server, mutual TLS, OAuth). Do not ship without one. |
| **`verified_by` is client-supplied and spoofable.** | Known defect. | In ServiceNow this must come from the authenticated session, never from the request body. This is acceptance criterion 14. |
| **`ocr.input.allowed-root` is empty**, so the "read a server folder" input can read any folder the server process can reach. | Known security hole. | Must be set before this reaches any shared environment. |
| **`Clearing Type` and `Cycle No` have no backend source.** They are hardcoded constants in `CTS-Application/src/config/clearing.ts`. | Deliberate. The OCR backend knows nothing about clearing cycles. | Keep them as configuration in one place. **Do not invent per-batch values.** We will issue a change note when the real clearing-house feed exists. |
| **`GET /api/cheques/batches` has no paging.** | Fine at the current batch count, needs a `Pageable` at a few thousand. | Design the ServiceNow list view so paging can be added without a contract break. |
| **The streaming endpoint holds one HTTP request open for the entire batch** — 250 cheques is over an hour. Spring's async timeout is set to `-1` for this. | Deliberate. | Either build for a genuinely long-lived connection, **or** poll the read endpoints instead (spec §7.2). Polling is the safer choice in ServiceNow; confirm which you have chosen. |

---

## 8. Definition of done

The full list is `SERVICENOW-AGENT-PROMPT.md` §12 (14 criteria). We will accept the build against
that list. The ones most often missed:

- `processed + failed + pending = total_cheques` **at every point during processing**, not just at
  the end.
- `"Rs. 4500/-"` contributes **4500.00** to the batch total, not 0.45.
- A cheque whose MICR band is the longest digit run on the page still yields the **printed account
  number**, not the band.
- Verifying a cheque leaves `account_number` **byte-identical** to what OCR read.
- The success tick appears **only after the save actually succeeds**; a failed save shows the error
  and leaves the form editable.
- Confidence bands render at exactly **>= 95 high / >= 80 medium / < 80 low**.
- The agent **refuses** to verify a cheque itself, and says why, when asked to.
- `verified_by` **cannot** be spoofed by a client-supplied value.

---

## 9. How to raise questions and request changes

Please do not resolve ambiguity by deciding. Send us a numbered list in this format:

```
Q<n>. <one-sentence question>
  Context : <file:line in the ZIP, or the spec section, that prompted it>
  Options : <the readings you can see>
  Blocking: yes / no — and what is blocked
```

We will reply with either a clarification or a **numbered change note**. A change note is the only
thing that authorises a deviation from the attached code. Anything not covered by one should be
built to match the reference implementation.

We can also provide, on request:

- a walkthrough session on the running reference implementation,
- additional cheque batches or edge-case samples,
- raw OCR output for specific cheques, for testing an extraction port,
- the target deployment topology, once the shared-filesystem decision in §4.3 is settled.

---

## 10. Summary of the request

> Build a scoped ServiceNow application, plus an orchestrating AI Agent, that reproduces the
> attached working system's data model, integration contract, verification screen and business
> rules exactly as implemented — using the existing Python OCR engine as an external service and
> the existing Java tier as an integration facade. Read `SERVICENOW-AGENT-PROMPT.md` in the ZIP as
> the detailed specification, and the source code as the final authority. Run the reference
> implementation first. Do not redesign the rules in §6. Raise questions in the §9 format rather
> than deciding; any modification will be issued by us as a written change note.
