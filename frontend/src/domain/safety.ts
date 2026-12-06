import type { EvidenceSource } from "./models";
export const charLimit = 5000;
export const imageMB = 5;
export function webUrl(raw: string) {
  try {
    if (!/^https?:\/\//i.test(raw) || /[\s\\]/.test(raw)) return null;
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}
export function trustedSource(e: EvidenceSource) {
  return e.approval === "approved" && !e.submittedHost && e.sourceUrl
    ? webUrl(e.sourceUrl)?.href
    : undefined;
}
export const terminal = (s: string) =>
  ["completed", "partial", "failed", "expired", "cancelled"].includes(s);
export function draftText(value: string) {
  return value
    .replace(/(?:https?:\/\/|www\.)\S+/gi, "[link]")
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "[email]")
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi, "[link]")
    .replace(/\b(?:\d[ -]?){5,15}\d[vVxX]?\b/g, "[number]");
}
