import type { ComponentProps } from "react";
import { Toaster as Sonner } from "sonner";

export function Toaster(props: ComponentProps<typeof Sonner>) {
  return (
    <Sonner
      position="bottom-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: "toast border border-border bg-card text-card-foreground shadow-lg text-[13px] rounded-lg",
          description: "text-xs text-muted-foreground",
          closeButton: "bg-card border-border text-muted-foreground hover:text-foreground",
        },
      }}
      {...props}
    />
  );
}
