import { RISK, nivelDesdeObstruccion } from "@/theme/risk";

const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const cache = new Map<string, { id: string; url: string; width: number; height: number; anchorY: number }>();

/** Sumidero existente: punto gris con anillo cuyo arco = % de obstrucción. */
export function iconoExistente(obstruccion: number) {
  const o = Math.round(obstruccion * 20) / 20;
  const id = `e:${o}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const S = 40;
  const c = S / 2;
  const r = 13;
  const circ = 2 * Math.PI * r;
  const color = RISK[nivelDesdeObstruccion(o)].hex;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <circle cx="${c}" cy="${c + 1}" r="${r + 4}" fill="rgba(16,24,40,.18)"/>
  <circle cx="${c}" cy="${c}" r="${r + 4}" fill="#fff"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#E5E9F2" stroke-width="3.5"/>
  ${o > 0 ? `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${(circ * o).toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 ${c} ${c})"/>` : ""}
  <circle cx="${c}" cy="${c}" r="6" fill="#64748B"/>
</svg>`;
  const v = { id, url: svgUri(svg), width: S, height: S, anchorY: S / 2 };
  cache.set(id, v);
  return v;
}

/** Sumidero propuesto: pin verde con icono de rejilla. */
export function iconoPropuesto() {
  const id = "p";
  const hit = cache.get(id);
  if (hit) return hit;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="54" viewBox="0 0 44 54">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22C55E"/><stop offset="1" stop-color="#15803D"/></linearGradient></defs>
  <ellipse cx="22" cy="51" rx="7" ry="2.5" fill="rgba(16,24,40,.25)"/>
  <path d="M22 50C22 50 6 34 6 21a16 16 0 0 1 32 0c0 13-16 29-16 29z" fill="url(#g)" stroke="#fff" stroke-width="2.5"/>
  <rect x="14" y="14" width="16" height="13" rx="2" fill="none" stroke="#fff" stroke-width="2"/>
  <path d="M18 14v13M22 14v13M26 14v13" stroke="#fff" stroke-width="1.6"/>
</svg>`;
  const v = { id, url: svgUri(svg), width: 44, height: 54, anchorY: 51 };
  cache.set(id, v);
  return v;
}

/** Miniaturas para la leyenda */
export const leyendaExistente = () => iconoExistente(0.6).url;
export const leyendaPropuesto = () => iconoPropuesto().url;
