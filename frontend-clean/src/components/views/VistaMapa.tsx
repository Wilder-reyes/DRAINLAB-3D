import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { ArrowRight, CloudRain, FileDown, GitCompareArrows, Loader2, Pause, Play, Radar, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/lib/store";
import { useShallow } from "zustand/react/shallow";
import { useAnalizar, useHidrograma, usePrediccion, useSectores } from "@/lib/queries";
import { areaSectores_ha, kpisCeldas, mallaDe, profundidadesPorSector } from "@/lib/flood";
import { trDesdeIntensidad } from "@/lib/mocks";
import { generarPdfEscenario } from "@/lib/pdf";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/states";
import { MapCanvas } from "@/components/map/MapCanvas";
import { Leyenda, Toggle3D } from "@/components/map/MapOverlays";
import { IsoLateral, IsoMixto, IsoRejilla } from "@/components/illustrations/Isometricas";
import { cn, fmt } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/lib/hooks";

export const entrada = (i = 0) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] as const },
});

const HORIZONTES = [1, 3, 6, 24];

/* ── línea de tiempo de la tormenta ─────────────────────────────── */
function Tormenta() {
  const escenarioId = useApp((s) => s.escenarioId);
  const hora = useApp((s) => s.horaTormenta);
  const set = useApp((s) => s.set);
  const reduced = usePrefersReducedMotion();
  const { data } = useHidrograma(escenarioId);
  const [play, setPlay] = useState(false);
  const raf = useRef(0);

  useEffect(() => {
    if (!play) return;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      const h = (useApp.getState().horaTormenta ?? 0) + dt * (reduced ? 6 : 1.6);
      if (h >= 12) {
        set({ horaTormenta: null });
        setPlay(false);
        return;
      }
      set({ horaTormenta: h });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [play, set, reduced]);

  if (!data) return null;
  const maxQ = Math.max(...data.map((d) => d.caudal_m3s));
  return (
    <div className="glass flex w-[340px] items-center gap-3 rounded-card px-3 py-2">
      <button
        onClick={() => {
          if (!play && hora === null) set({ horaTormenta: 0 });
          setPlay((p) => !p);
        }}
        className="grid size-9 shrink-0 place-items-center rounded-full btn-primary-gradient text-white shadow-md transition-transform hover:scale-105"
        aria-label={play ? "Pausar tormenta" : "Reproducir tormenta"}
      >
        {play ? <Pause className="size-4" fill="currentColor" /> : <Play className="ml-0.5 size-4" fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-semibold text-fg">Reproducir tormenta</span>
          <span className="num text-muted">{hora === null ? "pico" : `t = ${fmt(hora, 1)} h`}</span>
        </div>
        <div className="h-9" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="hg-mini" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#2563EB" stopOpacity={0.35} />
                  <stop offset="1" stopColor="#06B6D4" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <XAxis dataKey="t_h" type="number" domain={[0, 12]} hide />
              <YAxis hide domain={[0, maxQ * 1.1]} />
              <Area dataKey="caudal_m3s" stroke="#2563EB" strokeWidth={1.5} fill="url(#hg-mini)" isAnimationActive={false} />
              {hora !== null && <ReferenceLine x={hora} stroke="#0B1220" strokeWidth={2} />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <input
          type="range"
          min={0}
          max={12}
          step={0.25}
          value={hora ?? 0}
          onChange={(e) => set({ horaTormenta: Number(e.target.value) })}
          className="h-1 w-full cursor-pointer accent-[#2563EB]"
          aria-label="Hora de la tormenta"
        />
      </div>
    </div>
  );
}

/* ── panel derecho ──────────────────────────────────────────────── */
function KpiCard({ label, value, dec, unidad, tono, i }: { label: string; value: number; dec: number; unidad: string; tono: "alto" | "medio" | "accent"; i: number }) {
  const tonos = {
    alto: "border-risk-alto/25 bg-risk-alto/[0.07] [&_.v]:text-risk-alto-fg",
    medio: "border-risk-medio/30 bg-risk-medio/[0.09] [&_.v]:text-risk-medio-fg",
    accent: "border-accent/20 bg-tint [&_.v]:text-accent-fg",
  };
  return (
    <motion.div {...entrada(i)} className={cn("rounded-card border p-3", tonos[tono])}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="v num mt-1 text-xl font-bold leading-none">
        <AnimatedNumber value={value} decimals={dec} flash={false} />
        <span className="ml-1 text-sm font-semibold text-muted">{unidad}</span>
      </p>
    </motion.div>
  );
}

const SOLUCIONES = [
  { tipo: "Rejilla de calzada" as const, titulo: "Rejilla de calzada", uso: "Puntos bajos de vías con pendiente suave", Ilus: IsoRejilla },
  { tipo: "Sumidero de ventana" as const, titulo: "Sumidero lateral", uso: "Vías con sardinel alto y poco espacio", Ilus: IsoLateral },
  { tipo: "Rejilla de calzada" as const, titulo: "Sumidero mixto", uso: "Zonas críticas con mucha basura arrastrada", Ilus: IsoMixto },
];

function PanelPrediccion() {
  const { intensidad, horizonte, obstruccion, simulando, set } = useApp(
    useShallow((s) => ({ intensidad: s.intensidad, horizonte: s.horizonte, obstruccion: s.obstruccion, simulando: s.simulando, set: s.set })),
  );
  const escenarioId = useApp((s) => s.escenarioId);
  const pred = usePrediccion();
  const { data: geo } = useSectores();
  const kpis = useMemo(() => {
    if (!geo) return null;
    return kpisCeldas(mallaDe(geo), profundidadesPorSector(geo), areaSectores_ha(geo));
  }, [geo]);

  return (
    <aside className="surface flex w-[360px] shrink-0 flex-col overflow-y-auto" aria-label="Escenario de predicción">
      <section className="space-y-4 p-5">
        <motion.h2 {...entrada(0)} className="flex items-center gap-2 text-md">
          <span className="grid size-8 place-items-center rounded-[10px] bg-tint text-accent">
            <CloudRain className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </span>
          Escenario de predicción
        </motion.h2>
        <motion.div {...entrada(1)}>
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-sm font-medium text-muted">Intensidad de lluvia</span>
            <span className="num text-lg font-bold">
              {intensidad} <span className="text-sm font-semibold text-muted">mm/h</span>
            </span>
          </div>
          <Slider aria-label="Intensidad de lluvia en mm/h" min={10} max={160} step={1} value={[intensidad]} onValueChange={([v]) => set({ intensidad: v })} />
          <p className="mt-1 text-xs text-subtle">Equivale a TR ≈ {trDesdeIntensidad(intensidad)} años (lluvia de 1 h)</p>
        </motion.div>
        <motion.div {...entrada(2)}>
          <span id="hz" className="mb-1.5 block text-sm font-medium text-muted">
            Horizonte
          </span>
          <div role="radiogroup" aria-labelledby="hz" className="flex gap-2">
            {HORIZONTES.map((h) => (
              <button
                key={h}
                role="radio"
                aria-checked={horizonte === h}
                onClick={() => set({ horizonte: h })}
                className={cn(
                  "num h-8 flex-1 rounded-full border text-sm font-semibold transition-all",
                  horizonte === h ? "border-transparent btn-primary-gradient text-white shadow-sm" : "border-line bg-white text-muted hover:border-accent/40 hover:text-fg",
                )}
              >
                {h} h
              </button>
            ))}
          </div>
        </motion.div>
        <motion.div {...entrada(3)}>
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-sm font-medium text-muted">Obstrucción de sumideros</span>
            <span className="num text-md font-bold">{obstruccion} %</span>
          </div>
          <Slider tone="risk" aria-label="Obstrucción media de sumideros" min={0} max={90} step={5} value={[obstruccion]} onValueChange={([v]) => set({ obstruccion: v })} />
        </motion.div>
        <motion.div {...entrada(4)}>
          <Button variant="primary" size="lg" className="w-full" onClick={() => pred.mutate()} disabled={simulando}>
            {simulando ? <Loader2 className="animate-spin" aria-hidden /> : <Radar aria-hidden />}
            {simulando ? "Ejecutando predicción…" : "Ejecutar predicción"}
          </Button>
        </motion.div>
      </section>

      <section className="space-y-3 border-t border-line p-5">
        <h3 className="text-base">Resultados del escenario</h3>
        {!escenarioId && !simulando ? (
          <EmptyState title="Sin predicción todavía" description="Ejecuta una predicción para ver las áreas afectadas." />
        ) : !kpis ? (
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="col-span-2 h-20" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <KpiCard i={0} label="Área en riesgo alto" value={kpis.alta_ha} dec={1} unidad="ha" tono="alto" />
            <KpiCard i={1} label="Área en riesgo moderado" value={kpis.moderada_ha} dec={1} unidad="ha" tono="medio" />
            <div className="col-span-2">
              <KpiCard i={2} label="Área urbana afectada" value={kpis.pctUrbana} dec={1} unidad="%" tono="accent" />
            </div>
          </div>
        )}
      </section>

      <section className="space-y-2.5 border-t border-line p-5">
        <h3 className="text-base">Soluciones sugeridas</h3>
        {SOLUCIONES.map((s, i) => (
          <motion.button
            key={s.titulo}
            {...entrada(i + 2)}
            onClick={() => set({ vista: "detalle", tipoDetalle: s.tipo })}
            className="lift group flex w-full items-center gap-3 rounded-card border border-line bg-white p-2.5 text-left"
          >
            <span className="grid h-14 w-16 shrink-0 place-items-center rounded-[10px] bg-tint">
              <s.Ilus className="h-12 w-14" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{s.titulo}</span>
              <span className="block truncate text-xs text-muted">{s.uso}</span>
            </span>
            <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent" strokeWidth={1.75} aria-hidden />
          </motion.button>
        ))}
      </section>
    </aside>
  );
}

/* ── vista ─────────────────────────────────────────────────────── */
export default function VistaMapa() {
  const escenarioId = useApp((s) => s.escenarioId);
  const prediccionTs = useApp((s) => s.prediccionTs);
  const simulando = useApp((s) => s.simulando);
  const set = useApp((s) => s.set);
  const pred = usePrediccion();
  const analizar = useAnalizar();
  const [entradaHecha] = useState(() => !!escenarioId);

  const exportar = () => {
    const st = useApp.getState();
    if (!st.kpis) return toast.info("Ejecuta una predicción primero");
    const url = generarPdfEscenario({ escenarioId: st.escenarioId!, intensidad: st.intensidad, horizonte: st.horizonte, obstruccion: st.obstruccion, kpis: st.kpis });
    const a = document.createElement("a");
    a.href = url;
    a.download = `drainlab-prediccion-${st.escenarioId}.pdf`;
    a.click();
    toast.success("Reporte exportado");
  };

  return (
    <div className="flex h-full gap-4 p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <motion.div {...entrada(0)} className="relative min-h-0 flex-1 overflow-hidden rounded-panel border border-line bg-[#E8EDF5] shadow-panel">
          <MapCanvas
            escenarioId={escenarioId}
            entrada={!entradaHecha}
            onEntradaFin={() => !useApp.getState().escenarioId && pred.mutate()}
            florecerTs={prediccionTs}
            escucharFly
            usarTormenta
          />
          <Toggle3D className="absolute z-10 left-3 top-3" />
          <Leyenda className="absolute z-10 bottom-3 left-3" />
          <div className="absolute z-10 right-14 top-3">{escenarioId && <Tormenta />}</div>
          {simulando && (
            <div className="glass absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium" role="status">
              <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> Ejecutando predicción…
            </div>
          )}
        </motion.div>

        <motion.div {...entrada(2)} className="surface flex h-14 shrink-0 items-center gap-2 px-2" role="toolbar" aria-label="Acciones">
          {/* las cuatro acciones comparten ancho */}
          <Button variant="ghost" className="min-w-0 flex-1 px-2 bg-tint text-accent-fg" onClick={() => set({ horaTormenta: null })}>
            <Radar aria-hidden /> Predicción actual
          </Button>
          <Button variant="ghost" className="min-w-0 flex-1 px-2" onClick={() => set({ vista: "comparar" })}>
            <GitCompareArrows aria-hidden /> Comparar escenarios
          </Button>
          <Button
            variant="ghost"
            className="flex-1"
            onClick={() => {
              set({ vista: "diseno" });
              const id = useApp.getState().escenarioId;
              if (id && !useApp.getState().rec) analizar.mutate(id);
            }}
          >
            <Sparkles aria-hidden /> Simular intervención
          </Button>
          <Button variant="primary" className="min-w-0 flex-1 px-2" onClick={exportar}>
            <FileDown aria-hidden /> Exportar reporte
          </Button>
        </motion.div>
      </div>
      <PanelPrediccion />
    </div>
  );
}
