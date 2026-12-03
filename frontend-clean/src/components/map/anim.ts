import { useEffect, useState } from "react";

/** Reloj de animación: re-renderiza en cada frame mientras `hasta` (ms de performance.now) no haya pasado. */
export function useReloj(hasta: number, activo = true) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!activo || performance.now() >= hasta) {
      setNow(performance.now());
      return;
    }
    let raf = 0;
    const tick = () => {
      const t = performance.now();
      setNow(t);
      if (t < hasta) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hasta, activo]);
  return now;
}

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export function easeOutBounce(x: number) {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}
