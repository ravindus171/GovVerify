import { webUrl } from "../../domain/safety";

/** Only normalize the known generated template sentence, before any user edits. */
export function prepareReportText(text: string, attachmentWording: string) {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line === "I have attached a screenshot of the original message."
        ? attachmentWording
        : line,
    )
    .join("\n");
}
export function reportContactKind(value: string) {
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "reportContactEmail";
  if (webUrl(value)) return "reportContactWeb";
  if (/^\+?[\d ()-]{5,}$/.test(value)) return "reportContactPhone";
  return "reportContactOther";
}
