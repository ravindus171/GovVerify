import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, RadioTower } from "lucide-react";
import { campaigns, type Campaign } from "../../api/campaigns";
import { ErrorBox, Loading, useResource } from "../../components/common";
import { locale } from "../../i18n";
import { useServiceLabels } from "./useServiceLabels";
import { Disclosure } from "../../components/common";

export function CampaignDetails({ item }: { item: Campaign }) {
  const { t, i18n } = useTranslation();
  const serviceLabel = useServiceLabels();
  return (
    <>
      {item.demo && <p className="pill">{t("demoSynthetic")}</p>}
      {item.demo === undefined && (
        <p className="pill">{t("campaignSourceUnknown")}</p>
      )}
      <p lang={item.warning[locale()] ? locale() : "en"}>
        {item.warning[locale()] || item.warning.en}
      </p>
      <p>{t("stepStop")}</p>
      <dl className="spec">
        {[
          [t("service"), serviceLabel(item.service_id)],
          [
            t("tactics"),
            item.tactics.map((value) => value.replaceAll("_", " ")).join(", "),
          ],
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
      <Disclosure title={t("indicators")}>
        <p>
          {Object.values(item.indicators).flat().join(", ") ||
            t("notAvailable")}
        </p>
      </Disclosure>
    </>
  );
}
export function RadarSection() {
  const { t } = useTranslation(),
    { data, error, retry } = useResource(campaigns);
  const latest = data
    ?.slice()
    .sort((a, b) => (b.approved_at ?? "").localeCompare(a.approved_at ?? ""))
    .slice(0, 3);
  return (
    <section className="radar-band">
      <div className="editorial-inner">
        <div>
          {error && <ErrorBox code={error} retry={retry} />}
          {!data && !error && <Loading />}
          {data?.length === 0 && <p>{t("noAlerts")}</p>}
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
              {x.demo && <small> · {t("demoSynthetic")}</small>}
              {x.demo === undefined && (
                <small> · {t("campaignSourceUnknown")}</small>
              )}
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
