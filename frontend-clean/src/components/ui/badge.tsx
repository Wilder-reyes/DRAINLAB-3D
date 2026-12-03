import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-[5px] border px-1.5 py-px text-xs font-medium leading-5 [&_svg]:size-3 [&_svg]:stroke-[2]",
  {
    variants: {
      variant: {
        neutral: "border-line bg-elevated text-muted",
        accent: "border-accent/30 bg-accent/12 text-accent-fg",
        ai: "border-ai/35 bg-ai/12 text-ai-fg",
        amber: "border-warning/40 bg-warning/12 text-[#92400E]",
        success: "border-success/30 bg-success/10 text-[#15803D]",
        danger: "border-danger/30 bg-danger/10 text-[#B91C1C]",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}
export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(({ className, variant, ...props }, ref) => (
  <span ref={ref} className={cn(badgeVariants({ variant }), className)} {...props} />
));
Badge.displayName = "Badge";
