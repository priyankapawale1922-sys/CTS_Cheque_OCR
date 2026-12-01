import { useEffect, useState } from "react";

interface ChequeViewerProps {
  imageSrc: string;
}

type Kind = "image" | "pdf" | "tiff" | "unknown";

type ViewState =
  | { status: "loading" }
  | { status: "ready"; url: string; kind: Kind }
  | { status: "error"; message: string };

/**
 * ServiceNow serves /sys_attachment.do with a generic or download content type,
 * and the attachment is often the uploaded PDF rather than a rendered PNG, so
 * pointing <img> straight at it shows a broken image. Sniff the real bytes.
 */
function sniffKind(bytes: Uint8Array, mime: string): Kind {
  const b = bytes;
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf"; // %PDF
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image"; // PNG
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image"; // JPEG
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image"; // GIF
  if (b[0] === 0x42 && b[1] === 0x4d) return "image"; // BMP
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image"; // WEBP
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a))
    return "tiff";
  if (mime.startsWith("image/")) return mime.includes("tif") ? "tiff" : "image";
  if (mime === "application/pdf") return "pdf";
  return "unknown";
}

const MIME: Record<Kind, string> = {
  image: "",
  pdf: "application/pdf",
  tiff: "image/tiff",
  unknown: "application/octet-stream",
};

export default function ChequeViewer({ imageSrc }: ChequeViewerProps) {
  const [view, setView] = useState<ViewState>({ status: "loading" });

  useEffect(() => {
    // Local previews (bundled sample, picked file) render directly.
    if (!imageSrc || imageSrc.startsWith("blob:") || imageSrc.startsWith("data:") || !/sys_attachment|\/api\//.test(imageSrc)) {
      setView({ status: "ready", url: imageSrc, kind: "image" });
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setView({ status: "loading" });

    (async () => {
      try {
        const res = await fetch(imageSrc, { credentials: "same-origin" });
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const raw = await res.blob();
        const head = new Uint8Array(await raw.slice(0, 16).arrayBuffer());
        const kind = sniffKind(head, raw.type);
        if (kind === "unknown" && raw.type.includes("text/html")) {
          throw new Error("Server returned a page instead of the file (session expired or no access)");
        }
        // Re-type the blob so the browser renders it inline instead of downloading.
        const typed = MIME[kind] ? new Blob([raw], { type: MIME[kind] }) : raw;
        objectUrl = URL.createObjectURL(typed);
        if (!cancelled) setView({ status: "ready", url: objectUrl, kind });
      } catch (e) {
        if (!cancelled) setView({ status: "error", message: e instanceof Error ? e.message : String(e) });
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
        {view.status === "loading" && <div className="cheque-msg">Loading cheque image…</div>}

        {view.status === "error" && (
          <div className="cheque-msg">
            Could not load cheque image: {view.message}
          </div>
        )}

        {view.status === "ready" && view.kind === "image" && (
          <img id="chequeImage" className="cheque-img" src={view.url} alt="Cheque Image" />
        )}

        {view.status === "ready" && view.kind === "pdf" && (
          <iframe
            id="chequeImage"
            className="cheque-pdf"
            src={`${view.url}#toolbar=0&navpanes=0&view=FitH`}
            title="Cheque Image"
          />
        )}

        {view.status === "ready" && (view.kind === "tiff" || view.kind === "unknown") && (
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
