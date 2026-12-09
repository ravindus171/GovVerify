import { z } from "zod";
import type { EvidenceSource, GovernmentService } from "../domain/models";
import { request } from "./transport";
export const reference = z.object({
  id: z.string(),
  publisher: z.string(),
  url: z.string().nullable(),
  review_status: z.string(),
  directly_fetched: z.boolean().optional(),
  last_verified_at: z.string().nullable(),
});
const refs = z.array(reference).default([]);
export function sources(items: z.infer<typeof reference>[]): EvidenceSource[] {
  return [...new Map(items.map((x) => [x.id, x])).values()].map((x) => ({
    id: x.id,
    title: x.publisher,
    publisher: x.publisher,
    sourceUrl: x.url,
    excerpt: "",
    reviewed: x.last_verified_at,
    published: null,
    version: null,
    freshness: "unknown",
    directlyFetched: x.directly_fetched,
    approval: x.review_status === "approved" ? "approved" : "unreviewed",
    related: [],
  }));
}
const rule = z.object({
  review_status: z.string(),
  amount_lkr: z.number().nullish(),
  claim: z.string(),
  conditions: z.string().nullish(),
  evidence: refs,
  enabled: z.boolean(),
});
const record = z.object({
  id: z.string(),
  name: z.string(),
  institution: z.object({ name: z.string().nullable() }),
  coverage: z.string(),
  reference_url: z.string().nullable(),
  review_status: z.string(),
  evidence: refs,
  procedure: z
    .object({
      procedures: z.array(rule),
      fees: z.array(rule),
      unresolved: z.array(rule),
      contradictions: z.array(rule),
    })
    .optional(),
  channels: z
    .array(
      z.object({
        kind: z.string(),
        purpose: z.string(),
        destination: z.string().nullable(),
        scope: z.string().nullable(),
        evidence: refs,
      }),
    )
    .default([]),
  advisories: z
    .array(z.object({ summary: z.string(), evidence: refs }))
    .default([]),
});
function service(x: z.infer<typeof record>): GovernmentService {
  const p = x.procedure;
  const describe = (r: z.infer<typeof rule>) =>
    [
      r.claim,
      r.amount_lkr != null
        ? "LKR " + r.amount_lkr.toLocaleString("en-GB")
        : null,
      r.conditions,
    ]
      .filter(Boolean)
      .join(" ");
  const reviewed = x.review_status === "approved";
  return {
    id: x.id,
    title: x.name,
    institution: x.institution.name ?? "",
    category: x.institution.name ?? "",
    covered: reviewed && x.coverage === "procedure_documented",
    reviewStatus: x.review_status,
    description: x.coverage.replaceAll("_", " "),
    referenceUrl: reviewed ? x.reference_url : null,
    rules:
      p &&
      (
        [
          ["steps", p.procedures],
          ["fees", p.fees],
          ["conditions", p.unresolved],
          ["contradictions", p.contradictions],
        ] as const
      ).flatMap(([section, records]) =>
        records.map((r) => ({
          section,
          text: describe(r),
          review: r.review_status,
          enabled: r.enabled,
          evidence: r.evidence.map((e) => e.id),
        })),
      ),
    steps: (p?.procedures ?? []).map((r) => ({ text: describe(r) })),
    fees: p?.fees.map(describe).join("\n") || null,
    requirements: [],
    channels: x.channels.map((c) => ({
      kind: c.kind,
      purpose: c.purpose,
      scope: c.scope,
      name: [c.kind, c.purpose.replaceAll("_", " "), c.scope]
        .filter(Boolean)
        .join(" · "),
      destination: c.destination,
      sourceId: c.evidence[0]?.id ?? null,
    })),
    limitations: [...(p?.unresolved ?? []), ...(p?.contradictions ?? [])].map(
      describe,
    ),
    advisories: x.advisories.map((a) => a.summary),
    evidence: sources([
      ...x.evidence,
      ...x.channels.flatMap((c) => c.evidence),
      ...x.advisories.flatMap((a) => a.evidence),
      ...Object.values(p ?? {})
        .flat()
        .flatMap((r) => r.evidence),
    ]),
    language: "en",
  };
}
export const services = async (signal: AbortSignal) =>
  (await request("/api/services", z.array(record), signal)).map(service);
export const serviceDetail = async (id: string, signal: AbortSignal) =>
  service(
    await request("/api/services/" + encodeURIComponent(id), record, signal),
  );
export async function guidance(scenario: string, signal: AbortSignal) {
  const item = z.object({
    action: z.string(),
    url: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    review_status: z.string(),
    evidence: refs,
  });
  const data = await request(
    "/api/guidance?scenario=" + encodeURIComponent(scenario),
    z.object({ guidance: z.array(item).default([]) }),
    signal,
  );
  const approved = data.guidance.filter((x) => x.review_status === "approved");
  return {
    scenario,
    language: "en" as const,
    steps: approved.map((x) => x.action),
    contacts: approved.filter((x) => x.phone || x.email || x.url),
    sources: sources(approved.flatMap((x) => x.evidence)),
  };
}
