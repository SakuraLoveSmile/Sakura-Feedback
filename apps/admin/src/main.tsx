import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useTableDensity } from "@/lib/admin-preferences";
import App from "./App.tsx";
import { useThemeSync } from "./theme.tsx";
import "./index.css";

function Admin() {
  const scheme = useThemeSync();
  const density = useTableDensity();
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);
  return (
    <TooltipProvider delayDuration={300}>
      <App />
      <Toaster theme={scheme} richColors />
    </TooltipProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Admin />
  </StrictMode>,
);
