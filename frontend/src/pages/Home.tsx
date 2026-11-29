import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ChevronRight,
  FileSearch,
  Image,
  Landmark,
  LifeBuoy,
  Link2,
  LockKeyhole,
  MessageSquareText,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import { api, demo } from "../api";
import { cases, exampleURL, type CaseId } from "../api/fixtures";
import { examplesEnabled } from "../app/config";
import { useSession } from "../app/session";
import { Button } from "../components/ui/button";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "../components/ui/tabs";
import { ErrorBox, errorKey, Disclosure } from "../components/common";
import { ApiError, type InvestigationInput } from "../domain/models";
import { charLimit, webUrl } from "../domain/safety";
import { locale } from "../i18n";
import { ImageEditor, type EditorHandle } from "../features/input/ImageEditor";

export default function Home() {
  const { t, i18n } = useTranslation(),
    { setActive } = useSession(),
    navigate = useNavigate(),
    location = useLocation();
  const seed =
    import.meta.env.DEV && demo
      ? cases.find(([id]) => id === location.state?.devScenario)
      : undefined;
  const initialKind: InvestigationInput["kind"] =
    seed && ["url", "image"].includes(location.state?.format)
      ? location.state.format
      : "text";
  const [kind, setKind] = useState(initialKind),
    [content, setContent] = useState(
      seed && initialKind === "text" ? seed[1] : "",
    ),
    [url, setUrl] = useState(seed && initialKind === "url" ? exampleURL : ""),
    [fixture, setFixture] = useState<CaseId | null>(seed?.[0] ?? null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null),
    editor = useRef<EditorHandle>(null),
    input = useRef<HTMLTextAreaElement>(null),
    confirm = useRef<HTMLDialogElement>(null);
  const [imageVersion, setImageVersion] = useState(0);
  const [seedImage, setSeedImage] = useState(!!seed && initialKind === "image");
  useEffect(() => () => request.current?.abort(), []);
  function switchKind(next: InvestigationInput["kind"]) {
    setKind(next);
    setFixture(null);
    setSeedImage(false);
    setError("");
  }
  function loadExample() {
    confirm.current?.close();
    setImageVersion((n) => n + 1);
    setKind("text");
    setSeedImage(false);
    setContent(cases[0][1]);
    setUrl("");
    setFixture(cases[0][0]);
    setError("");
    requestAnimationFrame(() => input.current?.focus());
  }
  function tryExample() {
    if (content.length || url.length || editor.current?.hasContent())
      confirm.current?.showModal();
    else loadExample();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      let value: InvestigationInput;
      if (kind === "image") {
        if (!editor.current) throw new ApiError("noImage");
        value = { kind, file: await editor.current.export() };
      } else {
        const raw = kind === "text" ? content : url;
        if (
          !raw.trim() ||
          raw.length > charLimit ||
          (kind === "url" && !webUrl(raw))
        )
          throw new ApiError(kind === "text" ? "badText" : "badUrl");
        value = { kind, value: raw };
      }
      const selectedCase =
        fixture ??
        (value.kind === "text"
          ? cases.find(([, message]) => message === value.value)?.[0]
          : value.kind === "url" && value.value === exampleURL
            ? "traffic"
            : null);
      if (demo && !selectedCase)
        throw new ApiError(examplesEnabled ? "unmatched" : "mockUnavailable");
      const initial = await api.create(
        value,
        locale(),
        selectedCase ?? null,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setActive({ initial, input: value, cache: { current: initial } });
      navigate("/investigation/" + initial.id);
    } catch (err) {
      if (!controller.signal.aborted) setError(errorKey(err));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const serviceName =
    typeof location.state?.service === "string" ? location.state.service : "";

  return (
    <div className="home-page">
      <div className="verification-surface">
        <section className="home-intro">
          <div>
            <h1>
              {t("hero1")}
              <em>{t("hero2")}</em>
            </h1>
            <p>{t("heroBody")}</p>
          </div>
          <img src="/verification-shield.svg" alt="" width="360" height="168" />
        </section>
        <form className="verification-form" onSubmit={submit} noValidate>
          <Tabs
            value={kind}
            onValueChange={(v) => switchKind(v as typeof kind)}
          >
            <TabsList className="mode-list" aria-label={t("formIntro")}>
              {(
                [
                  ["text", MessageSquareText],
                  ["image", Image],
                  ["url", Link2],
                ] as const
              ).map(([k, Icon]) => (
                <TabsTrigger disabled={busy} value={k} key={k}>
                  <Icon size={18} />
                  {t(k)}
                </TabsTrigger>
              ))}
            </TabsList>
            <div className="input-body">
              <TabsContent value="text">
                <div className="field-head">
                  <label htmlFor="message">{t("paste")}</label>
                  <small className="counter">
                    {t("formatCount", {
                      countText: content.length.toLocaleString(i18n.language),
                      limit: charLimit.toLocaleString(i18n.language),
                    })}
                  </small>
                </div>
                <textarea
                  ref={input}
                  id="message"
                  value={content}
                  disabled={busy}
                  maxLength={charLimit}
                  rows={4}
                  aria-describedby="privacy-hint"
                  aria-invalid={error === "badText"}
                  placeholder={
                    serviceName
                      ? t("serviceMsg", { service: serviceName })
                      : t("placeholder")
                  }
                  onChange={(e) => {
                    setContent(e.target.value);
                    setFixture(null);
                    setError("");
                  }}
                />
              </TabsContent>
              <TabsContent value="url">
                <label htmlFor="url">{t("urlLabel")}</label>
                <input
                  id="url"
                  type="url"
                  maxLength={charLimit}
                  aria-describedby="url-help privacy-hint"
                  aria-invalid={error === "badUrl"}
                  value={url}
                  disabled={busy}
                  placeholder={t("urlHint")}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setFixture(null);
                    setError("");
                  }}
                />
                <small id="url-help">{t("safeLink")}</small>
              </TabsContent>
              <TabsContent value="image" forceMount hidden={kind !== "image"}>
                <ImageEditor
                  key={imageVersion}
                  ref={editor}
                  seedExample={seedImage}
                  busy={busy}
                  onReplace={() => {
                    setFixture(null);
                    setError("");
                  }}
                />
              </TabsContent>
              {fixture && (
                <small className="sample-label" role="status">
                  <FileSearch size={15} />
                  {t("sampleIndicator")}
                </small>
              )}
              <div className="privacy-strip" id="privacy-hint">
                <LockKeyhole size={16} />
                <p>{t("privacyHint")}</p>
              </div>
              {error && <ErrorBox code={error} />}
            </div>
          </Tabs>
          <div className="form-actions">
            <Button type="submit" disabled={busy}>
              <ScanLine size={18} />
              {t(
                busy
                  ? "starting"
                  : ["networkFail", "timeout", "error"].includes(error)
                    ? "retry"
                    : "start",
              )}
            </Button>
            {examplesEnabled && (
              <button
                type="button"
                className="text-action"
                disabled={busy}
                onClick={tryExample}
              >
                {t("examples")}
              </button>
            )}
            <small className="account-note">
              <ShieldCheck size={16} />
              {t("noAccount")}
            </small>
          </div>
        </form>
      </div>
      <dialog
        ref={confirm}
        aria-labelledby="replace-title"
        aria-describedby="replace-body"
      >
        <h2 id="replace-title">{t("replaceTitle")}</h2>
        <p id="replace-body">{t("replaceBody")}</p>
        <div className="actions">
          <Button
            variant="outline"
            autoFocus
            onClick={() => confirm.current?.close()}
          >
            {t("cancel")}
          </Button>
          <Button onClick={loadExample}>{t("replaceConfirm")}</Button>
        </div>
      </dialog>
      <div className="resource-links">
        <Link to="/services">
          <span className="resource-icon">
            <Landmark />
          </span>
          <span>
            <strong>{t("services")}</strong>
            <small>{t("guideIntro")}</small>
          </span>
          <ChevronRight />
        </Link>
        <Link to="/emergency">
          <span className="resource-icon">
            <LifeBuoy />
          </span>
          <span>
            <strong>{t("emergencyTitle")}</strong>
            <small>{t("helpIntro")}</small>
          </span>
          <ChevronRight />
        </Link>
      </div>
      <section className="home-method">
        <Disclosure title={t("how")}>
          <ol>
            {["how1", "how2", "how3"].map((k) => (
              <li key={k}>
                <strong>{t(k)}</strong>
                <p>{t(k + "Desc")}</p>
              </li>
            ))}
          </ol>
          <Link className="text-link" to="/about#methodology">
            {t("readMethod")}
          </Link>
        </Disclosure>
      </section>
    </div>
  );
}
