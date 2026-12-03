/* Datos simulados locales con el MISMO contrato que la API real.
   Sirven para desarrollar en paralelo al backend y como respaldo durante la demo.
   El modelo es deliberadamente simple pero coherente: curva IDF → lámina →
   profundidad por sector, y capacidad de sumideros con la ecuación de vertedero de HEC-22. */

import type {
  Accion,
  AprobarResponse,
  Calculo,
  EditarAccionRequest,
  Kpis,
  NivelRiesgo,
  Pronostico,
  Recomendacion,
  SectoresGeo,
  SimularRequest,
  SimularResponse,
  SumiderosGeo,
  SumideroProps,
  SectorProps,
  Hidrograma,
  Comparacion,
  Indicador,
} from "./types";
import { generarPdfRecomendacion } from "./pdf";
import { sleep } from "./utils";

/* ── utilidades deterministas ─────────────────────────────────────── */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const latency = (min = 250, max = 650) => sleep(min + Math.random() * (max - min));
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/* ── parámetros hidráulicos (HEC-22, SI) ──────────────────────────── */
const CW_REJILLA = 1.66; // coef. de vertedero para rejillas en punto bajo (SI)
const CW_VENTANA = 1.25; // coef. de vertedero para sumidero de ventana (SI)
const D_DISENO = 0.12; // tirante de diseño sobre la rejilla (m)
const TIPOS = {
  "Rejilla de calzada": { cw: CW_REJILLA, P: 2.1, desc: "Perímetro mojado de la rejilla 0,90 × 0,60 m (un lado contra bordillo)", dim: "0,90 × 0,60 m" },
  "Sumidero de ventana": { cw: CW_VENTANA, P: 1.5, desc: "Longitud de la abertura en bordillo", dim: "L 1,50 × h 0,15 m" },
} as const;
type TipoSumidero = keyof typeof TIPOS;
const capacidad = (tipo: TipoSumidero) => TIPOS[tipo].cw * TIPOS[tipo].P * D_DISENO ** 1.5;

/* ── sectores base ────────────────────────────────────────────────── */
interface SectorBase {
  id: string;
  nombre: string;
  distrito: string;
  centro: [number, number];
  anillo: number[][];
  susceptibilidad: number; // 0–1, topografía + impermeabilización
  area_km2: number;
}

const DISTRITOS_DEF: { distrito: string; origen: [number, number]; nombres: string[]; hotspots: string[] }[] = [
  {
    distrito: "Piura",
    origen: [-80.648, -5.178],
    nombres: [
      "Centro Histórico", "Buenos Aires", "Santa Isabel", "Los Algarrobos", "San Martín",
      "Pachitea", "Bello Horizonte", "El Chilcal", "Santa Ana", "Ignacio Merino",
    ],
    hotspots: ["El Chilcal", "Pachitea", "San Martín"],
  },
  {
    distrito: "Castilla",
    origen: [-80.616, -5.184],
    nombres: ["Miraflores", "Tácala", "El Bosque", "Campo Polo", "La Primavera", "Talarita", "Cossío del Pomar", "Chiclayito"],
    hotspots: ["Tácala", "Chiclayito", "Campo Polo"],
  },
  {
    distrito: "Veintiséis de Octubre",
    origen: [-80.676, -5.168],
    nombres: ["Los Polvorines", "Nueva Esperanza", "Santa Rosa", "Micaela Bastidas", "Villa Perú Canadá", "Los Ángeles", "Consuelo de Velasco"],
    hotspots: ["Nueva Esperanza", "Micaela Bastidas"],
  },
];

const R = 0.0042; // radio del hexágono (~470 m)
const DX = R * Math.sqrt(3) * 1.04;
const DY = R * 1.5 * 1.04;

function construirSectores(): SectorBase[] {
  const rnd = mulberry32(20261201);
  const out: SectorBase[] = [];
  DISTRITOS_DEF.forEach((d, di) => {
    const cols = d.distrito === "Castilla" ? 3 : 4;
    d.nombres.forEach((nombre, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const cx = d.origen[0] + col * DX + (row % 2 ? DX / 2 : 0);
      const cy = d.origen[1] - row * DY;
      const anillo: number[][] = [];
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k + Math.PI / 6;
        const r = R * (0.86 + rnd() * 0.1);
        anillo.push([round(cx + r * Math.cos(a), 6), round(cy + r * Math.sin(a), 6)]);
      }
      anillo.push(anillo[0]);
      const hot = d.hotspots.includes(nombre);
      out.push({
        id: `S-${di + 1}${String(i + 1).padStart(2, "0")}`,
        nombre,
        distrito: d.distrito,
        centro: [cx, cy],
        anillo,
        susceptibilidad: round(hot ? 0.82 + rnd() * 0.18 : 0.25 + rnd() * 0.5, 3),
        area_km2: round(2.598 * (R * 111.32) ** 2 * 0.92, 3),
      });
    });
  });
  return out;
}

