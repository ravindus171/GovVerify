import { useCallback, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Landmark,
  ScanLine,
  Search,
  IdCard,
  CarFront,
  Receipt,
  Droplets,
  Zap,
} from "lucide-react";
import { webUrl } from "../domain/safety";
import { ChannelName } from "../features/services/ChannelName";
import { api, demo } from "../api";
import { locale } from "../i18n";
import {
  ErrorBox,
  Evidence,
  LanguageNote,
  Loading,
  Notice,
  References,
  useResource,
} from "../components/common";
import { Button } from "../components/ui/button";
function ServiceIcon({ id }: { id: string }) {
  const Icon = /passport|clearance/.test(id)
    ? IdCard
    : /revenue|vehicle|traffic/.test(id)
      ? CarFront
      : /water/.test(id)
        ? Droplets
        : /electric/.test(id)
          ? Zap
          : /tax|rates/.test(id)
            ? Receipt
            : Landmark;
  return <Icon size={24} aria-hidden="true" />;
}
export function Services() {
  const { t } = useTranslation(),
    lang = locale();
  const { data, error, retry } = useResource(
    useCallback((signal) => api.services(lang, signal), [lang]),
  );
  const [q, setQ] = useState(""),
    [cat, setCat] = useState("all");
  const visible = data?.filter(
    (s) =>
      (cat === "all" || s.category === cat) &&
      (s.title + " " + s.institution)
        .toLocaleLowerCase()
        .includes(q.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">
            <Landmark size={17} />
            {t("serviceGuide")}
          </span>
          <h1>{t("findService")}</h1>
          <p>{t("serviceIntro")}</p>
        </div>
      </div>
      {demo && <Notice>{t("reviewedOnly")}</Notice>}
      <section className="filter-panel rounded-2xl border border-line bg-white" aria-label={t("search")}>
        <label>
          <span>{t("search")}</span>
          <span className="search-field">
            <Search size={18} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("search")}
            />
          </span>
        </label>
        <label>
          {t(demo ? "category" : "institution")}
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            {[
              "all",
              ...new Set(data?.map((s) => s.category).filter(Boolean)),
            ].map((v) => (
              <option key={v} value={v}>
                {v === "all"
                  ? t(demo ? "allCategories" : "allInstitutions")
                  : t(v)}
              </option>
            ))}
          </select>
        </label>
      </section>
      {error ? (
        <ErrorBox code={error} retry={retry} />
      ) : !visible ? (
        <Loading />
      ) : !visible.length ? (
        <section className="empty-state">
          <Search size={28} />
          <h2>{t(data?.length ? "noRecords" : "emptyData")}</h2>
          <Button
            variant="outline"
            onClick={() => {
              setQ("");
              setCat("all");
            }}
          >
            {t("clear")}
          </Button>
        </section>
      ) : (
        <div className="directory">
          {visible.map((s) => (
            <article className="service-card rounded-2xl border border-line bg-white" key={s.id}>
              <div className="service-meta">
                <ServiceIcon id={s.id} />
                <ChevronRight size={17} aria-hidden="true" />
              </div>
              <div>
                <h2>
                  <Link to={"/services/" + encodeURIComponent(s.id)}>
                    {s.title}
                  </Link>
                </h2>
                <p>{s.institution}</p>
                <p className="coverage-description">
                  {t("coverage_" + s.description.replaceAll(" ", "_"), {
                    defaultValue: s.description,
                  })}
                </p>
                <LanguageNote language={s.language} />
              </div>
              <div className="service-card-footer">
                {s.reviewStatus !== "approved" && <span className="review-state">
                  {t("review_" + (s.reviewStatus ?? "unknown"), {
                    defaultValue: t("unknown"),
                  })}
                </span>}
                <span className="text-link" aria-hidden="true">
                  {t("details")} <ChevronRight size={16} />
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
      <aside className="notice">
        <Landmark size={20} />
        <div>
          {t("aboutLimits")} <Link to="/verify">{t("beginCheck")}</Link>
        </div>
      </aside>
    </>
  );
}
export function Service() {
  const { id = "" } = useParams(),
    { t } = useTranslation(),
    lang = locale();
  const {
    data: s,
    error,
    retry,
  } = useResource(
    useCallback((signal) => api.service(id, lang, signal), [id, lang]),
  );
  return (
    <>
      {!s && <h1>{t("serviceGuide")}</h1>}
      <Link className="text-link back" to="/services">
        <ChevronLeft size={15} />
        {t("back")}
      </Link>
      {error ? (
        <ErrorBox code={error} retry={retry} />
      ) : !s ? (
        <Loading />
      ) : (
        <>
          <div className="page-heading">
            <div>
              <span className="section-kicker">
                <BookOpen size={16} />
                {t("serviceGuide")}
              </span>
              <h1>{s.title}</h1>
              <p>{s.institution}</p>
            </div>
            <span className="pill">
              {t("review_" + (s.reviewStatus ?? "unknown"), {
                defaultValue: t("unknown"),
              })}
            </span>
          </div>
          {demo && <Notice>{t("reviewedOnly")}</Notice>}
          <LanguageNote language={s.language} />
          <div className="workspace-grid">
            <div className="stack">
              <section className="panel">
                <h2>{t("service")}</h2>
                <p>
                  {t("coverage_" + s.description.replaceAll(" ", "_"), {
                    defaultValue: s.description,
                  })}
                </p>
                {(
                  [
                    ["steps", s.rules ? [] : s.steps.map((x) => x.text)],
                    ["requirements", s.requirements],
                    ["fees", !s.rules && s.fees ? [s.fees] : []],
                    ["advisories", s.advisories],
                  ] as [string, string[]][]
                )
                  .filter(([, items]) => items.length > 0)
                  .map(([k, items]) => {
                    const List = k === "steps" ? "ol" : "ul";
                    return (
                      <section className="record-section" key={k}>
                        <h3>{t(k)}</h3>
                        <List
                          className={
                            k === "steps" ? "procedure-list" : undefined
                          }
                        >
                          {items.map((v, i) => (
                            <li key={i}>{v}</li>
                          ))}
                        </List>
                      </section>
                    );
                  })}
                {(
                  ["steps", "fees", "conditions", "contradictions"] as const
                ).map((section) => {
                  const rows = s.rules?.filter(
                    (rule) => rule.section === section,
                  );
                  if (!rows?.length) return null;
                  const List = section === "steps" ? "ol" : "ul";
                  return (
                    <section key={section} className="record-section">
                      <h3>{t(section)}</h3>
                      <List>
                        {rows.map((rule, i) => (
                          <li key={i}>
                            <p>{rule.text}</p>
                            <small>
                              {t(rule.review)}
                              {!rule.enabled && " · " + t("inactiveRule")}
                            </small>
                            <References
                              ids={rule.evidence}
                              sources={s.evidence}
                            />
                          </li>
                        ))}
                      </List>
                    </section>
                  );
                })}
              </section>
              {s.evidence.length > 0 && (
                <section className="panel">
                  <Evidence items={s.evidence} />
                </section>
              )}
            </div>
            <aside className="stack">
              <section className="panel service-aside">
                <h2>{t("channels")}</h2>
                {s.referenceUrl && webUrl(s.referenceUrl) && (
                  <a
                    href={s.referenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("openSource")} ↗
                  </a>
                )}
                {s.channels.map((c, i) => (
                  <div key={i}>
                    <strong>
                      <ChannelName channel={c} />
                    </strong>
                    {c.destination && <p>{c.destination}</p>}
                  </div>
                ))}
                {!s.channels.length && !s.referenceUrl && (
                  <p>{t("emptyData")}</p>
                )}
              </section>
              {!s.rules && s.limitations.length > 0 && (
                <section className="panel">
                  <h2>{t("conditions")}</h2>
                  {s.limitations.map((v, i) => (
                    <p key={i}>{v}</p>
                  ))}
                </section>
              )}
              <Button asChild>
                <Link to="/verify" state={{ service: s.title }}>
                  <ScanLine size={18} />
                  {t("serviceCheck")}
                </Link>
              </Button>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
