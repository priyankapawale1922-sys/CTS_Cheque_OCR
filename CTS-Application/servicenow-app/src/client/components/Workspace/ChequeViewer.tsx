import { useEffect, useState } from "react";
import { fetchChequeImage } from "../../api/client";

interface ChequeViewerProps {
  imageSrc: string;
}

type Kind = "image" | "pdf" | "tiff" | "unknown";

type ViewState =
  | { status: "loading" }
  | { status: "ready"; url: string; kind: Kind }
  | { status: "error"; message: string };

/**
 * ServiceNow often labels attachments application/octet-stream, so the real
 * type comes from the first bytes of the file.
 */
function sniffKind(b: Uint8Array, mime: string): Kind {
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf"; // %PDF
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image"; // PNG
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image"; // JPEG
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image"; // GIF
  if (b[0] === 0x42 && b[1] === 0x4d) return "image"; // BMP
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image"; // WEBP
  if (
    (b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) ||
    (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a)
  )
    return "tiff";
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return mime.includes("tif") ? "tiff" : "image";
  return "unknown";
}

const MIME: Record<Kind, string> = {
  image: "",
  pdf: "application/pdf",
  tiff: "image/tiff",
  unknown: "application/octet-stream",
};

/** Local previews (fallback SVG, a picked file) need no server round trip. */
function isLocal(src: string): boolean {
  return !src || src.startsWith("data:") || src.startsWith("blob:");
}

export default function ChequeViewer({ imageSrc }: ChequeViewerProps) {
  const [view, setView] = useState<ViewState>(
    isLocal(imageSrc)
      ? { status: "ready", url: imageSrc, kind: "image" }
      : { status: "loading" },
  );

  useEffect(() => {
    if (isLocal(imageSrc)) {
      setView({ status: "ready", url: imageSrc, kind: "image" });
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setView({ status: "loading" });

    (async () => {
      try {
        const raw = await fetchChequeImage(imageSrc);
        const head = new Uint8Array(await raw.slice(0, 16).arrayBuffer());
        const kind = sniffKind(head, raw.type);

        // Re-type the blob so the browser shows it inline instead of downloading it.
        const typed = MIME[kind] ? new Blob([raw], { type: MIME[kind] }) : raw;
        objectUrl = URL.createObjectURL(typed);

        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setView({ status: "ready", url: objectUrl, kind });
      } catch (e) {
        console.error("[ChequeViewer] Image load failed:", imageSrc, e);
        if (!cancelled) {
          setView({
            status: "error",
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageSrc]);

  return (
    <div className="cheque-window">
      <div className="cheque-img-wrap" id="chequeImgWrap">
        {view.status === "loading" && (
          <div className="cheque-msg">Loading cheque image…</div>
        )}

        {view.status === "error" && (
          <div className="cheque-msg">
            Could not load cheque image: {view.message}
          </div>
        )}

        {view.status === "ready" && view.kind === "image" && (
          <img
            id="chequeImage"
            className="cheque-img"
            src={view.url}
            alt="Cheque Image"
          />
        )}

        {view.status === "ready" && view.kind === "pdf" && (
          <iframe
            id="chequeImage"
            className="cheque-pdf"
            src={`${view.url}#toolbar=0&navpanes=0&view=FitH`}
            title="Cheque Image"
          />
        )}

        {view.status === "ready" &&
          (view.kind === "tiff" || view.kind === "unknown") && (
            <div className="cheque-msg">
              {view.kind === "tiff"
                ? "This cheque is a TIFF file, which browsers cannot display. "
                : "This file type cannot be previewed. "}
              <a href={view.url} download>
                Download it
              </a>
            </div>
          )}
      </div>
    </div>
  );
}
