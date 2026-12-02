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
} from "lucide-react";
import { api, demo } from "../api";
import { locale } from "../i18n";
import {
  ErrorBox,
  Evidence,
  LanguageNote,
  Loading,
  Notice,
  useResource,
} from "../components/common";
import { Button } from "../components/ui/button";
import type { GovernmentService } from "../domain/models";
function Coverage({ service }: { service: GovernmentService }) {
  const { t } = useTranslation();
  return <span className="pill">
    <span className="sr-only">{t("coverage")} · </span>
    {service.coverage ? service.coverage + " · " + t(service.reviewed ? "approved" : "unreviewed") : t(service.covered ? "covered" : "unavailable")}
  </span>;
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
          <h1>{t("services")}</h1>
          <p>{t("serviceIntro")}</p>
        </div>
      </div>
      {demo && <Notice>{t("reviewedOnly")}</Notice>}
      <section className="filter-panel" aria-label={t("search")}>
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
          {t("category")}
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            {["all", "transport", "identity", "police", "payments", ...(data?.some(s=>s.category==="otherServices")?["otherServices"]:[])].map((v) => (
              <option key={v} value={v}>
                {t(v)}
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
          <h2>{t("noRecords")}</h2>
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
            <article className="service-card" key={s.id}>
              <div className="service-meta">
                <span className="service-category">{t(s.category)}</span>
                <ChevronRight size={17} aria-hidden="true" />
              </div>
              <div>
                <h2>
                  <Link to={"/services/" + encodeURIComponent(s.id)}>
                    {s.title}
                  </Link>
                </h2>
                <p>{s.institution}</p>
                <LanguageNote language={s.language} />
              </div>
              <Coverage service={s}/>
            </article>
          ))}
        </div>
      )}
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
            <Coverage service={s}/>
          </div>
          {demo && <Notice>{t("reviewedOnly")}</Notice>}
          <LanguageNote language={s.language} />
          <div className="workspace-grid">
            <div className="stack">
              <section className="panel">
                <h2>{t("service")}</h2>
                <p>{s.description}</p>
                {(
                  [
                    ["steps", s.steps.map((x) => x.text)],
                    ["requirements", s.requirements],
                    [
                      "channels",
                      s.channels.map(
                        (x) => x.name + (x.sourceId ? " · " + x.sourceId : ""),
                      ),
                    ],
                    ["fees", s.fees ? [s.fees] : []],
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
              </section>
              {s.evidence.length > 0 && (
                <section className="panel">
                  <Evidence items={s.evidence} />
                </section>
              )}
            </div>
            <aside className="stack">
              {s.limitations.length > 0 && (
                <section className="panel">
                  <h2>{t("conditions")}</h2>
                  {s.limitations.map((v, i) => (
                    <p key={i}>{v}</p>
                  ))}
                </section>
              )}
              <Button asChild>
                <Link to="/" state={{ service: s.title }}>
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
