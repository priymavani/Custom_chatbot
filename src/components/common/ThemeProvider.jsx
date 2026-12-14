"use client";

import { useEffect } from "react";
import { useChatStore } from "@/store/chatStore";

export function ThemeProvider({ children }) {
  const theme = useChatStore((s) => s.theme);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const applyTheme = () => {
      const resolvedDark =
        theme === "dark" || (theme === "system" && media.matches);
      root.classList.toggle("dark", resolvedDark);
    };

    applyTheme();
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  return children;
}
