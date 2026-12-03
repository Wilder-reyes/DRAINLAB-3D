import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDown, ArrowRight, Columns2, GripVertical, Loader2, RotateCcw, SplitSquareHorizontal, Wrench } from "lucide-react";
import type { ViewState } from "react-map-gl/maplibre";
import { useApp } from "@/lib/store";
import { useComparacion, useComparar, useHidrograma } from "@/lib/queries";
import { PIURA } from "@/lib/config";
import { MapCanvas } from "@/components/map/MapCanvas";
import { Leyenda } from "@/components/map/MapOverlays";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { IsoLateral, IsoRejilla } from "@/components/illustrations/Isometricas";
import { cn, fmt } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/lib/hooks";
import type { Indicador } from "@/lib/types";
import { entrada } from "./VistaMapa";

const VISTA_INICIAL: ViewState = {
  longitude: PIURA.lon,
  latitude: PIURA.lat,
  zoom: 13.2,
  pitch: 0,
  bearing: 0,
  padding: { top: 0, bottom: 0, left: 0, right: 0 },
};

function Etiqueta({ tipo, className }: { tipo: "antes" | "despues"; className?: string }) {
  return (
    <span
      className={cn(
        "pointer-events-none z-10 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider text-white shadow-md",
        tipo === "antes" ? "bg-danger" : "bg-success",
        className,
      )}
    >
      {tipo === "antes" ? "Antes de la intervención" : "Después – con drenaje"}
    </span>
  );
}

/* ── mapas: lado a lado o cortina ──────────────────────────────── */
function Mapas({ modo }: { modo: "lado" | "cortina" }) {
  const antes = useApp((s) => s.escenarioId);
  const despues = useApp((s) => s.despuesId);
  const ts = useApp((s) => s.comparacionTs);
  const [vs, setVs] = useState<ViewState>(VISTA_INICIAL);
  const cont = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const clip = useTransform(x, (v) => `inset(0 0 0 ${Math.max(0, v)}px)`);
  const reduced = usePrefersReducedMotion();

  useLayoutEffect(() => {
    if (modo !== "cortina" || !cont.current) return;
    const w = cont.current.clientWidth;
    x.set(w * 0.82);
    if (!reduced) animate(x, w / 2, { type: "spring", stiffness: 120, damping: 18 });
    else x.set(w / 2);
  }, [modo, x, reduced]);

  const despuesMapa = (
    <MapCanvas escenarioId={antes} hacia={despues} transicionTs={ts} caidaTs={ts} propuestos="escenario" conexiones viewState={vs} onMove={setVs} etiquetas={false} controles={false} />
  );
  const antesMapa = <MapCanvas escenarioId={antes} viewState={vs} onMove={setVs} etiquetas={false} controles={false} />;

  if (modo === "lado")
    return (
      <div className="grid h-full grid-cols-2 gap-2">
        <div className="relative overflow-hidden rounded-card">
          {antesMapa}
          <Etiqueta tipo="antes" className="absolute z-10 left-3 top-3" />
        </div>
        <div className="relative overflow-hidden rounded-card">
          {despuesMapa}
          <Etiqueta tipo="despues" className="absolute z-10 left-3 top-3" />
        </div>
      </div>
    );

  return (
    <div ref={cont} className="relative h-full overflow-hidden rounded-card">
      <div className="absolute inset-0">{antesMapa}</div>
      <motion.div className="absolute inset-0" style={{ clipPath: clip }}>
        {despuesMapa}
      </motion.div>
      <Etiqueta tipo="antes" className="absolute z-10 left-3 top-3" />
      <Etiqueta tipo="despues" className="absolute z-10 right-3 top-3" />
      <motion.div
        drag="x"
        dragConstraints={cont}
        dragElastic={0.04}
        dragMomentum
        dragTransition={{ power: 0.25, timeConstant: 220 }}
        style={{ x }}
        className="absolute inset-y-0 left-0 z-10 flex w-0 cursor-ew-resize justify-center"
        role="slider"
        aria-label="Deslizador de comparación antes/después"
        aria-valuetext="Arrastra para comparar"
        tabIndex={0}
        onKeyDown={(e) => {
          const w = cont.current?.clientWidth ?? 0;
          if (e.key === "ArrowLeft") animate(x, Math.max(0, x.get() - w * 0.08));
          if (e.key === "ArrowRight") animate(x, Math.min(w, x.get() + w * 0.08));
        }}
      >
        <div className="h-full w-[3px] bg-white shadow-[0_0_12px_rgba(16,24,40,.35)]" />
        <div className="absolute z-10 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full border-2 border-white btn-primary-gradient text-white shadow-lift">
          <GripVertical className="size-5" aria-hidden />
        </div>
      </motion.div>
    </div>
  );
}

