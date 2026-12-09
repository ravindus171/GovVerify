import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LockKeyhole, RefreshCw } from "lucide-react";
import { reviews, type Review } from "../api/campaigns";
import { CampaignQueue } from "./CampaignQueue";
import { ErrorBox, Loading, errorKey } from "../components/common";
import { Button } from "../components/ui/button";
import { Overlay } from "../components/Overlay";
import { DemoRadar } from "./DemoRadar";
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type Auth } from "firebase/auth";
import { reviewerAuth } from "./firebase";
import type { ReviewerToken } from "../api/transport";
import { ApiError } from "../domain/models";
import { watchReviewerSession } from "./session";

type Access = { token: ReviewerToken; records: Review[] };
const auth = reviewerAuth();
function AccessDialog({
  onClose,
}: {
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [resetSent, setResetSent] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);
  async function validate() {
    if (!auth || busy || !email.trim() || !password) return;
    setBusy(true);
    setError("");
    try {
      await signInWithEmailAndPassword(auth as Auth, email.trim(), password);
      setPassword("");
      onClose();
    } catch {
      setPassword("");
      setError("reviewSignInFailed");
    } finally {
      setBusy(false);
    }
  }
  async function resetPassword() {
    if (!auth || busy || !email.trim()) return;
    if (!emailInput.current?.reportValidity()) return;
    setBusy(true);
    setError("");
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setResetSent(true);
    } catch (e) {
      // Keep the response indistinguishable when email enumeration protection is off.
      if (typeof e === "object" && e !== null && "code" in e && e.code === "auth/user-not-found") setResetSent(true);
      else setError("reviewResetFailed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Overlay
      title={t("reviewAccess")}
      onClose={onClose}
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
          {t("reviewEmail")}
          <input
            ref={emailInput}
            type="email"
            value={email}
            autoComplete="username"
            spellCheck={false}
            disabled={busy}
            required
            onChange={(e) => { setEmail(e.target.value); setResetSent(false); }}
          />
        </label>
        <label>{t("reviewPassword")}<input type="password" value={password} autoComplete="current-password" disabled={busy} required onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <ErrorBox code={error} />}
        {!auth && <ErrorBox code="reviewAuthConfig" />}
        {resetSent && <p role="status">{t("reviewResetSent")}</p>}
        <Button disabled={busy || !auth || !email.trim() || !password}>
          {t(busy ? "loading" : "reviewSignIn")}
        </Button>
        <Button type="button" variant="outline" disabled={busy || !auth || !email.trim()} onClick={() => void resetPassword()}>{t("reviewReset")}</Button>
      </form>
    </Overlay>
  );
}
export default function ReviewPortal() {
  const { t, i18n } = useTranslation();
  const [access, setAccess] = useState<Access | null>(null),
    [dialog, setDialog] = useState(false),
    [restoring, setRestoring] = useState(!!auth),
    [authRetry, setAuthRetry] = useState(0),
    [tab, setTab] = useState<Review["status"]>("pending");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const recordVersion = useRef(0);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!auth) return;
    const activeAuth = auth;
    return watchReviewerSession(
      (onChange) => onAuthStateChanged(activeAuth, onChange),
      (_user, token) => reviews(token, undefined, new AbortController().signal),
      {
        loading: () => setRestoring(true),
        signedOut: () => { setAccess(null); setRestoring(false); },
        authorized: (token, records) => {
          setAccess({ token, records }); setError(""); setDialog(false); setRestoring(false);
        },
        failed: (e) => {
          setAccess(null); setError(errorKey(e)); setRestoring(false);
          if (errorKey(e) === "accessDenied") void signOut(activeAuth);
        },
      },
      (user): ReviewerToken => async () => {
        try { return await user.getIdToken(); }
        catch (e) {
          if (typeof e === "object" && e !== null && "code" in e &&
              ["auth/user-disabled", "auth/user-token-expired", "auth/invalid-user-token"].includes(String(e.code)))
            throw new ApiError("accessDenied");
          throw e;
        }
      },
    );
  }, [authRetry]);
  useEffect(() => {
    document.title = t("campaignReview") + " | GovVerify";
  }, [t]);
  function release() {
    recordVersion.current++;
    request.current?.abort();
    request.current = null;
    setAccess(null);
    setBusy(false);
    if (auth) void signOut(auth);
  }
  function unauthorized() {
    release();
    setError("accessDenied");
    setDialog(true);
  }
  async function refresh() {
    if (!access || request.current) return;
    const c = new AbortController();
    const version = recordVersion.current;
    request.current = c;
    setBusy(true);
    setError("");
    try {
      const records = await reviews(access.token, undefined, c.signal);
      if (!c.signal.aborted && recordVersion.current === version)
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
              <Button disabled={restoring} onClick={() => setDialog(true)}>
                {t("reviewAccess")}
              </Button>
            )}
          </div>
        </header>
        {restoring && <Loading />}
        {error && (
          <ErrorBox
            code={error}
            retry={access ? () => void refresh() : auth?.currentUser ? () => setAuthRetry((n) => n + 1) : undefined}
          />
        )}
        {access && <DemoRadar token={access.token} onChanged={() => void refresh()} onUnauthorized={unauthorized} />}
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
                {t(status)}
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
                  ? "approved"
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
              onDecision={(record) => {
                recordVersion.current++;
                setAccess((current) =>
                  current
                    ? {
                        ...current,
                        records: current.records.map((c) =>
                          c.id === record.id ? record : c,
                        ),
                      }
                    : null,
                );
              }}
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
      {dialog && <AccessDialog onClose={() => setDialog(false)} />}
    </>
  );
}
