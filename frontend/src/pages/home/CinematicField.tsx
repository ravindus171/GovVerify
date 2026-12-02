import { useEffect, useRef } from "react";

function gridLine(fixed: number, crosswise: boolean) {
  const segments = 36;
  return Array.from({ length: segments + 1 }, (_, index) => {
    const along = index / segments;
    const u = crosswise ? fixed : along;
    const v = crosswise ? along : fixed;
    const wave = Math.sin(u * Math.PI * 2 - 0.72);
    const x = -112 + u * 1664 + (v - 0.5) * 112 * wave;
    const y = 350 + v ** 1.25 * 530 - u * 130 + (0.7 + v * 0.3) * 128 * wave;
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

const mesh = [
  ...Array.from({ length: 18 }, (_, i) => gridLine(i / 17, false)),
  ...Array.from({ length: 45 }, (_, i) => gridLine(i / 44, true)),
].join(" ");

export function CurvedMesh({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 1440 880"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={mesh} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function CinematicField() {
  const backdrop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const field = backdrop.current;
    if (!field) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    let frame = 0;
    let visible = true;
    let enabled = false;
    let height = Math.max(1, field.offsetHeight);
    let previousY = window.scrollY;
    let sampleTime = performance.now();
    let lastFrame = 0;
    let impulse = 0;
    let bend = 0;
    let speed = 0;

    const step = (now: number) => {
      const dt = Math.min((now - lastFrame) / 1000, 1 / 30);
      lastFrame = now;
      // Scroll velocity excites the spring. Its resting shape is always zero.
      impulse *= Math.exp(-9 * dt);
      speed += ((impulse - bend) * 145 - speed * 21) * dt;
      bend += speed * dt;
      const settled =
        Math.abs(bend) + Math.abs(speed) + Math.abs(impulse) < 0.002;
      field.style.setProperty("--mesh-bend", settled ? "0" : bend.toFixed(4));
      field.style.setProperty(
        "--hero-scroll",
        Math.min(1, Math.max(0, previousY / height)).toFixed(4),
      );
      if (settled) {
        bend = speed = impulse = frame = 0;
      } else {
        frame = requestAnimationFrame(step);
      }
    };

    const onScroll = () => {
      if (!enabled) return;
      const now = performance.now();
      const y = window.scrollY;
      const pixelsPerMs = (y - previousY) / Math.max(8, now - sampleTime);
      impulse = Math.max(-1, Math.min(1, pixelsPerMs / 2.4));
      previousY = y;
      sampleTime = now;
      if (!frame) {
        lastFrame = now - 16;
        frame = requestAnimationFrame(step);
      }
    };

    const sync = () => {
      enabled =
        visible &&
        !document.hidden &&
        !motion.matches &&
        root.dataset.motion !== "paused";
      cancelAnimationFrame(frame);
      frame = bend = speed = impulse = 0;
      previousY = window.scrollY;
      sampleTime = performance.now();
      field.style.setProperty(
        "--hero-scroll",
        enabled ? String(Math.min(1, Math.max(0, previousY / height))) : "0",
      );
      field.style.removeProperty("--mesh-bend");
    };

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const resize = new ResizeObserver(() => {
      height = Math.max(1, field.offsetHeight);
      sync();
    });
    const preference = new MutationObserver(sync);
    preference.observe(root, {
      attributes: true,
      attributeFilter: ["data-motion"],
    });
    intersection.observe(field);
    resize.observe(field);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("scroll", onScroll, { passive: true });
    sync();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      intersection.disconnect();
      resize.disconnect();
      preference.disconnect();
    };
  }, []);

  return (
    <div ref={backdrop} className="cinematic-field" aria-hidden="true">
      <div className="cinematic-scene">
        <div className="cinematic-light" />
      </div>
      <div className="cinematic-mesh">
        <CurvedMesh />
      </div>
    </div>
  );
}
