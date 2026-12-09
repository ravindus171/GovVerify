import { z } from "zod";
import {
  ApiError,
  verdictSchema,
  type InvestigationSession,
  type ExtractedClaims,
  type VerificationFinding,
  type URLFinding,
} from "../domain/models";
import { reference, sources } from "./registry";
import { webUrl } from "../domain/safety";
import { request } from "./transport";
export const path = (id: string, suffix: string) =>
  "/api/investigations/" + encodeURIComponent(id) + "/" + suffix;
export const strings = z.array(z.string());
export const claim = z.object({
  language: z.string().optional(),
  phone_numbers: strings.optional(),
  screenshot_text: z.string().optional(),
  user_already_acted: z.boolean().optional(),
  claims_to_be_confirmation: z.boolean().optional(),
  institution_claimed: z.string(),
  service_query: z.string(),
  sender: z.string().optional(),
  method: z.string(),
  amount_lkr: z.number().nullable(),
  urls: strings,
  summary: z.string(),
  pressure_tactics: z.boolean(),
  asks_for_secrets: z.boolean(),
});
const candidate = z.object({ name: z.string() });
export const tactic = z.object({
  quote: z.string(),
  tactic: z.string(),
  source: z.enum(["message", "screenshot_text"]).optional(),
  start: z.number().int().nonnegative().optional(),
  end: z.number().int().positive().optional(),
  label: z.record(z.string(), z.string()).optional(),
  explanation: z.record(z.string(), z.string()).optional(),
});
const publicFields = z.object({
  channel: z.string().optional(),
  claim: z.string().optional(),
  conditions: z.string().nullish(),
  amount_lkr: z.number().nullish(),
  kind: z.string().optional(),
  purpose: z.string().optional(),
  destination: z.string().nullish(),
  scope: z.string().nullish(),
  review_status: z.string().optional(),
  enabled: z.boolean().optional(),
  exact_sender_id: z.string().nullish(),
  status: z.string().optional(),
  summary: z.string().optional(),
});
const linkedRecord = publicFields.extend({
  evidence: z.array(reference).optional(),
});
const tool = z.object({
  channel: linkedRecord.optional(),
  documented_channels: z.array(linkedRecord).optional(),
  procedures: z.array(linkedRecord).optional(),
  fees: z.array(linkedRecord).optional(),
  contradictions: z.array(linkedRecord).optional(),
  unresolved: z.array(linkedRecord).optional(),
  identities: z.array(linkedRecord).optional(),
  advisories: z.array(linkedRecord).optional(),
  general_advisories: z.array(linkedRecord).optional(),
  guidance: z.array(linkedRecord).optional(),
  url: z.string().optional(),
  host: z.string().optional(),
  flags: strings.optional(),
  threat_types: strings.optional(),
  registered_domain: z.string().optional(),
  scheme: z.string().optional(),
  technique: z.string().optional(),
  imitates: z.string().optional(),
  note: z.string().optional(),
  sources: z.array(z.object({ id: z.string(), state: z.string() })).optional(),
  tool: z.string(),
  status: z.string(),
  summary: z.string(),
  service: z.object({ id: z.string() }).optional(),
  evidence: z.array(reference).optional(),
  campaigns: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        matched_on: strings.optional(),
        report_count: z.number().optional(),
      }),
    )
    .optional(),
});
const resultSchema = z
  .object({
    mode: z.enum(["agent", "fast"]).optional(),
    review: z
      .object({
        rounds: z.number().int(),
        searches_tried: strings,
        question: z.object({ question: z.string() }).nullish(),
      })
      .optional(),
    explanation_source: z.string().optional(),
    claims: claim.nullish(),
    manipulation: z.array(tactic).default([]),
    explanation: z.string().optional(),
    tool_results: z.array(tool).optional(),
    guidance: z.array(z.object({ action: z.string() })).optional(),
    verdict: z.object({
      outcome: verdictSchema,
      disclosures: strings.optional(),
      reasons: z
        .array(
          z.object({
            code: z.string(),
            severity: z.string(),
            tool: z.string(),
            message: z.string(),
            evidence_ids: strings,
          }),
        )
        .optional(),
    }),
  })
  .transform((r) => ({
    ...r,
    incomplete:
      !r.claims ||
      !r.explanation ||
      !r.tool_results ||
      !r.guidance ||
      !r.verdict.reasons ||
      !r.verdict.disclosures,
    explanation: r.explanation ?? "",
    tool_results: r.tool_results ?? [],
    guidance: r.guidance ?? [],
    verdict: {
      ...r.verdict,
      reasons: r.verdict.reasons ?? [],
      disclosures: r.verdict.disclosures ?? [],
    },
  }));
