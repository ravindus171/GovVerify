import { useState, useCallback, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Banknote,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CreditCard,
  Fingerprint,
  LifeBuoy,
  Link2,
  MessageSquare,
} from "lucide-react";
import { webUrl } from "../domain/safety";
import { useSession } from "../app/session";
import { api, demo } from "../api";
import {
  ErrorBox,
  Evidence,
  LanguageNote,
  Loading,
  Notice,
  useResource,
} from "../components/common";
import { locale } from "../i18n";
const scenarios = {
  already_paid: { icon: Banknote, steps: ["stepBank", "stepKeep", "stepStop"] },
  financial_or_social_media_scam: {
    icon: Fingerprint,
    steps: ["stepPassword", "stepBank", "stepKeep"],
  },
  suspicious_govpay_message: {
    icon: CreditCard,
    steps: ["stepStop", "stepKeep"],
  },
  unsolicited_link: { icon: Link2, steps: ["stepClick", "stepKeep"] },
  urgent_cyber_incident: {
    icon: MessageSquare,
    steps: ["stepStop", "stepPassword", "stepKeep"],
  },
};
export function Emergency() {
  const { t } = useTranslation(),
    lang = locale();
  const [scenario, setScenario] =
    useState<keyof typeof scenarios>("already_paid");
  const { active } = useSession();
  const { data, error, retry } = useResource(
    useCallback(
      (signal) => api.guidance(scenario, lang, signal),
      [scenario, lang],
    ),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">
            <LifeBuoy size={17} />
            {t("navHelp")}
          </span>
          <h1>{t("emergency")}</h1>
          <p>{t("emIntro")}</p>
        </div>
      </div>
      <div className="emergency-grid">
        <section className="panel scenario-picker">
          <h2 id="scenario-heading">{t("scenario")}</h2>
          <select
            className="scenario-select"
            aria-labelledby="scenario-heading"
            value={scenario}
            onChange={(event) =>
              setScenario(event.target.value as keyof typeof scenarios)
            }
          >
            {Object.keys(scenarios).map((key) => (
              <option key={key} value={key}>
                {t(key)}
              </option>
            ))}
          </select>
          <div className="scenario-list">
            {(Object.keys(scenarios) as (keyof typeof scenarios)[]).map((k) => {
              const Icon = scenarios[k].icon;
              return (
                <button
                  key={k}
                  aria-pressed={k === scenario}
                  onClick={() => setScenario(k)}
                >
                  <Icon size={18} />
                  {t(k)}
                  {k === scenario ? <CircleCheck size={16} className="scenario-selected" aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </section>
        <div className="stack">
          <section
            className={
              "panel contacts-panel" +
              (data &&
              !data.steps.length &&
              !data.contacts?.length &&
              !data.sources.length
                ? " guidance-empty"
                : "")
            }
            id="contacts"
          >
            <h2>{t(scenario)}</h2>
            <h3>{t("registry")}</h3>
            {data &&
              (demo ||
                !data.sources.some((x) => x.approval === "approved")) && (
                <Notice>{t("generalNote")}</Notice>
              )}
            {error ? (
              <ErrorBox code={error} retry={retry} />
            ) : !data ? (
              <Loading />
            ) : (
              <>
                <LanguageNote language={data.language} />
                {!data.steps.length && !data.contacts?.length && (
                  <Notice>{t("emptyData")}</Notice>
                )}
                <ol className="procedure-list">
                  {data.steps
                    .filter(
                      (action) =>
                        !data.contacts?.some(
                          (contact) => contact.action === action,
                        ),
                    )
                    .map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                </ol>
                {data.contacts?.map((c, i) => (
                  <div key={i} className="source">
                    <strong>{c.action}</strong>
                    <div className="actions">
                      {c.phone &&
                        (/^[+\d ()-]+$/.test(c.phone) ? (
                          <a href={"tel:" + c.phone.replace(/[ ()-]/g, "")}>
                            {c.phone}
                          </a>
                        ) : (
                          <span>{c.phone}</span>
                        ))}
                      {c.email && (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email) ? <a href={"mailto:" + c.email}>{c.email}</a> : <span>{c.email}</span>)}
                      {c.url && webUrl(c.url) && (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t("openSource")} ↗
                        </a>
                      )}
                    </div>
                  </div>
                ))}
                {active?.cache.current.result && (
                  <Link
                    to={"/investigation/" + active.initial.id + "#assistance"}
                  >
                    {t("report")}
                  </Link>
                )}
                {data.sources.length > 0 && <details className="disclosure"><summary>{t("evidence")} ({data.sources.length})</summary><Evidence items={data.sources} /></details>}
              </>
            )}
          </section>
          <section className="panel recovery">
            <h2>{t("precautions")}</h2>
            <ol className="procedure-list">
              {scenarios[scenario].steps.map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}
function CheckAvailability() {
  const { t } = useTranslation();
  const { data, error, retry } = useResource(api.health);
  if (error) return <ErrorBox code={error} retry={retry} />;
  if (!data) return <Loading />;
  return (
    <ul>
      <li>{t(data.aiConfigured ? "aiConfigured" : "aiUnconfigured")}</li>
      <li>{t(data.riskConfigured ? "riskConfigured" : "riskUnconfigured")}</li>
      {data.basicFallback && <li>{t("basicFallback")}</li>}
    </ul>
  );
}
export function About() {
  const { t, i18n } = useTranslation();
  const [showStatus, setShowStatus] = useState(false);
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const frame = requestAnimationFrame(() => {
      const section = document.getElementById(hash.slice(1));
      section?.scrollIntoView({ block: "start" });
      section?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, key, i18n.language]);
  return (
    <div className="article-page">
      <div className="page-heading">
        <div>
          <h1>{t("about")}</h1>
          <p>{t("aboutIntro")}</p>
        </div>
      </div>
      <div className="article-layout">
        <nav className="article-nav" aria-label={t("onPage")}>
          <h2>{t("onPage")}</h2>
          {[
            ["methodology", "method"],
            ["radar", "radar"],
            ["outcomes", "outcomes"],
            ["limitations", "disclaimerLimitations"],
            ["privacy", "privacyPolicy"],
            ["terms", "termsOfService"],
            ["independence", "projectAffiliation"],
          ].map(([id, key]) => (
            <Link
              key={id}
              to={"#" + id}
              aria-current={hash === "#" + id ? "location" : undefined}
            >
              {t(key)}
            </Link>
          ))}
        </nav>
        <article className="article">
          <section id="methodology" tabIndex={-1}>
            <h2>{t("method")}</h2>
            <p>{t("aboutMethod")}</p>
            <ol className="procedure-list">
              {["extract", "investigate", "review", "decide", "explain"].map(
                (k) => (
                  <li key={k}>{t(k)}</li>
                ),
              )}
            </ol>
            <p>{t("parallelBody")}</p>
            <Notice>{t(demo ? "aboutDemo" : "aboutReal")}</Notice>
            {!demo && (
              <details
                className="disclosure"
                onToggle={(event) => {
                  if (event.currentTarget.open) setShowStatus(true);
                }}
              >
                <summary>{t("checkAvailability")}</summary>
                {showStatus && <CheckAvailability />}
              </details>
            )}
          </section>
          <section id="radar" tabIndex={-1}>
            <h2>{t("radar")}</h2>
            <p>{t("radarBody")}</p>
            <Link to="/alerts">{t("alerts")}</Link>
          </section>
          <section id="outcomes" tabIndex={-1}>
            <h2>{t("outcomes")}</h2>
            {[
              ["high_risk", "highRiskExplain"],
              ["unverified", "unverifiedExplain"],
              ["consistent", "consistentExplain"],
            ].map(([v, info]) => (
              <div className={"outcome-row " + v} key={v}>
                <h3>{t(v)}</h3>
                <p>{t(info)}</p>
              </div>
            ))}
          </section>
          <section id="limitations" className="legal-section" tabIndex={-1}>
            <h2>{t("disclaimerLimitations")}</h2>
            <p>{t("aboutLimits")}</p>
            <p>{t("legalLimitations")}</p>
            <Link className="text-link" to="/services">
              {t("browseServices")}
              <ChevronRight size={15} />
            </Link>
          </section>
          <section id="privacy" className="legal-section" tabIndex={-1}>
            <h2>{t("privacyPolicy")}</h2>
            <Notice>{t("legalReview")}</Notice>
            <p>{t("aboutPrivacy")}</p>
            <p>{t("legalPrivacyReview")}</p>
          </section>
          <section id="terms" className="legal-section" tabIndex={-1}>
            <h2>{t("termsOfService")}</h2>
            <Notice>{t("legalReview")}</Notice>
            <p>{t("legalTermsBody")}</p>
            <p>{t("legalTermsReview")}</p>
          </section>
          <section id="independence" className="legal-section" tabIndex={-1}>
            <h2>{t("projectAffiliation")}</h2>
            <p>{t("legalAffiliation")}</p>
            <p>{t("translations")}</p>
          </section>
        </article>
      </div>
    </div>
  );
}
export function NotFound() {
  const { t } = useTranslation();
  return (
    <section className="panel not-found">
      <CircleHelp size={38} />
      <h1>{t("notFound")}</h1>
      <Link className="text-link" to="/">
        {t("home")}
      </Link>
    </section>
  );
}
