import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { ImagePlus, RotateCcw, Undo2, Upload, X } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ErrorBox, Disclosure } from "../../components/common";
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
  onReplace: () => void;
  seedExample: boolean;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null),
    picker = useRef<HTMLInputElement>(null),
    seq = useRef(0),
    anchor = useRef<Point | null>(null);
  const [img, setImg] = useState<HTMLImageElement | HTMLCanvasElement | null>(
      () => (seedExample ? demoImage() : null),
    ),
    [rects, setRects] = useState<Rect[]>([]),
    [drag, setDrag] = useState<Rect | null>(null),
    [error, setError] = useState(""),
    [decoding, setDecoding] = useState(false),
    [coords, setCoords] = useState([10, 10, 40, 12]);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  useEffect(() => {
    if (canvas.current && img)
      paint(canvas.current, img, drag ? [...rects, drag] : rects);
  }, [img, rects, drag]);
  useImperativeHandle(
    ref,
    () => ({
      hasContent: () => !!img || decoding,
      async export() {
        if (!img || !canvas.current || decoding) throw new ApiError("noImage");
        paint(canvas.current, img, rects);
        const blob = await exportPng(canvas.current);
        if (blob.size > imageMB * 1024 * 1024)
          throw new ApiError("invalidImage");
        return blob;
      },
    }),
    [img, rects, decoding],
  );
  function reset() {
    seq.current++;
    anchor.current = null;
    setImg(null);
    setRects([]);
    setDrag(null);
    setError("");
    setDecoding(false);
    onReplace();
  }
  async function load(file?: File) {
    if (!file || busy) return;
    reset();
    const version = seq.current;
    setDecoding(true);
    try {
      const image = await decodeFile(file);
      if (seq.current === version) setImg(image);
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
          void load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!img ? (
        <>
          <button
            type="button"
            className="drop"
            onClick={() => picker.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void load(e.dataTransfer.files[0]);
            }}
          >
            <Upload />
            <strong>{t(decoding ? "fileBusy" : "drop")}</strong>
            <small>{t("fileTypes", { size: imageMB })}</small>
          </button>
        </>
      ) : (
        <>
          <div className="spread">
            <strong>{t("redact")}</strong>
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
          <p className="muted" id="redact-help">
            {t("redactHelp")}
          </p>
          <div className="canvas-stage">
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
                        c.map((v, j) => (i === j ? e.target.valueAsNumber : v)),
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
        </>
      )}
      {error && <ErrorBox code={error} />}
    </fieldset>
  );
}
