export type GcuiTheme = "light" | "dark";

export const GCUI_THEME_KEY = "orion_gcui_theme";

/**
 * Reads saved GCUI theme preference independently from classic HMI (`orion_theme`).
 * Defaults strictly to "light" (Google Cloud Console light paper surface).
 */
export function readInitialGcuiTheme(): GcuiTheme {
  if (typeof window === "undefined") return "light";
  try {
    const stored = window.localStorage.getItem(GCUI_THEME_KEY);
    if (stored === "dark" || stored === "light") {
      return stored;
    }
  } catch {
    // Ignore storage restrictions in private mode
  }
  return "light";
}

export function persistGcuiTheme(theme: GcuiTheme): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GCUI_THEME_KEY, theme);
  } catch {
    // Ignore storage restrictions in private mode
  }
}
