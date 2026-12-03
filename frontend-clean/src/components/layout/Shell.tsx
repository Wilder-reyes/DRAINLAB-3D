import { useState } from "react";
import { motion } from "framer-motion";
import {
  Bot,
  Box,
  Check,
  ChevronDown,
  Database,
  FileText,
  GitCompareArrows,
  Map as MapIcon,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  PencilRuler,
  FlaskConical,
  Feather,
} from "lucide-react";
import { useApp, type Vista } from "@/lib/store";
import { Badge } from "@/components/ui/badge";
import { Tip } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { trDesdeIntensidad } from "@/lib/mocks";
import { usePrediccion } from "@/lib/queries";
import { SiluetaPiura } from "@/components/illustrations/Isometricas";

export const VISTAS: { id: Vista; label: string; icon: typeof MapIcon; titulo: string }[] = [
  { id: "mapa", label: "Mapa y predicción", icon: MapIcon, titulo: "Mapa y predicción" },
  { id: "diseno", label: "Diseño de sumideros", icon: PencilRuler, titulo: "Diseño de sumideros" },
  { id: "comparar", label: "Comparar escenarios", icon: GitCompareArrows, titulo: "Comparar escenarios" },
  { id: "detalle", label: "Detalle 3D", icon: Box, titulo: "Detalle 3D del sumidero" },
  { id: "agente", label: "Agente IA", icon: Bot, titulo: "Agente IA" },
  { id: "datos", label: "Datos y fuentes", icon: Database, titulo: "Datos y fuentes" },
  { id: "reportes", label: "Reportes", icon: FileText, titulo: "Reportes" },
];

export function Logo({ compacto }: { compacto?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden>
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2563EB" />
            <stop offset="1" stopColor="#06B6D4" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#lg)" />
        <path d="M16 6c3.9 4.8 6.5 8.3 6.5 11.4a6.5 6.5 0 0 1-13 0C9.5 14.3 12.1 10.8 16 6z" fill="#fff" />
        <path d="M7 24.5c1.8-1.2 3.6-1.2 5.4 0s3.6 1.2 5.4 0 3.6-1.2 5.4 0" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity=".85" />
      </svg>
      {!compacto && (
        <div className="flex items-center gap-2">
          <span className="font-display text-md font-bold tracking-tight">
            DRAINLAB <span className="text-gradient">3D</span>
          </span>
          <span className="rounded-full border border-line bg-surface px-1.5 text-[11px] font-semibold text-muted">v0.73-candidate</span>
        </div>
      )}
    </div>
  );
}

const PRESETS = [2, 5, 10, 25, 50].map((tr) => ({ tr, i: Math.round(41 * tr ** 0.3) }));

function SelectorEscenario() {
  const [open, setOpen] = useState(false);
  const intensidad = useApp((s) => s.intensidad);
  const set = useApp((s) => s.set);
  const pred = usePrediccion();
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="flex h-9 items-center gap-2 rounded-btn border border-line bg-surface px-3 text-sm font-medium shadow-sm hover:border-accent/40"
      >
        <span className="size-2 rounded-full bg-accent" aria-hidden />
        <span className="num">
          {intensidad} mm/h · TR {trDesdeIntensidad(intensidad)} años
        </span>
        <ChevronDown className="size-4 text-muted" strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden />
          <motion.ul
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            role="listbox"
            className="absolute right-0 top-11 z-50 w-56 rounded-card border border-line bg-surface p-1 shadow-lift"
          >
            {PRESETS.map((p) => (
              <li key={p.tr}>
                <button
                  role="option"
                  aria-selected={p.i === intensidad}
                  onClick={() => {
                    set({ intensidad: p.i });
                    setOpen(false);
                    pred.mutate();
                  }}
                  className={cn("flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-sm hover:bg-tint", p.i === intensidad && "bg-tint font-semibold text-accent-fg")}
                >
                  <span>TR {p.tr} años</span>
                  <span className="num text-muted">{p.i} mm/h</span>
                </button>
              </li>
            ))}
          </motion.ul>
        </>
      )}
    </div>
  );
}

export function Header() {
  const vista = useApp((s) => s.vista);
  const demo = useApp((s) => s.demo);
  const titulo = VISTAS.find((v) => v.id === vista)?.titulo;
  return (
    <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line bg-surface px-5 agent-header">
      <Logo />
      <div className="h-7 w-px bg-line" aria-hidden />
      <h1 className="truncate text-md font-semibold">{titulo}</h1>
      <div className="ml-auto flex items-center gap-2.5">
        <span className="hidden items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1 text-sm text-muted xl:flex">
          <MapPin className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden />
          Piura, Perú
        </span>
        <span className="flex items-center gap-2 rounded-full border border-line bg-elevated px-3 py-1 text-sm font-medium text-muted" role="status">
          <span className="size-2 rounded-full bg-accent" aria-hidden />
          Fuentes bajo consulta
        </span>
        {vista !== "agente" && <SelectorEscenario />}
        {demo && (
          <Tip label="Modo demo: datos simulados con el mismo contrato de la API">
            <Badge variant="amber" className="h-7 rounded-full px-2.5">
              <FlaskConical aria-hidden /> Datos de prueba
            </Badge>
          </Tip>
        )}
        <Tip label="Ing. Responsable">
          <span className="grid size-9 place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 text-sm font-semibold text-white" aria-label="Usuario: Ing. Responsable">
            IR
          </span>
        </Tip>
      </div>
    </header>
  );
}

