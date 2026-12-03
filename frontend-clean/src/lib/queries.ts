import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "./api";
import { useApp } from "./store";
import { kpisDe, trDesdeIntensidad } from "./mocks";
import type { SimularRequest } from "./types";

export const qk = {
  sectores: (id: string | null) => ["sectores", id] as const,
  sumideros: (id: string | null) => ["sumideros", id] as const,
  hidrograma: (id: string | null) => ["hidrograma", id] as const,
  comparacion: (a: string | null, d: string | null) => ["comparacion", a, d] as const,
  calculo: (id: string | null) => ["calculo", id] as const,
};

export function useSectores(id?: string | null) {
  const actual = useApp((s) => s.escenarioId);
  const esc = id === undefined ? actual : id;
  return useQuery({ queryKey: qk.sectores(esc), queryFn: () => api.sectores(esc!), enabled: !!esc, staleTime: Infinity });
}

export function useSumideros(id?: string | null) {
  const actual = useApp((s) => s.escenarioId);
  const esc = id === undefined ? actual : id;
  const demo = useApp((s) => s.demo);
  return useQuery({ queryKey: [...qk.sumideros(esc), demo], queryFn: () => api.sumideros(esc), staleTime: Infinity });
}

export function useHidrograma(id: string | null) {
  return useQuery({ queryKey: qk.hidrograma(id), queryFn: () => api.hidrograma(id!), enabled: !!id, staleTime: Infinity });
}

export function useComparacion() {
  const a = useApp((s) => s.escenarioId);
  const d = useApp((s) => s.despuesId);
  return useQuery({ queryKey: qk.comparacion(a, d), queryFn: () => api.comparacion(a!, d!), enabled: !!a && !!d, staleTime: Infinity });
}

export function useCalculo(id: string | null, version: unknown) {
  return useQuery({ queryKey: [...qk.calculo(id), version], queryFn: () => api.calculo(id!), enabled: !!id });
}

/** Petición de simulación a partir de los parámetros de la vista de predicción. */
export function peticionActual(extra?: Partial<SimularRequest>): SimularRequest {
  const { intensidad, horizonte, obstruccion } = useApp.getState();
  return {
    tipo: "DISENO",
    tr: trDesdeIntensidad(intensidad),
    duracionMin: Math.round(Math.min(horizonte, 6) * 60),
    estadoSumideros: "ACTUAL",
    intensidad_mmh: intensidad,
    horizonte_h: horizonte,
    obstruccionPct: obstruccion,
    ...extra,
  };
}

async function simularYPrecargar(qc: QueryClient, req: SimularRequest) {
  const r = await api.simular(req);
  const [sectores] = await Promise.all([
    qc.fetchQuery({ queryKey: qk.sectores(r.escenarioId), queryFn: () => api.sectores(r.escenarioId), staleTime: Infinity }),
    qc.prefetchQuery({ queryKey: qk.hidrograma(r.escenarioId), queryFn: () => api.hidrograma(r.escenarioId), staleTime: Infinity }),
  ]);
  return { ...r, resumen: r.resumen ?? kpisDe(sectores.features.map((f) => f.properties)) };
}

export function usePrediccion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      useApp.getState().set({ simulando: true });
      return simularYPrecargar(qc, peticionActual());
    },
    onSuccess: (r) => {
      useApp.getState().set({
        escenarioId: r.escenarioId,
        kpis: r.resumen,
        rec: null,
        aprobacion: null,
        despuesId: null,
        horaTormenta: null,
        prediccionTs: performance.now(),
      });
    },
    onError: (e: Error) => toast.error("No se pudo ejecutar la predicción", { description: e.message }),
    onSettled: () => useApp.getState().set({ simulando: false }),
  });
}

export function useAnalizar() {
  return useMutation({
    mutationFn: (escenarioId: string) => api.analizar(escenarioId),
    onMutate: () => useApp.getState().set({ analizando: true, rec: null, aprobacion: null, despuesId: null }),
    onSuccess: (rec) => useApp.getState().setRec(rec),
    onError: (e: Error) => toast.error("El agente no pudo completar el análisis", { description: e.message }),
    onSettled: () => useApp.getState().set({ analizando: false }),
  });
}

/** Asegura escenario + recomendación y simula el escenario "después" con la intervención. */
export function useComparar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const st = useApp.getState;
      st().set({ comparando: true });
      let escenarioId = st().escenarioId;
      if (!escenarioId) {
        const r = await simularYPrecargar(qc, peticionActual());
        escenarioId = r.escenarioId;
        st().set({ escenarioId, kpis: r.resumen, prediccionTs: performance.now() });
      }
      let rec = st().rec;
      if (!rec) {
        rec = await api.analizar(escenarioId);
        st().setRec(rec);
      }
      const d = await simularYPrecargar(qc, peticionActual({ estadoSumideros: "CON_INTERVENCION", recomendacionId: rec.recomendacionId }));
      await qc.prefetchQuery({ queryKey: qk.sumideros(d.escenarioId), queryFn: () => api.sumideros(d.escenarioId) });
      return d.escenarioId;
    },
    onSuccess: (id) => useApp.getState().set({ despuesId: id, comparacionTs: performance.now() }),
    onError: (e: Error) => toast.error("No se pudo comparar los escenarios", { description: e.message }),
    onSettled: () => useApp.getState().set({ comparando: false }),
  });
}

export function useEditarAccion() {
  return useMutation({
    mutationFn: (v: { recId: string; accionId: string; body: Parameters<typeof api.editarAccion>[2] }) =>
      api.editarAccion(v.recId, v.accionId, v.body),
    onSuccess: (a) => useApp.getState().actualizarAccion(a),
    onError: (e: Error) => toast.error("No se pudo recalcular la acción", { description: e.message }),
  });
}

export function useAprobar() {
  return useMutation({
    mutationFn: (v: { recId: string; aprobadoPor: string }) => api.aprobar(v.recId, v.aprobadoPor),
    onSuccess: (r, v) => {
      useApp.getState().set({ aprobacion: { aprobadoPor: v.aprobadoPor, pdfUrl: r.pdfUrl, enviadoTelegram: r.enviadoTelegram } });
      if (r.enviadoTelegram) toast.success("Alerta enviada por Telegram", { description: `Aprobado por ${v.aprobadoPor}` });
      else toast.warning("Aprobado, pero la alerta no se envió", { description: "Revise la configuración del bot de Telegram." });
    },
    onError: (e: Error) => toast.error("No se pudo aprobar", { description: e.message }),
  });
}
