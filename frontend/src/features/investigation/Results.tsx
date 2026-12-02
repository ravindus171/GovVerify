import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  CircleCheck,
  CircleMinus,
  CircleHelp,
  ExternalLink,
  OctagonAlert,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import { api, demo } from "../../api";
import {
  Disclosure,
  Evidence,
  References,
  useResource,
} from "../../components/common";
import { trustedSource } from "../../domain/safety";
import { locale } from "../../i18n";
import type {
  InvestigationSession,
  VerificationFinding,
} from "../../domain/models";
const priority: Record<VerificationFinding["status"], number> = {
  riskFinding: 0,
  cautionFinding: 1,
  informational: 5,
  contradictory: 0,
  conflicting: 1,
  unresolved: 2,
  unavailable: 3,
  supported: 4,
};
const findingIcons = {
  riskFinding: OctagonAlert,
  cautionFinding: TriangleAlert,
  informational: CircleHelp,
  contradictory: OctagonAlert,
  conflicting: TriangleAlert,
  unresolved: CircleHelp,
  unavailable: CircleMinus,
  supported: CircleCheck,
};
function RelatedChannels({ serviceId }: { serviceId: string }) {
  const { t } = useTranslation();
  const lang = locale();
  const { data: service } = useResource(
    useCallback(
      (signal) => api.service(serviceId, lang, signal),
      [serviceId, lang],
    ),
  );
  if (!service?.covered) return null;

  const channels = service.channels.flatMap((channel) => {
    const source = service.evidence.find(
      (item) => item.id === channel.sourceId && item.freshness === "current",
    );
    const href = source && trustedSource(source);
    return href && source ? [{ channel, href, source }] : [];
  });
  if (!channels.length) return null;

  return (
    <section className="report-section">
      <h2>{t("channels")}</h2>
      <ul className="report-channels">
        {channels.map(({ channel, href, source }) => (
          <li key={`${channel.name}-${source.id}`}>
            <strong>{channel.name}</strong>
            <a
              className="text-link"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {source.title} <ExternalLink size={13} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
export function Results({
  result,
}: {
  result: NonNullable<InvestigationSession["result"]>;
}) {
  const { t } = useTranslation();
  const Icon =
    result.verdict === "high_risk"
      ? OctagonAlert
      : result.verdict === "consistent"
        ? ShieldCheck
        : CircleHelp;
  const findings = [...result.findings].sort(
    (a, b) => priority[a.status] - priority[b.status],
  );
  return (
    <article className="report-main">
      <section className={"verdict " + result.verdict}>
        <span className="small-heading">
          <Icon size={20} />
          {t("verdict")}
          {demo && <span>· {t("synthetic")}</span>}
        </span>
        <h2>{t(result.verdict)}</h2>
      </section>
      <section className="primary-advice">
        <h3>{t("next")}</h3>
        {result.actions[0] && <p>{result.actions[0]}</p>}
        {result.actions.length > 1 && (
          <ul>
            {result.actions.slice(1).map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        )}
        <div className="actions">
          {result.serviceId && (
            <Link
              className="text-link"
              to={"/services/" + encodeURIComponent(result.serviceId)}
            >
              {t("guideLink")}
            </Link>
          )}
          <Link className="text-link" to="/emergency">
            {t("emergency")}
          </Link>
        </div>
      </section>
      <section className="report-summary">
        <h3>{t("explanation")}</h3>
        <p>{result.explanation}</p>
      </section>
      <section className="report-section">
        <h2>{t("findings")}</h2>
        {findings.map((f) => {
          const FindingIcon = findingIcons[f.status];
          return (
            <article className="finding" key={f.id}>
              <div className="spread">
                <h3>{f.title}</h3>
                <span className={"pill " + f.status}>
                  <FindingIcon size={14} aria-hidden="true" />
                  {t(f.status)}
                </span>
              </div>
              <small>
                {f.group}{f.claim && <> · {t("findRelated")} · {f.claim}</>}
              </small>
              <p>{f.explanation}</p>
              {f.limitations && <p className="muted">{f.limitations}</p>}
              <References ids={f.evidence} sources={result.evidence} />
            </article>
          );
        })}
      </section>
      <section className="report-section">
        <Evidence items={result.evidence} />
      </section>
      {!!result.urls.length && (
        <section className="report-section">
          <h2>{t("linkChecks")}</h2>
          <p>
            {t("noProof")} {t("noThreat")}
          </p>
          {result.urls.map((u, i) => (
            <div key={i}>
              {u.threat.status === "known_threat" && (
                <p className="notice error">
                  <OctagonAlert size={17} />
                  <span>
                    <strong>{t("threat")}</strong> · {u.hostname}
                    <br />
                    {u.threat.detail}
                  </span>
                </p>
              )}
              <Disclosure
                title={u.original}
                open={u.threat.status === "known_threat"}
              >
                <dl className="spec url-details">
                  {[
                    ["hostname", u.hostname],
                    ["domain", u.domain],
                    ["channel", u.channel],
                    ["lookalike", u.lookalike],
                    ["threat", u.threat.detail],
                  ].map(([key, value]) => (
                    <div key={key}>
                      <dt>{t(key)}</dt>
                      <dd>{value || t("notAvailable")}</dd>
                    </div>
                  ))}
                </dl>
                <References ids={u.evidence} sources={result.evidence} />
              </Disclosure>
            </div>
          ))}
        </section>
      )}
      <section className="report-section">
        <h2>{t("limits")}</h2>
        <ul>
          {result.limitations.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
      </section>
      {!demo && result.serviceId && (
        <RelatedChannels serviceId={result.serviceId} />
      )}
    </article>
  );
}