/* ── resultados ────────────────────────────────────────────────── */
function Reduccion({ ind, i }: { ind: Indicador; i: number }) {
  const d = ind.decimales ?? 0;
  return (
    <motion.div {...entrada(i + 1)} className="rounded-card border border-line bg-white p-4 shadow-panel">
      <p className="text-sm font-medium text-muted">{ind.nombre}</p>
      <motion.p
        className="mt-1 flex items-center gap-1 font-display text-2xl font-extrabold leading-none text-success"
        initial={{ textShadow: "0 0 0 rgba(22,163,74,0)" }}
        animate={{ textShadow: ["0 0 0 rgba(22,163,74,0)", "0 0 22px rgba(22,163,74,.55)", "0 0 0 rgba(22,163,74,0)"] }}
        transition={{ duration: 1.2, delay: 0.4 + i * 0.15 }}
      >
        <motion.span initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3 + i * 0.15, type: "spring", stiffness: 300, damping: 14 }}>
          <ArrowDown className="size-7" strokeWidth={2.5} aria-hidden />
        </motion.span>
        <AnimatedNumber value={ind.reduccionPct} flash={false} duration={0.9} />%
      </motion.p>
      <p className="num mt-2 flex items-center gap-1.5 text-sm text-muted">
        <span className="text-danger">{fmt(ind.antes, d)}</span>
        <ArrowRight className="size-3.5" aria-hidden />
        <span className="font-semibold text-[#15803D]">{fmt(ind.despues, d)}</span>
        <span>{ind.unidad}</span>
      </p>
      <span className="sr-only">Reducción de {ind.reduccionPct} por ciento</span>
    </motion.div>
  );
}

function Hidrograma() {
  const antes = useApp((s) => s.escenarioId);
  const despues = useApp((s) => s.despuesId);
  const ts = useApp((s) => s.comparacionTs);
  const reduced = usePrefersReducedMotion();
  const { data: ha } = useHidrograma(antes);
  const { data: hd } = useHidrograma(despues);
  const data = useMemo(() => ha?.map((p, i) => ({ t: p.t_h, antes: p.caudal_m3s, despues: hd?.[i]?.caudal_m3s ?? null })), [ha, hd]);
  if (!data || !hd) return <Skeleton className="h-full" />;
  return (
    <motion.div
      key={ts}
      className="h-full"
      initial={{ clipPath: reduced ? "inset(0 0 0 0)" : "inset(0 100% 0 0)" }}
      animate={{ clipPath: "inset(0 0% 0 0)" }}
      transition={{ duration: 1.2, ease: "easeInOut" }}
      role="img"
      aria-label="Hidrograma de caudal antes y después de la intervención"
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <defs>
            <linearGradient id="g-antes" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#DC2626" stopOpacity={0.22} />
              <stop offset="1" stopColor="#DC2626" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="g-desp" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#16A34A" stopOpacity={0.28} />
              <stop offset="1" stopColor="#16A34A" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#E5E9F2" vertical={false} />
          <XAxis dataKey="t" type="number" domain={[0, 12]} ticks={[0, 2, 4, 6, 8, 10, 12]} tick={{ fontSize: 11, fill: "#5B6478" }} tickLine={false} axisLine={{ stroke: "#E5E9F2" }} unit=" h" />
          <YAxis tick={{ fontSize: 11, fill: "#5B6478" }} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            formatter={(v: unknown, n: unknown) => [`${fmt(Number(v), 2)} m³/s`, n === "antes" ? "Antes" : "Después"]}
            labelFormatter={(l: unknown) => `t = ${fmt(Number(l), 2)} h`}
            contentStyle={{ borderRadius: 10, border: "1px solid #E5E9F2", fontSize: 12, boxShadow: "0 12px 32px -8px rgba(16,24,40,.15)" }}
          />
          <Legend iconType="plainline" formatter={(v: string) => (v === "antes" ? "Antes" : "Después")} wrapperStyle={{ fontSize: 12 }} />
          <Area dataKey="antes" stroke="#DC2626" strokeWidth={2.2} fill="url(#g-antes)" isAnimationActive={false} />
          <Area dataKey="despues" stroke="#16A34A" strokeWidth={2.2} fill="url(#g-desp)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </motion.div>
  );
}

