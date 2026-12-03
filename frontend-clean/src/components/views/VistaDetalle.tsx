import { lazy, Suspense } from "react";
import { motion } from "framer-motion";
import { Box, CloudRain, Feather, MousePointer2 } from "lucide-react";
import { useApp } from "@/lib/store";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { IsoLateral, IsoRejilla } from "@/components/illustrations/Isometricas";
import { cn } from "@/lib/utils";
import type { ParamsSumidero } from "@/components/detail3d/Escena";
import { entrada } from "./VistaMapa";

const Escena = lazy(() => import("@/components/detail3d/Escena"));

/* Capacidad HEC-22 (vertedero) con tirante de diseño 0,12 m */
const cap = (cw: number, P: number) => Math.round(cw * P * 0.12 ** 1.5 * 1000);

const PARAMS: Record<ParamsSumidero["tipo"], ParamsSumidero> = {
  "Rejilla de calzada": { tipo: "Rejilla de calzada", ancho: 0.6, largo: 0.9, profundidad: 1.2, diametro: 0.3, pendiente: 0.02, capacidad_Ls: cap(1.66, 2.1) },
  "Sumidero de ventana": { tipo: "Sumidero de ventana", ancho: 0.6, largo: 1.5, profundidad: 1.1, diametro: 0.25, pendiente: 0.015, capacidad_Ls: cap(1.25, 1.5) },
};

export default function VistaDetalle() {
  const tipo = useApp((s) => s.tipoDetalle);
  const modoLigero = useApp((s) => s.modoLigero);
  const set = useApp((s) => s.set);
  const reduced = usePrefersReducedMotion();
  const p = PARAMS[tipo];
  const animar = !modoLigero && !reduced;

  const filas: [string, string][] = [
    ["Tipo", tipo],
    ["Dimensiones", tipo === "Rejilla de calzada" ? "0,90 × 0,60 m" : "L 1,50 × h 0,15 m"],
    ["Profundidad de cámara", `${p.profundidad.toFixed(2).replace(".", ",")} m`],
    ["Tubería de conexión", `Ø ${Math.round(p.diametro * 1000)} mm`],
    ["Pendiente", `${(p.pendiente * 100).toFixed(1).replace(".", ",")} %`],
    ["Capacidad (HEC-22)", `${p.capacidad_Ls} L/s`],
  ];

  return (
    <div className="flex h-full gap-4 p-4">
      <motion.aside {...entrada(0)} className="surface flex w-[320px] shrink-0 flex-col gap-4 overflow-y-auto p-5" aria-label="Parámetros del sumidero">
        <h2 className="flex items-center gap-2 text-md">
          <span className="grid size-8 place-items-center rounded-[10px] bg-tint text-accent">
            <Box className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </span>
          Sumidero seleccionado
        </h2>
        <div role="radiogroup" aria-label="Tipo de sumidero" className="grid grid-cols-2 gap-2">
          {(["Rejilla de calzada", "Sumidero de ventana"] as const).map((t) => (
            <button
              key={t}
              role="radio"
              aria-checked={tipo === t}
              onClick={() => set({ tipoDetalle: t })}
              className={cn("lift flex flex-col items-center gap-1 rounded-card border p-2 text-xs font-semibold", tipo === t ? "border-accent bg-tint text-accent-fg shadow-glow" : "border-line bg-white text-muted")}
            >
              {t === "Rejilla de calzada" ? <IsoRejilla className="h-12 w-14" /> : <IsoLateral className="h-12 w-14" />}
              {t === "Rejilla de calzada" ? "Rejilla" : "Lateral"}
            </button>
          ))}
        </div>
        <dl className="divide-y divide-line rounded-card border border-line">
          {filas.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <dt className="text-muted">{k}</dt>
              <dd className="num text-right font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
        <label className="flex cursor-pointer items-center justify-between rounded-card border border-line bg-elevated px-3 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <Feather className="size-4 text-muted" strokeWidth={1.75} aria-hidden /> Modo ligero
          </span>
          <Switch checked={modoLigero} onCheckedChange={(c) => set({ modoLigero: c })} aria-label="Modo ligero" />
        </label>
        <p className="text-xs text-subtle">Modelo generado por parámetros, no descargado. El corte muestra la mitad de la cámara para ver el recorrido del agua.</p>
      </motion.aside>

      <motion.section {...entrada(1)} className="relative min-w-0 flex-1 overflow-hidden rounded-panel border border-line bg-gradient-to-b from-[#EAF2FF] to-white shadow-panel" aria-label="Corte 3D del sumidero">
        <Suspense fallback={<Skeleton className="absolute inset-4" />}>
          <Escena params={p} animar={animar} lluvia={animar} />
        </Suspense>
        <div className="glass absolute left-4 top-4 flex items-center gap-3 rounded-full px-3 py-1.5 text-xs text-muted">
          <span className="flex items-center gap-1">
            <MousePointer2 className="size-3.5" aria-hidden /> Arrastra para orbitar
          </span>
          {animar && (
            <span className="flex items-center gap-1">
              <CloudRain className="size-3.5 text-accent" aria-hidden /> Lluvia activa
            </span>
          )}
        </div>
      </motion.section>
    </div>
  );
}
