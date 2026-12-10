import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  Link2,
  LockKeyhole,
  SlidersHorizontal,
  Zap,
  Layers,
} from "lucide-react";
import { api, demo } from "../../api";
import { examplesEnabled } from "../../app/config";
import { cases, exampleURL } from "../../api/fixtures";
import { useSession } from "../../app/session";
import { Button } from "../../components/ui/button";
import { ErrorBox, errorKey } from "../../components/common";
import { Overlay } from "../../components/Overlay";
import { ApiError, type InvestigationInput } from "../../domain/models";
import { charLimit, webUrl } from "../../domain/safety";
import { locale } from "../../i18n";
import { ImageEditor, type EditorHandle } from "./ImageEditor";
import { LeaveGuard } from "../../components/LeaveGuard";

const actedNote = "I already paid or clicked";
export function VerificationComposer({
  variant = "full",
}: {
  variant?: "compact" | "full";
}) {
  const { t, i18n } = useTranslation(),
    { setActive } = useSession(),
    navigate = useNavigate(),
    location = useLocation();
  const seed =
    demo && import.meta.env.DEV
      ? cases.find(([id]) => id === location.state?.devScenario)
      : undefined;
  const [text, setText] = useState(
    seed
      ? location.state?.format === "url"
        ? exampleURL
        : location.state?.format === "image"
          ? ""
          : seed[1]
      : "",
  );
  const [mode, setMode] = useState<"fast" | "agent">("fast"),
    [hint, setHint] = useState<string>(location.state?.service ?? ""),
    [acted, setActed] = useState(false);
  const [citizenNote, setCitizenNote] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [version, setVersion] = useState(0),
    [modal, setModal] = useState(""),
    [attached, setAttached] = useState(
      !!seed && location.state?.format === "image",
    );
  const editor = useRef<EditorHandle>(null),
    syntheticImage = useRef(!!seed && location.state?.format === "image"),
    submitted = useRef(false),
    request = useRef<AbortController | null>(null),
    field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  const dirty = !!(
    text.trim() ||
    attached ||
    acted ||
    hint ||
    citizenNote.trim()
  );
  function sample() {
    setVersion((v) => v + 1);
    setAttached(false);
    setText(cases[0][1]);
    setModal("");
    setError("");
    field.current?.focus();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (request.current) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setError("");
    try {
      const raw = text.trim(),
        file = editor.current?.hasContent()
          ? await editor.current.export()
          : undefined;
      if ((!raw && !file) || text.length > charLimit)
        throw new ApiError("invalidInput");
      const value: InvestigationInput = raw
        ? { kind: webUrl(raw) ? "url" : "text", value: raw, file }
        : { kind: "image", file: file! };
      value.mode = mode;
      value.screenshotRedacted =
        !!file && editor.current?.hasRedactions() === true;
      value.serviceHint = hint.trim();
      value.citizenNote = [acted ? actedNote : "", citizenNote.trim()]
        .filter(Boolean)
        .join("\n");
      const fixture = file
        ? syntheticImage.current && !raw
          ? (seed?.[0] ?? null)
          : null
        : (cases.find(([, message]) => message === raw)?.[0] ??
          (raw === exampleURL ? (seed?.[0] ?? "traffic") : null));
      const initial = await api.create(value, locale(), fixture, c.signal);
      if (!c.signal.aborted) {
        submitted.current = true;
        setActive({ initial, input: value, cache: { current: initial } });
        navigate("/investigation/" + initial.id);
      }
    } catch (e) {
      if (!c.signal.aborted) setError(errorKey(e));
    } finally {
      request.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="home-workspace">
      <form
        className="verification-form"
        id="verification-form"
        onSubmit={submit}
        noValidate
        aria-label={t("beginCheck")}
      >
        <div className="composer-head">
          <label htmlFor="message">{t("messageLink")}</label>
          <small>
            {text.length.toLocaleString(i18n.language)} /{" "}
            {charLimit.toLocaleString(i18n.language)}
          </small>
        </div>
        <textarea
          id="message"
          ref={field}
          value={text}
          maxLength={charLimit}
          disabled={busy}
          rows={2}
          placeholder={t("placeholder")}
          aria-invalid={error === "invalidInput"}
          aria-describedby={error ? "form-error privacy-hint" : "privacy-hint"}
          onChange={(e) => {
            setText(e.target.value);
            setError("");
          }}
        />
        {/https?:\/\/|www\.|\[\.\]|\b\w+\.(?:com|lk|org|net)\b/i.test(text) && (
          <small className="icon-line">
            <Link2 size={15} />
            {t("detectedLink")}
          </small>
        )}
        <div className="composer-controls">
          <div className="composer-upload">
            <ImageEditor
              ref={editor}
              key={version}
              seedExample={
                version === 0 && !!seed && location.state?.format === "image"
              }
              busy={busy}
              onReplace={(hasImage) => {
                setError("");
                syntheticImage.current = false;
                setAttached(hasImage);
              }}
            />
          </div>
          <div className="composer-submit">
            <Button type="submit" disabled={busy}>
              {t(busy ? "starting" : "beginCheck")}
              <ArrowRight size={18} />
            </Button>
          </div>
        </div>
        {variant === "full" && (
          <small className="mt-2 block text-body">
            {t("whyAskScreenshot")}
          </small>
        )}
        {variant === "full" && (
          <fieldset
            disabled={busy}
            aria-describedby="mode-description"
            className="mt-5"
          >
            <legend className="font-semibold text-ink">{t("options")}</legend>
            <div className="mode-options mt-3">
              {(["fast", "agent"] as const).map((k) => {
                const Icon = k === "fast" ? Zap : Layers;
                return (
                  <label key={k}>
                    <input
                      type="radio"
                      name="mode"
                      checked={mode === k}
                      onChange={() => setMode(k)}
                    />
                    <Icon size={17} />
                    {t(k)}
                  </label>
                );
              })}
            </div>
            <p id="mode-description">
              {t(mode === "fast" ? "quickModeHelp" : "detailedModeHelp")}
            </p>
          </fieldset>
        )}
        <details
          className="options"
          open={hint ? true : undefined}
          hidden={variant === "compact"}
        >
          <summary>
            <SlidersHorizontal size={15} />
            {t("additionalDetails")}
          </summary>
          <fieldset disabled={busy}>
            <legend className="sr-only">{t("options")}</legend>
            <label>
              {t("optionalService")}
              <input
                maxLength={300}
                value={hint}
                onChange={(e) => setHint(e.target.value)}
              />
            </label>
            <small>{t("whyAskService")}</small>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={acted}
                onChange={(e) => setActed(e.target.checked)}
              />
              {t("alreadyActed")}
            </label>
            <small>{t("whyAskPaid")}</small>
            <label>
              {t("citizenNote")}
              <textarea
                value={citizenNote}
                maxLength={1000 - (acted ? actedNote.length + 1 : 0)}
                rows={3}
                onChange={(e) => setCitizenNote(e.target.value)}
              />
            </label>
            <small>{t("whyAskNote")}</small>
          </fieldset>
        </details>
        {variant === "compact" && (
          <Link className="text-link" to="/verify">
            {t("fullOptions")}
          </Link>
        )}
        <div className="composer-help">
          <button
            type="button"
            onClick={() => setModal("privacy")}
            id="privacy-hint"
          >
            <LockKeyhole size={15} />
            {t("privacyTitle")}
          </button>
          {examplesEnabled && (
            <button
              type="button"
              className="example-button"
              disabled={busy}
              onClick={() => (dirty ? setModal("sample") : sample())}
            >
              {t("examples")}
            </button>
          )}
        </div>
        {error && <ErrorBox id="form-error" code={error} />}
      </form>
      {modal && (
        <Overlay
          title={t(modal === "sample" ? "replaceTitle" : "privacyTitle")}
          onClose={() => setModal("")}
        >
          <p>{t(modal === "sample" ? "replaceBody" : "privacyHint")}</p>
          {modal === "sample" ? (
            <Button onClick={sample}>{t("replaceConfirm")}</Button>
          ) : (
            <Link to="/about#privacy">{t("privacyPolicy")}</Link>
          )}
        </Overlay>
      )}
      <LeaveGuard dirty={dirty} submitted={submitted} />
    </div>
  );
}
