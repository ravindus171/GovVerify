import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  RadioTower,
  Globe2,
  Link2,
  UserRound,
  Phone,
} from "lucide-react";
import { campaigns, type Campaign } from "../../api/campaigns";
import { ErrorBox, Loading, useResource } from "../../components/common";
import { locale } from "../../i18n";
import { useServiceLabels } from "./useServiceLabels";
import { Disclosure } from "../../components/common";
import { formatDate } from "../../lib/formatDate";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../../components/ui/tabs";

export function CampaignDetails({ item }: { item: Campaign }) {
  const { t, i18n } = useTranslation();
  const serviceLabel = useServiceLabels();
  return (
    <>
      {item.demo && <p>{t("sampleCampaignItem")}</p>}
      {item.demo === undefined && (
        <p className="pill">{t("campaignSourceUnknown")}</p>
      )}
      <Tabs defaultValue={locale()}>
        <TabsList
          aria-label={t("warningLanguages")}
          className="flex flex-wrap gap-2"
        >
          {(
            [
              ["en", "English"],
              ["si", "සිංහල"],
              ["ta", "தமிழ்"],
            ] as const
          ).map(([language, label]) => (
            <TabsTrigger
              key={language}
              value={language}
              lang={language}
              className="min-h-11 rounded-full border border-line-strong px-4 data-[state=active]:bg-ink data-[state=active]:text-white focus-visible:outline-3 focus-visible:outline-offset-2"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {(["en", "si", "ta"] as const).map((language) => (
          <TabsContent
            key={language}
            value={language}
            lang={language}
            className="mt-4"
          >
            {item.warning[language] || t("notAvailable")}
          </TabsContent>
        ))}
      </Tabs>
      <p>{t("stepStop")}</p>
      <dl className="spec">
        {[
          [t("service"), serviceLabel(item.service_id)],
          [
            t("tactics"),
            item.tactics
              .map((value) =>
                t("tacticLabel_" + value, {
                  defaultValue: value.replaceAll("_", " "),
                }),
              )
              .join(", "),
          ],
          [t("reports"), String(item.report_count)],
          [
            t("firstReported"),
            formatDate(item.first_reported, i18n.language) ?? t("notAvailable"),
          ],
          [
            t("reviewed"),
            item.approved_at
              ? (formatDate(item.approved_at, i18n.language) ??
                t("notAvailable"))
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
        <p>{t("indicatorHelp")}</p>
        <ul className="shared-indicators">
          {Object.entries(item.indicators).flatMap(([kind, values]) =>
            values.map((value) => {
              const isUrl = /^https?:\/\//i.test(value);
              const label =
                kind === "hosts"
                  ? isUrl
                    ? "indicatorUrl"
                    : "indicatorDomain"
                  : kind === "phones"
                    ? "indicatorPhone"
                    : "indicatorSender";
              const Icon =
                kind === "hosts"
                  ? isUrl
                    ? Link2
                    : Globe2
                  : kind === "phones"
                    ? Phone
                    : UserRound;
              return (
                <li key={kind + ":" + value}>
                  <Icon size={18} aria-hidden="true" />
                  <div>
                    <strong>{t(label)}</strong>
                    <code>{value}</code>
                  </div>
                </li>
              );
            }),
          )}
        </ul>
        {!Object.values(item.indicators).some((values) => values.length) && (
          <p>{t("notAvailable")}</p>
        )}
        <p className="indicator-safety">{t("indicatorSafety")}</p>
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
          {latest?.some((item) => item.demo === true) && (
            <p>{t("sampleCampaignNotice")}</p>
          )}
          {latest?.map((x) => (
            <Link
              key={x.id}
              to={"/alerts?campaign=" + encodeURIComponent(x.id)}
            >
              {x.title}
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
