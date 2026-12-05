import { ApiError } from "../../domain/models";
import { imageMB } from "../../domain/safety";
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Point = { x: number; y: number };
export function position(
  x: number,
  y: number,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
): Point {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return {
    x: clamp((x - bounds.left) / bounds.width),
    y: clamp((y - bounds.top) / bounds.height),
  };
}
export function rectangle(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}
export function paint(
  canvas: HTMLCanvasElement,
  img: CanvasImageSource,
  rects: Rect[],
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ApiError("invalidImage");
  const w = canvas.width,
    h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.fillStyle = "#101820";
  for (const r of rects) {
    const x = Math.floor(r.x * w),
      y = Math.floor(r.y * h);
    ctx.fillRect(
      x,
      y,
      Math.ceil((r.x + r.w) * w) - x,
      Math.ceil((r.y + r.h) * h) - y,
    );
  }
}
export function exportPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new ApiError("invalidImage"))),
      "image/png",
    ),
  );
}
export async function decodeFile(file: Blob) {
  if (!file.size || file.size > imageMB * 1024 * 1024)
    throw new ApiError("invalidImage");
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (a: number, n: number) =>
    String.fromCharCode(...b.slice(a, a + n));
  const png =
    b[0] === 137 &&
    ascii(1, 3) === "PNG" &&
    b[4] === 13 &&
    b[5] === 10 &&
    b[6] === 26 &&
    b[7] === 10;
  const jpg = b[0] === 255 && b[1] === 216 && b[2] === 255;
  const webp = ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
  if (!(
    (file.type === "image/png" && png) ||
    (file.type === "image/jpeg" && jpg) ||
    (file.type === "image/webp" && webp)
  ))
    throw new ApiError("invalidImage");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.width || !img.height || img.width * img.height > 24000000)
      throw new ApiError("invalidImage");
    return img;
  } catch {
    throw new ApiError("invalidImage");
  } finally {
    URL.revokeObjectURL(url);
  }
}
