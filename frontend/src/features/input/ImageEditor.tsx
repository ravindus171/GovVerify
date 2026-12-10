import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { ImagePlus, Info, RotateCcw, Undo2, Upload, X } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ErrorBox, Disclosure } from "../../components/common";
import { Overlay } from "../../components/Overlay";
import { ApiError } from "../../domain/models";
import { imageMB } from "../../domain/safety";

import {
  decodeFile,
  exportPng,
  paint,
  position,
  rectangle,
  type Point,
  type Rect,
} from "./redaction";
function demoImage() {
  const el = document.createElement("canvas");
  el.width = 760;
  el.height = 260;
  const c = el.getContext("2d");
  if (!c) return null;
  c.fillStyle = "#eff6ff";
  c.fillRect(0, 0, 760, 260);
  c.fillStyle = "#0f172a";
  c.font = "bold 27px sans-serif";
  c.fillText("Example Transport Desk", 30, 58);
  c.font = "23px sans-serif";
  [
    "Synthetic traffic notice",
    "Pay LKR 2,500 today at",
    "https://fine-desk.example/pay",
  ].forEach((s, i) => c.fillText(s, 30, 112 + i * 42));
  return el;
}

export interface EditorHandle {
  hasRedactions: () => boolean;
  export: () => Promise<Blob>;
  hasContent: () => boolean;
}
export function ImageEditor({
  ref,
  onReplace,
  seedExample,
  busy,
}: {
  ref: Ref<EditorHandle>;
  onReplace: (attached: boolean) => void;
  seedExample: boolean;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const previous = useRef<{
    img: HTMLImageElement | HTMLCanvasElement | null;
    fileInfo: string;
    saved: Rect[];
  } | null>(null);
  const thumbnail = useRef<HTMLCanvasElement>(null);
  const attachControl = useRef<HTMLButtonElement>(null);
  const previewControl = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const hadImage = useRef(!!seedExample);
  const canvas = useRef<HTMLCanvasElement>(null),
    picker = useRef<HTMLInputElement>(null),
    seq = useRef(0),
    anchor = useRef<Point | null>(null);
  const [img, setImg] = useState<HTMLImageElement | HTMLCanvasElement | null>(
      () => (seedExample ? demoImage() : null),
    ),
    [editing, setEditing] = useState(false),
    [saved, setSaved] = useState<Rect[]>([]),
    [fileInfo, setFileInfo] = useState(""),
    [replacement, setReplacement] = useState<File | null>(null),
    [rects, setRects] = useState<Rect[]>([]),
    [drag, setDrag] = useState<Rect | null>(null),
    [error, setError] = useState(""),
    [decoding, setDecoding] = useState(false),
    [coords, setCoords] = useState([10, 10, 40, 12]);
  useEffect(() => {
    // Adding/removing an attachment replaces its trigger in the DOM. Restore
    // keyboard focus to the corresponding control after the editor closes.
    if ((wasEditing.current && !editing) || (hadImage.current && !img))
      (img ? previewControl.current : attachControl.current)?.focus();
    wasEditing.current = editing;
    hadImage.current = !!img;
  }, [editing, img]);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  useEffect(() => {
    if (canvas.current && img)
      paint(canvas.current, img, drag ? [...rects, drag] : rects);
  }, [img, rects, drag, editing]);
  useEffect(() => {
    const thumb = thumbnail.current;
    if (!img || !thumb) return;
    const scale = Math.min(128 / img.width, 96 / img.height, 1);
    thumb.width = Math.max(1, Math.round(scale * img.width));
    thumb.height = Math.max(1, Math.round(scale * img.height));
    paint(thumb, img, saved);
  }, [img, saved]);
  function dismiss() {
    const prior = previous.current;
    if (prior) {
      setImg(prior.img);
      setFileInfo(prior.fileInfo);
      setSaved(prior.saved);
      setRects(prior.saved);
      onReplace(!!prior.img);
    }
    previous.current = null;
    setEditing(false);
    setDrag(null);
    anchor.current = null;
  }
  useImperativeHandle(
    ref,
    () => ({
      hasRedactions: () => saved.length > 0 && !editing && !decoding,
      hasContent: () => !!img || decoding,
      async export() {
        if (!img || decoding) throw new ApiError("noImage");
        const output = document.createElement("canvas");
        output.width = img.width;
        output.height = img.height;
        paint(output, img, saved);
        const blob = await exportPng(output);
        if (blob.size > imageMB * 1024 * 1024)
          throw new ApiError("invalidImage");
        return blob;
      },
    }),
    [img, saved, decoding, editing],
  );
  function reset() {
    seq.current++;
    anchor.current = null;
    setImg(null);
    setSaved([]);
    setFileInfo("");
    setEditing(false);
    setRects([]);
    setDrag(null);
    setError("");
    setDecoding(false);
    onReplace(false);
  }
  async function load(file?: File) {
    if (!file || busy) return;
    const version = ++seq.current;
    setReplacement(null);
    setError("");
    setDecoding(true);
    try {
      const image = await decodeFile(file);
      if (seq.current === version) {
        previous.current = { img, fileInfo, saved };
        setImg(image);
        setFileInfo(
          file.name +
            " · " +
            new Intl.NumberFormat(undefined, {
              style: "unit",
              unit: "kilobyte",
              maximumFractionDigits: 0,
            }).format(file.size / 1024),
        );
        setRects([]);
        setSaved([]);
        setEditing(true);
        onReplace(true);
      }
    } catch {
      if (seq.current === version) setError("invalidImage");
    } finally {
      if (seq.current === version) setDecoding(false);
    }
  }
  return (
    <fieldset disabled={busy} className="image-editor">
      <input
        ref={picker}
        className="sr-only"
        type="file"
        tabIndex={-1}
        aria-label={t("chooseFile")}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const next = e.target.files?.[0];
          if (img && next) setReplacement(next);
          else void load(next);
          e.target.value = "";
        }}
      />
      {!img ? (
        <>
          <button
            ref={attachControl}
            type="button"
            className="drop min-h-12 rounded-control border border-control-line"
            onClick={() => picker.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files.length === 1)
                void load(e.dataTransfer.files[0]);
              else setError("oneImage");
            }}
          >
            <Upload />
            <strong>{t(decoding ? "fileBusy" : "attach")}</strong>
            <small>{t("fileTypes", { size: imageMB })}</small>
          </button>
          <p className="upload-helper"><Info size={15} aria-hidden="true" /><span>{t("uploadHelper")}</span></p>
        </>
      ) : (
        <>
          <div className="spread">
            <canvas
              ref={thumbnail}
              className="attachment-thumb"
              aria-label={t("imgAlt")}
              role="img"
            />
            <span className="file-info">{fileInfo || t("imgAlt")}</span>
            <button
              ref={previewControl}
              type="button"
              onClick={() => {
                setRects(saved);
                setEditing(true);
              }}
            >
              {t("previewEdit")}
            </button>
            <div className="actions">
              <button type="button" onClick={() => picker.current?.click()}>
                <ImagePlus size={16} />
                {t("replace")}
              </button>
              <button type="button" onClick={reset}>
                <X size={16} />
                {t("remove")}
              </button>
            </div>
          </div>
          {editing && (
            <Overlay title={t("redact")} onClose={dismiss}>
              <p className="muted" id="redact-help">
                {t("redactHelp")}
              </p>
              <div className="canvas-stage rounded-surface bg-raised p-3">
                <canvas
                  ref={canvas}
                  width={img.width}
                  height={img.height}
                  aria-label={t("imgAlt")}
                  aria-describedby="redact-help"
                  role="img"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    anchor.current = position(
                      e.clientX,
                      e.clientY,
                      e.currentTarget.getBoundingClientRect(),
                    );
                  }}
                  onPointerMove={(e) => {
                    if (anchor.current)
                      setDrag(
                        rectangle(
                          anchor.current,
                          position(
                            e.clientX,
                            e.clientY,
                            e.currentTarget.getBoundingClientRect(),
                          ),
                        ),
                      );
                  }}
                  onPointerUp={(e) => {
                    if (!anchor.current) return;
                    const r = rectangle(
                      anchor.current,
                      position(
                        e.clientX,
                        e.clientY,
                        e.currentTarget.getBoundingClientRect(),
                      ),
                    );
                    if (r.w > 0 && r.h > 0) setRects((prev) => [...prev, r]);
                    anchor.current = null;
                    setDrag(null);
                  }}
                  onPointerCancel={() => {
                    anchor.current = null;
                    setDrag(null);
                  }}
                />
              </div>
              <div className="actions">
                <button
                  type="button"
                  disabled={!rects.length}
                  onClick={() => setRects((r) => r.slice(0, -1))}
                >
                  <Undo2 size={15} />
                  {t("undo")}
                </button>
                <button
                  type="button"
                  disabled={!rects.length}
                  onClick={() => setRects([])}
                >
                  <RotateCcw size={15} />
                  {t("reset")}
                </button>
              </div>
              <Disclosure title={t("keyboardRect")}>
                <div className="coord-grid">
                  {["left", "top", "width", "height"].map((k, i) => (
                    <label key={k}>
                      {t(k)}
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={Number.isNaN(coords[i]) ? "" : coords[i]}
                        onChange={(e) =>
                          setCoords((c) =>
                            c.map((v, j) =>
                              i === j ? e.target.valueAsNumber : v,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const [x, y, w, h] = coords.map((n) => n / 100);
                    if (
                      coords.some((n) => !Number.isFinite(n)) ||
                      x < 0 ||
                      y < 0 ||
                      w <= 0 ||
                      h <= 0 ||
                      x + w > 1 ||
                      y + h > 1
                    ) {
                      setError("imageBounds");
                      return;
                    }
                    setError("");
                    setRects((rs) => [...rs, { x, y, w, h }]);
                  }}
                >
                  {t("addRect")}
                </Button>
              </Disclosure>
              <small>{t("redactNotice")}</small>
              <Button
                type="button"
                onClick={() => {
                  previous.current = null;
                  setSaved(rects);
                  setEditing(false);
                }}
              >
                {t("apply")}
              </Button>
            </Overlay>
          )}
        </>
      )}
      {replacement && (
        <Overlay title={t("replace")} onClose={() => setReplacement(null)}>
          <p>{replacement.name}</p>
          <Button type="button" onClick={() => void load(replacement)}>
            {t("replace")}
          </Button>
        </Overlay>
      )}
      {error && <ErrorBox code={error} />}
    </fieldset>
  );
}
