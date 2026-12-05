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
    if (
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
  const events = new Map((prev?.events ?? []).map((e) => [e.id, e]));
  next.events.forEach((e) => events.set(e.id, e));
  return { ...next, events: [...events.values()] };
}
