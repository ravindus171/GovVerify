import type {
  InvestigationInput,
  InvestigationSession,
  Locale,
} from "../../domain/models";
import { webUrl } from "../../domain/safety";
import { imagePdf, wrapText } from "./pdfWriter";

export type ExportOptions = {
  extracted: boolean;
  screenshot: boolean;
  activity: boolean;
};
type Translate = (key: string) => string;
export type ReportBlock = { title?: string; text: string };
export function redactSecrets(value: string) {
  return value
    .replace(/AIza[\w-]{20,}|sk-[\w-]{20,}/g, "[credential removed]")
    .replace(
      /((?:password|api[_ -]?key|authorization|otp|pin)(?:\s*[:=]\s*|\s+(?:is\s+)?))\S+/gi,
      "$1[removed]",
    )
    .replace(/\b\d{9}[vVxX]\b|\b(?:\d[ -]?){9,18}\d\b/g, "[number removed]");
}
export function canIncludeScreenshot(input?: InvestigationInput) {
  return input?.screenshotRedacted === true && input.file?.type === "image/png";
}
export function reportBlocks(
  s: InvestigationSession,
  options: ExportOptions,
  lang: Locale,
  t: Translate,
  now: Date,
): ReportBlock[] {
  if (!s.result || !["completed", "partial"].includes(s.status))
    throw new Error("pdfUnavailable");
  const r = s.result;
  const blocks: ReportBlock[] = [];
  const add = (title: string, lines: (string | undefined | null)[]) => {
    const text = lines.filter((line): line is string => !!line).join("\n");
    if (text) blocks.push({ title: t(title), text: redactSecrets(text) });
  };
  add("pdfReport", [
    t("reference") + " · " + s.id,
    t("pdfGenerated") + " · " + now.toISOString(),
    t("investigationMode") + " · " + (r.mode ? t(r.mode) : t("unknown")),
    t(s.status),
  ]);
  if (s.status === "partial") add("partial", [t("pdfIncomplete")]);
  add("verdict", [t(r.verdict), r.explanation]);
  add("next", r.actions);
  for (const f of r.findings)
    add("findings", [
      f.labels?.[lang] ?? f.title,
      f.severity ? t("severity_" + f.severity) : t(f.status),
      f.descriptions?.[lang] ?? f.explanation,
      options.extracted ? f.claim : null,
      f.evidence.length ? t("sources") + " · " + f.evidence.join(", ") : null,
      f.limitations,
    ]);
  if (options.extracted && s.claims) {
    add(
      "claims",
      Object.entries(s.claims)
        .filter(
          ([, v]) =>
            v !== null &&
            v !== undefined &&
            v !== "" &&
            (!Array.isArray(v) || v.length > 0),
        )
        .map(
          ([key, value]) =>
            t(key) +
            " · " +
            (Array.isArray(value)
              ? value.join(", ")
              : typeof value === "boolean"
                ? t(value ? "yes" : "pdfNo")
                : value),
        ),
    );
  }
  for (const c of r.campaigns ?? [])
    add("relatedCampaign", [
      c.title,
      c.matched_on?.join(", "),
      c.report_count !== undefined
        ? t("reports") + " · " + c.report_count
        : null,
    ]);
  for (const e of r.evidence)
    add("evidence", [
      e.id + " · " + e.title,
      e.publisher,
      e.excerpt,
      e.sourceUrl && webUrl(e.sourceUrl) ? e.sourceUrl : null,
      t("approval") + " · " + t(e.approval),
      t(e.freshness),
      e.reviewed ? t("reviewed") + " · " + e.reviewed : null,
      e.published ? t("published") + " · " + e.published : null,
      e.version ? t("version") + " · " + e.version : null,
      e.directlyFetched === undefined
        ? null
        : t(e.directlyFetched ? "directFetch" : "indexedOnly"),
    ]);
  for (const u of r.urls)
    add("linkChecks", [
      options.extracted ? u.original : null,
      u.domain,
      u.channel,
      u.lookalike,
      u.threat.detail,
      u.flags?.join(", "),
      u.threatTypes?.join(", "),
      u.evidence.length ? t("sources") + " · " + u.evidence.join(", ") : null,
    ]);
  for (const item of r.technical ?? [])
    add("pdfRuleOutcomes", [
      item.tool.replaceAll("_", " ") + " · " + item.status.replaceAll("_", " "),
      item.summary,
    ]);
  if (options.activity)
    for (const e of s.events)
      add("activity", [
        e.tool.replaceAll("_", " ") + " · " + t(e.status),
        e.status === "toolError"
          ? t("providerUnavailable")
          : e.tool === "qr" && !options.extracted
            ? t("pdfContentOmitted")
            : e.detail,
      ]);
  add("limits", r.limitations);
  add("pdfDisclaimer", [t("footerIndependence"), t("pdfNotOfficial")]);
  return blocks;
}

