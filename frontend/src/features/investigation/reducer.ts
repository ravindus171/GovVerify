import type {
  InvestigationSession,
  InvestigationStatus,
} from "../../domain/models";
const transitions: Record<InvestigationStatus, InvestigationStatus[]> = {
  submitting: [
    "extracting",
    "clarification",
    "investigating",
    "completed",
    "partial",
  ],
  extracting: ["clarification", "investigating", "completed", "partial"],
  clarification: ["investigating", "completed", "partial"],
  investigating: ["clarification", "completed", "partial"],
  completed: [],
  partial: [],
  failed: [],
  cancelled: [],
  expired: [],
};
export function reconcile(
  prev: InvestigationSession | null,
  next: InvestigationSession,
) {
  if (prev) {
    if (prev.id !== next.id || prev.revision >= next.revision) return prev;
    if (prev.run !== undefined && next.run !== undefined && next.run < prev.run)
      return prev;
    if (
      prev.status !== next.status &&
      ["completed", "partial", "expired", "failed", "cancelled"].includes(
        prev.status,
      )
    )
      return prev;
    if (
      prev.status !== next.status &&
      !transitions[prev.status].includes(next.status) &&
      !["failed", "expired", "cancelled"].includes(next.status)
    )
      return prev;
  }
  const previousEvents =
    next.run !== undefined && next.run !== prev?.run
      ? []
      : (prev?.events ?? []);
  const events = new Map(previousEvents.map((e) => [e.id, e]));
  next.events.forEach((e) => events.set(e.id, e));
  if (
    [
      "completed",
      "partial",
      "failed",
      "expired",
      "cancelled",
      "clarification",
    ].includes(next.status)
  ) {
    for (const [id, event] of events) {
      if (event.status === "running") {
        const failed =
          next.status === "failed" &&
          [...events.values()].some(
            (e) => e.tool === event.tool && e.status === "toolError",
          );
        events.set(id, {
          ...event,
          status: failed
            ? "toolError"
            : next.status === "clarification"
              ? "pending"
              : "skipped",
          detail: failed
            ? (next.failure ?? "providerUnavailable")
            : event.detail,
        });
      }
    }
  }
  return { ...next, events: [...events.values()] };
}
