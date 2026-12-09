import { z } from "zod";
import { request, type ReviewerToken } from "./transport";
import { demo } from "./index";
const campaign = z.object({
  id: z.string(),
  title: z.string(),
  service_id: z.string(),
  report_count: z.number(),
  warning: z.record(z.string(), z.string()),
  tactics: z.array(z.string()),
  indicators: z.object({
    hosts: z.array(z.string()),
    phones: z.array(z.string()),
    senders: z.array(z.string()),
  }),
  approved_at: z.string().nullable(),
  first_reported: z.string(),
  demo: z.boolean().optional(),
});
const review = campaign.extend({
  status: z.enum(["pending", "approved", "rejected"]),
  hidden: z.boolean().optional(),
  review_note: z.string(),
  reason: z.string(),
  translation_review_flags: z.array(z.string()).optional(),
  pending_warning: z.record(z.string(), z.string()).nullable().optional(),
  pending_warning_revision: z.string().nullable().optional(),
  cases: z.array(
    z.object({
      id: z.string(),
      summary: z.string(),
      reported: z.string(),
      outcome: z.string(),
    }),
  ),
});
export type Campaign = z.infer<typeof campaign>;
export type Review = z.infer<typeof review>;
export const campaigns = (signal: AbortSignal): Promise<Campaign[]> =>
  demo
    ? Promise.resolve([])
    : request("/api/campaigns", z.array(campaign), signal);
export const reviews = (
  token: ReviewerToken,
  status: Review["status"] | undefined,
  signal: AbortSignal,
) =>
  request(
    "/api/admin/campaigns" + (status ? "?status=" + status : ""),
    z.array(review),
    signal,
    undefined,
    token,
  );
export const decide = (
  id: string,
  decision: "approve" | "reject",
  token: ReviewerToken,
  note: string,
  signal: AbortSignal,
) =>
  request(
    "/api/admin/campaigns/" + encodeURIComponent(id) + "/" + decision,
    review,
    signal,
    { note },
    token,
  );

export type WarningTranslation = { en: string; si: string; ta: string };
export const saveWarningDraft = (
  id: string, warning: WarningTranslation, token: ReviewerToken, signal: AbortSignal,
) => request(
  "/api/admin/campaigns/" + encodeURIComponent(id) + "/warning-draft",
  review, signal, warning, token,
);
export const approveWarningDraft = (
  id: string, revision: string, token: ReviewerToken, signal: AbortSignal,
) => request(
  "/api/admin/campaigns/" + encodeURIComponent(id) + "/approve-warning",
  review, signal, { revision }, token,
);

export const setVisibility = (
  id: string, hidden: boolean, token: ReviewerToken, signal: AbortSignal,
) => request(
  "/api/admin/campaigns/" + encodeURIComponent(id) + (hidden ? "/hide" : "/unhide"),
  review, signal, {}, token,
);

const demoStatusSchema = z.object({
  run: z.object({ state: z.enum(["idle", "running", "done", "failed"]), total: z.number(), processed: z.number() }),
  store: z.object({ cases: z.number(), campaigns: z.number() }),
});
export type DemoStatus = z.infer<typeof demoStatusSchema>;
export const demoStatus = (token: ReviewerToken, signal: AbortSignal) =>
  request("/api/admin/demo/status", demoStatusSchema, signal, undefined, token);
export const demoAction = (action: "seed" | "reset", token: ReviewerToken, signal: AbortSignal) =>
  request("/api/admin/demo/" + action, demoStatusSchema, signal, {}, token);
