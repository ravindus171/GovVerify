import type { EvidenceSource } from "./models";
function limit(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, fallback) : fallback;
}
export const charLimit = limit(import.meta.env.VITE_MAX_CHARACTERS, 5000);
export const imageMB = limit(import.meta.env.VITE_MAX_IMAGE_MB, 5);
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
  return e.approval === "approved" && e.sourceUrl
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
