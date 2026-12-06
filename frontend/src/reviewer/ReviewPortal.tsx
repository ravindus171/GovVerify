import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LockKeyhole, RefreshCw } from "lucide-react";
import { reviews, type Review } from "../api/campaigns";
import { CampaignQueue } from "../pages/Admin";
import { ErrorBox, Loading, errorKey } from "../components/common";
import { Button } from "../components/ui/button";
import { Overlay } from "../components/Overlay";

type Access = { token: string; records: Review[] };
function AccessDialog({
  onAccept,
  onClose,
}: {
  onAccept: (access: Access) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [entry, setEntry] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function validate() {
    if (request.current || !entry.trim()) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setError("");
    try {
      const token = entry.trim(),
        records = await reviews(token, undefined, c.signal);
      if (!c.signal.aborted) {
        setEntry("");
        onAccept({ token, records });
      }
    } catch (e) {
      if (!c.signal.aborted) {
        setEntry("");
        setError(
          errorKey(e) === "networkFail" ? "reviewUnavailable" : errorKey(e),
        );
      }
    } finally {
      request.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <Overlay
      title={t("reviewAccess")}
      onClose={() => {
        request.current?.abort();
        onClose();
      }}
    >
      <p>{t("reviewAccessHelp")}</p>
      <form
        className="review-access"
        onSubmit={(e) => {
          e.preventDefault();
          void validate();
        }}
      >
        <label>
          {t("accessToken")}
          <input
            type="password"
            value={entry}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            onChange={(e) => setEntry(e.target.value)}
          />
        </label>
        {error && <ErrorBox code={error} />}
        <Button disabled={busy || !entry.trim()}>
          {t(busy ? "loading" : "reviewValidate")}
        </Button>
      </form>
    </Overlay>
  );
}
export default function ReviewPortal() {
  const { t, i18n } = useTranslation();
  const [access, setAccess] = useState<Access | null>(null),
    [dialog, setDialog] = useState(false),
    [tab, setTab] = useState<Review["status"]>("pending");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    document.title = t("campaignReview") + " | GovVerify";
  }, [t]);
  function release() {
    request.current?.abort();
    request.current = null;
    setAccess(null);
    setBusy(false);
  }
  function unauthorized() {
    release();
    setError("accessDenied");
    setDialog(true);
  }
  async function refresh() {
    if (!access || request.current) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setError("");
    try {
      const records = await reviews(access.token, undefined, c.signal);
      if (!c.signal.aborted)
        setAccess((current) => (current ? { ...current, records } : null));
    } catch (e) {
      if (!c.signal.aborted) {
        if (errorKey(e) === "accessDenied") unauthorized();
        else setError(errorKey(e));
      }
    } finally {
      if (request.current === c) request.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  function accepted(next: Access) {
    setAccess(next);
    setDialog(false);
    setError("");
    setTab("pending");
  }
  return (
    <>
      <a className="skip" href="#review-content">
        {t("main")}
      </a>
      <header className="site-header">
        <div className="header-inner reviewer-header">
          <span className="brand">
            <i className="brand-mark" aria-hidden="true" />
            GovVerify
          </span>
          <span className="reviewer-purpose">{t("reviewPortal")}</span>
          <label className="language">
            <select
              aria-label={t("language")}
              value={i18n.language}
              onChange={(e) => void i18n.changeLanguage(e.target.value)}
            >
              <option value="en">English</option>
              <option value="si">සිංහල</option>
              <option value="ta">தமிழ்</option>
            </select>
          </label>
        </div>
      </header>
      <main className="shell reviewer-shell" id="review-content">
        <header className="page-heading">
          <div>
            <span className="section-kicker">
              <LockKeyhole size={17} />
              {t("restricted")}
            </span>
            <h1>{t("campaignReview")}</h1>
            <p>{t("reviewIntro")}</p>
          </div>
          <div className="actions">
            {access ? (
              <>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={16} />
                  {t("reviewRefresh")}
                </Button>
                <Button variant="outline" onClick={release}>
                  {t("reviewRelease")}
                </Button>
              </>
            ) : (
              <Button onClick={() => setDialog(true)}>
                {t("reviewAccess")}
              </Button>
            )}
          </div>
        </header>
        {error && (
          <ErrorBox
            code={error}
            retry={access ? () => void refresh() : undefined}
          />
        )}
        <section className="review-overview" aria-label={t("reviewOverview")}>
          {(["pending", "approved", "rejected"] as const).map((status) => (
            <button
              className="panel"
              key={status}
              disabled={!access}
              aria-pressed={!!access && tab === status}
              onClick={() => setTab(status)}
            >
              <span>
                {t(status === "approved" ? "reviewPublished" : status)}
              </span>
              <strong>
                {access
                  ? access.records.filter((c) => c.status === status).length
                  : "—"}
              </strong>
            </button>
          ))}
        </section>
        {!access ? (
          <section className="panel review-locked">
            <LockKeyhole size={28} />
            <h2>{t("reviewAccessRequired")}</h2>
            <p>{t("reviewAccessHelp")}</p>
          </section>
        ) : (
          <section className="panel review-queue" aria-busy={busy}>
            <h2>
              {t(
                tab === "approved"
                  ? "reviewPublished"
                  : tab === "pending"
                    ? "reviewPending"
                    : "rejected",
              )}
            </h2>
            {busy && <Loading />}
            <CampaignQueue
              token={access.token}
              records={access.records}
              tab={tab}
              onRefresh={() => void refresh()}
              onUnauthorized={unauthorized}
              onDecision={(record) =>
                setAccess((current) =>
                  current
                    ? {
                        ...current,
                        records: current.records.map((c) =>
                          c.id === record.id ? record : c,
                        ),
                      }
                    : null,
                )
              }
            />
          </section>
        )}
      </main>
      <footer className="civic-footer">
        <div className="reviewer-footer">
          <strong>GovVerify</strong>
          <p>{t("reviewScope")}</p>
          <small>{t("footerIndependence")}</small>
        </div>
      </footer>
      {dialog && (
        <AccessDialog onAccept={accepted} onClose={() => setDialog(false)} />
      )}
    </>
  );
}
