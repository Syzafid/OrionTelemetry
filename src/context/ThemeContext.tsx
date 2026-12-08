import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  applyThemeToDocument,
  getSystemTheme,
  readStoredPreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  ThemeContext,
  type ThemeContextValue,
  type ThemeMode,
  type ThemePreference,
} from "./theme-store";

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Match SSR initial render ("dark") first to prevent hydration mismatch, then sync OS/storage in useEffect.
  const [preference, setPreference] = useState<ThemePreference>("system");
  const [systemTheme, setSystemTheme] = useState<ThemeMode>("dark");
  const [hydrated, setHydrated] = useState(false);

  const theme: ThemeMode = preference === "system" ? systemTheme : preference;

  useEffect(() => {
    setPreference(readStoredPreference());
    setSystemTheme(getSystemTheme());
    setHydrated(true);

    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const handleChange = () => {
      setSystemTheme(mq.matches ? "light" : "dark");
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handleChange);
      return () => mq.removeEventListener("change", handleChange);
    }
    mq.addListener(handleChange);
    return () => mq.removeListener(handleChange);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    applyThemeToDocument(theme);
  }, [hydrated, theme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setPreference(mode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference((prev) => {
      const current = resolveTheme(prev);
      const next: ThemeMode = current === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const resetToSystem = useCallback(() => {
    setPreference("system");
    try {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      preference,
      setTheme,
      toggleTheme,
      resetToSystem,
    }),
    [theme, preference, setTheme, toggleTheme, resetToSystem],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