export function Sidebar() {
  const vista = useApp((s) => s.vista);
  const col = useApp((s) => s.sidebarColapsado);
  const modoLigero = useApp((s) => s.modoLigero);
  const set = useApp((s) => s.set);
  return (
    <nav aria-label="Navegación principal" className={cn("agent-nav flex shrink-0 flex-col border-r border-line bg-surface/70 py-4 transition-[width] duration-200", col ? "w-[68px] px-2" : "w-[232px] px-3")}>
      <ul className="space-y-1">
        {VISTAS.map((v) => {
          const Icon = v.icon;
          const activo = vista === v.id;
          const item = (
            <button
              onClick={() => set({ vista: v.id })}
              aria-current={activo ? "page" : undefined}
              className={cn(
                "relative flex h-10 w-full items-center gap-3 rounded-btn px-2.5 text-sm font-medium transition-colors",
                activo ? "bg-gradient-to-r from-accent/12 to-accent-2/[0.06] text-accent-fg" : "text-muted hover:bg-tint/70 hover:text-fg",
                col && "justify-center px-0",
              )}
            >
              {activo && <motion.span layoutId="nav-ind" className="absolute -left-3 top-2 h-6 w-[3px] rounded-r-full btn-primary-gradient" />}
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-[8px]", activo ? "bg-white text-accent shadow-sm" : "bg-tint text-accent/80")}>
                <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
              </span>
              {!col && <span className="agent-nav-label truncate">{v.label}</span>}
            </button>
          );
          return <li key={v.id}>{col ? <Tip label={v.label} side="right">{item}</Tip> : item}</li>;
        })}
      </ul>
      <div className="mt-auto space-y-3">
        {!col && (
          <>
            <label className="flex cursor-pointer items-center justify-between rounded-btn px-2.5 py-2 text-sm text-muted hover:bg-tint/60">
              <span className="flex items-center gap-2">
                <Feather className="size-4" strokeWidth={1.75} aria-hidden /> Modo ligero
              </span>
              <Switch checked={modoLigero} onCheckedChange={(c) => set({ modoLigero: c })} aria-label="Modo ligero: desactiva lluvia y animaciones 3D" />
            </label>
            <div className="relative overflow-hidden rounded-card border border-line bg-gradient-to-br from-tint to-white p-3">
              <SiluetaPiura className="absolute -right-3 -top-1 h-20 w-28 opacity-90" />
              <p className="relative text-xs font-semibold uppercase tracking-wider text-accent-fg">Caso de estudio</p>
              <p className="relative mt-6 font-display text-md font-semibold">Región Piura</p>
              <p className="relative text-xs text-muted">Ámbito regional · análisis por ubicación</p>
            </div>
          </>
        )}
        <button
          onClick={() => set({ sidebarColapsado: !col })}
          className={cn("flex h-9 w-full items-center gap-2 rounded-btn px-2.5 text-sm text-muted hover:bg-tint/60 hover:text-fg", col && "justify-center px-0")}
          aria-label={col ? "Expandir menú" : "Contraer menú"}
        >
          {col ? <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} /> : <PanelLeftClose className="size-[18px]" strokeWidth={1.75} />}
          {!col && "Contraer"}
        </button>
      </div>
    </nav>
  );
}

const PASOS: { n: number; label: string; vista: Vista }[] = [
  { n: 1, label: "Zona", vista: "mapa" },
  { n: 2, label: "Lluvia", vista: "mapa" },
  { n: 3, label: "Predicción", vista: "mapa" },
  { n: 4, label: "Diseño", vista: "diseno" },
  { n: 5, label: "Comparación", vista: "comparar" },
];

export function Stepper() {
  const escenarioId = useApp((s) => s.escenarioId);
  const rec = useApp((s) => s.rec);
  const despuesId = useApp((s) => s.despuesId);
  const vista = useApp((s) => s.vista);
  const set = useApp((s) => s.set);
  const hechos = [true, !!escenarioId, !!escenarioId, !!rec, !!despuesId];
  const actual = hechos.findIndex((h) => !h);
  return (
    <ol className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface/60 px-5" aria-label="Progreso del flujo">
      {PASOS.map((p, i) => {
        const hecho = hechos[i];
        const enCurso = i === actual || (actual === -1 && p.vista === vista && i === 4);
        return (
          <li key={p.n} className="flex flex-1 items-center gap-2 last:flex-none">
            <button onClick={() => set({ vista: p.vista })} className="flex items-center gap-2 rounded-full pr-2 text-sm" aria-current={enCurso ? "step" : undefined}>
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full border text-xs font-semibold transition-colors",
                  hecho ? "border-transparent btn-primary-gradient text-white" : enCurso ? "border-accent bg-white text-accent-fg" : "border-line bg-white text-subtle",
                )}
              >
                {hecho ? (
                  <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                    <motion.path d="M3.5 8.5l3 3 6-7" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: i * 0.05 }} />
                  </svg>
                ) : (
                  p.n
                )}
              </span>
              <span className={cn("font-medium", hecho || enCurso ? "text-fg" : "text-subtle")}>{p.label}</span>
              <span className="sr-only">{hecho ? "completado" : enCurso ? "en curso" : "pendiente"}</span>
            </button>
            {i < PASOS.length - 1 && (
              <span className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                <motion.span className="absolute inset-y-0 left-0 btn-primary-gradient" initial={false} animate={{ width: hechos[i + 1] ? "100%" : "0%" }} transition={{ duration: 0.5, ease: "easeOut" }} />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export { Check };
