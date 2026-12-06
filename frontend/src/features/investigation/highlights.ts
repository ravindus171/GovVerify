import type { InvestigationSession } from "../../domain/models";

type Result = NonNullable<InvestigationSession["result"]>;
export type QuoteSpan = NonNullable<Result["spans"]>[number];

// Python reports Unicode code-point positions in NFC-normalized source text.
export function quoteParts(
  value: string,
  source: QuoteSpan["source"],
  spans: QuoteSpan[],
) {
  const chars = Array.from(value.normalize("NFC"));
  const valid = spans
    .filter(
      (s) =>
        s.source === source &&
        s.start >= 0 &&
        s.end > s.start &&
        s.end <= chars.length &&
        chars.slice(s.start, s.end).join("") === s.quote,
    )
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const parts: { text: string; highlighted: boolean }[] = [];
  let cursor = 0;
  for (const s of valid) {
    if (s.end <= cursor) continue;
    if (s.start > cursor)
      parts.push({
        text: chars.slice(cursor, s.start).join(""),
        highlighted: false,
      });
    parts.push({
      text: chars.slice(Math.max(cursor, s.start), s.end).join(""),
      highlighted: true,
    });
    cursor = s.end;
  }
  if (cursor < chars.length)
    parts.push({ text: chars.slice(cursor).join(""), highlighted: false });
  return parts;
}
