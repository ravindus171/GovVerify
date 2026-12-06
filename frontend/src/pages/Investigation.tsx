import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Activity,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleAlert,
  CircleMinus,
  LoaderCircle,
  SkipForward,
  FileSearch,
  History,
  LockKeyhole,
  Plus,
  Link2,
  Landmark,
  Square,
} from "lucide-react";
import { Overlay } from "../components/Overlay";
import { api, demo } from "../api";
import { useSession } from "../app/session";
import { Button } from "../components/ui/button";
import {
  Disclosure,
  ErrorBox,
  LanguageNote,
  Loading,
  Notice,
  errorKey,
} from "../components/common";
import type {
  ClarificationResponse,
  InvestigationInput,
  InvestigationSession,
} from "../domain/models";
import { terminal } from "../domain/safety";
import { reconcile } from "../features/investigation/reducer";
import { Results } from "../features/investigation/Results";
import { Assistance } from "../features/investigation/Assistance";
import { PdfExport } from "../features/investigation/PdfExport";
import { locale } from "../i18n";
import {
  quoteParts,
  type QuoteSpan,
} from "../features/investigation/highlights";
function Content({
  input,
  spans = [],
  screenshotText,
  summary,
}: {
  input?: InvestigationInput;
  spans?: QuoteSpan[];
  screenshotText?: string;
  summary?: string | null;
}) {
  const { t } = useTranslation();
  const file = input?.file;
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const renderText = (value: string, source: QuoteSpan["source"]) => (
    <p className="submitted">
      {quoteParts(value, source, spans).map((p, i) =>
        p.highlighted ? <mark key={i}>{p.text}</mark> : p.text,
      )}
    </p>
  );
  return (
    <>
      {input?.value && renderText(input.value, "message")}
      {screenshotText && (
        <Disclosure title={t("screenshotText")}>
          {renderText(screenshotText, "screenshot_text")}
        </Disclosure>
      )}
      {file && url && (
        <img className="review-image" alt={t("imgAlt")} src={url} />
      )}{" "}
      {!input && <p>{t("originalUnavailable")}</p>}
      {!input && summary && (
        <div>
          <h3>{t("extractedSummary")}</h3>
          <p>{summary}</p>
        </div>
      )}
    </>
  );
}
function Clarify({
  s,
  send,
  busy,
}: {
  s: InvestigationSession;
  send: (a: ClarificationResponse) => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [answer, setAnswer] = useState(""),
    [field, setField] = useState<
      "sender" | "institution" | "service" | "action"
    >("service"),
    [correction, setCorrection] = useState("");
  if (!s.question) return null;
  function finish(unknown: boolean) {
    if (!s.question) return;
    send({
      questionId: s.question.id,
      answer: unknown ? null : answer.trim(),
      corrections: correction.trim() ? { [field]: correction.trim() } : {},
    });
  }
  return (
    <section className="panel">
      <span className="section-kicker">{t("question")}</span>
      <h2>{s.question.prompt}</h2>
      {s.capabilities.clarify ? (
        <>
          <div className="actions">
            {s.question.candidates?.map((x) => (
              <button
                type="button"
                className="filter-chip"
                disabled={busy}
                aria-pressed={answer === x}
                key={x}
                onClick={() => setAnswer(x)}
              >
                {x}
              </button>
            ))}
          </div>
          <label htmlFor="answer">{t("answer")}</label>
          <input
            id="answer"
            value={answer}
            maxLength={demo ? 1500 : 300}
            disabled={busy}
            onChange={(e) => setAnswer(e.target.value)}
          />
          {demo && (
            <Disclosure title={t("correct")}>
              <select
                aria-label={t("correct")}
                value={field}
                onChange={(e) => setField(e.target.value as typeof field)}
              >
                {["sender", "institution", "service", "action"].map((k) => (
                  <option key={k} value={k}>
                    {t(k)}
                  </option>
                ))}
              </select>
              <label htmlFor="correction">{t(field)}</label>
              <input
                id="correction"
                value={correction}
                onChange={(e) => setCorrection(e.target.value)}
                maxLength={500}
              />
            </Disclosure>
          )}
          <div className="actions">
            <Button
              disabled={busy || (!answer.trim() && !correction.trim())}
              onClick={() => finish(false)}
            >
              {t(busy ? "loading" : "resume")}
            </Button>
            {demo && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => finish(true)}
              >
                {t("dontKnow")}
              </Button>
            )}
          </div>
        </>
      ) : (
        <p>{t("unavailableFeature")}</p>
      )}
    </section>
  );
}
const statusIcons = {
  pending: CircleDashed,
  running: Activity,
  done: CircleCheck,
  toolError: CircleAlert,
  unavailable: CircleMinus,
  skipped: SkipForward,
};
function CheckCards({ s }: { s: InvestigationSession }) {
  const { t } = useTranslation();
  const phase = s.events.find((e) => e.id === "step-investigate")?.status;
  return (
    <div className="check-cards">
      {(
        [
          [
            Link2,
            "websiteCheck",
            ["verify_domain", "detect_lookalike", "check_web_risk"],
          ],
          [
            Landmark,
            "serviceCheckTitle",
            [
              "lookup_service",
              "lookup_institution",
              "lookup_procedure",
              "verify_channel",
            ],
          ],
        ] as const
      ).map(([Icon, key, tools]) => {
        const events = s.events.filter((e) =>
          (tools as readonly string[]).includes(e.tool),
        );
        let status = phase === "done" ? "notAvailable" : "pending";
        if (events.length) status = phase === "done" ? "done" : "running";
        if (events.some((e) => e.status === "unavailable")) status = "limited";
        return (
          <section className="panel" key={key}>
            <Icon size={22} />
            <h3>{t(key)}</h3>
            <span className="pill">{t(status)}</span>
            {events.length > 0 && <p>{events[events.length - 1].detail}</p>}
          </section>
        );
      })}
    </div>
  );
}
function Timeline({ s }: { s: InvestigationSession }) {
  const { t } = useTranslation();
  return (
    <section className="panel">
      <h2>
        <Activity size={21} />
        {t("activity")}
      </h2>
      {demo && <small>{t("simulated")}</small>}
      <ol className="timeline">
        {s.events.map((e) => {
          const Icon = statusIcons[e.status];
          return (
            <li key={e.id} data-status={e.status}>
              <span className="timeline-icon">
                <Icon size={14} aria-hidden="true" />
              </span>
              <details className="event-details">
                <summary>
                  <strong>
                    {t(e.tool, { defaultValue: e.tool.replaceAll("_", " ") })}
                  </strong>
                  <span className="pill">{t(e.status)}</span>
                  <ChevronDown size={15} aria-hidden="true" />
                </summary>
                <p>
                  {e.status === "toolError"
                    ? t(e.detail || "providerUnavailable")
                    : e.detail || t("notAvailable")}
                </p>
                {e.parallel !== undefined && (
                  <p>{t(e.parallel ? "parallelChecks" : "agentChecks")}</p>
                )}
                {e.reviewRound !== undefined && (
                  <p>
                    {t("reviewRounds")} · {e.reviewRound} ·{" "}
                    {t(e.reviewEnough ? "reviewEnough" : "reviewContinues")}
                  </p>
                )}
                {!!e.reviewGaps?.length && (
                  <p>
                    {t("reviewGaps")} ·{" "}
                    {e.reviewGaps.map((g) => g.replaceAll("_", " ")).join(", ")}
                  </p>
                )}
                {!!e.reviewRequests?.length && (
                  <ul>
                    {e.reviewRequests.map((r, i) => (
                      <li key={i}>
                        {r.check.replaceAll("_", " ")} · {r.value}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </li>
          );
        })}
      </ol>
      {!s.events.length && <p>{t("noEvents")}</p>}
    </section>
  );
}
function Workspace({ id }: { id: string }) {
  const { t } = useTranslation(),
    { active } = useSession();
  const navigate = useNavigate(),
    [confirm, setConfirm] = useState("");
  const cache = active?.initial.id === id ? active.cache : null;
  const [initial] = useState(() => cache?.current ?? null);
  const [s, dispatch] = useReducer(reconcile, initial),
    [err, setErr] = useState(""),
    [stopped, setStopped] = useState(false),
    [attempt, setAttempt] = useState(0),
    [busy, setBusy] = useState(false);
  const latest = useRef(initial),
    ctrl = useRef<AbortController | null>(null),
    mutation = useRef<AbortController | null>(null);
  const accept = useCallback(
    (snap: InvestigationSession) => {
      latest.current = reconcile(latest.current, snap);
      if (cache) cache.current = latest.current;
      dispatch(snap);
    },
    [cache],
  );
  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    async function watch() {
      try {
        const current =
          attempt === 0 && initial ? initial : await api.read(id, c.signal);
        if (c.signal.aborted) return;
        accept(current);
        const cursor = latest.current!;
        const replay = !demo && !cursor.events.length;
        if (
          replay ||
          (!terminal(cursor.status) && cursor.status !== "clarification")
        )
          await api.watch(
            id,
            cursor.revision,
            (next) => {
              if (
                !c.signal.aborted &&
                ((!terminal(cursor.status) &&
                  cursor.status !== "clarification") ||
                  next.status === cursor.status)
              )
                accept(next);
            },
            c.signal,
            cursor,
          );
      } catch (e) {
        if (!c.signal.aborted) setErr(errorKey(e));
      }
    }
    void watch();
    return () => c.abort();
  }, [accept, attempt, id, initial]);
  function retry() {
    setErr("");
    setStopped(false);
    setAttempt((n) => n + 1);
  }
  async function clarify(data: ClarificationResponse) {
    if (mutation.current) return;
    const c = new AbortController();
    mutation.current = c;
    setBusy(true);
    setErr("");
    try {
      const snap = await api.clarify(id, data, locale(), c.signal);
      if (!c.signal.aborted) {
        accept(snap);
        retry();
      }
    } catch (e) {
      if (!c.signal.aborted) setErr(errorKey(e));
    } finally {
      mutation.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  const newLink = (
    <Button variant="outline" onClick={() => setConfirm("new")}>
      <Plus size={16} />
      {t(s?.status === "clarification" ? "leave" : "startNew")}
    </Button>
  );
  const expired = s?.status === "expired" || err === "expired",
    missing = err === "unknownSession" || err === "notFound";
  const watching =
    s &&
    !terminal(s.status) &&
    s.status !== "clarification" &&
    !stopped &&
    !err;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="section-kicker">
            <FileSearch size={17} />
            {t("localSession")}
          </span>
          <h1>
            {t(
              s?.status === "clarification"
                ? "clarification"
                : s?.result
                  ? "investigationResult"
                  : "checking",
            )}
          </h1>
        </div>
        {newLink}
      </div>
      {confirm && (
        <Overlay
          title={t(confirm === "stop" ? "waitStop" : "startNew")}
          onClose={() => setConfirm("")}
        >
          <p>{t(confirm === "stop" ? "stopInfo" : "leaveInfo")}</p>
          <div className="actions">
            <Button variant="outline" onClick={() => setConfirm("")}>
              {t("cancel")}
            </Button>
            <Button
              onClick={() => {
                setConfirm("");
                if (confirm === "new") navigate("/verify");
                else {
                  ctrl.current?.abort();
                  setStopped(true);
                }
              }}
            >
              {t(confirm === "stop" ? "waitStop" : "leave")}
            </Button>
          </div>
        </Overlay>
      )}
      {expired || missing ? (
        <section className="panel">
          <h2>{t(expired ? "expired" : "unknownSession")}</h2>
          <p>{t(expired ? "expiryBody" : "localSession")}</p>
          <Link to="/">{t("home")}</Link>
        </section>
      ) : (
        <>
          {err && (
            <ErrorBox
              code={err}
              retry={s?.status === "clarification" ? undefined : retry}
            />
          )}{" "}
          {!s && !err && <Loading />}
          {s && !demo && !s.result && s.status !== "clarification" && (
            <ol className="process-tracker" aria-label={t("activity")}>
              {["extract", "investigate", "review", "decide", "explain"].map(
                (k) => {
                  const status =
                    s.events.find((e) => e.id === "step-" + k)?.status ??
                    "pending";
                  return (
                    <li
                      key={k}
                      data-state={status}
                      aria-current={status === "running" ? "step" : undefined}
                    >
                      {t(k)}
                      <small className="sr-only"> · {t(status)}</small>
                    </li>
                  );
                },
              )}
            </ol>
          )}
          {s && (
            <div className="workspace-grid">
              <div className="stack">
                <div
                  className="progress-state"
                  role="status"
                  data-active={!!watching}
                >
                  {watching ? (
                    <LoaderCircle
                      className="progress-spinner"
                      size={17}
                      aria-hidden="true"
                    />
                  ) : (
                    <History size={17} aria-hidden="true" />
                  )}
                  {t(stopped ? "cancelled" : s.status)}
                </div>
                <LanguageNote language={s.language} />
                {stopped ? (
                  <Notice>
                    {t("cancelInfo")}{" "}
                    <Button variant="ghost" onClick={retry}>
                      {t("retryWait")}
                    </Button>
                  </Notice>
                ) : (
                  <>
                    {s.result &&
                      ["completed", "partial"].includes(s.status) && (
                        <Results result={s.result}>
                          <Assistance s={s} />
                          <section className="report-section">
                            <PdfExport
                              session={s}
                              input={
                                active?.initial.id === id
                                  ? active.input
                                  : undefined
                              }
                            />
                          </section>
                        </Results>
                      )}{" "}
                    {s.status === "failed" && (
                      <Notice>{t(s.failure ?? "providerUnavailable")}</Notice>
                    )}
                    {s.status === "clarification" && (
                      <Clarify s={s} send={clarify} busy={busy} />
                    )}
                    {!s.result && s.status === "investigating" && !demo && (
                      <CheckCards s={s} />
                    )}
                    {s.events
                      .filter((e) => e.tool === "notice")
                      .map((e) => (
                        <Notice key={e.id}>{e.detail}</Notice>
                      ))}
                    {s.result ? (
                      <div className="activity-done">
                        <Disclosure title={t("activity")}>
                          <Timeline s={s} />
                        </Disclosure>
                      </div>
                    ) : (
                      <Timeline s={s} />
                    )}
                    {!terminal(s.status) && s.status !== "clarification" && (
                      <Button
                        variant="outline"
                        onClick={() => setConfirm("stop")}
                      >
                        <Square size={14} />
                        {t("waitStop")}
                      </Button>
                    )}
                  </>
                )}
              </div>
              <aside className="stack context-panel">
                <section>
                  <h2>{t("submitted")}</h2>
                  <Content
                    summary={s.claims?.context}
                    spans={s.result?.spans}
                    screenshotText={s.claims?.screenshotText}
                    input={active?.initial.id === id ? active.input : undefined}
                  />
                  <p>
                    <Link to="/emergency">{t("emergency")}</Link>
                  </p>
                  <small className="icon-line">
                    <LockKeyhole size={14} />
                    {t("localSession")}
                  </small>
                </section>
                {s.claims && (
                  <section>
                    <h2>{t("claims")}</h2>
                    <dl className="spec">
                      {Object.entries(s.claims)
                        .filter(
                          ([k, v]) =>
                            (k !== "screenshotText" &&
                              typeof v !== "boolean" &&
                              v !== undefined) ||
                            ((k === "alreadyActed" || k === "confirmation") &&
                              v === true),
                        )
                        .map(([k, v]) => (
                          <div key={k}>
                            <dt>
                              {t(
                                k === "alreadyActed"
                                  ? "interactionReported"
                                  : k,
                              )}
                            </dt>
                            <dd>
                              {(Array.isArray(v)
                                ? v.join("\n")
                                : typeof v === "boolean"
                                  ? t("yes")
                                  : k === "messageLanguage"
                                    ? t("language_" + v, {
                                        defaultValue: String(v),
                                      })
                                    : v === "pressureDetected" ||
                                        v === "detailsRequested"
                                      ? t(v)
                                      : v) || t("unknown")}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </section>
                )}
              </aside>
            </div>
          )}
        </>
      )}
    </>
  );
}
export default function Investigation() {
  const { id = "" } = useParams();
  return <Workspace id={id} key={id} />;
}
