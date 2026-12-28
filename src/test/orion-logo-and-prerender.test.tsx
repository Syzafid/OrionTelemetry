import { readFileSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { ThemeProvider } from "@/context/ThemeContext";

function renderWithTheme(ui: React.ReactElement) {
  return render(<ThemeProvider>{ui}</ThemeProvider>);
}

describe("OrionLogo animated vector layers", () => {
  it("keeps static <img> rendering by default for non-emblem variants when animated='none'", () => {
    const { container } = renderWithTheme(<OrionLogo variant="icon" />);
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });

  it.each(["idle", "loading", "enter"] as const)(
    "renders split SVG layers (ring, core, star) and CSS class for animated='%s'",
    (mode) => {
      const { container } = renderWithTheme(<OrionLogo variant="icon" animated={mode} />);
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg?.classList.contains(`orion-logo-${mode}`)).toBe(true);
      expect(svg?.querySelector("[data-orion-ring='1']")).not.toBeNull();
      expect(svg?.querySelector("[data-orion-core='1']")).not.toBeNull();
      expect(svg?.querySelector("[data-orion-star='1']")).not.toBeNull();
    },
  );
});

describe("SSR pre-render and Vercel rewrite contract for /login and /dtc", () => {
  it("pre-renders /login and /dtc in scripts/prepare-heroku.mjs with matching .htaccess rules", () => {
    const prepSource = readFileSync(
      path.resolve(process.cwd(), "scripts", "prepare-heroku.mjs"),
      "utf8",
    );
    expect(prepSource).toContain('prerenderRoute(server, "/login"');
    expect(prepSource).toContain('prerenderRoute(server, "/dtc"');
    expect(prepSource).toContain("^login(?:/.*)?$ /login/index.html");
    expect(prepSource).toContain("^dtc(?:/.*)?$ /dtc/index.html");
  });

  it("declares explicit /login, /dtc, /gcui, /gcui/ rewrites and sub-view redirect in vercel.json before catch-all", () => {
    const vercelCfg = JSON.parse(
      readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8"),
    ) as {
      redirects?: Array<{ source: string; destination: string; permanent?: boolean }>;
      rewrites: Array<{ source: string; destination: string }>;
    };

    const aliasRedirect = (vercelCfg.redirects ?? []).find(
      (r) =>
        r.source === "/gcui/:view(fleet|monitoring|warmup|diagnostics|dtc|presence|config)" &&
        r.destination === "/gcui/dashboard?view=:view",
    );
    expect(aliasRedirect).toBeDefined();
    expect(aliasRedirect?.permanent).toBe(false);

    const loginIdx = vercelCfg.rewrites.findIndex(
      (r) => r.source === "/login/:path*" && r.destination === "/login/index.html",
    );
    const dtcIdx = vercelCfg.rewrites.findIndex(
      (r) => r.source === "/dtc/:path*" && r.destination === "/dtc/index.html",
    );
    const gcuiDashIdx = vercelCfg.rewrites.findIndex(
      (r) =>
        r.source === "/gcui/dashboard/:path*" && r.destination === "/gcui/dashboard/index.html",
    );
    const gcuiIdx = vercelCfg.rewrites.findIndex(
      (r) => r.source === "/gcui" && r.destination === "/gcui/index.html",
    );
    const gcuiSlashIdx = vercelCfg.rewrites.findIndex(
      (r) => r.source === "/gcui/" && r.destination === "/gcui/index.html",
    );
    const fallbackIdx = vercelCfg.rewrites.findIndex((r) => r.destination === "/index.html");

    expect(loginIdx).toBeGreaterThanOrEqual(0);
    expect(dtcIdx).toBeGreaterThanOrEqual(0);
    expect(gcuiDashIdx).toBeGreaterThanOrEqual(0);
    expect(gcuiIdx).toBeGreaterThan(gcuiDashIdx);
    expect(gcuiSlashIdx).toBeGreaterThan(gcuiDashIdx);
    expect(fallbackIdx).toBeGreaterThan(loginIdx);
    expect(fallbackIdx).toBeGreaterThan(dtcIdx);
    expect(fallbackIdx).toBeGreaterThan(gcuiIdx);
    expect(fallbackIdx).toBeGreaterThan(gcuiSlashIdx);
  });
});

describe("Bidirectional GPU motion and OrionLogo reversible hover CSS contract", () => {
  it("defines 3-layer reversible hover transitions guarded by hover:hover and reduced-motion", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src", "styles.css"), "utf8");
    const gcuiCss = readFileSync(path.resolve(process.cwd(), "src", "styles", "gcui.css"), "utf8");

    expect(css).toContain("--orion-ease-snappy");
    expect(css).toContain("--orion-ease-return");
    expect(css).toContain("@media (hover: hover) and (pointer: fine)");
    expect(css).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(css).toContain("animation: orionLogoRingEnter 380ms var(--orion-ease) backwards;");
    expect(css).toContain('.group:hover .orion-logo-idle [data-orion-ring="1"]');
    expect(css).toContain('.group:hover .orion-logo-enter [data-orion-core="1"]');
    expect(css).toContain('.group:hover .orion-logo-enter [data-orion-star="1"]');
    expect(css).toContain("rotate(180deg) scale(1.03)");
    expect(css).toContain("rotate(-24deg) scale(1.04)");
    expect(css).toContain("rotate(45deg) scale(1.12)");

    for (const cls of [
      ".orion-interactive-card",
      ".orion-interactive-row",
      ".orion-interactive-item",
      ".orion-icon-shift",
      ".orion-tab-trigger",
      ".orion-chip-interactive",
      ".orion-topo-probe",
    ]) {
      expect(css).toContain(cls);
    }

    expect(css).not.toMatch(/transition-all|transition:\s*all\b/);
    expect(gcuiCss).not.toMatch(/transition-all|transition:\s*all\b/);
    expect(css).not.toContain("backdrop-blur");
    expect(gcuiCss).not.toContain("backdrop-blur");
  });
});
