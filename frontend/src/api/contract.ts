import type {
  ClarificationResponse,
  EmergencyGuidance,
  FollowUpMessage,
  GovernmentService,
  InvestigationInput,
  InvestigationSession,
  Locale,
  ReportDraft,
} from "../domain/models";
export interface VerificationApi {
  health(
    signal: AbortSignal,
  ): Promise<{
    status: "ok" | "degraded";
    aiConfigured?: boolean;
    riskConfigured?: boolean;
    basicFallback?: boolean;
  }>;
  create(
    input: InvestigationInput,
    language: Locale,
    fixture: string | null,
    signal: AbortSignal,
  ): Promise<InvestigationSession>;
  read(id: string, signal: AbortSignal): Promise<InvestigationSession>;
  watch(
    id: string,
    revision: number,
    update: (s: InvestigationSession) => void,
    signal: AbortSignal,
    snapshot?: InvestigationSession,
  ): Promise<void>;
  clarify(
    id: string,
    data: ClarificationResponse,
    language: Locale,
    signal: AbortSignal,
  ): Promise<InvestigationSession>;
  follow(
    id: string,
    question: string,
    language: Locale,
    signal: AbortSignal,
  ): Promise<FollowUpMessage>;
  draft(
    id: string,
    kind: "report" | "family",
    language: Locale,
    signal: AbortSignal,
  ): Promise<ReportDraft>;
  services(language: Locale, signal: AbortSignal): Promise<GovernmentService[]>;
  service(
    id: string,
    language: Locale,
    signal: AbortSignal,
  ): Promise<GovernmentService>;
  guidance(
    scenario: string,
    language: Locale,
    signal: AbortSignal,
  ): Promise<EmergencyGuidance>;
  release(id: string): void;
}
export function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const t = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
