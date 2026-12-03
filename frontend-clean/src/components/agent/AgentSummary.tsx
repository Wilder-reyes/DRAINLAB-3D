import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { usePrefersReducedMotion } from "@/lib/hooks";

/** Resumen del agente con efecto de escritura y cursor violeta. */
export function AgentSummary({ texto, id }: { texto: string; id: string }) {
  const reduced = usePrefersReducedMotion();
  const [n, setN] = useState(reduced ? texto.length : 0);

  useEffect(() => {
    if (reduced) {
      setN(texto.length);
      return;
    }
    setN(0);
    let i = 0;
    const iv = setInterval(() => {
      i += 3;
      setN(Math.min(i, texto.length));
      if (i >= texto.length) clearInterval(iv);
    }, 16);
    return () => clearInterval(iv);
  }, [texto, id, reduced]);

  const escribiendo = n < texto.length;
  return (
    <div className="relative overflow-hidden rounded-card border border-ai/20 bg-gradient-to-b from-ai/[0.07] to-white p-3">
      <div className="mb-1.5 flex items-center gap-2">
        <Badge variant="ai">
          <Sparkles aria-hidden /> IA
        </Badge>
        <span className="text-xs text-muted">Resumen del agente</span>
        <span className="num ml-auto text-[11px] text-subtle">{id}</span>
      </div>
      <p className="sr-only">{texto}</p>
      <p aria-hidden className="text-sm leading-relaxed text-fg">
        {texto.slice(0, n)}
        {escribiendo && <span className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-blink bg-ai" />}
      </p>
    </div>
  );
}
