/* Colectores principales ilustrativos (modo demo). */
export const COLECTORES: { nombre: string; path: [number, number][] }[] = [
  { nombre: "Colector Sánchez Cerro", path: [[-80.682, -5.176], [-80.66, -5.183], [-80.643, -5.19], [-80.627, -5.195]] },
  { nombre: "Colector Grau", path: [[-80.648, -5.172], [-80.646, -5.186], [-80.643, -5.2], [-80.64, -5.214]] },
  { nombre: "Colector Castilla", path: [[-80.617, -5.18], [-80.612, -5.193], [-80.606, -5.205], [-80.6, -5.214]] },
];

const M_LON = 110850;
const M_LAT = 110574;

/** Punto más cercano sobre cualquier colector (proyección en el segmento). */
export function puntoMasCercano(p: [number, number]): [number, number] {
  let best: [number, number] = p;
  let bd = Infinity;
  for (const c of COLECTORES) {
    for (let i = 0; i < c.path.length - 1; i++) {
      const [ax, ay] = c.path[i];
      const [bx, by] = c.path[i + 1];
      const dx = (bx - ax) * M_LON;
      const dy = (by - ay) * M_LAT;
      const px = (p[0] - ax) * M_LON;
      const py = (p[1] - ay) * M_LAT;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
      const qx = ax + (bx - ax) * t;
      const qy = ay + (by - ay) * t;
      const d = Math.hypot((p[0] - qx) * M_LON, (p[1] - qy) * M_LAT);
      if (d < bd) {
        bd = d;
        best = [qx, qy];
      }
    }
  }
  return best;
}
