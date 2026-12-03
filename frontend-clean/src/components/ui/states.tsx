import { AlertTriangle, FlaskConical, RotateCw } from "lucide-react";
import { Button } from "./button";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Ilustración simple: gota sobre retícula de calles. */
function Ilustracion({ tone = "accent" }: { tone?: "accent" | "ai" }) {
  const c = tone === "ai" ? "rgb(var(--ai))" : "rgb(var(--accent))";
  return (
    <svg width="96" height="72" viewBox="0 0 96 72" fill="none" aria-hidden>
      <g stroke="rgb(var(--line))" strokeOpacity=".22" strokeWidth="1">
        <path d="M4 52h88M4 64h88M18 40v32M48 40v32M78 40v32" />
        <path d="M8 46l12-6M60 46l14-6" strokeDasharray="2 3" />
      </g>
      <ellipse cx="48" cy="58" rx="22" ry="4" fill={c} fillOpacity=".14" />
      <path d="M48 8c9 11 15 19 15 26.5a15 15 0 1 1-30 0C33 27 39 19 48 8z" fill={c} fillOpacity=".16" stroke={c} strokeOpacity=".7" strokeWidth="1.5" />
      <path d="M41 37c.8 3.5 3.4 5.6 6.8 6" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyState({
  title,
  description,
  action,
  tone,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  tone?: "accent" | "ai";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-4 py-6 text-center", className)}>
      <Ilustracion tone={tone} />
      <p className="mt-1 text-base font-semibold text-fg">{title}</p>
      {description && <p className="max-w-[260px] text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message?: string; onRetry: () => void; className?: string }) {
  const demo = useApp((s) => s.demo);
  const setDemo = useApp((s) => s.setDemo);
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-2 rounded-card border border-danger/25 bg-danger/[0.06] px-4 py-5 text-center", className)}>
      <AlertTriangle className="size-5 text-danger" strokeWidth={1.75} aria-hidden />
      <p className="text-base font-semibold text-fg">No pudimos cargar los datos</p>
      <p className="max-w-[260px] text-sm text-muted">{message ?? "El servidor no respondió."}</p>
      <div className="mt-1 flex gap-2">
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RotateCw aria-hidden /> Reintentar
        </Button>
        {!demo && (
          <Button size="sm" variant="ghost" onClick={() => { setDemo(true); onRetry(); }}>
            <FlaskConical aria-hidden /> Usar modo demo
          </Button>
        )}
      </div>
    </div>
  );
}
