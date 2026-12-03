import { create } from "zustand";
import type { Accion, Kpis, Recomendacion } from "./types";
import { isMockMode, setMockMode } from "./config";

export type Vista = "mapa" | "diseno" | "comparar" | "detalle" | "agente" | "datos" | "reportes";
export type Seleccion = { kind: "sumidero" | "accion"; id: string } | null;
export interface FlyTarget {
  lon: number;
  lat: number;
  zoom?: number;
  ts: number;
}

interface State {
  vista: Vista;
  sidebarColapsado: boolean;
  demo: boolean;
  modoLigero: boolean;

  /* parámetros de predicción */
  intensidad: number;
  horizonte: number;
  obstruccion: number;

  escenarioId: string | null;
  kpis: Kpis | null;
  simulando: boolean;
  prediccionTs: number; // dispara la animación de "florecer"

  /* agente */
  rec: Recomendacion | null;
  analizando: boolean;
  aprobacion: { aprobadoPor: string; pdfUrl: string | null; enviadoTelegram: boolean } | null;
  calculoAccionId: string | null;

  /* comparación */
  despuesId: string | null;
  comparando: boolean;
  comparacionTs: number;

  /* mapa */
  mapa3D: boolean;
  seleccion: Seleccion;
  rebote: { id: string; ts: number } | null;
  fly: FlyTarget | null;
  horaTormenta: number | null; // reproducción (h) o null = máximo

  /* detalle 3D */
  tipoDetalle: "Rejilla de calzada" | "Sumidero de ventana";

  set: (p: Partial<State>) => void;
  setDemo: (on: boolean) => void;
  setRec: (r: Recomendacion | null) => void;
  actualizarAccion: (a: Accion) => void;
  volarA: (t: Omit<FlyTarget, "ts">) => void;
  rebotar: (id: string) => void;
}

export const useApp = create<State>((set) => ({
  vista: "agente",
  sidebarColapsado: false,
  demo: isMockMode(),
  modoLigero: false,

  intensidad: 82,
  horizonte: 1,
  obstruccion: 45,

  escenarioId: null,
  kpis: null,
  simulando: false,
  prediccionTs: 0,

  rec: null,
  analizando: false,
  aprobacion: null,
  calculoAccionId: null,

  despuesId: null,
  comparando: false,
  comparacionTs: 0,

  mapa3D: false,
  seleccion: null,
  rebote: null,
  fly: null,
  horaTormenta: null,

  tipoDetalle: "Rejilla de calzada",

  set: (p) => set(p),
  setDemo: (on) => {
    setMockMode(on);
    set({ demo: isMockMode(), escenarioId: null, kpis: null, rec: null, aprobacion: null, despuesId: null, seleccion: null });
  },
  setRec: (rec) => set({ rec, aprobacion: null, despuesId: null }),
  actualizarAccion: (a) =>
    set((s) => (s.rec ? { rec: { ...s.rec, acciones: s.rec.acciones.map((x) => (x.id === a.id ? a : x)) }, despuesId: null } : {})),
  volarA: (t) => set({ fly: { ...t, ts: Date.now() } }),
  rebotar: (id) => set({ rebote: { id, ts: performance.now() } }),
}));
