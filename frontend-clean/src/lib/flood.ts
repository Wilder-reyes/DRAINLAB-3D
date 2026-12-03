/* Mancha de inundación en celdas finas (~14 m), derivada de los sectores de la API.
   Cada sector aporta un campo de forma [0–1] con 2–3 puntos bajos y ruido suave;
   la profundidad de la celda = profundidad_m del sector × forma. Así la misma
   malla sirve para "antes" y "después" y la mancha puede encogerse de forma continua. */

import type { SectoresGeo } from "./types";

export const CELDA_M = 14;
const M_LAT = 110574;
const M_LON = 111320 * Math.cos((5.19 * Math.PI) / 180);
export const CENTRO: [number, number] = [-80.632, -5.194];

export interface Celda {
  p: [number, number];
  s: number; // forma 0–1
  sec: string; // id del sector
  dist: number; // m al centro (para la onda / florecer)
}

function hash(n: number) {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}
function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
/* ruido de valor 2D suave */
function ruido(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const h = (a: number, b: number) => hash(a * 57 + b * 131);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * u;
  const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * u;
  return a + (b - a) * v;
}

function dentro(lon: number, lat: number, ring: number[][]) {
  let ins = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

const cache = new Map<string, Celda[]>();

/** Malla base: depende solo de la geometría de los sectores (se cachea). */
export function mallaDe(geo: SectoresGeo): Celda[] {
  if (geo.features.every(f=>f.properties.id.startsWith("CELL-"))) return geo.features.map(f=>{const ring=f.geometry.coordinates[0].slice(0,4); const p:[number,number]=[ring.reduce((v,q)=>v+q[0],0)/4,ring.reduce((v,q)=>v+q[1],0)/4];return {p,s:1,sec:f.properties.id,dist:Math.hypot((p[0]-CENTRO[0])*M_LON,(p[1]-CENTRO[1])*M_LAT)};});
  const key = geo.features.map((f) => f.properties.id).join(",");
  const hit = cache.get(key);
  if (hit) return hit;
  const dLat = CELDA_M / M_LAT;
  const dLon = CELDA_M / M_LON;
  const out: Celda[] = [];
  for (const f of geo.features) {
    const ring = f.geometry.coordinates[0];
    const lons = ring.map((c) => c[0]);
    const lats = ring.map((c) => c[1]);
    const [x0, x1, y0, y1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const radio = Math.max((x1 - x0) * M_LON, (y1 - y0) * M_LAT) / 2;
    const seed = hashStr(f.properties.id);
    const n = 2 + (seed % 2);
    const bajos = Array.from({ length: n }, (_, k) => {
      const a = hash(seed + k * 13) * Math.PI * 2;
      const r = hash(seed + k * 29) * 0.45 * radio;
      return { x: cx + (Math.cos(a) * r) / M_LON, y: cy + (Math.sin(a) * r) / M_LAT, sigma: radio * (0.32 + hash(seed + k * 7) * 0.2), peso: k === 0 ? 1 : 0.6 + hash(seed + k) * 0.35 };
    });
    const i0 = Math.floor(x0 / dLon);
    const i1 = Math.ceil(x1 / dLon);
    const j0 = Math.floor(y0 / dLat);
    const j1 = Math.ceil(y1 / dLat);
    for (let i = i0; i <= i1; i++) {
      const lon = (i + 0.5) * dLon;
      for (let j = j0; j <= j1; j++) {
        const lat = (j + 0.5) * dLat;
        if (!dentro(lon, lat, ring)) continue;
        let s = 0;
        for (const b of bajos) {
          const dx = (lon - b.x) * M_LON;
          const dy = (lat - b.y) * M_LAT;
          s = Math.max(s, b.peso * Math.exp(-(dx * dx + dy * dy) / (b.sigma * b.sigma)));
        }
        s *= 0.72 + 0.56 * ruido(lon * M_LON * 0.012, lat * M_LAT * 0.012);
        if (s < 0.03) continue;
        const dx = (lon - CENTRO[0]) * M_LON;
        const dy = (lat - CENTRO[1]) * M_LAT;
        out.push({ p: [lon, lat], s: Math.min(1, s), sec: f.properties.id, dist: Math.hypot(dx, dy) });
      }
    }
  }
  cache.set(key, out);
  return out;
}

export function profundidadesPorSector(geo?: SectoresGeo) {
  const m = new Map<string, number>();
  geo?.features.forEach((f) => m.set(f.properties.id, f.properties.profundidad_m));
  return m;
}

export const UMBRAL_VISIBLE = 0.02;

/** KPI de la vista 1, calculados a partir de las celdas visibles. */
export function kpisCeldas(celdas: Celda[], prof: Map<string, number>, areaUrbana_ha: number) {
  const aCelda = celdas[0]?.sec.startsWith("CELL-") ? .09 : (CELDA_M * CELDA_M) / 10000;
  let alta = 0;
  let moderada = 0;
  for (const c of celdas) {
    const d = (prof.get(c.sec) ?? 0) * c.s;
    if (d >= 0.3) alta += aCelda;
    else if (d >= 0.05) moderada += aCelda;
  }
  return { alta_ha: alta, moderada_ha: moderada, pctUrbana: areaUrbana_ha ? ((alta + moderada) / areaUrbana_ha) * 100 : 0 };
}

export function areaSectores_ha(geo?: SectoresGeo) {
  if (!geo) return 0;
  let a = 0;
  for (const f of geo.features) {
    const r = f.geometry.coordinates[0];
    let s = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] * M_LON) * (r[i][1] * M_LAT) - (r[i][0] * M_LON) * (r[j][1] * M_LAT);
    a += Math.abs(s) / 2;
  }
  return a / 10000;
}
