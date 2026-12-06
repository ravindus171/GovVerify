import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Overlay } from "../../components/Overlay";
import { Button } from "../../components/ui/button";
import { locale } from "../../i18n";
import type {
  InvestigationInput,
  InvestigationSession,
} from "../../domain/models";
import { canIncludeScreenshot, type ExportOptions } from "./reportPdf";

export function PdfExport({
  session,
  input,
}: {
  session: InvestigationSession;
  input?: InvestigationInput;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [options, setOptions] = useState<ExportOptions>({
    extracted: false,
    screenshot: false,
    activity: false,
  });
  const generating = useRef(false);
  async function download() {
    if (generating.current) return;
    generating.current = true;
    setBusy(true);
    setError("");
    try {
      const { generateReport } = await import("./reportPdf");
      const blob = await generateReport(
        session,
        options,
        locale(),
        (key) => t(key),
        input,
      );
      const url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download =
        "GovVerify-" +
        session.id.replace(/[^a-zA-Z0-9_-]/g, "") +
        "-" +
        locale() +
        ".pdf";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setOpen(false);
    } catch (e) {
      const key =
        e instanceof Error &&
        ["pdfFontError", "pdfTooLong", "pdfScreenshotUnavailable"].includes(
          e.message,
        )
          ? e.message
          : "pdfExportError";
      setError(key);
    } finally {
      generating.current = false;
      setBusy(false);
    }
  }
  if (!session.result || !["completed", "partial"].includes(session.status))
    return null;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setOptions({ extracted: false, screenshot: false, activity: false });
          setError("");
          setOpen(true);
        }}
      >
        <Download size={18} />
        {t("pdfDownload")}
      </Button>
      {open && (
        <Overlay
          title={t("pdfReport")}
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <p>{t("pdfPrivacy")}</p>
          <p className="muted">{t("pdfImageText")}</p>
          {session.status === "partial" && (
            <p className="notice">{t("pdfIncomplete")}</p>
          )}
          <fieldset disabled={busy}>
            <legend>{t("pdfOptions")}</legend>
            {(["extracted", "screenshot", "activity"] as const).map((key) => (
              <label className="checkbox" key={key}>
                <input
                  type="checkbox"
                  checked={options[key]}
                  disabled={
                    key === "screenshot" && !canIncludeScreenshot(input)
                  }
                  onChange={(e) =>
                    setOptions((value) => ({
                      ...value,
                      [key]: e.target.checked,
                    }))
                  }
                />
                {t("pdfOption_" + key)}
              </label>
            ))}
          </fieldset>
          {!canIncludeScreenshot(input) && (
            <small>{t("pdfScreenshotUnavailable")}</small>
          )}
          {error && <p role="alert">{t(error)}</p>}
          <span role="status">{busy ? t("pdfGenerating") : ""}</span>
          <div className="actions">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button disabled={busy} onClick={() => void download()}>
              <Download size={18} />
              {t(busy ? "pdfGenerating" : "pdfDownload")}
            </Button>
          </div>
        </Overlay>
      )}
    </>
  );
}