const SECTORES = construirSectores();

/* ── inventario de sumideros ──────────────────────────────────────── */
interface SumideroBase extends SumideroProps {
  pos: [number, number];
  tipoKey: TipoSumidero;
}

function construirSumideros(): SumideroBase[] {
  const rnd = mulberry32(777);
  const out: SumideroBase[] = [];
  let n = 1;
  for (const s of SECTORES) {
    const count = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < count; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = R * (0.15 + rnd() * 0.5);
      const tipoKey: TipoSumidero = rnd() > 0.35 ? "Rejilla de calzada" : "Sumidero de ventana";
      const base = s.susceptibilidad > 0.8 ? 0.35 : 0.05;
      const obstruccion = round(Math.min(0.92, base + rnd() * 0.55), 2);
      const capT = capacidad(tipoKey);
      out.push({
        id: `SUM-${String(n++).padStart(3, "0")}`,
        tipo: tipoKey,
        tipoKey,
        estado: obstruccion >= 0.4 ? "OBSTRUIDO" : "OPERATIVO",
        obstruccion,
        capacidadTeorica_m3s: round(capT, 3),
        capacidadEfectiva_m3s: round(capT * (1 - obstruccion), 3),
        sectorId: s.id,
        esPrueba: true,
        pos: [round(s.centro[0] + dist * Math.cos(ang), 6), round(s.centro[1] + dist * Math.sin(ang), 6)],
      });
    }
  }
  return out;
}

const SUMIDEROS = construirSumideros();

/* ── pronóstico ───────────────────────────────────────────────────── */
function construirPronostico(): Pronostico {
  const ahora = new Date();
  ahora.setMinutes(0, 0, 0);
  const rnd = mulberry32(48);
  const horas = Array.from({ length: 48 }, (_, h) => {
    const pico = 18 * Math.exp(-((h - 14) ** 2) / 5.5);
    const segunda = 7 * Math.exp(-((h - 33) ** 2) / 8);
    const ruido = h > 6 ? rnd() * 0.8 : 0;
    const mm = Math.max(0, pico + segunda + ruido - 0.6);
    return { hora: new Date(ahora.getTime() + h * 3_600_000).toISOString(), mm: round(mm, 1) };
  });
  return {
    fuente: "Open-Meteo",
    generadoEn: new Date().toISOString(),
    umbral_mmh: 10,
    horas,
    alerta: { activa: true, mensaje: "Lluvia fuerte en 14 h · 18 mm/h", horasHasta: 14, intensidadMax_mmh: 18 },
  };
}

/* ── modelo de simulación ─────────────────────────────────────────── */
/** IDF simplificada calibrada para Piura (orden de magnitud): I [mm/h] */
const idf = (tr: number, duracionMin: number) => (41 * tr ** 0.3) / (duracionMin / 60) ** 0.55;
/** TR aproximado (años) para una intensidad de 1 h — inversa de la IDF */
export const trDesdeIntensidad = (i: number) => Math.max(1, Math.round((i / 41) ** (1 / 0.3)));

const nivelDe = (d: number): NivelRiesgo => (d >= 0.5 ? "CRITICO" : d >= 0.3 ? "ALTO" : d >= 0.15 ? "MEDIO" : "BAJO");

interface Escenario {
  id: string;
  req: SimularRequest;
  lamina_mm: number;
  duracion_s: number;
  intensidad: number;
  sectores: SectorProps[];
  sumideros: SumideroBase[];
}
const escenarios = new Map<string, Escenario>();
const recomendaciones = new Map<string, { escenarioId: string; acciones: Accion[]; resumen: string }>();

