import { useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Banknote,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Fingerprint,
  LifeBuoy,
  Link2,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";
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
  paid: { icon: Banknote, steps: ["stepBank", "stepKeep", "stepStop"] },
  clicked: { icon: Link2, steps: ["stepClick", "stepKeep", "stepStop"] },
  personal: {
    icon: Fingerprint,
    steps: ["stepPersonal", "stepPassword", "stepKeep"],
  },
  bank: { icon: CreditCard, steps: ["stepBank", "stepPassword", "stepKeep"] },
  received: { icon: MessageSquare, steps: ["stepStop", "stepKeep"] },
};
export function Emergency() {
  const { t } = useTranslation(),
    lang = locale();
  const [scenario, setScenario] = useState<keyof typeof scenarios>("paid");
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
            {t("precautions")}
          </span>
          <h1>{t("emergency")}</h1>
          <p>{t("emIntro")}</p>
        </div>
      </div>
      <div className="emergency-grid">
        <section className="panel scenario-picker">
          <h2>{t("scenario")}</h2>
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
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </div>
        </section>
        <div className="stack">
          <section className="panel recovery">
            <h2>{t(scenario)}</h2>
            <h3>{t("precautions")}</h3>
            <ol className="procedure-list">
              {scenarios[scenario].steps.map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ol>
          </section>
          <section className="panel">
            <h2>{t("registry")}</h2>
            {(demo ||
              !data?.sources.some((x) => x.approval === "approved")) && (
              <Notice>{t("generalNote")}</Notice>
            )}
            {error ? (
              <ErrorBox code={error} retry={retry} />
            ) : !data ? (
              <Loading />
            ) : (
              <>
                <LanguageNote language={data.language} />
                {data.steps.map((v, i) => (
                  <p key={i}>{v}</p>
                ))}
                <Evidence items={data.sources} />
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
export function About() {
  const { t } = useTranslation();
  return (
    <div className="article-page">
      <div className="page-heading">
        <div>
          <span className="section-kicker">
            <ShieldCheck size={17} />
            GovVerify
          </span>
          <h1>{t("about")}</h1>
          <p>{t("aboutIntro")}</p>
        </div>
      </div>
      <div className="article-layout">
        <nav className="article-nav" aria-label={t("onPage")}>
          <h2>{t("onPage")}</h2>
          {[
            ["methodology", "method"],
            ["outcomes", "outcomes"],
            ["limitations", "limits"],
            ["privacy", "privacy"],
          ].map(([id, key]) => (
            <a key={id} href={"#" + id}>
              {t(key)}
            </a>
          ))}
        </nav>
        <article className="article">
          <section id="methodology">
            <h2>{t("method")}</h2>
            <p>{t("aboutMethod")}</p>
            <Notice>{t(demo ? "aboutDemo" : "aboutReal")}</Notice>
          </section>
          <section id="outcomes">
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
          <section id="limitations">
            <h2>{t("limits")}</h2>
            <p>{t("aboutLimits")}</p>
            <Link className="text-link" to="/services">
              {t("browseServices")}
              <ChevronRight size={15} />
            </Link>
          </section>
          <section id="privacy">
            <h2>{t("privacy")}</h2>
            <p>{t("aboutPrivacy")}</p>
          </section>
          <section>
            <h2>GovVerify</h2>
            <p>{t("independent")}</p>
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
