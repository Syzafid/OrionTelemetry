import { createContext, useContext } from "react";

export type ThemeMode = "dark" | "light";
export type ThemePreference = "system" | "dark" | "light";

export const THEME_STORAGE_KEY = "orion_theme";

export interface ThemeContextValue {
  theme: ThemeMode;
  preference: ThemePreference;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  resetToSystem: () => void;
}

const FALLBACK_THEME_VALUE: ThemeContextValue = {
  theme: "dark",
  preference: "system",
  setTheme: () => {},
  toggleTheme: () => {},
  resetToSystem: () => {},
};

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "dark" || raw === "light") return raw;
    return "system";
  } catch {
    return "system";
  }
}

export function getSystemTheme(): ThemeMode {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function resolveTheme(pref: ThemePreference): ThemeMode {
  return pref === "system" ? getSystemTheme() : pref;
}

export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset["theme"] = theme;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = theme === "light" ? "#F4F5F7" : "#0E1116";
  }

  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
  if (icon) {
    icon.href = theme === "light" ? "/logo/orion_icon_light.svg" : "/logo/orion_icon_dark.svg";
  }
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? FALLBACK_THEME_VALUE;
}
