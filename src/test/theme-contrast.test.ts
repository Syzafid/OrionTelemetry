import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

type Rgb = [number, number, number];

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(srgbToLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function blendOver(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return [
    clamp255(fg[0] * alpha + bg[0] * (1 - alpha)),
    clamp255(fg[1] * alpha + bg[1] * (1 - alpha)),
    clamp255(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function parseColor(raw: string): Rgb {
  const val = raw.trim().toLowerCase();
  if (val.startsWith("#")) {
    const h = val.slice(1);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const oklchMatch = val.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (oklchMatch) {
    const L = Number(oklchMatch[1]);
    const C = Number(oklchMatch[2]);
    const H = (Number(oklchMatch[3]) * Math.PI) / 180;
    const a = C * Math.cos(H);
    const b = C * Math.sin(H);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    const linR = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const linB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    const toByte = (v: number) => {
      const c = Math.max(0, Math.min(1, v));
      const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
      return clamp255(srgb * 255);
    };
    return [toByte(linR), toByte(linG), toByte(linB)];
  }
  throw new Error(`Unsupported color token format: ${raw}`);
}

function extractCssBlockVars(css: string, headerPattern: RegExp): Record<string, string> {
  const m = css.match(headerPattern);
  if (!m) {
    throw new Error(`Missing CSS block for ${headerPattern}`);
  }
  const vars: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const kv = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (kv) {
      vars[kv[1]!] = kv[2]!.trim();
    }
  }
  const resolveVar = (val: string, depth = 0): string => {
    if (depth > 4) return val;
    const ref = val.match(/^var\((--[a-z0-9-]+)\)$/i);
    if (ref && vars[ref[1]!]) {
      return resolveVar(vars[ref[1]!]!, depth + 1);
    }
    return val;
  };
  for (const key of Object.keys(vars)) {
    vars[key] = resolveVar(vars[key]!);
  }
  return vars;
}

describe("Dual-Theme WCAG 2.x Contrast & Token Regression Guard", () => {
  const stylesPath = path.resolve(process.cwd(), "src/styles.css");
  const css = fs.readFileSync(stylesPath, "utf-8");

  it("enforces WCAG AA/AAA contrast across all Light Mode surface, ink, badge & topology pairs", () => {
    const lightVars = extractCssBlockVars(css, /:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
    const bg = parseColor(lightVars["--background"]!);
    const card = parseColor(lightVars["--card"]!);
    const secondary = parseColor(lightVars["--secondary"]!);
    const fg = parseColor(lightVars["--foreground"]!);
    const muted = parseColor(lightVars["--muted-foreground"]!);
    const dim = parseColor(lightVars["--dim"]!);
    const crimson = parseColor(lightVars["--crimson"]!);
    const emerald = parseColor(lightVars["--emerald"]!);
    const amber = parseColor(lightVars["--amber"]!);
    const input = parseColor(lightVars["--input"]!);
    const ring = parseColor(lightVars["--ring"]!);
    const primaryFg = parseColor(lightVars["--primary-foreground"]!);

    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fg, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fg, secondary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dim, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dim, bg)).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(crimson, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, blendOver(crimson, card, 0.1))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, blendOver(crimson, card, 0.15))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, blendOver(crimson, card, 0.2))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, blendOver(crimson, card, 0.25))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(primaryFg, crimson)).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(emerald, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(emerald, blendOver(emerald, card, 0.1))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(emerald, blendOver(emerald, card, 0.15))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(emerald, blendOver(emerald, card, 0.2))).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(amber, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(amber, blendOver(amber, card, 0.1))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(amber, blendOver(amber, card, 0.15))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(amber, blendOver(amber, card, 0.2))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(amber, blendOver(amber, card, 0.25))).toBeGreaterThanOrEqual(4.5);

    // Interactive borders & focus rings require >= 3.0:1 (WCAG 1.4.11)
    expect(contrastRatio(input, card)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(input, bg)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(ring, card)).toBeGreaterThanOrEqual(3.0);

    // Vehicle topology diagram strokes & labels in Light Mode
    const topoChassis = parseColor(lightVars["--topo-chassis"]!);
    const topoCabin = parseColor(lightVars["--topo-cabin"]!);
    const topoStroke = parseColor(lightVars["--topo-stroke"]!);
    const topoLabel = parseColor(lightVars["--topo-label"]!);
    expect(contrastRatio(topoStroke, topoChassis)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(topoLabel, topoChassis)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(topoLabel, topoCabin)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, topoChassis)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(emerald, topoChassis)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(amber, topoChassis)).toBeGreaterThanOrEqual(3.0);
  });

  it("preserves WCAG AA contrast in Dark Mode and keeps topology free of hardcoded oklch", () => {
    const darkVars = extractCssBlockVars(
      css,
      /:root,\s*:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/,
    );
    const bg = parseColor(darkVars["--background"]!);
    const card = parseColor(darkVars["--card"]!);
    const fg = parseColor(darkVars["--foreground"]!);
    const muted = parseColor(darkVars["--muted-foreground"]!);
    const dim = parseColor(darkVars["--dim"]!);
    const crimson = parseColor(darkVars["--crimson"]!);
    const emerald = parseColor(darkVars["--emerald"]!);
    const amber = parseColor(darkVars["--amber"]!);
    const input = parseColor(darkVars["--input"]!);

    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fg, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dim, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(crimson, blendOver(crimson, card, 0.25))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(emerald, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(amber, card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(input, card)).toBeGreaterThanOrEqual(3.0);

    const topoPath = path.resolve(process.cwd(), "src/components/hmi/VehicleTopologyMap.tsx");
    const topoCode = fs.readFileSync(topoPath, "utf-8");
    expect(topoCode).not.toMatch(/oklch\(/);

    const togglePath = path.resolve(process.cwd(), "src/components/hmi/ThemeToggle.tsx");
    expect(fs.readFileSync(togglePath, "utf-8")).not.toContain("\u2014");
  });
});
