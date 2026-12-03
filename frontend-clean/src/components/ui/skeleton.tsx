import { cn } from "@/lib/utils";

/** Skeleton con brillo deslizante. */
export function Skeleton({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative overflow-hidden rounded-card bg-[#EEF1F6] before:absolute before:inset-0 before:-translate-x-full before:animate-shimmer before:bg-gradient-to-r before:from-transparent before:via-white/80 before:to-transparent",
        className,
      )}
      {...p}
    />
  );
}
