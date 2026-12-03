import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input
    ref={ref}
    className={cn(
      "flex h-9 w-full rounded-btn border border-line bg-surface px-3 text-base text-fg placeholder:text-subtle transition-colors hover:border-line focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50",
      className,
    )}
    {...p}
  />
));
Input.displayName = "Input";

export const Kbd = ({ className, ...p }: React.HTMLAttributes<HTMLElement>) => (
  <kbd className={cn("num inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-elevated px-1 text-[11px] text-muted", className)} {...p} />
);
