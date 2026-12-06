import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, FilePenLine, MessageCircle, Share2 } from "lucide-react";
import { LeaveGuard } from "../../components/LeaveGuard";
import { Overlay } from "../../components/Overlay";
import { api, demo } from "../../api";
import { locale } from "../../i18n";
import { Button } from "../../components/ui/button";
import { ErrorBox, LanguageNote, errorKey } from "../../components/common";
import type {
  FollowUpMessage,
  InvestigationSession,
  Locale,
  ReportDraft,
} from "../../domain/models";
import { draftText } from "../../domain/safety";
export function Assistance({ s }: { s: InvestigationSession }) {
  const { t } = useTranslation();
  const [q, setQ] = useState(""),
    [messages, setMessages] = useState<{ q: string; a: FollowUpMessage }[]>([]),
    [kind, setKind] = useState<"report" | "family">("report"),
    [draft, setDraft] = useState(""),
    [draftLang, setDraftLang] = useState<Locale>(),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(""),
    [err, setErr] = useState<{ key: string; area: string } | null>(null);
  const [area, setArea] = useState(""),
    [dirty, setDirty] = useState(false),
    [confirm, setConfirm] = useState(false),
    [meta, setMeta] = useState<ReportDraft>();
  function close() {
    if (busy) return;
    if (area === "draft" && dirty) setConfirm(true);
    else setArea("");
  }
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function run(area: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setErr(null);
    setBusy(area);
    try {
      await fn(c.signal);
    } catch (e) {
      if (!c.signal.aborted) setErr({ key: errorKey(e), area });
    } finally {
      controller.current = null;
      if (!c.signal.aborted) setBusy("");
    }
  }
  const ask = () =>
    run("follow", async (signal) => {
      const val = q.trim();
      if (!val) return;
      const a = await api.follow(s.id, val, locale(), signal);
      if (!signal.aborted) {
        setMessages((m) => [...m, { q: val, a }]);
        setQ("");
      }
    });
  const generate = () =>
    run("draft", async (signal) => {
      const d = await api.draft(s.id, kind, locale(), signal);
      if (!signal.aborted) {
        setDraft(demo ? draftText(d.text) : d.text);
        setMeta(d);
        setDirty(false);
        setDraftLang(d.language);
        setNote("");
      }
    });
  function draftReadyToShare() {
    if (!demo) return true;
    const reviewed = draftText(draft);
    if (reviewed === draft) return true;
    setDraft(reviewed);
    setNote("draftNote");
    return false;
  }
  return (
    <>
      <section className="panel" id="assistance">
        <h2>{t("whatNext")}</h2>
        <div className="actions">
          <Button variant="outline" onClick={() => setArea("follow")}>
            <MessageCircle size={18} />
            {t("follow")}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setArea("draft");
              if (!draftLang) void generate();
            }}
          >
            <FilePenLine size={18} />
            {t("report")}
          </Button>
        </div>
      </section>
      <LeaveGuard dirty={dirty} />
      {area === "follow" && (
        <Overlay drawer title={t("follow")} onClose={close}>
          <p>{t("followHint")}</p>
          {s.capabilities.followUp ? (
            <>
              <div role="log" aria-label={t("follow")} aria-live="polite">
                {messages.map((m, i) => (
                  <div key={i} className="conversation">
                    <strong>{m.q}</strong>
                    <p>{m.a.text}</p>
                    <LanguageNote language={m.a.language} />
                    {m.a.references.length > 0 && (
                      <small>
                        {t("reference")} · {m.a.references.join(", ")}
                      </small>
                    )}
                  </div>
                ))}
              </div>
              <div className="actions prompts">
                {["why", "whatNext"].map((k) => (
                  <Button variant="outline" key={k} onClick={() => setQ(t(k))}>
                    {t(k)}
                  </Button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask();
                }}
              >
                <label htmlFor="follow">{t("ask")}</label>
                <input
                  id="follow"
                  value={q}
                  maxLength={1000}
                  onChange={(e) => setQ(e.target.value)}
                />
                <Button disabled={!q.trim() || !!busy}>
                  {t(busy === "follow" ? "loading" : "send")}
                </Button>
              </form>
              {err?.area === "follow" && (
                <ErrorBox code={err.key} retry={() => void ask()} />
              )}
            </>
          ) : (
            <p>{t("unavailableFeature")}</p>
          )}
        </Overlay>
      )}
      {area === "draft" && (
        <Overlay drawer title={t("report")} onClose={close}>
          <p>{t("draftNote")}</p>
          {s.capabilities.draft ? (
            <>
              <div className="actions">
                {demo && (
                  <select
                    aria-label={t("drafts")}
                    value={kind}
                    disabled={!!busy}
                    onChange={(e) => {
                      setKind(e.target.value as typeof kind);
                      setDraft("");
                      setDraftLang(undefined);
                      setNote("");
                    }}
                  >
                    <option value="report">{t("report")}</option>
                    <option value="family">{t("family")}</option>
                  </select>
                )}
                <Button
                  variant="outline"
                  disabled={!!busy || dirty}
                  onClick={() => void generate()}
                >
                  {t(busy === "draft" ? "loading" : "generate")}
                </Button>
              </div>
              {err?.area === "draft" && (
                <ErrorBox code={err.key} retry={() => void generate()} />
              )}{" "}
              {draftLang && (
                <>
                  {meta?.recipients?.length ? (
                    <div>
                      <strong>{t("reporting")}</strong>
                      {meta.recipients.map((r) => (
                        <p key={r.contact}>
                          {r.name} · {r.contact}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {meta?.subject !== undefined && (
                    <label>
                      {t("subject")}
                      <input
                        value={meta.subject}
                        onChange={(e) => {
                          setMeta({ ...meta, subject: e.target.value });
                          setDirty(true);
                        }}
                      />
                    </label>
                  )}
                  <label htmlFor="draft">{t("draftPreview")}</label>
                  <textarea
                    id="draft"
                    rows={6}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setDirty(true);
                      setNote("");
                    }}
                  />
                  <LanguageNote language={draftLang} />
                  <small>{meta?.note ?? t("draftPrivacy")}</small>
                  <div className="actions">
                    <Button
                      variant="outline"
                      disabled={!draft.trim()}
                      onClick={async () => {
                        try {
                          if (!draftReadyToShare()) return;
                          await navigator.clipboard.writeText(
                            [meta?.subject, draft].filter(Boolean).join("\n\n"),
                          );
                          setDirty(false);
                          setNote("copied");
                        } catch {
                          setNote("copyFail");
                        }
                      }}
                    >
                      <Copy size={16} />
                      {t("copy")}
                    </Button>
                    {typeof navigator.share === "function" && (
                      <Button
                        variant="outline"
                        disabled={!draft.trim()}
                        onClick={async () => {
                          try {
                            if (!draftReadyToShare()) return;
                            await navigator.share({ text: draft });
                          } catch (e) {
                            if (!(
                              e instanceof DOMException &&
                              e.name === "AbortError"
                            ))
                              setNote("error");
                          }
                        }}
                      >
                        <Share2 size={16} />
                        {t("share")}
                      </Button>
                    )}
                  </div>
                  <span role="status">{note && t(note)}</span>
                </>
              )}
            </>
          ) : (
            <p>{t("unavailableFeature")}</p>
          )}
          {confirm && (
            <Overlay
              title={t("discardTitle")}
              onClose={() => setConfirm(false)}
            >
              <p>{t("discardBody")}</p>
              <Button
                onClick={() => {
                  setConfirm(false);
                  setArea("");
                  setDirty(false);
                  setDraftLang(undefined);
                  setDraft("");
                }}
              >
                {t("leave")}
              </Button>
            </Overlay>
          )}
        </Overlay>
      )}
    </>
  );
}
