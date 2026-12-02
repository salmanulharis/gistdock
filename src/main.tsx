import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { queryClient } from "@/hooks/queries";
import { TooltipProvider } from "@/components/ui/misc";
import App from "./App";
import "./index.css";

function ThemedToaster() {
  const [dark, setDark] = React.useState(document.documentElement.classList.contains("dark"));
  React.useEffect(() => {
    const mo = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return (
    <Toaster
      theme={dark ? "dark" : "light"}
      position="bottom-right"
      closeButton
      toastOptions={{ classNames: { toast: "!rounded-lg !border !shadow-lg !text-[13px]", description: "!text-[12px]" } }}
    />
  );
}

// Never let the webview navigate or open new windows from a link (all external
// links go through the backend's open_external, which only allows http/https).
for (const type of ["click", "auxclick"] as const) {
  window.addEventListener(
    type,
    (e) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]");
      if (a) e.preventDefault();
    },
    true,
  );
}

// Browser UI tests only: replace Tauri IPC with an in-memory backend.
// `import.meta.env.VITE_E2E` is statically undefined in production builds,
// so this branch and its module are removed from the shipped bundle.
if (import.meta.env.VITE_E2E === "1") {
  const m = await import("./e2e/mockBackend");
  m.install();
}

// One root per container: if this module is evaluated again (a Vite full
// reload of the entry during tests), reuse the existing root instead of
// calling createRoot() twice on the same element.
const container = document.getElementById("root") as HTMLElement & { __gistdockRoot?: ReactDOM.Root };
container.__gistdockRoot ??= ReactDOM.createRoot(container);
container.__gistdockRoot.render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={400} skipDelayDuration={150}>
        <App />
        <ThemedToaster />
      </TooltipProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
