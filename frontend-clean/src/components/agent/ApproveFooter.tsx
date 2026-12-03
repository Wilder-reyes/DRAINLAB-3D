import { useState } from "react";
import { CheckCircle2, Download, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@/lib/store";
import { useAprobar } from "@/lib/queries";
import { resolverPdfUrl } from "@/lib/api";
import { fmt } from "@/lib/utils";

export function ApproveFooter() {
  const rec = useApp((s) => s.rec);
  const kpis = useApp((s) => s.kpis);
  const escenarioId = useApp((s) => s.escenarioId);
  const aprobacion = useApp((s) => s.aprobacion);
  const [nombre, setNombre] = useState("");
  const [abierto, setAbierto] = useState(false);
  const aprobar = useAprobar();

  if (!rec) return null;

  if (aprobacion)
    return (
      <div className="flex items-center gap-3 rounded-card border border-success/30 bg-success/[0.08] p-3">
        <CheckCircle2 className="size-5 shrink-0 text-success" strokeWidth={1.75} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-fg">Aprobado y {aprobacion.enviadoTelegram ? "enviado" : "registrado"}</p>
          <p className="truncate text-xs text-muted">por {aprobacion.aprobadoPor}</p>
        </div>
        {aprobacion.pdfUrl && (
          <Button size="sm" variant="secondary" asChild>
            <a href={resolverPdfUrl(aprobacion.pdfUrl)} download={`drainlab-${rec.recomendacionId}.pdf`} target="_blank" rel="noreferrer">
              <Download aria-hidden /> Descargar PDF
            </a>
          </Button>
        )}
      </div>
    );

  const fecha = new Date().toLocaleString("es-PE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const mensaje = [
    "🌧️ DRAINLAB 3D · Alerta pluvial Piura",
    `Escenario ${escenarioId}`,
    kpis ? `Sectores críticos: ${kpis.sectoresCriticos} · Volumen: ${fmt(kpis.volumen_m3)} m³` : "",
    "",
    `Acciones aprobadas (${rec.acciones.length}):`,
    ...rec.acciones.map(
      (a, i) =>
        `${i + 1}. [P${a.prioridad}] ${a.tipo === "LIMPIAR" ? `Limpiar ${a.sumideroId}` : `Construir ${a.cantidad} sumidero(s)`} — ${a.sectorNombre}`,
    ),
    "",
    `✅ Aprobado por: ${nombre.trim()} · ${fecha}`,
  ]
    .filter((l, i, arr) => l !== "" || arr[i - 1] !== "")
    .join("\n");

  return (
    <>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (nombre.trim()) setAbierto(true);
        }}
      >
        <label className="sr-only" htmlFor="aprobado-por">
          Aprobado por
        </label>
        <Input id="aprobado-por" placeholder="Aprobado por (Ing. …)" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" />
        <Button type="submit" variant="primary" disabled={!nombre.trim()} className="w-full">
          <Send aria-hidden /> Registrar evaluación local
        </Button>
      </form>

      <Dialog open={abierto} onOpenChange={(o) => !aprobar.isPending && setAbierto(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar aprobación</DialogTitle>
            <DialogDescription>
              Registro local experimental. No se envían alertas ni se autoriza ninguna obra.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-card border border-line bg-elevated p-3">
            <p className="mb-2 text-xs text-subtle">Vista previa del registro local</p>
            <div className="max-h-[300px] overflow-y-auto rounded-[12px] rounded-tl-[4px] bg-[#E7F0FF] px-3 py-2 text-sm leading-relaxed text-fg">
              <pre className="whitespace-pre-wrap font-sans">{mensaje}</pre>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbierto(false)} disabled={aprobar.isPending}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={aprobar.isPending}
              onClick={() =>
                aprobar.mutate({ recId: rec.recomendacionId, aprobadoPor: nombre.trim() }, { onSuccess: () => setAbierto(false) })
              }
            >
              {aprobar.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
              {aprobar.isPending ? "Enviando…" : "Registrar evaluación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
