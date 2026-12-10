import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { approveWarningDraft, saveWarningDraft, type Review, type WarningTranslation } from "../api/campaigns";
import type { ReviewerToken } from "../api/transport";
import { ErrorBox, errorKey } from "../components/common";
import { Overlay } from "../components/Overlay";
import { Button } from "../components/ui/button";

function translations(value: Record<string, string>): WarningTranslation {
  return { en: value.en ?? "", si: value.si ?? "", ta: value.ta ?? "" };
}

export function WarningCorrection({ item, token, onUpdated, onUnauthorized, onStale }: {
  item: Review;
  token: ReviewerToken;
  onUpdated: (updated: Review) => void;
  onUnauthorized: () => void;
  onStale: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(() => translations(item.pending_warning ?? item.warning));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const flags = item.translation_review_flags ?? [];
  const changed = item.pending_warning && (["en", "si", "ta"] as const).some(
    (lang) => draft[lang] !== item.pending_warning?.[lang],
  );
  async function submit(action: "save" | "approve") {
    if (request.current || (action === "approve" && (!item.pending_warning_revision || changed || !reviewed))) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const updated = action === "save"
        ? await saveWarningDraft(item.id, draft, token, controller.signal)
        : await approveWarningDraft(item.id, item.pending_warning_revision!, token, controller.signal);
      if (!controller.signal.aborted) {
        setDraft(translations(updated.pending_warning ?? updated.warning));
        setFeedback(action === "save" ? "warningDraftSaved" : "warningDraftApproved");
        setConfirm(false);
        setReviewed(false);
        onUpdated(updated);
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        const key = errorKey(e);
        if (key === "accessDenied") onUnauthorized();
        else if (key === "stateChanged") { setConfirm(false); onStale(); }
        else setError(key);
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <section aria-labelledby="warning-correction-heading">
    <h3 id="warning-correction-heading">{t("warningCorrection")}</h3>
    {flags.length > 0 && <div className="notice error" role="status">
      <strong>{t("warningTranslationReview")}</strong>
      <ul>{flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>
    </div>}
    <p>{t("warningDraftExplanation")}</p>
    {(["en", "si", "ta"] as const).map((lang) => <label key={lang}>
      {t("warningDraftLanguage", { language: lang.toUpperCase() })}
      <textarea lang={lang} value={draft[lang]} maxLength={600} rows={3} disabled={busy}
        onChange={(event) => setDraft({ ...draft, [lang]: event.target.value })} />
    </label>)}
    <div className="actions">
      <Button type="button" disabled={busy || Object.values(draft).some((v) => !v.trim())} onClick={() => void submit("save")}>
        {t("warningSaveDraft")}
      </Button>
      {item.pending_warning_revision && <Button type="button" variant="outline" disabled={busy || !!changed} onClick={() => { setReviewed(false); setConfirm(true); }}>
        {t("warningReviewDraft")}
      </Button>}
    </div>
    {changed && <p>{t("warningUnsavedChanges")}</p>}
    {feedback && <p role="status">{t(feedback)}</p>}
    {error && <ErrorBox code={error} />}
    {confirm && item.pending_warning && <Overlay title={t("warningReviewDraft")} onClose={() => { if (!busy) setConfirm(false); }}>
      <p>{t("warningApprovalExplanation")}</p>
      {(["en", "si", "ta"] as const).map((lang) => <blockquote key={lang} lang={lang}>
        <strong>{lang.toUpperCase()}</strong> {item.pending_warning?.[lang]}
      </blockquote>)}
      <label className="checkbox"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />{t("warningReviewConfirmation")}</label>
      <Button type="button" disabled={busy || !reviewed} onClick={() => void submit("approve")}>{t("warningApproveDraft")}</Button>
    </Overlay>}
  </section>;
}
