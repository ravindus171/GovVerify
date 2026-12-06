import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LockKeyhole } from "lucide-react";
import { reviews, decide, type Review } from "../api/campaigns";
import {
  ErrorBox,
  Loading,
  Notice,
  useResource,
  errorKey,
} from "../components/common";
import { Overlay } from "../components/Overlay";
import { Button } from "../components/ui/button";
import { CampaignDetails } from "./Alerts";

function Queue({ token }: { token: string }) {
  const { t } = useTranslation(),
    [tab, setTab] = useState<Review["status"]>("pending"),
    [item, setItem] = useState<Review | null>(null),
    [note, setNote] = useState(""),
    [checked, setChecked] = useState(false);
  const [choice, setChoice] = useState<"approve" | "reject" | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [feedback, setFeedback] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const { data, error, retry } = useResource(
    useCallback((signal) => reviews(token, tab, signal), [token, tab]),
  );
  async function save() {
    if (!choice || !item || request.current) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setErr("");
    try {
      await decide(item.id, choice, token, note, c.signal);
      if (!c.signal.aborted) {
        setFeedback(choice === "approve" ? "approved" : "rejected");
        setItem(null);
        retry();
      }
    } catch (e) {
      if (!c.signal.aborted) setErr(errorKey(e));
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
      <div className="actions">
        {(["pending", "approved", "rejected"] as const).map((k) => (
          <button
            key={k}
            className="filter-chip"
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
          >
            {t(k)}
          </button>
        ))}
      </div>
      <p role="status">{feedback && t(feedback)}</p>
      {error ? (
        <ErrorBox code={error} retry={retry} />
      ) : !data ? (
        <Loading />
      ) : !data.length ? (
        <Notice>{t("queueEmpty")}</Notice>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {["campaign", "service", "reports", "details"].map((k) => (
                  <th key={k}>{t(k)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((x) => (
                <tr key={x.id}>
                  <td>{x.title}</td>
                  <td>{x.service_id}</td>
                  <td>{x.report_count}</td>
                  <td>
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
          <p>{item.reason}</p>
          <h3>{t("related")}</h3>
          {item.cases.map((c) => (
            <p key={c.id}>
              {c.id} · {c.reported} · {t(c.outcome)}
              <br />
              {c.summary}
            </p>
          ))}
          {Object.entries(item.warning).map(([lang, text]) => (
            <blockquote key={lang} lang={lang}>
              <strong>{lang.toUpperCase()}</strong> {text}
            </blockquote>
          ))}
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
                {t(choice === "approve" ? "publishConfirm" : "rejectConfirm")}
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
export default function Admin() {
  const { t } = useTranslation(),
    [token, setToken] = useState(""),
    [entry, setEntry] = useState("");
  return (
    <>
      <header className="page-heading">
        <div>
          <span className="section-kicker">
            <LockKeyhole size={18} />
            {t("restricted")}
          </span>
          <h1>{t("campaignReview")}</h1>
        </div>
        {token && (
          <Button variant="outline" onClick={() => setToken("")}>
            {t("signOut")}
          </Button>
        )}
      </header>
      {token ? (
        <Queue token={token} />
      ) : (
        <form
          className="panel admin-login"
          onSubmit={(e) => {
            e.preventDefault();
            setToken(entry.trim());
            setEntry("");
          }}
        >
          <label>
            {t("accessToken")}
            <input
              type="password"
              autoComplete="off"
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
            />
          </label>
          <Button disabled={!entry.trim()}>{t("signIn")}</Button>
        </form>
      )}
    </>
  );
}
