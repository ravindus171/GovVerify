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

export function CinematicField() {
  const backdrop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const field = backdrop.current;
    if (!field) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let target = 0;
    let position = 0;
    let velocity = 0;
    let lastTime = 0;

    const step = (time: number) => {
      const elapsed = lastTime
        ? Math.min((time - lastTime) / 1000, 1 / 30)
        : 1 / 60;
      lastTime = time;
      velocity =
        (velocity + (target - position) * 120 * elapsed) *
        Math.exp(-18 * elapsed);
      position += velocity * elapsed;
      const settled =
        Math.abs(target - position) < 0.001 && Math.abs(velocity) < 0.003;
      field.style.setProperty(
        "--hero-scroll",
        (settled ? target : position).toFixed(4),
      );
      if (settled) {
        position = target;
        velocity = 0;
        frame = 0;
      } else {
        frame = window.requestAnimationFrame(step);
      }
    };

    const updateTarget = () => {
      if (motion.matches) return;
      target = Math.min(
        1,
        Math.max(0, window.scrollY / Math.max(1, field.offsetHeight)),
      );
      if (frame || target === position) return;
      lastTime = 0;
      frame = window.requestAnimationFrame(step);
    };

    const updateMotion = () => {
      if (!motion.matches) {
        updateTarget();
        return;
      }
      window.cancelAnimationFrame(frame);
      frame = 0;
      position = 0;
      velocity = 0;
      field.style.removeProperty("--hero-scroll");
    };

    updateTarget();
    window.addEventListener("scroll", updateTarget, { passive: true });
    window.addEventListener("resize", updateTarget);
    motion.addEventListener("change", updateMotion);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updateTarget);
      window.removeEventListener("resize", updateTarget);
      motion.removeEventListener("change", updateMotion);
    };
  }, []);

  return (
    <div ref={backdrop} className="cinematic-field" aria-hidden="true">
      <div className="cinematic-scene">
        <div className="cinematic-light" />
      </div>
      <div className="cinematic-mesh">
        <svg viewBox="0 0 1440 880" preserveAspectRatio="none" focusable="false">
          <path d={mesh} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  );
}
