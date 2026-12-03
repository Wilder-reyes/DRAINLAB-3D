import { motion } from "framer-motion";
import { BookOpen, CloudRain, Database, Download, FileText, Map as MapIcon, Satellite, Sparkles } from "lucide-react";
import { useApp } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { resolverPdfUrl } from "@/lib/api";
import { MAPTILER_KEY } from "@/lib/config";
import { entrada } from "./VistaMapa";

const FUENTES = [
  { icon: CloudRain, nombre: "Open-Meteo", uso: "Pronóstico horario de precipitación", tipo: "API abierta" },
  { icon: Satellite, nombre: MAPTILER_KEY ? "MapTiler Satellite" : "Esri World Imagery", uso: "Imagen satelital base", tipo: "Teselas" },
  { icon: MapIcon, nombre: "OpenStreetMap / OpenFreeMap", uso: "Edificios para la vista 3D", tipo: "ODbL" },
  { icon: BookOpen, nombre: "FHWA HEC-22", uso: "Capacidad de sumideros (vertedero / orificio)", tipo: "Manual técnico" },
  { icon: Database, nombre: "Inventario de sumideros", uso: "Ubicación, tipo y obstrucción observada", tipo: "Municipal / prueba" },
  { icon: Sparkles, nombre: "Agente IA (backend)", uso: "Priorización de limpiezas y obras", tipo: "LLM" },
];

export function VistaDatos() {
  const demo = useApp((s) => s.demo);
  const setDemo = useApp((s) => s.setDemo);
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <motion.div {...entrada(0)} className="flex items-center justify-between">
          <div>
            <h2 className="text-lg">Datos y fuentes</h2>
            <p className="text-sm text-muted">Origen de cada capa y supuesto del modelo.</p>
          </div>
          <Button variant="secondary" onClick={() => setDemo(!demo)}>
            {demo ? "Desactivar" : "Activar"} modo demo
          </Button>
        </motion.div>
        <div className="grid grid-cols-2 gap-4">
          {FUENTES.map((f, i) => (
            <motion.div key={f.nombre} {...entrada(i + 1)} className="surface lift flex gap-3 p-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-tint text-accent">
                <f.icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
              </span>
              <div>
                <p className="flex items-center gap-2 font-semibold">
                  {f.nombre} <Badge>{f.tipo}</Badge>
                </p>
                <p className="text-sm text-muted">{f.uso}</p>
              </div>
            </motion.div>
          ))}
        </div>
        {demo && (
          <p className="rounded-card border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-[#92400E]">
            Modo demo activo: sectores, sumideros y resultados son simulados localmente con el mismo contrato de la API.
          </p>
        )}
      </div>
    </div>
  );
}

export function VistaReportes() {
  const aprobacion = useApp((s) => s.aprobacion);
  const rec = useApp((s) => s.rec);
  const set = useApp((s) => s.set);
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <motion.h2 {...entrada(0)} className="text-lg">
          Reportes
        </motion.h2>
        {aprobacion && rec ? (
          <motion.div {...entrada(1)} className="surface flex items-center gap-4 p-5">
            <span className="grid size-12 place-items-center rounded-card bg-tint text-accent">
              <FileText className="size-5" strokeWidth={1.75} aria-hidden />
            </span>
            <div className="flex-1">
              <p className="font-semibold">Acta de aprobación · {rec.recomendacionId}</p>
              <p className="text-sm text-muted">
                Aprobado por {aprobacion.aprobadoPor} · {rec.acciones.length} acciones
              </p>
            </div>
            {aprobacion.pdfUrl && (
              <Button variant="primary" asChild>
                <a href={resolverPdfUrl(aprobacion.pdfUrl)} download={`drainlab-${rec.recomendacionId}.pdf`}>
                  <Download aria-hidden /> Descargar PDF
                </a>
              </Button>
            )}
          </motion.div>
        ) : (
          <div className="surface">
            <EmptyState title="Aún no hay reportes" description="Aprueba las acciones del agente para generar el acta en PDF." action={<Button variant="primary" onClick={() => set({ vista: "diseno" })}>Ir a Diseño de sumideros</Button>} />
          </div>
        )}
      </div>
    </div>
  );
}
