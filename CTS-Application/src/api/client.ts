import type { BatchDetail, BatchSummary, ChequeDetail, UiConfig } from "./types";

/**
 * The single place this app talks to the backend. No component calls fetch()
 * directly — when the API moves or gains auth, this file is the only edit.
 *
 * The base URL is empty by default, which makes every request same-origin:
 * in dev, Vite's proxy (vite.config.ts) forwards /api to :8080; in production
 * the built app is served BY Spring from the same origin. Identical code path
 * either way, so nothing has to be reconfigured at deploy time.
 */
const BASE = import.meta.env.VITE_API_BASE ?? "";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * The backend's GlobalExceptionHandler returns {timestamp, status, error}.
 * Anything else — a proxy 502, an HTML error page — falls back to the status
 * line, so the user never sees a raw "Unexpected token < in JSON".
 */
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (body && typeof body.error === "string") return body.error;
  } catch {
    /* not JSON — fall through */
  }
  return `${res.status} ${res.statusText}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return (await res.json()) as T;
}

export const getConfig = () => request<UiConfig>("/api/cheques/config");

export const listBatches = () => request<BatchSummary[]>("/api/cheques/batches");

export const getBatch = (batchId: string) =>
  request<BatchDetail>(`/api/cheques/batches/${encodeURIComponent(batchId)}`);

export const getCheque = (batchId: string, chequeId: string) =>
  request<ChequeDetail>(
    `/api/cheques/batches/${encodeURIComponent(batchId)}/cheques/${encodeURIComponent(chequeId)}`,
  );

/**
 * Records the operator's confirmed account number. Does NOT overwrite what OCR
 * read — the backend stores it in its own column beside the original.
 */
export const verifyCheque = (
  batchId: string,
  chequeId: string,
  verifiedAccountNumber: string,
  verifiedBy?: string,
) =>
  request<ChequeDetail>(
    `/api/cheques/batches/${encodeURIComponent(batchId)}/cheques/${encodeURIComponent(chequeId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verifiedAccountNumber, verifiedBy }),
    },
  );
