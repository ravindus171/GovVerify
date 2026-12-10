import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { decide, setVisibility, type Review } from "../api/campaigns";
import { ErrorBox, Notice, errorKey } from "../components/common";
import { Overlay } from "../components/Overlay";
import { Button } from "../components/ui/button";
import { CampaignDetails } from "../features/campaigns/CampaignComponents";
import { useServiceLabels } from "../features/campaigns/useServiceLabels";
import type { ReviewerToken } from "../api/transport";
import { WarningCorrection } from "./WarningCorrection";

export function CampaignQueue({
  token,
  records,
  tab,
  onRefresh,
  onDecision,
  onUnauthorized,
}: {
  token: ReviewerToken;
  records: Review[];
  tab: Review["status"];
  onRefresh: () => void;
  onDecision: (record: Review) => void;
  onUnauthorized: () => void;
}) {
  const serviceLabel = useServiceLabels();
  const { t } = useTranslation(),
    [item, setItem] = useState<Review | null>(null),
    [note, setNote] = useState(""),
    [checked, setChecked] = useState(false);
  const [choice, setChoice] = useState<
      "approve" | "reject" | "hide" | "unhide" | null
    >(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [feedback, setFeedback] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const data = records.filter((record) => record.status === tab);
  async function save() {
    if (!choice || !item || request.current) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setErr("");
    try {
      const updated =
        choice === "hide" || choice === "unhide"
          ? await setVisibility(item.id, choice === "hide", token, c.signal)
          : await decide(item.id, choice, token, note, c.signal);
      if (!c.signal.aborted) {
        setFeedback(
          choice === "hide" || choice === "unhide"
            ? "visibilityUpdated"
            : choice === "approve"
              ? "reviewApprovedFeedback"
              : "reviewRejectedFeedback",
        );
        setItem(null);
        onDecision(updated);
      }
    } catch (e) {
      if (!c.signal.aborted) {
        const key = errorKey(e);
        if (key === "accessDenied") {
          setItem(null);
          onUnauthorized();
        } else if (key === "stateChanged") {
          setItem(null);
          setFeedback(key);
          onRefresh();
        } else setErr(key);
      }
    } finally {
      request.current = null;
      if (!c.signal.aborted) {
        setBusy(false);
        setChoice(null);
      }
    }
  }
  return (
    <>
      <p role="status">{feedback && t(feedback)}</p>
      {data.some((item) => item.demo === true) && <p className="notice">{t("sampleCampaignNotice")}</p>}
      {!data.length ? (
        <Notice>{t("queueEmpty")}</Notice>
      ) : (
        <div className="table-wrap">
          <table role="table">
            <thead>
              <tr>
                {["campaign", "service", "reports", "details"].map((k) => (
                  <th key={k} scope="col">
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {data.map((x) => (
                <tr key={x.id} role="row">
                  <td role="cell" data-label={t("campaign")}>
                    {x.title}
                    {!!x.translation_review_flags?.length && <small> · {t("warningTranslationReview")}</small>}
                    {x.demo === undefined && (
                      <small> · {t("campaignSourceUnknown")}</small>
                    )}
                  </td>
                  <td role="cell" data-label={t("service")}>
                    {serviceLabel(x.service_id)}
                  </td>
                  <td role="cell" data-label={t("reports")}>
                    {x.report_count}
                  </td>
                  <td role="cell" data-label={t("details")}>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setItem(x);
                        setChecked(false);
                        setNote(x.review_note);
                        setErr("");
                      }}
                    >
                      {t("details")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {item && (
        <Overlay
          drawer
          title={item.title}
          onClose={() => {
            if (!busy) {
              setChoice(null);
              setItem(null);
            }
          }}
        >
          <CampaignDetails item={item} />
          <p>
            {t("approvalStatus")}: {t(item.status)} ·{" "}
            {t("publicationVisibility")}:{" "}
            {t(
              item.status !== "approved"
                ? "campaignNotPublished"
                : item.hidden === undefined
                  ? "unknown"
                  : item.hidden
                    ? "campaignHidden"
                    : "campaignVisible",
            )}
          </p>
          <p>{item.reason}</p>
          <h3>{t("reviewEvidence")}</h3>
          {!item.cases.length && <p>{t("reviewEvidenceEmpty")}</p>}
          {item.cases.map((c) => (
            <p key={c.id}>
              {c.reported} · {t(c.outcome)}
              <br />
              {c.summary}
            </p>
          ))}
          <h3>{t(item.status === "approved" ? "warningPublished" : "warningProposed")}</h3>
          {item.status !== "approved" && !!item.translation_review_flags?.length && <div className="notice error" role="status">
            {t("warningTranslationReview")}: {item.translation_review_flags.join(", ")}
          </div>}
          {Object.entries(item.warning).map(([lang, text]) => (
            <blockquote key={lang} lang={lang}>
              <strong>{lang.toUpperCase()}</strong> {text}
            </blockquote>
          ))}
          {item.status === "approved" && <WarningCorrection key={item.id} item={item} token={token}
            onUnauthorized={onUnauthorized} onStale={() => { setItem(null); setFeedback("warningDraftStale"); onRefresh(); }}
            onUpdated={(updated) => { setItem(updated); onDecision(updated); }} />}
          <label>
            {t("reviewNote")}
            <textarea
              value={note}
              readOnly={tab !== "pending"}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {item.status === "pending" && (
            <>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                {t("sensitiveReview")}
              </label>
              <div className="actions">
                <Button
                  disabled={!checked || busy}
                  onClick={() => setChoice("approve")}
                >
                  {t("approve")}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => setChoice("reject")}
                >
                  {t("reject")}
                </Button>
              </div>
            </>
          )}
          {item.status === "approved" && item.hidden !== undefined && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setChoice(item.hidden ? "unhide" : "hide")}
            >
              {t(item.hidden ? "unhide" : "hide")}
            </Button>
          )}
          {err && <ErrorBox code={err} />}
          {choice && (
            <Overlay
              title={t(choice)}
              onClose={() => {
                if (!busy) setChoice(null);
              }}
            >
              <p>{item.title}</p>
              <p>
                {t(
                  choice === "approve"
                    ? "publishConfirm"
                    : choice === "reject"
                      ? "rejectConfirm"
                      : choice === "hide"
                        ? "hideConfirm"
                        : "unhideConfirm",
                )}
              </p>
              <Button disabled={busy} onClick={() => void save()}>
                {t(busy ? "loading" : choice)}
              </Button>
            </Overlay>
          )}
        </Overlay>
      )}
    </>
  );
}
