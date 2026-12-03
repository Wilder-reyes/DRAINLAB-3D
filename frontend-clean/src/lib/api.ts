/* Cliente de la API de DRAINLAB 3D. Contrato fijo (ver types.ts).
   Si el modo demo está activo, cada llamada se resuelve con mocks.ts. */

import { API_URL, isMockMode } from "./config";
import { mockApi } from "./mocks";
import type {
  Accion,
  AprobarResponse,
  Calculo,
  EditarAccionRequest,
  Pronostico,
  Recomendacion,
  SectoresGeo,
  SimularRequest,
  SimularResponse,
  SumiderosGeo,
  Hidrograma,
  Comparacion,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", Accept: "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError("No se pudo conectar con el servidor");
  }
  if (!res.ok) {
    let detalle = res.statusText;
    try {
      const body = await res.json();
      detalle = body.detail ?? body.message ?? detalle;
    } catch {
      /* cuerpo no JSON */
    }
    throw new ApiError(typeof detalle === "string" ? detalle : `Error ${res.status}`, res.status);
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  pronostico: (): Promise<Pronostico> => (isMockMode() ? mockApi.pronostico() : http("/api/pronostico")),

  simular: (req: SimularRequest): Promise<SimularResponse> =>
    isMockMode() ? mockApi.simular(req) : http("/api/escenarios/simular", json(req)),

  sectores: (escenarioId: string): Promise<SectoresGeo> =>
    isMockMode() ? mockApi.sectores(escenarioId) : http(`/api/escenarios/${encodeURIComponent(escenarioId)}/sectores`),

  sumideros: (escenarioId?: string | null): Promise<SumiderosGeo> =>
    isMockMode()
      ? mockApi.sumideros(escenarioId)
      : http(`/api/sumideros${escenarioId ? `?escenarioId=${encodeURIComponent(escenarioId)}` : ""}`),

  hidrograma: (escenarioId: string): Promise<Hidrograma> =>
    isMockMode() ? mockApi.hidrograma(escenarioId) : http(`/api/escenarios/${encodeURIComponent(escenarioId)}/hidrograma`),

  comparacion: (antes: string, despues: string): Promise<Comparacion> =>
    isMockMode()
      ? mockApi.comparacion(antes, despues)
      : http(`/api/comparacion?antes=${encodeURIComponent(antes)}&despues=${encodeURIComponent(despues)}`),

  analizar: (escenarioId: string): Promise<Recomendacion> =>
    isMockMode() ? mockApi.analizar(escenarioId) : http("/api/agente/analizar", json({ escenarioId })),

  calculo: (id: string): Promise<Calculo> =>
    isMockMode() ? mockApi.calculo(id) : http(`/api/calculos/${encodeURIComponent(id)}`),

  editarAccion: (recId: string, accionId: string, body: EditarAccionRequest): Promise<Accion> =>
    isMockMode()
      ? mockApi.editarAccion(recId, accionId, body)
      : http(`/api/recomendaciones/${encodeURIComponent(recId)}/acciones/${encodeURIComponent(accionId)}`, {
          method: "PUT",
          body: JSON.stringify(body),
        }),

  aprobar: (recId: string, aprobadoPor: string): Promise<AprobarResponse> =>
    isMockMode()
      ? mockApi.aprobar(recId, aprobadoPor)
      : http(`/api/recomendaciones/${encodeURIComponent(recId)}/aprobar`, json({ aprobadoPor })),
};

/** Devuelve la URL absoluta del PDF (el backend puede devolver una ruta relativa). */
export function resolverPdfUrl(url: string) {
  if (/^(blob:|https?:|data:)/.test(url)) return url;
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}
