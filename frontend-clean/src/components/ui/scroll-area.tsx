import * as React from "react";
import * as S from "@radix-ui/react-scroll-area";
import { cn } from "@/lib/utils";

export const ScrollArea = React.forwardRef<
  React.ElementRef<typeof S.Root>,
  React.ComponentPropsWithoutRef<typeof S.Root> & { viewportRef?: React.Ref<HTMLDivElement> }
>(({ className, children, viewportRef, ...props }, ref) => (
  <S.Root ref={ref} className={cn("relative overflow-hidden", className)} {...props}>
    <S.Viewport ref={viewportRef} className="size-full rounded-[inherit] [&>div]:!block">
      {children}
    </S.Viewport>
    <S.Scrollbar orientation="vertical" className="flex w-2 touch-none select-none p-0.5 transition-colors">
      <S.Thumb className="relative flex-1 rounded-full bg-fg/[0.14] hover:bg-fg/[0.24]" />
    </S.Scrollbar>
    <S.Corner />
  </S.Root>
));
ScrollArea.displayName = "ScrollArea";
