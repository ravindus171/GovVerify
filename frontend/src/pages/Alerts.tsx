import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RadioTower, CircleCheck, Search } from "lucide-react";
import { campaigns } from "../api/campaigns";
import { CampaignDetails } from "../features/campaigns/CampaignComponents";
import { ErrorBox, Loading, useResource } from "../components/common";
import { Overlay } from "../components/Overlay";
import { locale } from "../i18n";
import { useServiceLabels } from "../features/campaigns/useServiceLabels";
import { formatDate } from "../lib/formatDate";

export default function Alerts() {
  const serviceLabel = useServiceLabels();
  const { t, i18n } = useTranslation(),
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
      <section className="filter-panel rounded-tile border border-line bg-white" aria-label={t("alertsSearch")}>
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
                <option key={x} value={x}>
                  {serviceLabel(x)}
                </option>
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
      {filtered?.some((item) => item.demo === true) && <p className="notice">{t("sampleCampaignNotice")}</p>}
      {error ? (
        <ErrorBox code={error} retry={retry} />
      ) : !filtered ? (
        <Loading />
      ) : !filtered.length ? (
        <div className="empty-state alert-empty">
          <CircleCheck size={32} />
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
        <div className="directory alert-directory">
          {filtered.map((x) => (
            <article className="service-card rounded-surface border border-line bg-white" key={x.id}>
              <CircleCheck size={22} />
              <small className="campaign-review">
                {t("humanReviewed")} ·{" "}
                {formatDate(x.approved_at, i18n.language) ?? t("notAvailable")}
              </small>
              {x.demo === undefined && (
                <p className="pill">{t("campaignSourceUnknown")}</p>
              )}
              <h2>{x.title}</h2>
              <p>{serviceLabel(x.service_id)}</p>
              <p>{x.warning[locale()] || x.warning.en}</p>
              {!!x.tactics.length && (
                <div className="campaign-indicators" aria-label={t("tactics")}>
                  {x.tactics.map((value) => <span className="pill" key={value}>{t("tacticLabel_" + value, { defaultValue: value.replaceAll("_", " ") })}</span>)}
                </div>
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