function simularSectores(req: SimularRequest, sumideros: SumideroBase[], extra: Map<string, number> = new Map()) {
  let intensidad: number;
  let duracionMin: number;
  let lamina: number | undefined = undefined;
  if (req.intensidad_mmh !== undefined) {
    // vista de predicción: intensidad pico + horizonte (lámina acumulada que satura)
    intensidad = req.intensidad_mmh;
    const h = req.horizonte_h ?? 1;
    duracionMin = Math.round(Math.min(h, 6) * 60);
    lamina = intensidad * 0.72 * 1.6 * (1 - Math.exp(-h / 1.6));
  } else if (req.tipo === "DISENO") {
    duracionMin = req.duracionMin ?? 60;
    intensidad = idf(req.tr ?? 10, duracionMin);
  } else {
    intensidad = 18;
    duracionMin = 240;
  }
  lamina ??= intensidad * (duracionMin / 60) * 0.72;
  const sectores: SectorProps[] = SECTORES.map((s) => {
    const sums = sumideros.filter((x) => x.sectorId === s.id);
    const obsMedia = sums.reduce((a, x) => a + x.obstruccion, 0) / Math.max(1, sums.length);
    const drenaje_mm = 10 * (1 - obsMedia) + sums.length + (extra.get(s.id) ?? 0);
    const exceso = Math.max(0, lamina * s.susceptibilidad - drenaje_mm);
    const profundidad = Math.min(1.6, (exceso / 1000) * 17);
    const fraccion = Math.min(1, exceso / 45);
    return {
      id: s.id,
      nombre: s.nombre,
      distrito: s.distrito,
      riesgo: round(Math.min(1, profundidad / 0.8), 2),
      nivel: nivelDe(profundidad),
      profundidad_m: round(profundidad, 2),
      volumen_m3: Math.round((exceso / 1000) * s.area_km2 * 1e6 * fraccion * 0.6),
      area_km2: round(s.area_km2 * fraccion, 3),
    };
  });
  return { sectores, intensidad, duracionMin, lamina };
}

function kpisDe(sectores: SectorProps[]): Kpis {
  return {
    sectoresCriticos: sectores.filter((s) => s.nivel === "CRITICO").length,
    areaAfectada_km2: round(sectores.reduce((a, s) => a + (s.area_km2 ?? 0), 0), 2),
    volumen_m3: sectores.reduce((a, s) => a + s.volumen_m3, 0),
  };
}

/* ── agente (heurística determinista que imita la salida del LLM) ── */
const COSTO_LIMPIEZA = 380;
const COSTO_SUMIDERO = 8600;

function recalcularAccion(a: Accion, esc: Escenario): Accion {
  const tipoKey = (a.tipoSumidero as TipoSumidero) in TIPOS ? (a.tipoSumidero as TipoSumidero) : "Rejilla de calzada";
  const capUnit = capacidad(tipoKey);
  const eficiencia = 0.55;
  if (a.tipo === "LIMPIAR") {
    const ganada = capUnit * (a.obstruccion ?? 0);
    return {
      ...a,
      dimensiones: TIPOS[tipoKey].dim,
      capacidadGanada_m3s: round(ganada, 3),
      reduccionVolumen_m3: Math.round(ganada * esc.duracion_s * eficiencia),
      costoEstimado_PEN: COSTO_LIMPIEZA,
    };
  }
  const n = a.cantidad ?? 1;
  const ganada = capUnit * n;
  return {
    ...a,
    dimensiones: TIPOS[tipoKey].dim,
    capacidadGanada_m3s: round(ganada, 3),
    reduccionVolumen_m3: Math.round(ganada * esc.duracion_s * eficiencia),
    costoEstimado_PEN: COSTO_SUMIDERO * n,
  };
}

