import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, RadioTower, ShieldCheck, Search } from "lucide-react";
import { campaigns, type Campaign } from "../api/campaigns";
import { ErrorBox, Loading, useResource } from "../components/common";
import { Overlay } from "../components/Overlay";
import { locale } from "../i18n";

export function CampaignDetails({ item }: { item: Campaign }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      <p lang={item.warning[locale()] ? locale() : "en"}>
        {item.warning[locale()] || item.warning.en}
      </p>
      <dl className="spec">
        {[
          [t("service"), item.service_id],
          [t("tactics"), item.tactics.join(", ")],
          [t("indicators"), Object.values(item.indicators).flat().join(", ")],
          [t("reports"), String(item.report_count)],
          [
            t("firstReported"),
            new Date(item.first_reported).toLocaleDateString(i18n.language),
          ],
          [
            t("reviewed"),
            item.approved_at
              ? new Date(item.approved_at).toLocaleDateString(i18n.language)
              : null,
          ],
        ].map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
    </>
  );
}
export function RadarSection() {
  const { t } = useTranslation(),
    { data } = useResource(campaigns);
  const latest = data
    ?.slice()
    .sort((a, b) => (b.approved_at ?? "").localeCompare(a.approved_at ?? ""))
    .slice(0, 3);
  return (
    <section className="radar-band">
      <div className="editorial-inner">
        <div>
          <RadioTower size={38} />
          <h2>{t("radar")}</h2>
          <p>{t("radarBody")}</p>
        </div>
        <div>
          {latest?.map((x) => (
            <Link
              key={x.id}
              to={"/alerts?campaign=" + encodeURIComponent(x.id)}
            >
              {x.title}
              <ArrowRight size={16} />
            </Link>
          ))}
          <Link className="btn btn-outline" to="/alerts">
            {t("alerts")}
            <ArrowRight size={18} />
          </Link>
        </div>
      </div>
    </section>
  );
}
export default function Alerts() {
  const { t } = useTranslation(),
    { data, error, retry } = useResource(campaigns),
    [params, setParams] = useSearchParams();
  const [q, setQ] = useState(""),
    [service, setService] = useState(""),
    [sort, setSort] = useState("latest");
  const selected = data?.find((x) => x.id === params.get("campaign"));
  const filtered = data
    ?.filter(
      (x) =>
        (!service || x.service_id === service) &&
        [
          x.title,
          x.warning[locale()],
          x.warning.en,
          x.service_id,
          ...x.tactics,
          ...Object.values(x.indicators).flat(),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title)
        : (b.approved_at ?? "").localeCompare(a.approved_at ?? ""),
    );
  return (
    <>
      <header className="page-heading">
        <div>
          <span className="section-kicker">
            <RadioTower size={18} />
            {t("radar")}
          </span>
          <h1>{t("alertsHeading")}</h1>
          <p>{t("radarBody")}</p>
        </div>
      </header>
      <section className="filter-panel" aria-label={t("alertsSearch")}>
        <label>
          {t("alertsSearch")}
          <span className="search-field">
            <Search size={18} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </span>
        </label>
        <label>
          {t("service")}
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">{t("allServices")}</option>
            {[...new Set(data?.map((x) => x.service_id).filter(Boolean))].map(
              (x) => (
                <option key={x}>{x}</option>
              ),
            )}
          </select>
        </label>
        <label>
          {t("sort")}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="latest">{t("latest")}</option>
            <option value="title">{t("alphabetical")}</option>
          </select>
        </label>
      </section>
      {error ? (
        <ErrorBox code={error} retry={retry} />
      ) : !filtered ? (
        <Loading />
      ) : !filtered.length ? (
        <div className="empty-state">
          <ShieldCheck size={32} />
          <h2>{t(data?.length ? "noMatches" : "noAlerts")}</h2>
          {data?.length ? (
            <button
              onClick={() => {
                setQ("");
                setService("");
              }}
            >
              {t("clear")}
            </button>
          ) : (
            <Link className="btn btn-outline" to="/verify">
              {t("beginCheck")}
            </Link>
          )}
        </div>
      ) : (
        <div className="directory">
          {filtered.map((x) => (
            <article className="service-card" key={x.id}>
              <ShieldCheck size={22} />
              <small className="campaign-review">
                {t("humanReviewed")} · {x.approved_at?.slice(0, 10)}
              </small>
              <h2>{x.title}</h2>
              <p>{x.warning[locale()] || x.warning.en}</p>
              {!!x.tactics.length && (
                <p className="campaign-indicators">
                  <strong>{t("tactics")}</strong> {x.tactics.join(", ")}
                </p>
              )}
              <button
                className="btn btn-outline"
                onClick={() => setParams({ campaign: x.id })}
              >
                {t("details")}
              </button>
            </article>
          ))}
        </div>
      )}
      {selected && (
        <Overlay drawer title={selected.title} onClose={() => setParams({})}>
          <CampaignDetails item={selected} />
        </Overlay>
      )}
    </>
  );
}
