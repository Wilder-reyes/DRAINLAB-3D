/* Contrato de la API de DRAINLAB 3D.
   Los endpoints y campos obligatorios vienen del documento de contrato; los campos
   marcados como opcionales (?) son extras que el frontend aprovecha si existen. */

export type NivelRiesgo = "BAJO" | "MEDIO" | "ALTO" | "CRITICO";
export type EstadoSumideros = "ACTUAL" | "LIMPIOS" | "CON_INTERVENCION";
export type TipoEscenario = "PRONOSTICO" | "DISENO";
export type TipoAccion = "LIMPIAR" | "CONSTRUIR";

/* GET /api/pronostico */
export interface Pronostico {
  fuente: string; // "Open-Meteo"
  generadoEn: string; // ISO
  umbral_mmh: number;
  horas: { hora: string; mm: number }[]; // 48 elementos, ISO + mm/h
  alerta: {
    activa: boolean;
    mensaje: string;
    horasHasta?: number;
    intensidadMax_mmh?: number;
  };
}

/* POST /api/escenarios/simular */
export interface SimularRequest {
  tipo: TipoEscenario;
  tr?: number;
  duracionMin?: number;
  estadoSumideros: EstadoSumideros;
  /** obligatorio si estadoSumideros = "CON_INTERVENCION" */
  recomendacionId?: string;
  /* extensiones opcionales de la vista de predicción */
  intensidad_mmh?: number;
  horizonte_h?: number;
  obstruccionPct?: number;
}
export interface SimularResponse {
  escenarioId: string;
  resumen?: Kpis;
}

export interface Kpis {
  sectoresCriticos: number;
  areaAfectada_km2: number;
  volumen_m3: number;
}

/* GeoJSON */
export interface Feature<G, P> {
  type: "Feature";
  id?: string | number;
  geometry: G;
  properties: P;
}
export interface FeatureCollection<G, P> {
  type: "FeatureCollection";
  features: Feature<G, P>[];
}
export interface Polygon {
  type: "Polygon";
  coordinates: number[][][];
}
export interface Point {
  type: "Point";
  coordinates: number[];
}

/* GET /api/escenarios/{id}/sectores */
export interface SectorProps {
  id: string;
  nombre: string;
  distrito: string;
  riesgo: number; // 0–1
  nivel: NivelRiesgo;
  profundidad_m: number;
  volumen_m3: number;
  area_km2?: number;
}
export type SectoresGeo = FeatureCollection<Polygon, SectorProps>;

/* GET /api/sumideros?escenarioId= */
export interface SumideroProps {
  id: string;
  tipo: string; // ej. "Rejilla de calzada"
  estado: string; // "OPERATIVO" | "OBSTRUIDO" | "PROPUESTO" …
  obstruccion: number; // 0–1
  capacidadTeorica_m3s: number;
  capacidadEfectiva_m3s: number;
  sectorId: string;
  esPrueba: boolean;
}
export type SumiderosGeo = FeatureCollection<Point, SumideroProps>;

/* POST /api/agente/analizar */
export interface Accion {
  id: string;
  tipo: TipoAccion;
  prioridad: 1 | 2 | 3 | 4 | 5;
  sectorId: string;
  sectorNombre: string;
  distrito?: string;
  justificacion: string;
  ubicacion: [number, number]; // [lon, lat]
  sumideroId?: string;
  obstruccion?: number; // 0–1 (LIMPIAR: obstrucción actual)
  cantidad?: number; // CONSTRUIR
  tipoSumidero?: string;
  dimensiones?: string; // ej. "0,90 × 0,60 m"
  capacidadGanada_m3s: number;
  reduccionVolumen_m3: number;
  costoEstimado_PEN?: number;
  calculoId: string;
}
export interface Recomendacion {
  recomendacionId: string;
  resumen: string;
  acciones: Accion[];
}

/* GET /api/calculos/{id} */
export interface Calculo {
  nombre: string;
  formula_latex: string;
  entradas: { variable: string; valor: number | string; unidad: string; descripcion?: string }[];
  supuestos: string[];
  resultado: number;
  unidad: string;
  fuente: string;
}

/* PUT /api/recomendaciones/{id}/acciones/{accionId} */
export interface EditarAccionRequest {
  obstruccion?: number;
  cantidad?: number;
  tipoSumidero?: string;
}

/* POST /api/recomendaciones/{id}/aprobar */
export interface AprobarResponse {
  enviadoTelegram: boolean;
  pdfUrl: string | null;
}

/* GET /api/escenarios/{id}/hidrograma */
export type Hidrograma = { t_h: number; caudal_m3s: number }[];

/* GET /api/comparacion?antes=&despues= */
export interface Indicador {
  clave: string;
  nombre: string;
  unidad: string;
  antes: number;
  despues: number;
  reduccionPct: number;
  decimales?: number;
}
export interface Comparacion {
  antes: string;
  despues: string;
  indicadores: Indicador[];
  intervencion?: { tipo: string; unidades: number; dimensiones?: string }[];
}
