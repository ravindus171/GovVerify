import ReactMarkdown from "react-markdown";
import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  CircleCheck,
  CircleMinus,
  CircleHelp,
  ExternalLink,
  OctagonAlert,
  TriangleAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Overlay } from "../../components/Overlay";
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
import { ChannelName } from "../services/ChannelName";
import { webRiskLabelKey } from "./webRiskPresentation";
const priority: Record<VerificationFinding["status"], number> = {
  contradictory: 0,
  conflicting: 1,
  unresolved: 2,
  unavailable: 3,
  supported: 4,
};
const findingIcons = {
  contradictory: OctagonAlert,
  conflicting: TriangleAlert,
  unresolved: CircleHelp,
  unavailable: CircleMinus,
  supported: CircleCheck,
};
function RelatedChannels({
  serviceId,
  urls,
}: {
  serviceId: string;
  urls: NonNullable<InvestigationSession["result"]>["urls"];
}) {
  const { t } = useTranslation();
  const lang = locale();
  const { data: service } = useResource(
    useCallback(
      (signal) => api.service(serviceId, lang, signal),
      [serviceId, lang],
    ),
  );
  if (service?.reviewStatus !== "approved") return null;

  const channels = service.channels.flatMap((channel) => {
    const source = service.evidence.find(
      (item) => item.id === channel.sourceId && item.approval === "approved",
    );
    const href = source && trustedSource(source);
    return href &&
      source &&
      !urls.some((u) => u.hostname === new URL(href).hostname)
      ? [{ channel, href, source }]
      : [];
  });
  if (!channels.length) return null;

  return (
    <section className="report-section">
      <h2>{t("channels")}</h2>
      <ul className="report-channels">
        {channels.map(({ channel, href, source }) => (
          <li key={`${channel.name}-${source.id}`}>
            <strong>
              <ChannelName channel={channel} />
            </strong>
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
  children,
}: {
  children?: ReactNode;
  result: NonNullable<InvestigationSession["result"]>;
}) {
  const { t } = useTranslation();
  const lang = locale();
  const [technical, setTechnical] = useState(false);
  const Icon =
    result.verdict === "high_risk"
      ? OctagonAlert
      : result.verdict === "consistent"
        ? CircleCheck
        : CircleHelp;
  const findings = [...result.findings].sort(
    (a, b) => priority[a.status] - priority[b.status],
  );
  const mainReason = findings.find((f) =>
    ["high", "blocking", "warning"].includes(f.severity ?? ""),
  );
  const findingText = (f: VerificationFinding) =>
    f.id.startsWith("web_risk_threat")
      ? t("webRiskDetected", {
          types: f.explanation.match(/lists this link as (.+)\.$/)?.[1] ?? "",
        })
      : (f.descriptions?.[lang] ?? f.explanation);
  const limitationText = (text: string) =>
    text.includes("not on Google Web Risk lists") && text.includes("does not prove")
      ? t("webRiskSomeNoMatch")
      : text.includes("Google Web Risk threat check was not run")
        ? t("webRiskUnavailable")
        : text;
  const threatText = (status: string) => t(webRiskLabelKey(status));
  return (
    <article className="report-main">
      <section className={"verdict " + result.verdict}>
        <span className="small-heading">
          <Icon size={20} />
          {t("verdict")}
          {demo && <span>· {t("synthetic")}</span>}
        </span>
        <h2>{t(result.verdict)}</h2>
        <p className="font-semibold">{t(result.verdict === "high_risk" ? "verdictPlainHighRisk" : result.verdict === "consistent" ? "verdictPlainConsistent" : "verdictPlainUnverified")}</p>
        <p>
          {t(
            result.verdict === "high_risk"
              ? "highRiskExplain"
              : result.verdict === "consistent"
                ? "consistentExplain"
                : "unverifiedExplain",
          )}
        </p>
        {mainReason?.explanation && <p>{findingText(mainReason)}</p>}
        <small>{result.limitations[0] ? limitationText(result.limitations[0]) : t("legalLimitations")}</small>
      </section>
      <section className="primary-advice">
        <h2>{t("next")}</h2>
        {result.actions[0] && <p>{result.actions[0]}</p>}
        {!result.actions.length && <p>{t("noSpecificActions")}</p>}
        {result.actions.length > 1 && (
          <ul>
            {result.actions.slice(1).map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        )}
        <div className="actions">
          {!result.serviceId && (
            <Link className="btn btn-primary" to="/services">
              {t("findService")}
            </Link>
          )}
          {result.serviceId && (
            <Link
              className="btn btn-primary"
              to={"/services/" + encodeURIComponent(result.serviceId)}
            >
              {t("guideLink")}
            </Link>
          )}
          <Link className="btn btn-outline" to="/emergency">
            {t("emergency")}
          </Link>
        </div>
      </section>
      {result.campaigns?.map((x) => (
        <section className="notice" key={x.id}>
          <Link to={"/alerts?campaign=" + encodeURIComponent(x.id)}>
            {t("relatedCampaign")} · {x.title}
          </Link>
          {!!x.matched_on?.length && (
            <p>
              {t("matchedOn")} · {x.matched_on.join(", ")}
            </p>
          )}
          {x.report_count !== undefined && (
            <small>
              {t("reports")} · {x.report_count}
            </small>
          )}
        </section>
      ))}
      <section className="report-summary">
        <h2>{t("explanation")}</h2>

        <div className="report-formatted">
          <ReactMarkdown
            skipHtml
            allowedElements={[
              "p",
              "strong",
              "em",
              "ul",
              "ol",
              "li",
              "h1",
              "h2",
              "h3",
              "h4",
              "blockquote",
              "code",
              "br",
            ]}
            unwrapDisallowed
          >
            {result.explanation || t("notAvailable")}
          </ReactMarkdown>
        </div>
      </section>
      <section className="report-section">
        <h2>{t("findings")}</h2>
        {findings.map((f) => {
          const FindingIcon = findingIcons[f.status];
          return (
            <article className="finding" key={f.id}>
              <div className="spread">
                <h3>{f.labels?.[lang] ?? t("findingResult")}</h3>
                <span className={"pill " + f.status}>
                  <FindingIcon size={14} aria-hidden="true" />
                  {f.severity
                    ? t("severity_" + f.severity, { defaultValue: f.severity })
                    : t(f.status)}
                </span>
              </div>
              {f.claim && <small>{f.claim}</small>}
              <p>{findingText(f)}</p>
              <p className="muted">{f.limitations}</p>
              <References ids={f.evidence} sources={result.evidence} />
            </article>
          );
        })}
      </section>
      {!demo && result.serviceId && (
        <RelatedChannels serviceId={result.serviceId} urls={result.urls} />
      )}
      {!!result.urls.length && (
        <section className="report-section">
          <h2>{t("linkChecks")}</h2>
          <p>
            {t("noProof")} {t("noThreat")}
          </p>
          {result.urls.map((u, i) => (
            <div key={i}>
              <p className="my-3 font-semibold text-body">{threatText(u.threat.status)}</p>
              {u.threat.status === "known_threat" && (
                <p className="notice error">
                  <OctagonAlert size={17} />
                  <span>
                    <strong>{t("threat")}</strong> · {u.hostname}
                    <br />
                    {threatText(u.threat.status)}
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
                    ["threat", threatText(u.threat.status)],
                    ...(u.flags?.length
                      ? [
                          [
                            "indicators",
                            u.flags
                              .map((v) => v.replaceAll("_", " "))
                              .join(", "),
                          ],
                        ]
                      : []),
                    ...(u.threatTypes?.length
                      ? [
                          [
                            "threatTypes",
                            u.threatTypes
                              .map((v) => v.replaceAll("_", " "))
                              .join(", "),
                          ],
                        ]
                      : []),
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
        <Evidence items={result.evidence} />
      </section>
      <section className="report-section">
        <h2>{t("limits")}</h2>
        <ul>
          {!result.limitations.length && <li>{t("legalLimitations")}</li>}
          {result.limitations.map((v, i) => (
            <li key={i}>{limitationText(v)}</li>
          ))}
        </ul>
      </section>
      {!!result.technical?.length && (
        <section className="report-section">
          <button
            className="btn btn-outline"
            onClick={() => setTechnical(true)}
          >
            {t("technical")}
          </button>
          {technical && (
            <Overlay
              title={t("technical")}
              drawer
              onClose={() => setTechnical(false)}
            >
              <dl className="spec">
                {[
                  [t("investigationMode"), result.mode && t(result.mode)],
                  [
                    t("explanation"),
                    result.explanationSource &&
                      t("source_" + result.explanationSource, {
                        defaultValue: result.explanationSource,
                      }),
                  ],
                  [t("reviewRounds"), result.review?.rounds],
                  [
                    t("reviewSearches"),
                    result.review?.searches_tried.join(", "),
                  ],
                  [t("question"), result.review?.question?.question],
                ].map(
                  ([label, value]) =>
                    value !== undefined &&
                    value !== null &&
                    value !== "" && (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                )}
              </dl>
              {result.technical.map((x, i) => (
                <div className="source" key={i}>
                  <strong>{x.tool.replaceAll("_", " ")}</strong>
                  <p>{x.summary}</p>
                  {!!x.details?.length && (
                    <dl className="spec">
                      {x.details.map((d, j) => (
                        <div key={j}>
                          <dt>
                            {t("tool_" + d.label, {
                              defaultValue: d.label.replaceAll("_", " "),
                            })}
                          </dt>
                          <dd>{d.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <small>{x.status.replaceAll("_", " ")}</small>
                </div>
              ))}
            </Overlay>
          )}
        </section>
      )}
      {children}
    </article>
  );
}
