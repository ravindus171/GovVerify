import { z } from "zod";
export const localeSchema = z.enum(["en", "si", "ta"]);
export type Locale = z.infer<typeof localeSchema>;
export type InvestigationInput = (
  | { kind: "text" | "url"; value: string; file?: Blob }
  | { kind: "image"; file: Blob; value?: string }
) & {
  mode?: "fast" | "agent";
  serviceHint?: string;
  citizenNote?: string;
  screenshotRedacted?: boolean;
};
export const statusSchema = z.enum([
  "submitting",
  "extracting",
  "clarification",
  "investigating",
  "completed",
  "partial",
  "failed",
  "cancelled",
  "expired",
]);
export type InvestigationStatus = z.infer<typeof statusSchema>;
export const verdictSchema = z.enum(["high_risk", "unverified", "consistent"]);
export type VerificationVerdict = z.infer<typeof verdictSchema>;
export const claimSchema = z.object({
  messageLanguage: z.string().optional(),
  phones: z.array(z.string()).optional(),
  screenshotText: z.string().optional(),
  alreadyActed: z.boolean().optional(),
  confirmation: z.boolean().optional(),
  institution: z.string().nullable(),
  service: z.string().nullable(),
  sender: z.string().nullable(),
  action: z.string().nullable(),
  amount: z.string().nullable(),
  urls: z.array(z.string()),
  urgency: z.string().nullable(),
  sensitive: z.string().nullable(),
  context: z.string().nullable(),
});
export type ExtractedClaims = z.infer<typeof claimSchema>;
export const evidenceSchema = z.object({
  id: z.string(),
  title: z.string(),
  publisher: z.string(),
  sourceUrl: z.string().nullable(),
  submittedHost: z.boolean().optional(),
  excerpt: z.string(),
  directlyFetched: z.boolean().optional(),
  published: z.string().nullable(),
  reviewed: z.string().nullable(),
  freshness: z.enum([
    "current",
    "stale",
    "missing",
    "conflicting",
    "unknown",
    "neverVerified",
  ]),
  version: z.string().nullable(),
  approval: z.enum(["approved", "unreviewed", "synthetic"]),
  related: z.array(z.string()),
});
export type EvidenceSource = z.infer<typeof evidenceSchema>;
export const findingSchema = z.object({
  id: z.string(),
  group: z.string(),
  title: z.string(),
  explanation: z.string(),
  labels: z.record(z.string(), z.string()).optional(),
  descriptions: z.record(z.string(), z.string()).optional(),
  severity: z.string().optional(),
  claim: z.string().nullable(),
  status: z.enum([
    "supported",
    "contradictory",
    "unresolved",
    "unavailable",
    "conflicting",
  ]),
  evidence: z.array(z.string()),
  limitations: z.string(),
});
export type VerificationFinding = z.infer<typeof findingSchema>;
const urlSchema = z.object({
  original: z.string(),
  hostname: z.string(),
  domain: z.string(),
  channel: z.string(),
  lookalike: z.string(),
  flags: z.array(z.string()).optional(),
  threatTypes: z.array(z.string()).optional(),
  threat: z.object({
    status: z.enum(["known_threat", "no_match", "unavailable", "skipped"]),
    detail: z.string(),
  }),
  evidence: z.array(z.string()),
});
export type URLFinding = z.infer<typeof urlSchema>;
export type ThreatIntelligenceResult = URLFinding["threat"];
export const eventSchema = z.object({
  id: z.string(),
  tool: z.string(),
  status: z.enum([
    "pending",
    "running",
    "done",
    "toolError",
    "unavailable",
    "skipped",
  ]),
  detail: z.string(),
  parallel: z.boolean().optional(),
  reviewGaps: z.array(z.string()).optional(),
  reviewRound: z.number().optional(),
  reviewEnough: z.boolean().optional(),
  reviewRequests: z
    .array(z.object({ check: z.string(), value: z.string() }))
    .optional(),
});
export type InvestigationEvent = z.infer<typeof eventSchema>;
const questionSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  candidates: z.array(z.string()).optional(),
});
export type ClarificationQuestion = z.infer<typeof questionSchema>;
export type ClarificationResponse = {
  questionId: string;
  answer: string | null;
  corrections: Partial<
    Pick<ExtractedClaims, "service" | "sender" | "institution" | "action">
  >;
};
export const resultSchema = z.object({
  verdict: verdictSchema,
  explanation: z.string(),
  findings: z.array(findingSchema),
  urls: z.array(urlSchema),
  evidence: z.array(evidenceSchema),
  limitations: z.array(z.string()),
  mode: z.enum(["fast", "agent"]).optional(),
  explanationSource: z.string().optional(),
  review: z
    .object({
      rounds: z.number(),
      searches_tried: z.array(z.string()),
      question: z.object({ question: z.string() }).nullish(),
    })
    .optional(),
  spans: z
    .array(
      z.object({
        source: z.enum(["message", "screenshot_text"]),
        start: z.number().int(),
        end: z.number().int(),
        quote: z.string(),
      }),
    )
    .optional(),
  technical: z
    .array(
      z.object({
        tool: z.string(),
        status: z.string(),
        summary: z.string(),
        details: z
          .array(z.object({ label: z.string(), value: z.string() }))
          .optional(),
      }),
    )
    .optional(),
  campaigns: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        matched_on: z.array(z.string()).optional(),
        report_count: z.number().optional(),
      }),
    )
    .optional(),
  actions: z.array(z.string()),
  serviceId: z.string().nullable(),
});
export const sessionSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    run: z.number().optional(),
    revision: z.number().int().nonnegative(),
    status: statusSchema,
    failure: z.string().optional(),
    language: localeSchema.optional(),
    claims: claimSchema.nullable(),
    question: questionSchema.nullable(),
    events: z.array(eventSchema),
    result: resultSchema.nullable(),
    capabilities: z.object({
      followUp: z.boolean(),
      draft: z.boolean(),
      clarify: z.boolean(),
    }),
  })
  .superRefine((s, ctx) => {
    if (
      (["completed", "partial"].includes(s.status) && !s.result) ||
      (s.status === "clarification" && !s.question)
    ) {
      ctx.addIssue({ code: "custom", message: "Incomplete state" });
    }
  });
