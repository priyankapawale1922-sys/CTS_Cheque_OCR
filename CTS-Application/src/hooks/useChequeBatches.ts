import { getBatch, listBatches } from "../api/client";
import { toChequeBatch, toChequeBatchDetail } from "../api/adapters";
import type { ChequeBatch } from "../types";
import { useAsync } from "./useAsync";

/**
 * These return the app's OWN types, already adapted. App.tsx therefore reads
 * almost exactly as it did against the mock module — `batches` is still a
 * ChequeBatch[], `batch.files` is still a ChequeFile[].
 */

/** BatchListView — every batch, newest first, without their cheque rows. */
export function useBatchList() {
  return useAsync<ChequeBatch[]>(
    () => listBatches().then((rows) => rows.map(toChequeBatch)),
    [],
  );
}

/**
 * PdfListView and the cheque viewer — one batch WITH its cheques.
 *
 * Passing null is the "nothing selected" state rather than an error worth
 * showing, so it resolves to null instead of rejecting; App renders the batch
 * list in that case anyway.
 */
export function useBatchDetail(batchId: string | null) {
  return useAsync<ChequeBatch | null>(
    () => (batchId ? getBatch(batchId).then(toChequeBatchDetail) : Promise.resolve(null)),
    [batchId],
  );
}
