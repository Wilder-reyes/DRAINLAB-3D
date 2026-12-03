import { useCallback, useState } from "react";
import { Sparkles, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { useApp } from "@/lib/store";
import { useAnalizar, usePrediccion } from "@/lib/queries";
import { fmt } from "@/lib/utils";
import { AgentTimeline } from "./AgentTimeline";
import { AgentSummary } from "./AgentSummary";
import { ActionCard } from "./ActionCard";
import { ApproveFooter } from "./ApproveFooter";

export function AgentAvatar() {
  return (
    <span className="relative grid size-10 shrink-0 place-items-center rounded-card bg-gradient-to-br from-ai to-[#A78BFA] text-white shadow-md" aria-hidden>
      <Sparkles className="size-[18px]" strokeWidth={1.75} />
    </span>
  );
}

/** Cabecera + cuerpo desplazable + pie fijo. `scroll` lo pone el contenedor. */
export function AgentPanel() {
  const escenarioId = useApp((s) => s.escenarioId);
  const rec = useApp((s) => s.rec);
  const analizando = useApp((s) => s.analizando);
  const aprobacion = useApp((s) => s.aprobacion);
  const analizar = useAnalizar();
  const simular = usePrediccion();
  const [timelineFin, setTimelineFin] = useState(true);
  const onComplete = useCallback(() => setTimelineFin(true), []);

  const lanzar = () => {
    if (!escenarioId) return;
    setTimelineFin(false);
    analizar.mutate(escenarioId);
  };

  const mostrandoTimeline = analizando || (!timelineFin && !!rec);
  const totales = rec?.acciones.reduce(
    (a, x) => ({ v: a.v + x.reduccionVolumen_m3, c: a.c + (x.costoEstimado_PEN ?? 0) }),
    { v: 0, c: 0 },
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-line p-5">
        <AgentAvatar />
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-base font-semibold">
            Agente IA <Badge variant="ai">IA</Badge>
          </h2>
          <p className="truncate text-xs text-muted">Sumideros · Piura</p>
        </div>
        <Button variant="ai" size="sm" onClick={lanzar} disabled={!escenarioId || analizando || !!aprobacion}>
          {analizando ? <Loader2 className="animate-spin" aria-hidden /> : rec ? <RotateCw aria-hidden /> : <Sparkles aria-hidden />}
          {analizando ? "Analizando" : rec ? "Reanalizar" : "Analizar con IA"}
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 [scrollbar-width:thin]">
        {!escenarioId ? (
          <EmptyState
            tone="ai"
            title="Simula un escenario para empezar"
            description="El agente necesita un escenario simulado para evaluar los sumideros y proponer acciones."
            action={
              <Button variant="secondary" size="sm" onClick={() => simular.mutate()} disabled={simular.isPending}>
                Ejecutar predicción
              </Button>
            }
          />
        ) : mostrandoTimeline ? (
          <AgentTimeline done={!analizando && !!rec} onComplete={onComplete} />
        ) : rec ? (
          <div className="space-y-3">
            <AgentSummary texto={rec.resumen} id={rec.recomendacionId} />
            <div className="flex items-baseline justify-between pt-1">
              <h3 className="text-sm font-semibold">
                Acciones propuestas <span className="num text-muted">({rec.acciones.length})</span>
              </h3>
              {totales && (
                <span className="num text-xs text-muted">
                  −{fmt(totales.v)} m³ · S/ {fmt(totales.c)}
                </span>
              )}
            </div>
            {rec.acciones.length === 0 ? (
              <EmptyState tone="ai" title="Sin acciones necesarias" description="Ningún sector supera el umbral de riesgo en este escenario." />
            ) : (
              <ul className="space-y-2">
                {rec.acciones.map((a, i) => (
                  <ActionCard key={a.id} a={a} index={i} bloqueada={!!aprobacion} />
                ))}
              </ul>
            )}
          </div>
        ) : (
          <EmptyState
            tone="ai"
            title="Escenario listo para analizar"
            description="El agente leerá el pronóstico, evaluará cada sumidero y priorizará limpiezas y obras nuevas."
            action={
              <Button variant="ai" size="sm" onClick={lanzar}>
                <Sparkles aria-hidden /> Analizar con IA
              </Button>
            }
          />
        )}
      </div>

      <footer className="space-y-2 border-t border-line bg-elevated p-4">
        {rec && !mostrandoTimeline && <ApproveFooter />}
        <p className="text-xs text-subtle">La IA recomienda; la decisión final es del ingeniero.</p>
      </footer>
    </div>
  );
}