function generarAcciones(esc: Escenario): Accion[] {
  const ranking = [...esc.sectores].sort((a, b) => b.riesgo - a.riesgo).filter((s) => s.nivel === "CRITICO" || s.nivel === "ALTO");
  const acciones: Accion[] = [];
  let k = 1;
  for (const s of ranking.slice(0, 9)) {
    const base = SECTORES.find((x) => x.id === s.id)!;
    const sums = esc.sumideros.filter((x) => x.sectorId === s.id).sort((a, b) => b.obstruccion - a.obstruccion);
    const peor = sums[0];
    if (peor && peor.obstruccion >= 0.4) {
      acciones.push({
        id: `A-${k++}`,
        tipo: "LIMPIAR",
        prioridad: 1,
        sectorId: s.id,
        sectorNombre: s.nombre,
        distrito: s.distrito,
        justificacion: `El sumidero ${peor.id} opera al ${Math.round((1 - peor.obstruccion) * 100)} % de su capacidad por sedimentos y basura. Limpiarlo antes de la lluvia es la medida más rápida y barata para ${s.nombre}.`,
        ubicacion: peor.pos,
        sumideroId: peor.id,
        obstruccion: peor.obstruccion,
        tipoSumidero: peor.tipoKey,
        capacidadGanada_m3s: 0,
        reduccionVolumen_m3: 0,
        calculoId: "",
      });
    }
    if (s.nivel === "CRITICO" || s.profundidad_m >= 0.35) {
      const deficit = s.profundidad_m * 0.9;
      const cantidad = Math.max(1, Math.min(6, Math.round(deficit * 5)));
      acciones.push({
        id: `A-${k++}`,
        tipo: "CONSTRUIR",
        prioridad: 1,
        sectorId: s.id,
        sectorNombre: s.nombre,
        distrito: s.distrito,
        justificacion: `Aun con los sumideros limpios, ${s.nombre} acumula ${s.profundidad_m.toFixed(2).replace(".", ",")} m en el punto bajo. Se requiere capacidad adicional de captación en la depresión principal.`,
        ubicacion: [round(base.centro[0] + R * 0.12, 6), round(base.centro[1] - R * 0.08, 6)],
        cantidad,
        tipoSumidero: "Rejilla de calzada",
        capacidadGanada_m3s: 0,
        reduccionVolumen_m3: 0,
        calculoId: "",
      });
    }
  }
  // prioridad: por riesgo del sector y tipo (limpiar primero: más rápido)
  const riesgoDe = (id: string) => esc.sectores.find((s) => s.id === id)?.riesgo ?? 0;
  const ordenadas = acciones
    .map((a) => recalcularAccion(a, esc))
    .sort((a, b) => riesgoDe(b.sectorId) - riesgoDe(a.sectorId) || (a.tipo === "LIMPIAR" ? -1 : 1));
  return ordenadas.slice(0, 12).map((a, i) => ({
    ...a,
    prioridad: Math.min(5, 1 + Math.floor(i / 2)) as Accion["prioridad"],
    calculoId: `calc-${a.id}`,
  }));
}

function redactarResumen(esc: Escenario, acciones: Accion[]): string {
  const k = kpisDe(esc.sectores);
  const criticos = esc.sectores.filter((s) => s.nivel === "CRITICO").sort((a, b) => b.riesgo - a.riesgo);
  const nombres = criticos.slice(0, 3).map((s) => `${s.nombre} (${s.distrito})`);
  const limp = acciones.filter((a) => a.tipo === "LIMPIAR").length;
  const nuevos = acciones.filter((a) => a.tipo === "CONSTRUIR").reduce((a, x) => a + (x.cantidad ?? 0), 0);
  const reduccion = acciones.reduce((a, x) => a + x.reduccionVolumen_m3, 0);
  const pct = k.volumen_m3 ? Math.min(95, Math.round((reduccion / k.volumen_m3) * 100)) : 0;
  const origen =
    esc.req.intensidad_mmh !== undefined
      ? `Con una lluvia de ${esc.req.intensidad_mmh} mm/h (≈TR ${trDesdeIntensidad(esc.req.intensidad_mmh)} años) y horizonte de ${esc.req.horizonte_h ?? 1} h`
      : esc.req.tipo === "DISENO"
      ? `Con una lluvia de diseño de TR ${esc.req.tr} años y ${esc.req.duracionMin} min (${esc.intensidad.toFixed(0)} mm/h)`
      : "Con el pronóstico de lluvia fuerte de 18 mm/h dentro de 14 h";
  if (!criticos.length) {
    return `${origen}, ningún sector supera 0,50 m de tirante. Recomiendo mantener la inspección rutinaria de sumideros y reevaluar si el pronóstico se intensifica.`;
  }
  return `${origen}, la simulación identifica ${k.sectoresCriticos} sectores críticos; los más expuestos son ${nombres.join(", ")}. Propongo limpiar ${limp} sumideros con obstrucción alta antes del evento y construir ${nuevos} sumideros nuevos donde la capacidad instalada no alcanza aun estando limpia. En conjunto, estas acciones reducirían el volumen encharcado en unos ${reduccion.toLocaleString("es-PE")} m³ (≈${pct} %). Revise las cifras y ajuste la obstrucción observada en campo antes de aprobar.`;
}

