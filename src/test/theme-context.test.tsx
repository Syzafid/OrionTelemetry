import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@/context/ThemeContext";
import { THEME_STORAGE_KEY, useTheme } from "@/context/theme-store";
import { ThemeToggle } from "@/components/hmi/ThemeToggle";
import { OrionLogo } from "@/components/hmi/OrionLogo";

function ThemeProbe() {
  const { theme, preference, toggleTheme, setTheme, resetToSystem } = useTheme();
  return (
    <div>
      <span data-testid="probe-theme">{theme}</span>
      <span data-testid="probe-pref">{preference}</span>
      <button type="button" onClick={toggleTheme}>
        toggle
      </button>
      <button type="button" onClick={() => setTheme("light")}>
        force-light
      </button>
      <button type="button" onClick={resetToSystem}>
        reset-system
      </button>
      <OrionLogo variant="icon" />
    </div>
  );
}

describe("ThemeContext & Dual-Theme Logo Switching", () => {
  let originalMatchMedia: typeof window.matchMedia | undefined;
  let metaTheme: HTMLMetaElement;
  let iconLink: HTMLLinkElement;

  beforeEach(() => {
    originalMatchMedia = window.matchMedia;
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.classList.remove("dark", "light");

    metaTheme = document.createElement("meta");
    metaTheme.name = "theme-color";
    metaTheme.content = "#0E1116";
    document.head.appendChild(metaTheme);

    iconLink = document.createElement("link");
    iconLink.rel = "icon";
    iconLink.type = "image/svg+xml";
    iconLink.href = "/logo/orion_icon_dark.svg";
    document.head.appendChild(iconLink);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    if (originalMatchMedia) {
      window.matchMedia = originalMatchMedia;
    }
    metaTheme.remove();
    iconLink.remove();
  });

  const mockSystemLight = (isLight: boolean) => {
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("light") ? isLight : !isLight,
      media: query,
      onchange: null,
      addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) =>
        listeners.delete(cb),
      addListener: (cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
      removeListener: (cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
      dispatchEvent: () => true,
    }));
  };

  it("defaults to OS light mode when prefers-color-scheme: light is active", () => {
    mockSystemLight(true);
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("probe-theme").textContent).toBe("light");
    expect(screen.getByTestId("probe-pref").textContent).toBe("system");
    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(metaTheme.content).toBe("#F4F5F7");
    expect(iconLink.getAttribute("href")).toBe("/logo/orion_icon_light.svg");
    expect(screen.getByRole("img").getAttribute("src")).toBe("/logo/orion_icon_light.svg");
  });

  it("defaults to OS dark mode when prefers-color-scheme: light is false", () => {
    mockSystemLight(false);
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("probe-theme").textContent).toBe("dark");
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(metaTheme.content).toBe("#0E1116");
    expect(iconLink.getAttribute("href")).toBe("/logo/orion_icon_dark.svg");
    expect(screen.getByRole("img").getAttribute("src")).toBe("/logo/orion_icon_dark.svg");
  });

  it("persists explicit toggle choice in localStorage and updates ThemeToggle + OrionLogo", () => {
    mockSystemLight(false);
    render(
      <ThemeProvider>
        <ThemeToggle showLabel />
        <ThemeProbe />
      </ThemeProvider>,
    );

    const toggleBtn = screen.getByRole("button", { name: "Aktifkan Mode Terang" });
    fireEvent.click(toggleBtn);

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(screen.getByTestId("probe-theme").textContent).toBe("light");
    expect(screen.getByTestId("probe-pref").textContent).toBe("light");
    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(screen.getByRole("button", { name: "Aktifkan Mode Gelap" })).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("src")).toBe("/logo/orion_icon_light.svg");

    fireEvent.click(screen.getByRole("button", { name: "reset-system" }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId("probe-theme").textContent).toBe("dark");
    expect(screen.getByTestId("probe-pref").textContent).toBe("system");
  });

  it("returns safe dark fallback when useTheme or OrionLogo renders outside ThemeProvider", () => {
    render(<ThemeProbe />);
    expect(screen.getByTestId("probe-theme").textContent).toBe("dark");
    expect(screen.getByRole("img").getAttribute("src")).toBe("/logo/orion_icon_dark.svg");
  });
});
