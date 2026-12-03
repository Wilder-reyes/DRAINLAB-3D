import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { ESCALA } from "@/theme/risk";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { leyendaExistente, leyendaPropuesto } from "./icons";

export function Leyenda({ className, compacta = false }: { className?: string; compacta?: boolean }) {
  const [abierta, setAbierta] = useState(!compacta);
  return (
    <div className={cn("glass w-[236px] rounded-card text-xs", className)}>
      <button onClick={() => setAbierta((a) => !a)} className="flex w-full items-center justify-between px-3 py-2 font-semibold text-fg" aria-expanded={abierta}>
        Profundidad del agua
        <ChevronDown className={cn("size-3.5 text-muted transition-transform", !abierta && "-rotate-90")} strokeWidth={1.75} aria-hidden />
      </button>
      {abierta && (
        <div className="space-y-2 px-3 pb-3">
          <ul className="space-y-1">
            {ESCALA.map((e) => (
              <li key={e.label} className="flex items-center gap-2">
                <span className="h-2.5 w-5 rounded-[3px]" style={{ background: e.hex, opacity: e.min === 0 ? 0.5 : 0.85 }} aria-hidden />
                <span className="font-medium text-fg">{e.label}</span>
                <span className="num ml-auto text-muted">{e.rango}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-line pt-2 text-muted">
            <span className="flex items-center gap-1.5">
              <img src={leyendaExistente()} alt="" className="size-4" /> Existente
            </span>
            <span className="flex items-center gap-1.5">
              <img src={leyendaPropuesto()} alt="" className="h-5" /> Propuesto
            </span>
          </div>
          <p className="text-[11px] leading-snug text-subtle">Anillo gris = % de obstrucción del sumidero.</p>
        </div>
      )}
    </div>
  );
}

export function Toggle3D({ className }: { className?: string }) {
  const mapa3D = useApp((s) => s.mapa3D);
  const set = useApp((s) => s.set);
  return (
    <div role="radiogroup" aria-label="Modo de vista del mapa" className={cn("glass flex rounded-full p-1 text-sm font-medium", className)}>
      {[
        [false, "Vista 2D"],
        [true, "Vista 3D"],
      ].map(([v, l]) => (
        <button
          key={String(v)}
          role="radio"
          aria-checked={mapa3D === v}
          onClick={() => set({ mapa3D: v as boolean })}
          className={cn("rounded-full px-3 py-1 transition-colors", mapa3D === v ? "btn-primary-gradient text-white shadow-sm" : "text-muted hover:text-fg")}
        >
          {l as string}
        </button>
      ))}
    </div>
  );
}