function calculoDe(a: Accion, esc: Escenario): Calculo {
  const tipoKey = (a.tipoSumidero as TipoSumidero) in TIPOS ? (a.tipoSumidero as TipoSumidero) : "Rejilla de calzada";
  const t = TIPOS[tipoKey];
  const fuente = "FHWA HEC-22, Urban Drainage Design Manual — rejillas en punto bajo (flujo de vertedero)";
  if (a.tipo === "LIMPIAR") {
    return {
      nombre: `Capacidad recuperada al limpiar ${a.sumideroId}`,
      formula_latex: String.raw`\Delta Q = C_o \cdot C_w \, P \, d^{3/2}`,
      entradas: [
        { variable: "C_w", valor: t.cw, unidad: "—", descripcion: "Coeficiente de vertedero (SI)" },
        { variable: "P", valor: t.P, unidad: "m", descripcion: t.desc },
        { variable: "d", valor: D_DISENO, unidad: "m", descripcion: "Tirante de diseño sobre la rejilla" },
        { variable: "C_o", valor: a.obstruccion ?? 0, unidad: "—", descripcion: "Fracción obstruida observada" },
        { variable: "t", valor: esc.duracion_s / 60, unidad: "min", descripcion: "Duración del evento" },
      ],
      supuestos: [
        "Flujo de vertedero: el tirante es menor que el umbral de transición a orificio.",
        "La obstrucción reduce el perímetro efectivo de forma proporcional.",
        "Tras la limpieza la obstrucción residual es 0 %.",
        "Eficiencia de captación durante el evento: 55 %.",
      ],
      resultado: a.capacidadGanada_m3s,
      unidad: "m³/s",
      fuente,
    };
  }
  return {
    nombre: `Capacidad añadida con ${a.cantidad} sumidero(s) nuevo(s)`,
    formula_latex: String.raw`Q_{nuevo} = n \cdot C_w \, P \, d^{3/2}`,
    entradas: [
      { variable: "n", valor: a.cantidad ?? 1, unidad: "u", descripcion: "Cantidad de sumideros" },
      { variable: "C_w", valor: t.cw, unidad: "—", descripcion: "Coeficiente de vertedero (SI)" },
      { variable: "P", valor: t.P, unidad: "m", descripcion: t.desc },
      { variable: "d", valor: D_DISENO, unidad: "m", descripcion: "Tirante de diseño sobre la rejilla" },
      { variable: "t", valor: esc.duracion_s / 60, unidad: "min", descripcion: "Duración del evento" },
    ],
    supuestos: [
      "Rejillas nuevas sin obstrucción, ubicadas en el punto bajo del sector.",
      "El colector receptor tiene capacidad hidráulica suficiente.",
      "Flujo de vertedero con tirante de diseño de 0,12 m.",
      "Eficiencia de captación durante el evento: 55 %.",
    ],
    resultado: a.capacidadGanada_m3s,
    unidad: "m³/s",
    fuente,
  };
}

/* ── hidrograma de escorrentía no captada (forma gamma) ───────────── */
function hidrogramaDe(esc: Escenario): Hidrograma {
  const vol = kpisDe(esc.sectores).volumen_m3;
  const tp = 1.4; // h al pico
  const a = 2.6;
  const tau = esc.req.estadoSumideros === "ACTUAL" ? 1 : 0.72; // recesión más rápida con drenaje
  const forma = (t: number, ta: number) =>
    t <= 0 ? 0 : t <= tp ? (t / tp) ** a : Math.exp(-(((t - tp) / ta) ** 1.3) * 1.6);
  // escala con la forma de referencia (sin intervención): menos volumen ⇒ curva más baja
  let area = 0;
  for (let t = 0; t <= 12; t += 0.05) area += forma(t, 1) * 0.05 * 3600;
  const k = area > 0 ? vol / area : 0;
  const out: Hidrograma = [];
  for (let i = 0; i <= 48; i++) {
    const t = i * 0.25;
    out.push({ t_h: t, caudal_m3s: round(forma(t, tau) * k, 2) });
  }
  return out;
}