/* ── vista ─────────────────────────────────────────────────────── */
export default function VistaComparar() {
  const [modo, setModo] = useState<"lado" | "cortina">("cortina");
  const despues = useApp((s) => s.despuesId);
  const comparando = useApp((s) => s.comparando);
  const set = useApp((s) => s.set);
  const comparar = useComparar();
  const q = useComparacion();

  /* al entrar: genera la comparación o repite la animación */
  useEffect(() => {
    const st = useApp.getState();
    if (st.despuesId) st.set({ comparacionTs: performance.now() });
    else if (!st.comparando) comparar.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const principales = q.data?.indicadores.filter((i) => ["area", "profundidad", "evacuacion"].includes(i.clave)) ?? [];

  return (
    <div className="flex h-full gap-4 overflow-y-auto p-4">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <motion.section {...entrada(0)} className="surface flex h-[56%] min-h-[300px] flex-col p-2">
          <div className="flex items-center justify-between px-2 pb-2 pt-1">
            <h2 className="text-base">Mapa comparativo</h2>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => set({ comparacionTs: performance.now() })} disabled={!despues}>
                <RotateCcw aria-hidden /> Repetir animación
              </Button>
              <div role="radiogroup" aria-label="Modo de comparación" className="flex rounded-full border border-line bg-elevated p-0.5 text-sm">
                {(
                  [
                    ["cortina", "Cortina", SplitSquareHorizontal],
                    ["lado", "Lado a lado", Columns2],
                  ] as const
                ).map(([m, l, I]) => (
                  <button key={m} role="radio" aria-checked={modo === m} onClick={() => setModo(m)} className={cn("flex items-center gap-1.5 rounded-full px-3 py-1 font-medium", modo === m ? "bg-white text-accent-fg shadow-sm" : "text-muted hover:text-fg")}>
                    <I className="size-4" strokeWidth={1.75} aria-hidden /> {l}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="relative min-h-0 flex-1">
            <Mapas modo={modo} />
            <Leyenda compacta className="absolute bottom-3 left-3 z-10" />
            {comparando && (
              <div className="glass absolute left-1/2 top-14 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium" role="status">
                <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> Simulando escenario con drenaje propuesto…
              </div>
            )}
          </div>
        </motion.section>

        <div className="grid min-h-[260px] flex-1 grid-cols-[1.25fr_1fr] gap-3">
          <motion.section {...entrada(2)} className="surface flex flex-col p-4">
            <h3 className="mb-1 text-base">Hidrograma</h3>
            <p className="mb-2 text-xs text-muted">Aporte de escorrentía impuesto (m³/s) · no caudal observado</p>
            <div className="min-h-0 flex-1">{despues ? <Hidrograma /> : <Skeleton className="h-full" />}</div>
          </motion.section>
          <motion.section {...entrada(3)} className="surface flex flex-col overflow-hidden p-4">
            <h3 className="mb-2 text-base">Indicadores</h3>
            {q.isError ? (
              <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
            ) : !q.data ? (
              <div className="space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-7" />
                ))}
              </div>
            ) : (
              <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-subtle">
                      <th className="py-1.5 font-medium">Indicador</th>
                      <th className="py-1.5 text-right font-medium">Antes</th>
                      <th className="py-1.5 text-right font-medium">Después</th>
                      <th className="py-1.5 text-right font-medium">Reducción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.indicadores.map((i) => (
                      <tr key={i.clave} className="border-b border-line last:border-0">
                        <td className="py-1.5">
                          {i.nombre} {i.unidad && <span className="text-xs text-subtle">({i.unidad})</span>}
                        </td>
                        <td className="num py-1.5 text-right">{fmt(i.antes, i.decimales ?? 0)}</td>
                        <td className="num py-1.5 text-right">{fmt(i.despues, i.decimales ?? 0)}</td>
                        <td className="num py-1.5 text-right font-semibold text-[#15803D]">−{i.reduccionPct} %</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!!q.data.intervencion?.length && (
                  <div className="mt-3 border-t border-line pt-3">
                    <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                      <Wrench className="size-4 text-accent" strokeWidth={1.75} aria-hidden /> Intervención propuesta
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {q.data.intervencion.map((t) => (
                        <li key={t.tipo} className="flex items-center gap-2 rounded-card border border-line bg-elevated py-1 pl-1 pr-3 text-sm">
                          <span className="grid size-8 place-items-center rounded-[8px] bg-tint">
                            {t.tipo.includes("ventana") ? <IsoLateral className="size-7" /> : <IsoRejilla className="size-7" />}
                          </span>
                          <span>
                            <span className="num font-bold">{t.unidades}</span> <span className="text-muted">{t.tipo.toLowerCase()}</span>
                            {t.dimensiones && <span className="block text-[11px] text-subtle">{t.dimensiones}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </motion.section>
        </div>
      </div>

      <aside className="w-[300px] shrink-0 space-y-3" aria-label="Resultados de la intervención">
        <motion.h2 {...entrada(0)} className="px-1 pt-1 text-md">
          Resultados de la intervención
        </motion.h2>
        {q.data ? (
          principales.map((ind, i) => <Reduccion key={`${ind.clave}-${q.data.despues}`} ind={ind} i={i} />)
        ) : comparando ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-[118px]" />)
        ) : (
          <EmptyState title="Sin comparación" description="Genera el escenario con el drenaje propuesto." action={<Button variant="primary" onClick={() => comparar.mutate()}>Comparar escenarios</Button>} />
        )}
        <p className="px-1 text-xs text-subtle">El escenario “después” incluye las limpiezas y los sumideros propuestos por el agente para la misma lluvia.</p>
      </aside>
    </div>
  );
}
