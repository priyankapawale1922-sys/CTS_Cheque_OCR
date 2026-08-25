# CTS Signature Verification UI

A front-end recreation of a cheque signature-verification screen, built with
React, TypeScript, and Vite.

It covers the "Full A/C No Data Entry" flow: browsing cheque batches,
listing the cheque PDFs inside a batch, and opening an individual cheque to
verify its account number and signature.

> This is a static, front-end-only UI. There is no backend — all batch, PDF,
> and OCR data comes from local sample data.

---

## Project structure

```
CTS/
├── index.html
├── package.json
├── src/
│   ├── App.tsx              # Top-level layout + navigation state
│   ├── main.tsx              # React entry point
│   ├── styles/
│   │   └── global.css        # All styling
│   ├── types/
│   │   └── index.ts          # Shared TypeScript types
│   ├── data/
│   │   ├── menuTree.ts       # Sidebar menu structure
│   │   ├── messages.ts       # Bottom message panel rows
│   │   └── chequeBatches.ts  # Batch → PDF file data (account numbers, confidence, images)
│   ├── components/
│   │   ├── TopBar/           # Top bar + info bar
│   │   ├── Sidebar/          # Left-hand menu tree
│   │   ├── Workspace/
│   │   │   ├── BatchListView.tsx   # Batch cards
│   │   │   ├── PdfListView.tsx     # Table of cheque PDFs in a batch
│   │   │   ├── Workspace.tsx       # Cheque viewer tab wrapper
│   │   │   ├── BatchDetails.tsx    # Cheque area + stats panel
│   │   │   ├── ChequeArea.tsx      # Cheque image + account number fields
│   │   │   ├── ChequeViewer.tsx    # Zoomable cheque image
│   │   │   ├── SideTools.tsx       # Right-hand icon toolbar
│   │   │   ├── BatchStats.tsx      # Batch/processed/pending stats
│   │   │   ├── AccountFields.tsx   # Confidence / OCR value / Copy / Upload row
│   │   │   └── WorkspaceTab.tsx    # Tab bar with title + close
│   │   ├── MessagesPanel/    # Bottom message table
│   │   └── Watermark/        # Background watermark text
│   ├── hooks/
│   │   ├── useAccountNumber.ts  # Edit/Copy/Submit state for account number field
│   │   └── useChequeZoom.ts     # Zoom in/out/reset state for cheque image
│   └── assets/
│       └── cheques/          # Rendered cheque images
```

---

## Setup

**Prerequisites:** Node.js 18+ and npm

```bash
cd CTS
npm install
npm run dev
```

Open the local URL Vite prints (usually `http://localhost:5173`).

Other commands:

```bash
npm run build     # type-check and build for production
npm run preview   # preview the production build locally
npm run lint       # run linting
```
