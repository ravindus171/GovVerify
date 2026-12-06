import { z } from "zod";
import { request } from "./transport";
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
});
const review = campaign.extend({
  status: z.enum(["pending", "approved", "rejected"]),
  review_note: z.string(),
  reason: z.string(),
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
  token: string,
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
  token: string,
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
