import type { NivelRiesgo } from "@/lib/types";

/** Escala única de profundidad (siempre color + texto). */
export const ESCALA = [
  { min: 0, max: 0.05, label: "Mínimo", rango: "< 0,05 m", hex: "#94A3B8", rgb: [148, 163, 184] as const },
  { min: 0.05, max: 0.15, label: "Bajo", rango: "0,05–0,15", hex: "#FDE047", rgb: [253, 224, 71] as const },
  { min: 0.15, max: 0.3, label: "Moderado", rango: "0,15–0,30", hex: "#FB923C", rgb: [251, 146, 60] as const },
  { min: 0.3, max: 0.5, label: "Alto", rango: "0,30–0,50", hex: "#EF4444", rgb: [239, 68, 68] as const },
  { min: 0.5, max: Infinity, label: "Crítico", rango: "≥ 0,50 m", hex: "#991B1B", rgb: [153, 27, 27] as const },
];

export function claseProfundidad(d: number) {
  for (let i = ESCALA.length - 1; i >= 0; i--) if (d >= ESCALA[i].min) return i;
  return 0;
}

/** Color continuo para una profundidad (interpola dentro de la clase para dar textura). */
export function colorProfundidad(d: number): [number, number, number] {
  const i = claseProfundidad(d);
  const c = ESCALA[i];
  const n = ESCALA[Math.min(i + 1, ESCALA.length - 1)];
  const span = Number.isFinite(c.max) ? c.max - c.min : 0.5;
  const t = Math.min(1, (d - c.min) / span) * 0.45;
  return [c.rgb[0] + (n.rgb[0] - c.rgb[0]) * t, c.rgb[1] + (n.rgb[1] - c.rgb[1]) * t, c.rgb[2] + (n.rgb[2] - c.rgb[2]) * t];
}

/** Los niveles de la API se corresponden con la escala de profundidad. */
export const RISK: Record<NivelRiesgo, { label: string; hex: string; orden: number }> = {
  BAJO: { label: "Bajo", hex: "#FDE047", orden: 0 },
  MEDIO: { label: "Moderado", hex: "#FB923C", orden: 1 },
  ALTO: { label: "Alto", hex: "#EF4444", orden: 2 },
  CRITICO: { label: "Crítico", hex: "#991B1B", orden: 3 },
};
export const RISK_ORDER: NivelRiesgo[] = ["BAJO", "MEDIO", "ALTO", "CRITICO"];

export const RISK_CLASSES: Record<NivelRiesgo, { text: string; bg: string; border: string; dot: string }> = {
  BAJO: { text: "text-risk-bajo-fg", bg: "bg-risk-bajo/24", border: "border-risk-bajo/60", dot: "bg-risk-bajo" },
  MEDIO: { text: "text-risk-medio-fg", bg: "bg-risk-medio/16", border: "border-risk-medio/40", dot: "bg-risk-medio" },
  ALTO: { text: "text-risk-alto-fg", bg: "bg-risk-alto/12", border: "border-risk-alto/35", dot: "bg-risk-alto" },
  CRITICO: { text: "text-risk-critico-fg", bg: "bg-risk-critico/12", border: "border-risk-critico/35", dot: "bg-risk-critico" },
};

export function nivelDesdeObstruccion(o: number): NivelRiesgo {
  if (o >= 0.6) return "CRITICO";
  if (o >= 0.4) return "ALTO";
  if (o >= 0.2) return "MEDIO";
  return "BAJO";
}
