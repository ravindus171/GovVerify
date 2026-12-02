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
    if (prev.run !== undefined && next.run !== undefined && next.run < prev.run) return prev;
    if (
      prev.status !== next.status && prev.run === next.run && ["completed", "partial", "expired", "failed", "cancelled"].includes(
        prev.status,
      )
    )
      return prev;
    if (
      prev.run === next.run && prev.status !== next.status &&
      !transitions[prev.status].includes(next.status) &&
      !["failed", "expired", "cancelled"].includes(next.status)
    )
      return prev;
  }
  const events = new Map((prev?.events ?? []).map((e) => [e.id, e]));
  next.events.forEach((e) => events.set(e.id, e));
  return { ...next, ...(next.run !== undefined && {sequence:Math.max(prev?.sequence??-1,next.sequence??-1)}), events: [...events.values()] };
}
