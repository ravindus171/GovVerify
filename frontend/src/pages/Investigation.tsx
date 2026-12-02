import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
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
  Square,
} from "lucide-react";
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
import { locale } from "../i18n";
function Content({ input }: { input?: InvestigationInput }) {
  const { t } = useTranslation();
  const file = input?.kind === "image" ? input.file : null;
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return file ? (
    url ? (
      <img className="review-image" alt={t("imgAlt")} src={url} />
    ) : null
  ) : (
    <p className="submitted">
      {input && input.kind !== "image" ? input.value : t("notAvailable")}
    </p>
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
      <h2>{t("question")}</h2>
      <p>{s.question.prompt}</p>
      {s.capabilities.clarify ? (
        <>
          <label htmlFor="answer">{t("answer")}</label>
          <input
            id="answer"
            value={answer}
            maxLength={demo ? 1500 : 300}
            list={s.question.candidates?.length ? "service-candidates" : undefined}
            onChange={(e) => setAnswer(e.target.value)}
          />
          {s.question.candidates?.length ? <datalist id="service-candidates">
            {s.question.candidates.map(name=><option key={name} value={name}/>)}
          </datalist>:null}
          {demo && <Disclosure title={t("correct")}>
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
          </Disclosure>}
          <div className="actions">
            <Button
              disabled={busy || (!answer.trim() && !correction.trim())}
              onClick={() => finish(false)}
            >
              {t("resume")}
            </Button>
            {demo && <Button
              variant="outline"
              disabled={busy}
              onClick={() => finish(true)}
            >
              {t("dontKnow")}
            </Button>}
          </div>
        </>
      ) : (
        <p>{t("unavailableFeature")}</p>
      )}
    </section>
  );
}
const statusIcons = {
  observed: History,
  pending: CircleDashed,
  running: Activity,
  done: CircleCheck,
  toolError: CircleAlert,
  unavailable: CircleMinus,
  skipped: SkipForward,
};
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
                  <strong>{e.run !== undefined && <small>{t("runNumber", {n:e.run})} · </small>}{e.tool}</strong>
                  <span className="pill">{t(e.status)}</span>
                  <ChevronDown size={15} aria-hidden="true" />
                </summary>
                <p>{e.detail || t("notAvailable")}</p>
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
        if (!demo || (!terminal(cursor.status) && cursor.status !== "clarification"))
          await api.watch(
            cursor,
            (next) => {
              if (!c.signal.aborted) accept(next);
            },
            c.signal,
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
    if (mutation.current || !s) return;
    const c = new AbortController();
    mutation.current = c;
    setBusy(true);
    setErr("");
    try {
      const snap = await api.clarify(s, data, locale(), c.signal);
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
    <Button asChild variant="outline">
      <Link to="/">
        <Plus size={16} />
        {t("startNew")}
      </Link>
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
          <h1>{t("workspace")}</h1>
        </div>
        {newLink}
      </div>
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
                        <Results result={s.result} />
                      )}{" "}
                    {s.status === "failed" && (
                      <Notice>{t(s.failureKey ?? "networkFail")}</Notice>
                    )}
                    {s.status === "clarification" && (
                      <Clarify s={s} send={clarify} busy={busy} />
                    )}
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
                        onClick={() => {
                          ctrl.current?.abort();
                          setStopped(true);
                        }}
                      >
                        <Square size={14} />
                        {t("waitStop")}
                      </Button>
                    )}
                    {s.result && <Assistance s={s} />}
                  </>
                )}
              </div>
              <aside className="stack context-panel">
                <section>
                  <h2>{t("submitted")}</h2>
                  <Content
                    input={active?.initial.id === id ? active.input : undefined}
                  />
                  <small className="icon-line">
                    <LockKeyhole size={14} />
                    {t("localSession")}
                  </small>
                </section>
                {s.claims && (
                  <section>
                    <h2>{t("claims")}</h2>
                    <dl className="spec">
                      {Object.entries(s.claims).map(([k, v]) => (
                        <div key={k}>
                          <dt>{t(k)}</dt>
                          <dd>
                            {(Array.isArray(v) ? v.join("\n") : v) ||
                              t("unknown")}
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
