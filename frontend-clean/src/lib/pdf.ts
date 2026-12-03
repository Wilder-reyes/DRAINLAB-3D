/* Generador de PDF mínimo (sin dependencias) para el acta de aprobación.
   Se usa en modo demo o si el backend no devuelve pdfUrl. Texto en Helvetica
   con codificación WinAnsi (admite tildes y ñ). */

import type { Accion, Kpis } from "./types";

interface Linea {
  text: string;
  size?: number;
  bold?: boolean;
  color?: [number, number, number];
  gap?: number;
}

function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  for (const parrafo of text.split("\n")) {
    let line = "";
    for (const w of parrafo.split(/\s+/)) {
      if ((line + " " + w).trim().length > max) {
        out.push(line.trim());
        line = w;
      } else line += " " + w;
    }
    out.push(line.trim());
  }
  return out;
}

const esc = (s: string) =>
  s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/≈/g, "~")
    .replace(/³/g, "3")
    .replace(/[^\x20-\xFF]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");

function construirPdf(lineas: Linea[]): Blob {
  const pages: string[] = [];
  let y = 790;
  let content = "";
  const flush = () => {
    pages.push(content);
    content = "";
    y = 790;
  };
  for (const l of lineas) {
    const size = l.size ?? 10;
    y -= (l.gap ?? 0) + size * 1.45;
    if (y < 50) {
      flush();
      y -= size * 1.45;
    }
    const [r, g, b] = l.color ?? [0.1, 0.12, 0.17];
    content += `BT /${l.bold ? "F2" : "F1"} ${size} Tf ${r} ${g} ${b} rg 50 ${y.toFixed(1)} Td (${esc(l.text)}) Tj ET\n`;
  }
  flush();

  const objs: string[] = [];
  const add = (s: string) => objs.push(s) && objs.length;
  const catalog = add("");
  const pagesObj = add("");
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const c of pages) {
    const stream = add(`<< /Length ${c.length} >>\nstream\n${c}endstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`,
      ),
    );
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return new Blob([bytes], { type: "application/pdf" });
}

export function generarPdfRecomendacion(d: {
  recomendacionId: string;
  aprobadoPor: string;
  resumen: string;
  acciones: Accion[];
  kpis: Kpis;
}): string {
  const fecha = new Date().toLocaleString("es-PE");
  const n = (x: number, dec = 0) => x.toLocaleString("es-PE", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const L: Linea[] = [
    { text: "DRAINLAB 3D - Piura · Centro de control pluvial", size: 9, color: [0.3, 0.36, 0.45] },
    { text: "Acta de aprobación de acciones de drenaje", size: 18, bold: true, gap: 6 },
    { text: `Recomendación ${d.recomendacionId}  ·  ${fecha}`, size: 9, color: [0.3, 0.36, 0.45], gap: 2 },
    { text: `Aprobado por: ${d.aprobadoPor}`, size: 11, bold: true, gap: 10 },
    { text: "Indicadores del escenario", size: 12, bold: true, gap: 14 },
    { text: `Sectores críticos: ${d.kpis.sectoresCriticos}`, gap: 2 },
    { text: `Área afectada: ${n(d.kpis.areaAfectada_km2, 2)} km2` },
    { text: `Volumen encharcado: ${n(d.kpis.volumen_m3)} m3` },
    { text: "Resumen del agente", size: 12, bold: true, gap: 14 },
    ...wrap(d.resumen, 98).map((t, i) => ({ text: t, gap: i === 0 ? 2 : 0 })),
    { text: "Acciones aprobadas", size: 12, bold: true, gap: 14 },
  ];
  d.acciones.forEach((a) => {
    const det =
      a.tipo === "LIMPIAR"
        ? `Limpiar ${a.sumideroId} (obstrucción ${Math.round((a.obstruccion ?? 0) * 100)} %)`
        : `Construir ${a.cantidad} ${a.tipoSumidero?.toLowerCase() ?? "sumidero(s)"}`;
    L.push({ text: `P${a.prioridad} · ${det} · ${a.sectorNombre}${a.distrito ? ` (${a.distrito})` : ""}`, bold: true, gap: 8 });
    L.push({
      text: `+${n(a.capacidadGanada_m3s, 3)} m3/s  ·  -${n(a.reduccionVolumen_m3)} m3  ·  S/ ${n(a.costoEstimado_PEN ?? 0)}`,
      size: 9,
      color: [0.3, 0.36, 0.45],
    });
    wrap(a.justificacion, 105).forEach((t) => L.push({ text: t, size: 9 }));
  });
  L.push({ text: "Método: FHWA HEC-22, rejillas en punto bajo (flujo de vertedero).", size: 9, gap: 16, color: [0.3, 0.36, 0.45] });
  L.push({ text: "La IA recomienda; la decisión final es del ingeniero responsable.", size: 9, color: [0.3, 0.36, 0.45] });
  return URL.createObjectURL(construirPdf(L));
}

export function generarPdfEscenario(d: { escenarioId: string; intensidad: number; horizonte: number; obstruccion: number; kpis: Kpis }): string {
  const n = (x: number, dec = 0) => x.toLocaleString("es-PE", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const L: Linea[] = [
    { text: "DRAINLAB 3D - Piura · Reporte de predicción", size: 9, color: [0.35, 0.39, 0.47] },
    { text: "Predicción de encharcamiento", size: 18, bold: true, gap: 6 },
    { text: `Escenario ${d.escenarioId}  ·  ${new Date().toLocaleString("es-PE")}`, size: 9, color: [0.35, 0.39, 0.47], gap: 2 },
    { text: "Parámetros", size: 12, bold: true, gap: 14 },
    { text: `Intensidad: ${d.intensidad} mm/h · Horizonte: ${d.horizonte} h · Obstrucción media: ${d.obstruccion} %`, gap: 2 },
    { text: "Resultados", size: 12, bold: true, gap: 14 },
    { text: `Sectores críticos: ${d.kpis.sectoresCriticos}`, gap: 2 },
    { text: `Área afectada: ${n(d.kpis.areaAfectada_km2 * 100, 1)} ha` },
    { text: `Volumen encharcado: ${n(d.kpis.volumen_m3)} m3` },
    { text: "Datos de prueba generados en modo demo cuando corresponda.", size: 9, gap: 16, color: [0.35, 0.39, 0.47] },
  ];
  return URL.createObjectURL(construirPdf(L));
}