const stateSchema = z.object({
  error: z.string().nullish(),
  id: z.string(),
  status: z.enum(["running", "completed", "failed", "needs_clarification"]),
  run: z.number(),
  clarification: z
    .object({ question: z.string(), candidates: z.array(candidate) })
    .nullable(),
  result: resultSchema.nullable(),
});
export const created = z.object({ id: z.string().regex(/^[\w-]+$/) });
let version = 0;
export const nextRevision = () => ++version;
export function initial(id: string): InvestigationSession {
  return {
    id,
    revision: nextRevision(),
    status: "investigating",
    claims: null,
    question: null,
    result: null,
    events: [],
    capabilities: { clarify: true, followUp: true, draft: true },
  };
}
export function mapClaims(c: z.infer<typeof claim>): ExtractedClaims {
  return {
    messageLanguage: c.language,
    phones: c.phone_numbers,
    alreadyActed: c.user_already_acted,
    confirmation: c.claims_to_be_confirmation,
    screenshotText: c.screenshot_text,
    institution: c.institution_claimed || null,
    service: c.service_query || null,
    sender: c.sender || null,
    action: c.method,
    amount: c.amount_lkr === null ? null : "LKR " + c.amount_lkr,
    urls: c.urls,
    urgency: c.pressure_tactics ? "pressureDetected" : null,
    sensitive: c.asks_for_secrets ? "detailsRequested" : null,
    context: c.summary,
  };
}
const severity: Record<string, VerificationFinding["status"]> = {
  high: "contradictory",
  blocking: "unresolved",
  warning: "unresolved",
  supporting: "supported",
  info: "unresolved",
};
function collectReferences(items: z.infer<typeof tool>[]) {
  return items.flatMap((item) => {
    const groups = (() => {
      switch (item.tool) {
        case "lookup_service":
        case "lookup_institution":
          return [item];
        case "verify_channel":
          return [
            ...(item.channel ? [item.channel] : []),
            ...(item.documented_channels ?? []),
          ];
        case "lookup_procedure":
          return [
            ...(item.procedures ?? []),
            ...(item.fees ?? []),
            ...(item.contradictions ?? []),
            ...(item.unresolved ?? []),
          ];
        case "check_sender_identity":
          return item.identities ?? [];
        case "match_advisories":
          return [
            ...(item.advisories ?? []),
            ...(item.general_advisories ?? []),
          ];
        case "get_guidance":
          return item.guidance ?? [];
        default:
          return [];
      }
    })();
    return groups.flatMap((record) => record.evidence ?? []);
  });
}
function linkFindings(r: z.infer<typeof resultSchema>): URLFinding[] {
  return (r.claims?.urls ?? []).map((original) => {
    let host = "";
    try {
      host = new URL(
        original.includes("://") ? original : "https://" + original,
      ).hostname;
    } catch {
      /* An unreadable address stays inert. */
    }
    const matches = r.tool_results.filter((x) =>
      x.url ? x.url === original : !!host && x.host === host,
    );
    const find = (name: string) => matches.find((x) => x.tool === name);
    const risk = find("check_web_risk");
    return {
      original,
      hostname: host,
      domain: find("verify_domain")?.summary ?? "",
      flags: find("verify_domain")?.flags,
      threatTypes: risk?.threat_types,
      channel: find("verify_channel")?.summary ?? "",
      lookalike: find("detect_lookalike")?.summary ?? "",
      threat: {
        status:
          risk?.status === "threat_found"
            ? "known_threat"
            : risk?.status === "no_threat_found"
              ? "no_match"
              : risk?.status === "not_applicable"
                ? "skipped"
              : "unavailable",
        detail: risk?.summary ?? "",
      },
      evidence: [...new Set(collectReferences(matches).map((x) => x.id))],
    };
  });
}
function mapResult(
  r: z.infer<typeof resultSchema>,
): NonNullable<InvestigationSession["result"]> {
  const urls = linkFindings(r);
  const submittedHosts = new Set(urls.map((item) => item.hostname));
  const freshness = new Map(
    r.tool_results
      .filter((x) => x.tool === "check_freshness")
      .flatMap((x) => x.sources ?? [])
      .map((x) => [x.id, x.state]),
  );
  return {
    verdict: r.verdict.outcome,
    explanation: r.explanation,
    limitations: r.verdict.disclosures,
    actions: r.guidance.map((x) => x.action),
    mode: r.mode,
    review: r.review,
    explanationSource: r.explanation_source,
    spans: r.manipulation.flatMap((x) =>
      x.source && x.start !== undefined && x.end !== undefined
        ? [{ source: x.source, start: x.start, end: x.end, quote: x.quote }]
        : [],
    ),
    technical: r.tool_results.map((item) => ({
      tool: item.tool,
      status: item.status,
      summary: item.summary,
      details: [
        ...[
          "registered_domain",
          "scheme",
          "technique",
          "imitates",
          "note",
        ].flatMap((key) => {
          const value = item[key as keyof typeof item];
          return typeof value === "string" ? [{ label: key, value }] : [];
        }),
        ...[
          item.channel ? [item.channel] : [],
          item.documented_channels,
          item.procedures,
          item.fees,
          item.contradictions,
          item.unresolved,
          item.identities,
          item.advisories,
          item.general_advisories,
          item.guidance,
        ].flatMap((records) =>
          (records ?? []).flatMap((record) =>
            Object.entries(publicFields.parse(record)).flatMap(
              ([label, value]) =>
                value !== null && value !== undefined && value !== ""
                  ? [{ label, value: String(value) }]
                  : [],
            ),
          ),
        ),
      ],
    })),
    campaigns: r.tool_results
      .filter(
        (x) =>
          x.tool === "check_active_campaigns" && x.status === "campaign_match",
      )
      .flatMap((x) => x.campaigns ?? []),
    serviceId:
      r.tool_results.find(
        (x) => x.tool === "lookup_service" && x.status === "matched",
      )?.service?.id ?? null,
    evidence: sources(collectReferences(r.tool_results)).map((x) => ({
      ...x,
      submittedHost:
        !!x.sourceUrl &&
        submittedHosts.has(webUrl(x.sourceUrl)?.hostname ?? "-"),
      freshness:
        freshness.get(x.id) === "fresh"
          ? "current"
          : freshness.get(x.id) === "stale"
            ? "stale"
            : freshness.get(x.id) === "missing"
              ? "missing"
              : freshness.get(x.id) === "never_verified"
                ? "neverVerified"
                : "unknown",
    })),
    urls,
    findings: [
      ...r.verdict.reasons.map((x, i) => ({
        id: x.code + i,
        group: x.tool.replaceAll("_", " "),
        title: x.code.replaceAll("_", " "),
        explanation: x.message,
        claim: null,
        severity: x.severity,
        status: severity[x.severity] ?? "unresolved",
        evidence: x.evidence_ids,
        limitations: "",
      })),
      ...r.manipulation.map((x, i) => ({
        id: "tactic-" + i,
        group: "manipulation",
        title: x.tactic.replaceAll("_", " "),
        labels: x.label,
        descriptions: x.explanation,
        explanation: x.explanation?.en ?? "",
        claim: x.quote,
        status: "unresolved" as const,
        evidence: [],
        limitations: "",
      })),
    ],
  };
}
export async function state(id: string, signal: AbortSignal) {
  const data = await request(path(id, "result"), stateSchema, signal);
  if (data.id !== id) throw new ApiError("badResponse");
  const s = initial(id);
  s.run = data.run;
  if (data.result?.claims) s.claims = mapClaims(data.result.claims);
  // Template explanations are English. The API does not return the actual
  // generated explanation language, so the message language cannot prove it.
  if (data.result?.explanation_source?.startsWith("template")) s.language = "en";
  if (data.status === "completed") {
    if (!data.result) throw new ApiError("badResponse");
    s.result = mapResult(data.result);
    s.status = data.result.incomplete ? "partial" : "completed";
  } else if (data.status === "needs_clarification") {
    if (!data.clarification) throw new ApiError("badResponse");
    s.status = "clarification";
    s.question = {
      id: String(data.run),
      prompt: data.clarification.question,
      candidates: data.clarification.candidates.map((x) => x.name),
    };
  } else if (data.status === "failed") {
    s.status = "failed";
    s.failure = providerFailure(data.error ?? "");
  }
  return { session: s, run: data.run };
}
export const read = async (id: string, signal: AbortSignal) =>
  (await state(id, signal)).session;
export function providerFailure(message: string) {
  if (/429|RESOURCE_EXHAUSTED|quota|rate.limit/i.test(message))
    return "providerQuota";
  if (
    /401|403|API.key.*(invalid|not.valid|not.set)|API_KEY_INVALID|GOOGLE_API_KEY|permission.denied|unauthenticated/i.test(
      message,
    )
  )
    return "providerAuth";
  if (/404|model.*(not.found|not.supported)|NOT_FOUND/i.test(message))
    return "providerModel";
  if (/getaddrinfo|DNS|connect|network|timed?.out/i.test(message))
    return "providerNetwork";
  return "providerUnavailable";
}
