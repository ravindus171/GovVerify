import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  LockKeyhole,
  RefreshCw,
  Clock3,
  CircleCheck,
  CircleX,
  Globe2,
  ChevronDown,
} from "lucide-react";
import { reviews, type Review } from "../api/campaigns";
import { CampaignQueue } from "./CampaignQueue";
import { ErrorBox, Loading, errorKey } from "../components/common";
import { Button } from "../components/ui/button";
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
} from "firebase/auth";
import { reviewerAuth } from "./firebase";
import type { ReviewerToken } from "../api/transport";
import { ApiError } from "../domain/models";
import { watchReviewerSession } from "./session";
import { reviewerSignInError } from "./authErrors";
import { Brand } from "../components/Brand";
import { Overlay } from "../components/Overlay";

type Access = { token: ReviewerToken; records: Review[] };
const auth = reviewerAuth();
function ReviewerLogin() {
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
    } catch (e) {
      setPassword("");
      setError(reviewerSignInError(e));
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
      if (
        typeof e === "object" &&
        e !== null &&
        "code" in e &&
        e.code === "auth/user-not-found"
      )
        setResetSent(true);
      else setError("reviewResetFailed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="panel review-login"
      aria-labelledby="review-login-title"
    >
      <h1 id="review-login-title">{t("reviewSignIn")}</h1>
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
            onChange={(e) => {
              setEmail(e.target.value);
              setResetSent(false);
              setError("");
            }}
          />
        </label>
        <label>
          {t("reviewPassword")}
          <input
            type="password"
            value={password}
            autoComplete="current-password"
            disabled={busy}
            required
            onChange={(e) => {
              setPassword(e.target.value);
              setError("");
            }}
          />
        </label>
        {error && <ErrorBox code={error} />}
        {!auth && <ErrorBox code="reviewAuthConfig" />}
        {resetSent && <p role="status">{t("reviewResetSent")}</p>}
        <Button disabled={busy || !auth || !email.trim() || !password}>
          {t(busy ? "loading" : "reviewSignIn")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !auth || !email.trim()}
          onClick={() => void resetPassword()}
        >
          {t("reviewReset")}
        </Button>
      </form>
    </section>
  );
}
export default function ReviewPortal() {
  const { t, i18n } = useTranslation();
  const [access, setAccess] = useState<Access | null>(null),
    [restoring, setRestoring] = useState(!!auth),
    [authRetry, setAuthRetry] = useState(0),
    [tab, setTab] = useState<Review["status"]>("pending");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirmSignOut, setConfirmSignOut] = useState(false),
    [signingOut, setSigningOut] = useState(false);
  const request = useRef<AbortController | null>(null);
  const recordVersion = useRef(0);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!auth) return;
    const activeAuth = auth;
    const clearProtectedState = () => {
      recordVersion.current++;
      request.current?.abort();
      request.current = null;
      setBusy(false);
      setAccess(null);
    };
    return watchReviewerSession(
      (onChange) => onAuthStateChanged(activeAuth, onChange),
      (_user, token) => reviews(token, undefined, new AbortController().signal),
      {
        loading: () => {
          clearProtectedState();
          setRestoring(true);
        },
        signedOut: () => {
          clearProtectedState();
          setRestoring(false);
          setConfirmSignOut(false);
        },
        authorized: (token, records) => {
          setAccess({ token, records });
          setError("");
          setRestoring(false);
        },
        failed: (e) => {
          setAccess(null);
          setError(errorKey(e));
          setRestoring(false);
          if (errorKey(e) === "accessDenied")
            void signOut(activeAuth).catch(() => setError("accessDenied"));
        },
      },
      (user): ReviewerToken =>
        async () => {
          try {
            return await user.getIdToken();
          } catch (e) {
            if (
              typeof e === "object" &&
              e !== null &&
              "code" in e &&
              [
                "auth/user-disabled",
                "auth/user-token-expired",
                "auth/invalid-user-token",
              ].includes(String(e.code))
            )
              throw new ApiError("accessDenied");
            throw e;
          }
        },
    );
  }, [authRetry]);
  useEffect(() => {
    document.title = t("campaignReview") + " | sentriq";
  }, [t]);
  function clearAccess() {
    recordVersion.current++;
    request.current?.abort();
    request.current = null;
    setAccess(null);
    setBusy(false);
  }
  async function release() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try {
      if (auth) await signOut(auth);
      clearAccess();
      setConfirmSignOut(false);
    } catch (e) {
      setError(errorKey(e));
      setConfirmSignOut(false);
    } finally {
      setSigningOut(false);
    }
  }
  function unauthorized() {
    clearAccess();
    setConfirmSignOut(false);
    setError("accessDenied");
    if (auth) void signOut(auth).catch(() => setError("accessDenied"));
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
          <Brand linked={false} tone="light" />
          <span className="reviewer-purpose">{t("reviewPortal")}</span>
          <div className="reviewer-header-actions">
            <label className="language">
              <Globe2 size={16} aria-hidden="true" />
              <select
                aria-label={t("language")}
                value={i18n.language}
                onChange={(e) => void i18n.changeLanguage(e.target.value)}
              >
                <option value="en">English</option>
                <option value="si">සිංහල</option>
                <option value="ta">தமிழ்</option>
              </select>
              <ChevronDown size={13} aria-hidden="true" />
            </label>
            {(access || auth?.currentUser) && (
              <Button
                size="compact"
                className="reviewer-signout"
                disabled={signingOut}
                onClick={() => setConfirmSignOut(true)}
              >
                {t("reviewRelease")}
              </Button>
            )}
          </div>
        </div>
      </header>
      <main className="shell reviewer-shell" id="review-content">
        {restoring ? (
          <Loading />
        ) : !access ? (
          <>
            {error && (
              <ErrorBox
                code={error}
                retry={
                  auth?.currentUser
                    ? () => setAuthRetry((n) => n + 1)
                    : undefined
                }
              />
            )}
            {!auth?.currentUser && <ReviewerLogin />}
          </>
        ) : (
          <>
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
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={16} />
                  {t("reviewRefresh")}
                </Button>
              </div>
            </header>
            {error && <ErrorBox code={error} retry={() => void refresh()} />}
            <section
              className="review-overview"
              aria-label={t("reviewOverview")}
            >
              {(["pending", "approved", "rejected"] as const).map((status) => (
                <button
                  className="panel"
                  key={status}
                  aria-pressed={tab === status}
                  onClick={() => setTab(status)}
                >
                  {status === "pending" ? (
                    <Clock3 size={20} aria-hidden="true" />
                  ) : status === "approved" ? (
                    <CircleCheck size={20} aria-hidden="true" />
                  ) : (
                    <CircleX size={20} aria-hidden="true" />
                  )}
                  <span>{t(status)}</span>
                  <strong>
                    {access.records.filter((c) => c.status === status).length}
                  </strong>
                </button>
              ))}
            </section>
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
          </>
        )}
      </main>
      {confirmSignOut && (
        <Overlay
          title={t("reviewRelease")}
          onClose={() => {
            if (!signingOut) setConfirmSignOut(false);
          }}
        >
          <p>{t("reviewRelease")}?</p>
          <div className="actions">
            <Button
              type="button"
              variant="outline"
              disabled={signingOut}
              onClick={() => setConfirmSignOut(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={signingOut}
              onClick={() => void release()}
            >
              {t(signingOut ? "loading" : "reviewRelease")}
            </Button>
          </div>
        </Overlay>
      )}
      <footer className="civic-footer">
        <div className="reviewer-footer">
          <Brand linked={false} tone="light" />
          <p>{t("reviewScope")}</p>
          <small>{t("footerIndependence")}</small>
        </div>
      </footer>
    </>
  );
}
