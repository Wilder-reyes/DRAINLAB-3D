import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { DialogOverlay } from "./dialog";

export const Sheet = D.Root;
export const SheetTrigger = D.Trigger;
export const SheetClose = D.Close;

const sheetVariants = cva(
  "glass fixed z-[61] flex flex-col !bg-surface/95 shadow-panel transition ease-out focus-visible:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=open]:duration-300",
  {
    variants: {
      side: {
        right: "inset-y-2 right-2 w-[calc(100vw-16px)] rounded-panel data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-[480px]",
        left: "inset-y-2 left-2 w-[calc(100vw-16px)] rounded-panel data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-[380px]",
      },
    },
    defaultVariants: { side: "right" },
  },
);

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof D.Content>,
  React.ComponentPropsWithoutRef<typeof D.Content> & VariantProps<typeof sheetVariants>
>(({ side = "right", className, children, ...p }, ref) => (
  <D.Portal>
    <DialogOverlay />
    <D.Content ref={ref} className={cn(sheetVariants({ side }), className)} {...p}>
      {children}
      <D.Close className="absolute right-4 top-4 rounded-btn p-1 text-muted transition-colors hover:bg-elevated hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <X className="size-4" strokeWidth={1.75} />
        <span className="sr-only">Cerrar</span>
      </D.Close>
    </D.Content>
  </D.Portal>
));
SheetContent.displayName = "SheetContent";

export const SheetHeader = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col gap-1 border-b border-line px-6 pb-4 pt-5 pr-12", className)} {...p} />
);
export const SheetTitle = React.forwardRef<React.ElementRef<typeof D.Title>, React.ComponentPropsWithoutRef<typeof D.Title>>(
  ({ className, ...p }, ref) => <D.Title ref={ref} className={cn("text-md font-semibold text-fg", className)} {...p} />,
);
SheetTitle.displayName = "SheetTitle";
export const SheetDescription = React.forwardRef<React.ElementRef<typeof D.Description>, React.ComponentPropsWithoutRef<typeof D.Description>>(
  ({ className, ...p }, ref) => <D.Description ref={ref} className={cn("text-sm text-muted", className)} {...p} />,
);
SheetDescription.displayName = "SheetDescription";
