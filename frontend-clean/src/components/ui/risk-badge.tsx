import type { NivelRiesgo } from "@/lib/types";
import { RISK, RISK_CLASSES } from "@/theme/risk";
import { cn } from "@/lib/utils";

/** El riesgo siempre se comunica con texto + color. */
export function RiskBadge({ nivel, className }: { nivel: NivelRiesgo; className?: string }) {
  const c = RISK_CLASSES[nivel];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-[5px] border px-1.5 py-px text-xs font-semibold uppercase tracking-wide", c.text, c.bg, c.border, className)}
    >
      <span className={cn("size-1.5 rounded-full", c.dot)} aria-hidden />
      {RISK[nivel].label}
    </span>
  );
}
