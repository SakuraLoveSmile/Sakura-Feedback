import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const alertVariants = cva("relative flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] leading-5", {
  variants: {
    tone: {
      neutral: "border-border bg-card text-foreground",
      info: "border-[var(--tone-info-border)] bg-[var(--tone-info-bg)] text-[var(--tone-info-text)]",
      ok: "border-[var(--tone-ok-border)] bg-[var(--tone-ok-bg)] text-[var(--tone-ok-text)]",
      warn: "border-[var(--tone-warn-border)] bg-[var(--tone-warn-bg)] text-[var(--tone-warn-text)]",
      err: "border-[var(--tone-err-border)] bg-[var(--tone-err-bg)] text-[var(--tone-err-text)]",
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

export function Alert({ className, tone, ...props }: ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" className={cn(alertVariants({ tone }), className)} {...props} />;
}
