import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const nf = (d: number) =>
  new Intl.NumberFormat("es-PE", { minimumFractionDigits: d, maximumFractionDigits: d });

export function fmt(n: number, decimals = 0) {
  return nf(decimals).format(n);
}

/** 12 400 → "12,4 mil" */
export function fmtCompact(n: number) {
  return new Intl.NumberFormat("es-PE", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function fmtPct(fraction: number) {
  return `${Math.round(fraction * 100)} %`;
}

export function fmtHora(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("es-PE", { weekday: "short", hour: "2-digit", minute: "2-digit" });
}

export function fmtHoraCorta(iso: string) {
  return new Date(iso).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" });
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}