function tiempoEvacuacion(h: Hidrograma) {
  const max = Math.max(...h.map((x) => x.caudal_m3s));
  if (max <= 0) return 0;
  const ipk = h.findIndex((x) => x.caudal_m3s === max);
  const fin = h.slice(ipk).find((x) => x.caudal_m3s < max * 0.05);
  return fin ? fin.t_h : 12;
}

/* ── API simulada (mismas firmas que api.ts) ──────────────────────── */
export const mockApi = {
  async pronostico(): Promise<Pronostico> {
    await latency();
    return construirPronostico();
  },

  async simular(req: SimularRequest): Promise<SimularResponse> {
    await latency(500, 900);
    const conObs = (s: SumideroBase, o: number): SumideroBase => ({
      ...s,
      obstruccion: round(o, 2),
      estado: o >= 0.4 ? "OBSTRUIDO" : "OPERATIVO",
      capacidadEfectiva_m3s: round(s.capacidadTeorica_m3s * (1 - o), 3),
    });
    let sumideros: SumideroBase[] = SUMIDEROS.map((s) => {
      if (req.estadoSumideros === "LIMPIOS") return conObs(s, 0);
      if (req.obstruccionPct !== undefined) {
        // la obstrucción global escala el inventario alrededor del valor pedido
        const f = req.obstruccionPct / 100;
        return conObs(s, Math.min(0.95, Math.max(0, f + (s.obstruccion - 0.42) * 0.6)));
      }
      return { ...s };
    });
    const extra = new Map<string, number>();
    if (req.estadoSumideros === "CON_INTERVENCION") {
      const rec = req.recomendacionId ? recomendaciones.get(req.recomendacionId) : undefined;
      if (!rec) throw new Error("Falta una recomendación válida para simular la intervención");
      for (const a of rec.acciones) {
        if (a.tipo === "LIMPIAR" && a.sumideroId) sumideros = sumideros.map((s) => (s.id === a.sumideroId ? conObs(s, 0) : s));
        if (a.tipo === "CONSTRUIR") {
          const n = a.cantidad ?? 1;
          extra.set(a.sectorId, (extra.get(a.sectorId) ?? 0) + n * 14);
          for (let i = 0; i < n; i++) {
            const capT = capacidad("Rejilla de calzada");
            sumideros.push({
              id: `NUEVO-${a.id}-${i + 1}`,
              tipo: "Rejilla de calzada",
              tipoKey: "Rejilla de calzada",
              estado: "PROPUESTO",
              obstruccion: 0,
              capacidadTeorica_m3s: round(capT, 3),
              capacidadEfectiva_m3s: round(capT, 3),
              sectorId: a.sectorId,
              esPrueba: true,
              pos: [round(a.ubicacion[0] + (i - (n - 1) / 2) * 0.00045, 6), round(a.ubicacion[1] + (i % 2) * 0.0003, 6)],
            });
          }
        }
      }
    }
    const { sectores, intensidad, duracionMin, lamina } = simularSectores(req, sumideros, extra);
    const id = `ESC-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 99)}`;
    escenarios.set(id, { id, req, sectores, sumideros, intensidad, duracion_s: duracionMin * 60, lamina_mm: lamina });
    return { escenarioId: id, resumen: kpisDe(sectores) };
  },

  async hidrograma(escenarioId: string): Promise<Hidrograma> {
    await latency(200, 400);
    const esc = escenarios.get(escenarioId);
    if (!esc) throw new Error("Escenario no encontrado");
    return hidrogramaDe(esc);
  },

  async comparacion(antesId: string, despuesId: string): Promise<Comparacion> {
    await latency(300, 500);
    const a = escenarios.get(antesId);
    const d = escenarios.get(despuesId);
    if (!a || !d) throw new Error("Escenario no encontrado");
    const ind = (clave: string, nombre: string, unidad: string, va: number, vd: number, decimales = 0): Indicador => ({
      clave,
      nombre,
      unidad,
      antes: round(va, decimales),
      despues: round(vd, decimales),
      reduccionPct: va > 0 ? Math.round(((va - vd) / va) * 100) : 0,
      decimales,
    });
    const ka = kpisDe(a.sectores);
    const kd = kpisDe(d.sectores);
    const maxD = (e: Escenario) => Math.max(...e.sectores.map((s) => s.profundidad_m));
    const rec = d.req.recomendacionId ? recomendaciones.get(d.req.recomendacionId) : undefined;
    const porTipo = new Map<string, number>();
    rec?.acciones.forEach((x) => {
      const k = x.tipo === "LIMPIAR" ? "Limpieza de sumidero existente" : x.tipoSumidero ?? "Rejilla de calzada";
      porTipo.set(k, (porTipo.get(k) ?? 0) + (x.tipo === "LIMPIAR" ? 1 : x.cantidad ?? 1));
    });
    return {
      antes: antesId,
      despues: despuesId,
      indicadores: [
        ind("area", "Área inundada", "ha", ka.areaAfectada_km2 * 100, kd.areaAfectada_km2 * 100, 1),
        ind("profundidad", "Profundidad máxima", "m", maxD(a), maxD(d), 2),
        ind("evacuacion", "Tiempo de evacuación", "h", tiempoEvacuacion(hidrogramaDe(a)), tiempoEvacuacion(hidrogramaDe(d)), 1),
        ind("volumen", "Volumen encharcado", "m³", ka.volumen_m3, kd.volumen_m3),
        ind("criticos", "Sectores críticos", "", ka.sectoresCriticos, kd.sectoresCriticos),
      ],
      intervencion: [...porTipo.entries()].map(([tipo, unidades]) => ({
        tipo,
        unidades,
        dimensiones: tipo in TIPOS ? TIPOS[tipo as TipoSumidero].dim : undefined,
      })),
    };
  },

  async sectores(escenarioId: string): Promise<SectoresGeo> {
    await latency();
    const esc = escenarios.get(escenarioId);
    if (!esc) throw new Error("Escenario no encontrado");
    return {
      type: "FeatureCollection",
      features: esc.sectores.map((p) => ({
        type: "Feature",
        id: p.id,
        geometry: { type: "Polygon", coordinates: [SECTORES.find((s) => s.id === p.id)!.anillo] },
        properties: p,
      })),
    };
  },

  async sumideros(escenarioId?: string | null): Promise<SumiderosGeo> {
    await latency();
    const lista = (escenarioId && escenarios.get(escenarioId)?.sumideros) || SUMIDEROS;
    return {
      type: "FeatureCollection",
      features: lista.map(({ pos, tipoKey: _t, ...p }) => ({
        type: "Feature",
        id: p.id,
        geometry: { type: "Point", coordinates: pos },
        properties: p,
      })),
    };
  },

  async analizar(escenarioId: string): Promise<Recomendacion> {
    await latency(1800, 2400);
    const esc = escenarios.get(escenarioId);
    if (!esc) throw new Error("Escenario no encontrado");
    const acciones = generarAcciones(esc);
    const resumen = redactarResumen(esc, acciones);
    const recomendacionId = `REC-${Date.now().toString(36).toUpperCase()}`;
    recomendaciones.set(recomendacionId, { escenarioId, acciones, resumen });
    return { recomendacionId, resumen, acciones };
  },

  async calculo(id: string): Promise<Calculo> {
    await latency(200, 400);
    for (const r of recomendaciones.values()) {
      const a = r.acciones.find((x) => x.calculoId === id);
      if (a) return calculoDe(a, escenarios.get(r.escenarioId)!);
    }
    throw new Error("Cálculo no encontrado");
  },

  async editarAccion(recId: string, accionId: string, body: EditarAccionRequest): Promise<Accion> {
    await latency(150, 300);
    const r = recomendaciones.get(recId);
    if (!r) throw new Error("Recomendación no encontrada");
    const idx = r.acciones.findIndex((a) => a.id === accionId);
    if (idx < 0) throw new Error("Acción no encontrada");
    const nueva = recalcularAccion({ ...r.acciones[idx], ...body }, escenarios.get(r.escenarioId)!);
    r.acciones[idx] = nueva;
    return nueva;
  },

  async aprobar(recId: string, aprobadoPor: string): Promise<AprobarResponse> {
    await latency(700, 1100);
    const r = recomendaciones.get(recId);
    if (!r) throw new Error("Recomendación no encontrada");
    const esc = escenarios.get(r.escenarioId)!;
    const pdfUrl = generarPdfRecomendacion({
      recomendacionId: recId,
      aprobadoPor,
      resumen: r.resumen,
      acciones: r.acciones,
      kpis: kpisDe(esc.sectores),
    });
    return { enviadoTelegram: true, pdfUrl };
  },
};

export { kpisDe };
