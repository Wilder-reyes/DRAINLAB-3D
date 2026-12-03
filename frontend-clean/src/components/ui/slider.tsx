import * as React from "react";
import * as S from "@radix-ui/react-slider";
import { cn } from "@/lib/utils";

export const Slider = React.forwardRef<
  React.ElementRef<typeof S.Root>,
  React.ComponentPropsWithoutRef<typeof S.Root> & { tone?: "accent" | "risk" }
>(({ className, tone = "accent", ...props }, ref) => (
  <S.Root ref={ref} className={cn("relative flex w-full touch-none select-none items-center py-1.5", className)} {...props}>
    <S.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-[#E5E9F2]">
      <S.Range
        className={cn(
          "absolute h-full",
          tone === "accent" ? "btn-primary-gradient" : "bg-gradient-to-r from-risk-bajo via-risk-medio to-risk-alto",
        )}
      />
    </S.Track>
    {(props.value ?? props.defaultValue ?? [0]).map((_, i) => (
      <S.Thumb
        key={i}
        className="block size-[18px] rounded-full border-[3px] border-white bg-accent shadow-[0_1px_4px_rgba(16,24,40,.3)] transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/35 disabled:pointer-events-none"
        aria-label={props["aria-label"]}
      />
    ))}
  </S.Root>
));
Slider.displayName = "Slider";
