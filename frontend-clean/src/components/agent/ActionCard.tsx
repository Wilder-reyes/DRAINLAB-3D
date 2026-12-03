import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Brush, Calculator, Minus, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { RiskBadge } from "@/components/ui/risk-badge";
import { useApp } from "@/lib/store";
import { useEditarAccion, useSectores } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { Accion } from "@/lib/types";

const PRIORIDAD: Record<number, string> = {
  1: "border-risk-critico/40 bg-risk-critico/12 text-risk-critico",
  2: "border-risk-alto/40 bg-risk-alto/12 text-risk-alto",
  3: "border-risk-medio/40 bg-risk-medio/12 text-risk-medio",
  4: "border-line bg-elevated text-muted",
  5: "border-line bg-elevated text-muted",
};

export function ActionCard({ a, index, bloqueada }: { a: Accion; index: number; bloqueada: boolean }) {
  const rec = useApp((s) => s.rec);
  const seleccionada = useApp((s) => s.seleccion?.kind === "accion" && s.seleccion.id === a.id);
  const { data: sectores } = useSectores();
  const nivel = sectores?.features.find((f) => f.properties.id === a.sectorId)?.properties.nivel;
  const editar = useEditarAccion();
  const [obs, setObs] = useState(Math.round((a.obstruccion ?? 0) * 100));
  const [cant, setCant] = useState(a.cantidad ?? 1);
  const debounce = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => setObs(Math.round((a.obstruccion ?? 0) * 100)), [a.obstruccion]);
  useEffect(() => setCant(a.cantidad ?? 1), [a.cantidad]);

  const enviar = (body: { obstruccion?: number; cantidad?: number }) => {
    if (!rec) return;
    editar.mutate({ recId: rec.recomendacionId, accionId: a.id, body });
  };
  const cambiarCantidad = (n: number) => {
    const v = Math.max(1, Math.min(12, n));
    setCant(v);
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => enviar({ cantidad: v }), 300);
  };

  const ir = () => {
    useApp.getState().set({ seleccion: { kind: "accion", id: a.id } });
    useApp.getState().volarA({ lon: a.ubicacion[0], lat: a.ubicacion[1], zoom: 16.2 });
    setTimeout(() => useApp.getState().rebotar(a.tipo === "LIMPIAR" && a.sumideroId ? a.sumideroId : a.id), 1250);
  };

  const Icon = a.tipo === "LIMPIAR" ? Brush : Plus;
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: index * 0.04, ease: "easeOut" }}
      whileHover={{ y: -2 }}
      onClick={ir}
      className={cn(
        "group cursor-pointer list-none rounded-card border bg-white p-3 shadow-sm transition-[border-color,box-shadow] hover:shadow-lift",
        seleccionada ? "border-accent/60 shadow-glow" : "border-line hover:border-accent/30",
      )}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-btn",
            a.tipo === "LIMPIAR" ? "bg-warning/12 text-[#B45309]" : "bg-success/10 text-[#15803D]",
          )}
          aria-hidden
        >
          <Icon className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn("num rounded-[5px] border px-1.5 text-xs font-semibold leading-5", PRIORIDAD[a.prioridad])}>P{a.prioridad}</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                ir();
              }}
              className="truncate text-left text-sm font-semibold text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-label={`Ver en el mapa: ${a.tipo === "LIMPIAR" ? "limpiar" : "construir"} en ${a.sectorNombre}`}
            >
              {a.tipo === "LIMPIAR" ? `Limpiar ${a.sumideroId}` : `Construir sumideros`}
            </button>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
            {a.sectorNombre}
            {a.distrito && <span className="text-subtle">· {a.distrito}</span>}
            {nivel && <RiskBadge nivel={nivel} className="ml-auto scale-90" />}
          </p>
          <p className="mt-0.5 text-xs text-subtle">
            {a.tipoSumidero}
            {a.dimensiones && <> · {a.dimensiones}</>}
            {a.tipo === "CONSTRUIR" && <> · {a.cantidad} u</>}
          </p>
        </div>
      </div>

      <p className="mt-2 line-clamp-2 text-sm text-muted" title={a.justificacion}>
        {a.justificacion}
      </p>

      <dl className="mt-2.5 grid grid-cols-3 gap-2 rounded-[10px] bg-elevated px-2 py-1.5">
        <div>
          <dt className="text-[11px] text-subtle">Capacidad</dt>
          <dd className="text-sm font-semibold text-[#15803D]">
            +<AnimatedNumber value={a.capacidadGanada_m3s * 1000} />
            <span className="ml-0.5 text-[11px] font-normal text-subtle">L/s</span>
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-subtle">Volumen</dt>
          <dd className="text-sm text-fg">
            −<AnimatedNumber value={a.reduccionVolumen_m3} />
            <span className="ml-0.5 text-[11px] text-subtle">m³</span>
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-subtle">Costo</dt>
          <dd className="text-sm text-fg">
            <span className="text-[11px] text-subtle">S/ </span>
            <AnimatedNumber value={a.costoEstimado_PEN ?? 0} />
          </dd>
        </div>
      </dl>

      <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
        {a.tipo === "LIMPIAR" ? (
          <div>
            <div className="mb-0.5 flex justify-between text-xs">
              <span className="text-muted">Obstrucción observada</span>
              <span className="num text-fg">{obs} %</span>
            </div>
            <Slider
              tone="risk"
              aria-label="Obstrucción observada en campo"
              min={0}
              max={100}
              step={5}
              value={[obs]}
              disabled={bloqueada}
              onValueChange={([v]) => setObs(v)}
              onValueCommit={([v]) => enviar({ obstruccion: v / 100 })}
            />
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted">Cantidad · {a.tipoSumidero?.toLowerCase()}</span>
            <div className="flex items-center rounded-btn border border-line">
              <button
                className="grid size-7 place-items-center text-muted hover:text-fg disabled:opacity-40"
                onClick={() => cambiarCantidad(cant - 1)}
                disabled={bloqueada || cant <= 1}
                aria-label="Quitar un sumidero"
              >
                <Minus className="size-3.5" />
              </button>
              <span className="num w-7 text-center text-sm" aria-live="polite">
                {cant}
              </span>
              <button
                className="grid size-7 place-items-center text-muted hover:text-fg disabled:opacity-40"
                onClick={() => cambiarCantidad(cant + 1)}
                disabled={bloqueada || cant >= 12}
                aria-label="Añadir un sumidero"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          </div>
        )}
        <div className="mt-2 flex items-center justify-between">
          {editar.isPending ? <Badge variant="ai">Recalculando…</Badge> : <span />}
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => useApp.getState().set({ calculoAccionId: a.id })}>
            <Calculator aria-hidden /> Ver cálculo
          </Button>
        </div>
      </div>
    </motion.li>
  );
}