export type InvestigationSession = z.infer<typeof sessionSchema>;
export const serviceSchema = z.object({
  id: z.string(),
  title: z.string(),
  institution: z.string(),
  category: z.string(),
  reviewStatus: z.string().optional(),
  referenceUrl: z.string().nullable().optional(),
  covered: z.boolean(),
  description: z.string(),
  requirements: z.array(z.string()),
  rules: z
    .array(
      z.object({
        section: z.enum(["steps", "fees", "conditions", "contradictions"]),
        text: z.string(),
        review: z.string(),
        enabled: z.boolean(),
        evidence: z.array(z.string()),
      }),
    )
    .optional(),
  steps: z.array(z.object({ text: z.string() })),
  channels: z.array(
    z.object({
      name: z.string(),
      sourceId: z.string().nullable(),
      kind: z.string().optional(),
      purpose: z.string().optional(),
      scope: z.string().nullable().optional(),
      destination: z.string().nullable().optional(),
    }),
  ),
  fees: z.string().nullable(),
  advisories: z.array(z.string()),
  limitations: z.array(z.string()),
  evidence: z.array(evidenceSchema),
  language: localeSchema,
});
export type GovernmentService = z.infer<typeof serviceSchema>;
export type GovernmentInstitution = Pick<GovernmentService, "institution">;
export type AuthorisedChannel = GovernmentService["channels"][number];
export type ProcedureRule = GovernmentService["steps"][number];
export const guidanceSchema = z.object({
  scenario: z.string(),
  contacts: z
    .array(
      z.object({
        action: z.string(),
        phone: z.string().nullable(),
        url: z.string().nullable(),
        email: z.string().nullable(),
      }),
    )
    .optional(),
  steps: z.array(z.string()),
  sources: z.array(evidenceSchema),
  language: localeSchema,
});
export type EmergencyGuidance = z.infer<typeof guidanceSchema>;
export const followSchema = z.object({
  text: z.string(),
  references: z.array(z.string()),
  language: localeSchema.optional(),
});
export type FollowUpMessage = z.infer<typeof followSchema>;
export const draftSchema = z.object({
  recipients: z
    .array(z.object({ name: z.string(), contact: z.string() }))
    .optional(),
  subject: z.string().optional(),
  note: z.string().optional(),
  text: z.string(),
  language: localeSchema,
});
export type ReportDraft = z.infer<typeof draftSchema>;
export class ApiError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
