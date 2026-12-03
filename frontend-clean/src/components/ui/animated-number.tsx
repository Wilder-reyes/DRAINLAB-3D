import { useEffect, useRef, useState } from "react";
import { animate } from "framer-motion";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { cn, fmt } from "@/lib/utils";

/** Cifra con conteo animado (600 ms) y destello cuando cambia. */
export function AnimatedNumber({
  value,
  decimals = 0,
  duration = 0.6,
  className,
  flash = true,
}: {
  value: number;
  decimals?: number;
  duration?: number;
  className?: string;
  flash?: boolean;
}) {
  const reduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState(value);
  const [destello, setDestello] = useState(false);
  const prev = useRef(value);
  const first = useRef(true);

  useEffect(() => {
    const from = first.current ? 0 : prev.current;
    const changed = !first.current && prev.current !== value;
    first.current = false;
    prev.current = value;
    if (reduced) {
      setDisplay(value);
      return;
    }
    if (changed && flash) {
      setDestello(true);
      const t = setTimeout(() => setDestello(false), 700);
      const c = animate(from, value, { duration, ease: "easeOut", onUpdate: setDisplay });
      return () => {
        clearTimeout(t);
        c.stop();
      };
    }
    const c = animate(from, value, { duration, ease: "easeOut", onUpdate: setDisplay });
    return () => c.stop();
  }, [value, duration, reduced, flash]);

  return (
    <span
      className={cn(
        "num rounded-[4px] transition-[background-color,box-shadow] duration-500",
        destello && "bg-accent/16 shadow-[0_0_0_3px_rgb(var(--accent)/0.16)]",
        className,
      )}
    >
      {fmt(display, decimals)}
    </span>
  );
}