export async function generateReport(
  s: InvestigationSession,
  options: ExportOptions,
  lang: Locale,
  t: Translate,
  input?: InvestigationInput,
) {
  const blocks = reportBlocks(s, options, lang, t, new Date());
  if (options.screenshot && !canIncludeScreenshot(input))
    throw new Error("pdfScreenshotUnavailable");
  for (const [family, sample] of [
    ["Inter", "Report"],
    ["Noto Sans Sinhala", "සිංහල"],
    ["Noto Sans Tamil", "தமிழ்"],
  ]) {
    if (
      !(await document.fonts.load('400 12px "' + family + '"', sample)).length
    )
      throw new Error("pdfFontError");
  }
  const width = 595.28,
    height = 841.89,
    margin = 44,
    bottom = 784;
  const family = 'Inter, "Noto Sans Sinhala", "Noto Sans Tamil", sans-serif';
  const pages: HTMLCanvasElement[] = [];
  let canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    y = 0;
  function page() {
    if (pages.length >= 100) throw new Error("pdfTooLong");
    canvas = document.createElement("canvas");
    canvas.width = Math.round(width * 2);
    canvas.height = Math.round(height * 2);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("pdfExportError");
    ctx = context;
    ctx.scale(2, 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#0b1b3f";
    ctx.fillRect(0, 0, width, 48);
    ctx.font = "600 16px " + family;
    ctx.fillStyle = "#ffffff";
    ctx.fillText("GovVerify", margin, 30);
    if (s.status === "partial") {
      ctx.font = "400 10px " + family;
      ctx.fillStyle = "#ffb366";
      ctx.textAlign = "right";
      ctx.fillText(t("partial"), width - margin, 30);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = "#ff8a1f";
    ctx.fillRect(margin, 58, 32, 3);
    y = 84;
    pages.push(canvas);
  }
  page();
  for (const block of blocks) {
    ctx!.font = "400 11px " + family;
    const lines = wrapText(
      block.text,
      (line) => ctx!.measureText(line).width,
      width - margin * 2,
      lang,
    );
    ctx!.font = "600 15px " + family;
    const headings = wrapText(
      block.title ?? "",
      (line) => ctx!.measureText(line).width,
      width - margin * 2,
      lang,
    );
    if (y + headings.length * 23 + Math.min(lines.length, 2) * 19 > bottom)
      page();
    ctx!.font = "600 15px " + family;
    ctx!.fillStyle = "#0b1b3f";
    for (const line of headings) {
      ctx!.fillText(line, margin, y);
      y += 23;
    }
    for (const line of lines) {
      if (y + 19 > bottom) page();
      ctx!.font = "400 11px " + family;
      ctx!.fillStyle = "#314365";
      ctx!.fillText(line, margin, y);
      y += 19;
    }
    y += 17;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  }
  if (options.screenshot && input?.file) {
    const image = await createImageBitmap(input.file);
    try {
      if (image.width * image.height > 20_000_000)
        throw new Error("pdfExportError");
      const scale = Math.min(
        (width - margin * 2) / image.width,
        550 / image.height,
      );
      const imageHeight = image.height * scale;
      if (y + imageHeight + 36 > bottom) page();
      ctx!.font = "600 15px " + family;
      ctx!.fillStyle = "#0b1b3f";
      ctx!.fillText(t("pdfRedactedScreenshot"), margin, y);
      y += 28;
      ctx!.drawImage(image, margin, y, image.width * scale, imageHeight);
    } finally {
      image.close();
    }
  }
  const jpegs: Uint8Array[] = [];
  for (const [i, p] of pages.entries()) {
    const c = p.getContext("2d")!;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.fillStyle = "#0b1b3f";
    c.font = "400 9px " + family;
    c.fillText(
      "GovVerify · " + (i + 1) + " / " + pages.length,
      margin,
      height - 26,
    );
    const blob = await new Promise<Blob>((resolve, reject) =>
      p.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("pdfExportError"))),
        "image/jpeg",
        0.95,
      ),
    );
    jpegs.push(new Uint8Array(await blob.arrayBuffer()));
    p.width = p.height = 0;
  }
  return imagePdf(jpegs, Math.round(width * 2), Math.round(height * 2));
}
