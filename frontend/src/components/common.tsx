import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ExternalLink,
  FlaskConical,
  Info,
} from "lucide-react";
import { ApiError, type EvidenceSource, type Locale } from "../domain/models";
import { trustedSource } from "../domain/safety";
import { demo } from "../api";
import { locale } from "../i18n";
import { Button } from "./ui/button";
import { resourceRetryDelay } from "../app/resourceRecovery";
export const errorKey = (e: unknown) =>
  e instanceof ApiError ? e.key : "error";
export function ErrorBox({
  code,
  retry,
  id,
}: {
  code: string;
  retry?: () => void;
  id?: string;
}) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="notice error" id={id}>
      <AlertCircle size={18} />
      <div>
        {t(code)}{" "}
        {retry && (
          <Button variant="ghost" onClick={retry}>
            {t("retry")}
          </Button>
        )}
      </div>
    </div>
  );
}
export function Loading() {
  const { t } = useTranslation();
  return (
    <div className="loading-state" role="status">
      <span>{t("loading")}</span>
      <span className="skeleton" aria-hidden="true" />
      <span className="skeleton short" aria-hidden="true" />
    </div>
  );
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice">
      <Info size={17} />
      <div>{children}</div>
    </div>
  );
}
export function LanguageNote({ language }: { language?: Locale }) {
  const { t } = useTranslation();
  return language && language !== locale() ? (
    <small className="language-note">
      {t("foreign", {
        language: { si: "සිංහල", ta: "தமிழ்", en: "English" }[language],
      })}
    </small>
  ) : null;
}
export function DemoLabel() {
  const { t } = useTranslation();
  return (
    <span className={demo ? "badge" : "badge api-mode"}>
      {demo ? <FlaskConical size={13} /> : <Info size={13} />}
      {t(demo ? "demo" : "real")}
    </span>
  );
}
export function Disclosure({
  title,
  children,
  open = false,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="disclosure" open={open || undefined}>
      <summary>
        {title}
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <div>{children}</div>
    </details>
  );
}
export function References({
  ids,
  sources,
}: {
  ids: string[];
  sources: EvidenceSource[];
}) {
  const { t } = useTranslation();
  return (
    <div className="cite-links">
      <span>{t("sources")}</span>
      {ids.length
        ? ids.map((id) => {
            const source = sources.find((s) => s.id === id);
            return source ? (
              <button
                className="ref cited"
                type="button"
                key={id}
                  aria-label={source.title + (source.freshness === "unknown" ? "" : " · " + t(source.freshness))}
                onClick={() => {
                  const record = document.getElementById("evidence-" + id);
                  record?.focus({ preventScroll: true });
                  record?.scrollIntoView({ block: "center" });
                }}
              >
                  {source.title}
                <span className="cite-tip" aria-hidden="true">
                  {source.title} · {t(source.freshness)}
                </span>
              </button>
            ) : (
              <span key={id}>
                {id} · {t("unavailable")}
              </span>
            );
          })
        : t("missing")}
    </div>
  );
}
export function Evidence({ items }: { items: EvidenceSource[] }) {
  const { t, i18n } = useTranslation();
  function date(value: string | null) {
    if (!value) return t("unknown");
    const d = new Date(value);
    return isNaN(d.valueOf())
      ? t("unknown")
      : new Intl.DateTimeFormat(i18n.language, {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(d);
  }
  return (
    <section className="evidence">
      <h2>
        <BookOpen size={19} />
        {t("evidence")}
      </h2>
      {!items.length && <p>{t("emptyData")}</p>}
      {items.map((e) => {
        const href = trustedSource(e);
        return (
          <article
            key={e.id}
            id={"evidence-" + e.id}
            tabIndex={-1}
            className="source"
          >
            <div className="source-title">
              <strong>{e.title}</strong>
                {e.freshness !== "unknown" && <span className="pill">{t(e.freshness)}</span>}
            </div>
            <p>{e.excerpt}</p>
            <Disclosure title={t("details")}>
                <p><code>{e.id}</code></p>
              <dl className="spec">
                {[
                  [t("publisher"), e.publisher],
                  [t("published"), date(e.published)],
                  [t("reviewed"), date(e.reviewed)],
                  [t("version"), e.version ?? t("unknown")],
                  [t("approval"), t(e.approval)],
                  ...(e.directlyFetched === undefined
                    ? []
                    : [
                        [
                          t("evidenceAccess"),
                          t(e.directlyFetched ? "directFetch" : "indexedOnly"),
                        ],
                      ]),
                  [t("related"), e.related.join(", ") || t("unknown")],
                ].map(([a, b]) => (
                  <div key={a}>
                    <dt>{a}</dt>
                    <dd>{b}</dd>
                  </div>
                ))}
              </dl>
            </Disclosure>
            {href ? (
              <a
                className="text-link"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("openSource")} <ExternalLink size={13} />
              </a>
            ) : (
              e.sourceUrl && <code>{e.sourceUrl}</code>
            )}
          </article>
        );
      })}
    </section>
  );
}
export function useResource<T>(fetcher: (s: AbortSignal) => Promise<T>) {
  const failures = useRef(0);
  const owner = useRef(fetcher);
  const [attempt, setAttempt] = useState(0),
    [state, setState] = useState<{
      owner: typeof fetcher;
      data?: T;
      error?: string;
    } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    if (owner.current !== fetcher) {
      owner.current = fetcher;
      failures.current = 0;
    }
    setState(null);
    void fetcher(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          failures.current = 0;
          setState({ owner: fetcher, data });
        }
      },
      (e) => {
        if (!controller.signal.aborted) {
          const error = errorKey(e);
          setState({ owner: fetcher, error });
          const delay = resourceRetryDelay(error, failures.current);
          if (delay !== undefined) {
            failures.current++;
            retryTimer = setTimeout(() => setAttempt((n) => n + 1), delay);
          }
        }
      },
    );
    return () => {
      controller.abort();
      clearTimeout(retryTimer);
    };
  }, [fetcher, attempt]);
  const retry = useCallback(() => {
    failures.current = 0;
    setAttempt((n) => n + 1);
  }, []);
  const error = state?.owner === fetcher ? state.error : undefined;
  useEffect(() => {
    if (!error || resourceRetryDelay(error, 0) === undefined) return;
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    return () => {
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
    };
  }, [error, retry]);
  return {
    data: state?.owner === fetcher ? state.data : undefined,
    error,
    retry,
  };
}
