import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, FilePenLine, MessageCircle, Share2 } from "lucide-react";
import { api, demo } from "../../api";
import { locale } from "../../i18n";
import { Button } from "../../components/ui/button";
import { ErrorBox, LanguageNote, errorKey } from "../../components/common";
import type {
  FollowUpMessage,
  ReportDraft,
  InvestigationSession,
  Locale,
} from "../../domain/models";
import { draftText } from "../../domain/safety";
export function Assistance({ s }: { s: InvestigationSession }) {
  const { t } = useTranslation();
  const [q, setQ] = useState(""),
    [messages, setMessages] = useState<{ q: string; a: FollowUpMessage }[]>([]),
    [kind, setKind] = useState<"report" | "family">("report"),
    [draft, setDraft] = useState(""),
    [draftLang, setDraftLang] = useState<Locale>(),
    [draftDetails, setDraftDetails] = useState<ReportDraft>(),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(""),
    [err, setErr] = useState<{ key: string; area: string } | null>(null);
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
        setDraft(draftText(d.text));
        setDraftDetails(d);
        setDraftLang(d.language);
        setNote("");
      }
    });
  function draftReadyToShare() {
    const reviewed = draftText(draft);
    if (reviewed === draft) return true;
    setDraft(reviewed);
    setNote("draftNote");
    return false;
  }
  return (
    <>
      <section className="panel">
        <h2>
          <MessageCircle size={22} />
          {t("follow")}
        </h2>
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
                maxLength={demo ? 2000 : 1000}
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
      </section>
      <section className="panel">
        <h2>
          <FilePenLine size={22} />
          {t("drafts")}
        </h2>
        <p>{t("draftNote")}</p>
        {s.capabilities.draft ? (
          <>
            <div className="actions">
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
                {demo && <option value="family">{t("family")}</option>}
              </select>
              <Button
                variant="outline"
                disabled={!!busy}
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
                {draftDetails?.recipients?.map(r=><p key={r.name+r.contact}>{r.name} · {r.contact}</p>)}
                {draftDetails?.note && <p>{draftDetails.note}</p>}
                <label htmlFor="draft">{t("draftPreview")}</label>
                <textarea
                  id="draft"
                  rows={6}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setNote("");
                  }}
                />
                <LanguageNote language={draftLang} />
                <small>{t("draftPrivacy")}</small>
                <div className="actions">
                  <Button
                    variant="outline"
                    disabled={!draft.trim()}
                    onClick={async () => {
                      try {
                        if (!draftReadyToShare()) return;
                        await navigator.clipboard.writeText(draft);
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
                            e instanceof DOMException && e.name === "AbortError"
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
      </section>
    </>
  );
}
