import { z } from "zod";
export const localeSchema = z.enum(["en", "si", "ta"]);
export type Locale = z.infer<typeof localeSchema>;
export type InvestigationInput =
  { kind: "text" | "url"; value: string } | { kind: "image"; file: Blob };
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
  excerpt: z.string(),
  published: z.string().nullable(),
  reviewed: z.string().nullable(),
  freshness: z.enum(["current", "stale", "missing", "conflicting", "unknown"]),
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
  claim: z.string().nullable(),
  status: z.enum([
    "supported",
    "contradictory",
    "unresolved",
    "unavailable",
    "conflicting",
    "riskFinding",
    "cautionFinding",
    "informational",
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
    "observed",
    "unavailable",
    "skipped",
  ]),
  detail: z.string(),
  run: z.number().int().optional(),
});
export type InvestigationEvent = z.infer<typeof eventSchema>;
const questionSchema = z.object({ id: z.string(), prompt: z.string(), candidates: z.array(z.string()).optional() });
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
  actions: z.array(z.string()),
  serviceId: z.string().nullable(),
});
export const sessionSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    revision: z.number().int().nonnegative(),
    run: z.number().int().nonnegative().optional(),
    sequence: z.number().int().min(-1).optional(),
    failureKey: z.string().optional(),
    status: statusSchema,
    language: localeSchema,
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
  category: z.enum(["transport", "identity", "payments", "police", "otherServices"]),
  coverage: z.string().optional(),
  reviewed: z.boolean().optional(),
  covered: z.boolean(),
  description: z.string(),
  requirements: z.array(z.string()),
  steps: z.array(z.object({ text: z.string() })),
  channels: z.array(
    z.object({ name: z.string(), sourceId: z.string().nullable() }),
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
  text: z.string(),
  language: localeSchema,
  recipients: z.array(z.object({ name: z.string(), contact: z.string() })).optional(),
  note: z.string().optional(),
});
export type ReportDraft = z.infer<typeof draftSchema>;
export class ApiError extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}
