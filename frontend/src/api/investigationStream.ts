import { z } from "zod";
import { ApiError, type InvestigationSession } from "../domain/models";
import { base } from "./transport";
import { claim, tactic, strings, initial, state, read, mapClaims, path, providerFailure, nextRevision } from "./investigation";

const types = [
  "step",
  "tool",
  "claims",
  "manipulation",
  "qr",
  "review",
  "notice",
  "error",
  "clarification_needed",
  "verdict",
  "explanation",
  "done",
  "status",
];
// These statuses indicate that a tool actually ran. Other statuses fail closed:
// a new backend status must not silently appear as a successful check.
const executedToolStatuses = new Set([
  "official_host", "official", "no_lookalike", "lookalike",
  "threat_found", "no_threat_found", "found", "matched",
  "documented", "matches_payment_channel",
  "matches_discovery_reference", "not_listed", "sender_matches",
  "sender_mismatch", "advisory_match", "no_advisory_match",
  "campaign_match", "no_match", "fresh",
]);
const event = z.object({
  seq: z.number().int(),
  run: z.number().int(),
  type: z.string(),
  step: z.string().optional(),
  status: z.string().optional(),
  tool: z.string().optional(),
  summary: z.string().optional(),
  reason: z.string().optional(),
  gaps: strings.optional(),
  requests: z
    .array(z.object({ check: z.string(), value: z.string() }))
    .optional(),
  parallel: z.boolean().optional(),
  round: z.number().int().nonnegative().optional(),
  enough: z.boolean().optional(),
  message: z.string().optional(),
  text: z.string().optional(),
  question: z.string().optional(),
  claims: claim.optional(),
  payloads: strings.optional(),
  tactics: z.array(tactic).optional(),
  verdict: z.object({ label: z.string() }).optional(),
});
export async function watch(
  id: string,
  _revision: number,
  update: (s: InvestigationSession) => void,
  signal: AbortSignal,
  snapshot?: InvestigationSession,
) {
  const current =
    snapshot?.run !== undefined
      ? { run: snapshot.run, session: snapshot }
      : await state(id, signal);
  // Replay the current run, including checks that finished before the browser subscribed.
  let session = initial(id);
  session.run = current.run;
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const source = new EventSource(base + path(id, "events"));
    let seq = -1;
    let timer: ReturnType<typeof setTimeout>;
    function cleanup() {
      source.close();
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    function fail(e: unknown) {
      cleanup();
      reject(e);
    }
    function abort() {
      fail(new DOMException("Aborted", "AbortError"));
    }
    function heartbeat() {
      clearTimeout(timer);
      timer = setTimeout(() => fail(new ApiError("timeout")), 90000);
    }
    signal.addEventListener("abort", abort, { once: true });
    heartbeat();
    // Pings have no event ID and can repeat the last sequence number.
    source.addEventListener("ping", () => heartbeat());
    for (const type of types)
      source.addEventListener(type, (raw: Event) => {
        if (!(raw instanceof MessageEvent)) {
          // EventSource also emits a native error event while reconnecting. Let
          // it resume using Last-Event-ID; the inactivity timer bounds retries.
          if (source.readyState === EventSource.CLOSED)
            fail(new ApiError("networkFail"));
          return;
        }
        try {
          const e = event.parse(JSON.parse(raw.data));
          if (e.seq <= seq || e.run < (session.run ?? current.run) || e.type !== type) return;
          seq = e.seq;
          heartbeat();
          // A clarification can start a newer run while this stream is open.
          // Never carry its predecessor's activity into the new run or accept
          // delayed events from the predecessor after the run has advanced.
          if (e.run !== session.run) {
            session = initial(id);
            session.run = e.run;
          }
          if (type === "status") {
            cleanup();
            const terminal =
              current.session.status === "completed" ||
              current.session.status === "partial" ||
              current.session.status === "failed" ||
              current.session.status === "clarification";
            const final =
              terminal && current.run === e.run
                ? Promise.resolve(current.session)
                : read(id, signal);
            void final.then((s) => {
              if (signal.aborted) {
                reject(new DOMException("Aborted", "AbortError"));
                return;
              }
              update({
                ...s,
                revision: nextRevision(),
                events: session.events,
                claims: s.claims ?? session.claims,
              });
              resolve();
            }, reject);
            return;
          }
          const detail =
            e.summary ??
            e.reason ??
            e.message ??
            e.question ??
            e.text ??
            e.verdict?.label ??
            e.payloads?.join("\n") ??
            e.tactics?.map((x) => x.quote).join("\n") ??
            e.status ??
            "";
          const activity = {
            id: type === "step" ? "step-" + e.step : String(e.seq),
            tool: e.tool ?? e.step ?? type,
            status:
              type === "error"
                ? ("toolError" as const)
                : e.status === "started"
                  ? ("running" as const)
                  : type === "tool" && !executedToolStatuses.has(e.status ?? "")
                    ? ("unavailable" as const)
                    : ("done" as const),
            detail: type === "error" ? providerFailure(detail) : detail,
            parallel:
              e.parallel ??
              (type === "step"
                ? session.events.find((item) => item.id === "step-" + e.step)
                    ?.parallel
                : undefined),
            reviewGaps: e.gaps,
            reviewRequests: e.requests,
            reviewRound: e.round,
            reviewEnough: e.enough,
          };
          session = {
            ...session,
            run: e.run,
            revision: nextRevision(),
            claims: e.claims ? mapClaims(e.claims) : session.claims,
            events: [
              ...session.events.filter((x) => x.id !== activity.id),
              activity,
            ],
          };
          update(session);
        } catch {
          fail(new ApiError("badResponse"));
        }
      });
  });
}
