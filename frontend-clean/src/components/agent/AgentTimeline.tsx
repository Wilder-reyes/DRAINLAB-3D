import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/lib/hooks";

export const PASOS = [
  { t: "Leyendo pronóstico", d: "Intensidad, duración y hora del pico" },
  { t: "Simulando sectores", d: "Tirante y volumen por sector" },
  { t: "Evaluando sumideros", d: "Capacidad teórica vs. efectiva (HEC-22)" },
  { t: "Proponiendo acciones", d: "Priorización por riesgo y costo" },
];

/** Línea de tiempo vertical del razonamiento del agente. Llama a onComplete cuando
 *  el análisis terminó y todos los pasos se marcaron. */
export function AgentTimeline({ done, onComplete }: { done: boolean; onComplete: () => void }) {
  const reduced = usePrefersReducedMotion();
  const [paso, setPaso] = useState(0);
  const [cerrado, setCerrado] = useState(false);
  const STEP = reduced ? 120 : 620;

  useEffect(() => {
    if (paso >= PASOS.length - 1) return;
    const t = setTimeout(() => setPaso((p) => p + 1), STEP);
    return () => clearTimeout(t);
  }, [paso, STEP]);

  useEffect(() => {
    if (!done || paso < PASOS.length - 1) return;
    const t1 = setTimeout(() => setCerrado(true), reduced ? 0 : 280);
    const t2 = setTimeout(onComplete, reduced ? 50 : 700);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [done, paso, onComplete, reduced]);

  return (
    <ol className="relative ml-1 space-y-0 py-2" aria-label="Progreso del análisis" aria-live="polite">
      {PASOS.map((p, i) => {
        const completo = i < paso || (cerrado && i === paso);
        const activo = i === paso && !cerrado;
        const pendiente = i > paso;
        return (
          <motion.li
            key={p.t}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: pendiente ? 0.45 : 1, y: 0 }}
            transition={{ duration: 0.2, delay: i * 0.04 }}
            className="relative flex gap-3 pb-5 last:pb-0"
          >
            {i < PASOS.length - 1 && (
              <span className="absolute left-[11px] top-6 h-[calc(100%-20px)] w-px bg-line" aria-hidden>
                <motion.span
                  className="absolute inset-x-0 top-0 block bg-gradient-to-b from-success to-ai"
                  initial={{ height: 0 }}
                  animate={{ height: completo ? "100%" : 0 }}
                  transition={{ duration: reduced ? 0 : 0.4, ease: "easeOut" }}
                />
              </span>
            )}
            <span
              className={cn(
                "relative z-[1] grid size-6 shrink-0 place-items-center rounded-full border transition-colors duration-300",
                completo && "border-success/50 bg-success/16 text-success",
                activo && "border-ai/60 bg-ai/16 text-ai-fg",
                pendiente && "border-line bg-elevated text-subtle",
              )}
              aria-hidden
            >
              {completo ? (
                <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                  <motion.path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4 }} />
                </svg>
              ) : activo ? (
                <span className="flex gap-[2px]">
                  {[0, 1, 2].map((k) => (
                    <span key={k} className="size-1 animate-think rounded-full bg-ai" style={{ animationDelay: `${k * 0.15}s` }} />
                  ))}
                </span>
              ) : (
                <span className="num text-[10px]">{i + 1}</span>
              )}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn("text-sm font-medium", activo ? "text-fg" : completo ? "text-fg/90" : "text-muted")}>
                {p.t}
                {activo && <span className="text-ai-fg">…</span>}
              </p>
              <p className="text-xs text-subtle">{p.d}</p>
            </div>
            <span className="sr-only">{completo ? "completado" : activo ? "en curso" : "pendiente"}</span>
          </motion.li>
        );
      })}
    </ol>
  );
}
