import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@/lib/ipc";
import { useSettings } from "@/stores/settings";

/** Applies theme, accent, density and fonts to the document and the native window frame. */
export function useAppearance() {
  const s = useSettings((st) => st.settings);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = s.theme === "dark" || (s.theme === "system" && mq.matches);
      root.classList.toggle("dark", dark);
      root.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    try {
      localStorage.setItem("gistdock.theme", s.theme);
    } catch {
      /* storage unavailable */
    }
    if (isTauri()) {
      // Native title bar follows the theme (null = follow Windows).
      getCurrentWindow()
        .setTheme(s.theme === "system" ? null : s.theme)
        .catch(() => {});
    }
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [s.theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.accent = s.accent;
    root.dataset.density = s.density;
    root.style.setProperty("--ui-size", `${s.uiFontSize}px`);
    root.style.setProperty("--font-code", `"${s.codeFont}", "Cascadia Code", Consolas, monospace`);
  }, [s.accent, s.density, s.uiFontSize, s.codeFont]);
}
