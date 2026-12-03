import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { BookOpen } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useApp } from "@/lib/store";
import { useCalculo } from "@/lib/queries";
import { fmt } from "@/lib/utils";

const tex = (s: string, display = false) => katex.renderToString(s, { throwOnError: false, displayMode: display });

export function CalcSheet() {
  const accionId = useApp((s) => s.calculoAccionId);
  const accion = useApp((s) => s.rec?.acciones.find((a) => a.id === accionId));
  const q = useCalculo(accion?.calculoId ?? null, `${accion?.capacidadGanada_m3s}-${accion?.cantidad}-${accion?.obstruccion}`);
  const c = q.data;
  const formula = useMemo(() => (c ? tex(c.formula_latex, true) : ""), [c]);

  return (
    <Sheet open={!!accionId} onOpenChange={(o) => !o && useApp.getState().set({ calculoAccionId: null })}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>{c?.nombre ?? "Memoria de cálculo"}</SheetTitle>
          <SheetDescription>Cálculo trazable que respalda la recomendación del agente.</SheetDescription>
        </SheetHeader>
        <ScrollArea className="flex-1">
          <div className="space-y-5 px-6 py-5">
            {q.isPending ? (
              <>
                <Skeleton className="h-20" />
                <Skeleton className="h-40" />
                <Skeleton className="h-24" />
              </>
            ) : q.isError ? (
              <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
            ) : c ? (
              <>
                <div className="overflow-x-auto rounded-card border border-line bg-elevated px-4 py-5 text-[22px]" dangerouslySetInnerHTML={{ __html: formula }} />
                <section>
                  <h4 className="mb-2 text-xs font-medium uppercase tracking-wider text-subtle">Entradas</h4>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line text-left text-xs text-subtle">
                        <th className="py-1.5 font-medium">Variable</th>
                        <th className="py-1.5 text-right font-medium">Valor</th>
                        <th className="py-1.5 pl-3 font-medium">Unidad</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.entradas.map((e) => (
                        <tr key={e.variable} className="border-b border-line last:border-0">
                          <td className="py-2">
                            <span dangerouslySetInnerHTML={{ __html: tex(e.variable) }} />
                            {e.descripcion && <span className="block text-xs text-muted">{e.descripcion}</span>}
                          </td>
                          <td className="num py-2 text-right text-fg">{typeof e.valor === "number" ? fmt(e.valor, e.valor % 1 ? 2 : 0) : e.valor}</td>
                          <td className="num py-2 pl-3 text-muted">{e.unidad}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
                <section>
                  <h4 className="mb-2 text-xs font-medium uppercase tracking-wider text-subtle">Supuestos</h4>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted marker:text-subtle">
                    {c.supuestos.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </section>
                <section className="rounded-card border border-accent/30 bg-accent/[0.08] p-4">
                  <p className="text-xs text-muted">Resultado</p>
                  <p className="num text-xl font-semibold text-accent-fg">
                    {fmt(c.resultado, 3)} <span className="text-md font-normal text-muted">{c.unidad}</span>
                  </p>
                </section>
                <p className="flex items-start gap-2 text-xs text-subtle">
                  <BookOpen className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                  Fuente: {c.fuente}
                </p>
              </>
            ) : null}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
