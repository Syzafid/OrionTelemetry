import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

const AI_SLOP_EMOJI_RE =
  /[\u2728\u26A1]|\uD83D[\uDE80\uDD25\uDCA1\uDF89]|\uD83C[\uDF89\uDF1F\uDFAF]|\uD83E\uDD16/u;

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function normRel(absPath) {
  return path.relative(ROOT, absPath).replace(/\\/g, "/");
}

function isUiComponentFile(rel) {
  return (
    (rel.startsWith("src/components/gcui/") ||
      rel.startsWith("src/components/hmi/") ||
      rel.startsWith("src/routes/") ||
      rel === "src/components/LandingWelcomeModal.tsx") &&
    /\.(ts|tsx)$/.test(rel)
  );
}

const failures = [];

function addFailure(rule, file, detail) {
  failures.push(`[${rule}] ${file}: ${detail}`);
}

const srcFiles = walkFiles(path.join(ROOT, "src")).filter((f) => {
  const rel = normRel(f);
  return (
    /\.(ts|tsx|css)$/.test(rel) &&
    !rel.startsWith("src/components/ui/") &&
    rel !== "src/routeTree.gen.ts"
  );
});

const designPath = path.join(ROOT, "DESIGN.md");
const guardTargets = [...(fs.existsSync(designPath) ? [designPath] : []), ...srcFiles];

for (const absPath of guardTargets) {
  const rel = normRel(absPath);
  const content = fs.readFileSync(absPath, "utf8");
  const lines = content.split(/\r?\n/);

  // 1. Em dash ban
  if (/\.(md|ts|tsx|css)$/.test(rel) && content.includes("\u2014")) {
    addFailure("em-dash", rel, "Contains forbidden U+2014 em dash.");
  }

  // 2. Fake Math.sin oscillation ban in HMI & GCUI components
  if (
    (rel.startsWith("src/components/hmi/") || rel.startsWith("src/components/gcui/")) &&
    rel.endsWith(".tsx") &&
    content.includes("Math.sin(")
  ) {
    addFailure("synthetic-sin", rel, "Contains Math.sin( oscillation.");
  }

  // 3. Offline Google Fonts ban in src/
  if (rel.startsWith("src/") && /fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(content)) {
    addFailure("external-fonts", rel, "References external Google Fonts CDN.");
  }

  // CSS micro-font ban (< 12px) in non-print styles
  if (rel.endsWith(".css")) {
    lines.forEach((line, idx) => {
      if (/\bfont-size:\s*(?:[0-9]|1[01])px\b/i.test(line)) {
        addFailure("css-micro-text", `${rel}:${idx + 1}`, "Sets CSS font-size below 12px.");
      }
    });
  }

  // Rules 4-8 apply strictly to UI routes & component implementations (not test assertions)
  if (!isUiComponentFile(rel)) continue;

  const isGcuiOrHmi =
    rel.startsWith("src/components/gcui/") || rel.startsWith("src/components/hmi/");

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;

    // 4. backdrop-blur ban
    if (/\bbackdrop-blur(?:-[a-z0-9]+)?\b/.test(line)) {
      addFailure(
        "backdrop-blur",
        `${rel}:${lineNo}`,
        "Uses forbidden backdrop-blur glassmorphism.",
      );
    }

    // 5. Oversized shadows in GCUI/HMI components
    if (isGcuiOrHmi && /\bshadow-(?:lg|xl|2xl)\b/.test(line)) {
      addFailure("oversized-shadow", `${rel}:${lineNo}`, "Uses oversized shadow-lg/xl/2xl token.");
    }

    // 6. Slop animations & gradients in GCUI/HMI components
    if (isGcuiOrHmi && /\banimate-(?:bounce|ping)\b/.test(line)) {
      addFailure(
        "slop-motion",
        `${rel}:${lineNo}`,
        "Uses decorative animate-bounce or animate-ping.",
      );
    }
    if (isGcuiOrHmi && (/\bbg-gradient-to-/.test(line) || /\bbg-clip-text\b/.test(line))) {
      addFailure(
        "slop-gradient",
        `${rel}:${lineNo}`,
        "Uses decorative bg-gradient-to-* or bg-clip-text.",
      );
    }

    // 7. Sub-12px Tailwind text classes outside <kbd> elements
    if (/\btext-\[(?:8|9|10|11)px\]/.test(line) && !/<kbd[\s>]/i.test(line)) {
      addFailure("micro-text", `${rel}:${lineNo}`, "Uses sub-12px font size outside <kbd>.");
    }

    // 8. Decorative AI-slop emojis in UI code
    if (AI_SLOP_EMOJI_RE.test(line)) {
      addFailure("slop-emoji", `${rel}:${lineNo}`, "Contains decorative AI-slop emoji.");
    }

    // 9. Static Landing/Welcome LED dots and offline dim LEDs
    if (
      (rel === "src/routes/index.tsx" || rel === "src/components/LandingWelcomeModal.tsx") &&
      /<Led\b/.test(line)
    ) {
      addFailure(
        "no-static-landing-led",
        `${rel}:${lineNo}`,
        "Landing or Welcome modal must not render decorative <Led> dots.",
      );
    }

    if (/<Led\b[^>]*["']dim["']/.test(line)) {
      addFailure(
        "no-dim-led",
        `${rel}:${lineNo}`,
        'Must not render offline <Led tone="dim" />; render dots only for live/active signals.',
      );
    }

    // 10. Hype exclamation marks in UI copy
    if (/!!|(?:Tersalin|Terpenuhi)!/.test(line)) {
      addFailure(
        "no-slop-exclamation",
        `${rel}:${lineNo}`,
        "Contains celebratory exclamation mark in UI copy.",
      );
    }
  });
}

// 11. GcuiKpiCard must not reintroduce decorative corner TONE_DOT
const gcuiPrimPath = path.join(ROOT, "src", "components", "gcui", "GcuiPrimitives.tsx");
if (fs.existsSync(gcuiPrimPath)) {
  const gcuiPrim = fs.readFileSync(gcuiPrimPath, "utf8");
  const kpiBlockMatch = gcuiPrim.match(
    /export function GcuiKpiCard[\s\S]*?\nexport function GcuiCard/,
  );
  if (kpiBlockMatch && /TONE_DOT/.test(kpiBlockMatch[0])) {
    addFailure(
      "no-kpi-corner-dot",
      "src/components/gcui/GcuiPrimitives.tsx",
      "GcuiKpiCard must not render decorative corner TONE_DOT indicators.",
    );
  }
}

// 12. Font token contracts
const hmiCss = fs.readFileSync(path.join(ROOT, "src", "styles.css"), "utf8");
if (!hmiCss.includes("Space Grotesk") || !hmiCss.includes("JetBrains Mono")) {
  addFailure("font-contract", "src/styles.css", "Must configure Space Grotesk and JetBrains Mono.");
}

const gcuiCss = fs.readFileSync(path.join(ROOT, "src", "styles", "gcui.css"), "utf8");
if (!gcuiCss.includes("Inter Variable") || !gcuiCss.includes("JetBrains Mono Variable")) {
  addFailure(
    "font-contract",
    "src/styles/gcui.css",
    "Must configure Inter Variable and JetBrains Mono Variable.",
  );
}

// Also verify built HTML outputs if present
for (const htmlRel of [
  ".output/public/index.html",
  ".output/public/classic/index.html",
  ".output/public/gcui/dashboard/index.html",
]) {
  const htmlAbs = path.join(ROOT, htmlRel);
  if (!fs.existsSync(htmlAbs)) continue;
  const html = fs.readFileSync(htmlAbs, "utf8");
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(html)) {
    addFailure("external-fonts", htmlRel, "Built HTML still references Google Fonts CDN.");
  }
}

if (failures.length > 0) {
  console.error(`Anti-Slop Audit FAILED (${failures.length} violation(s)):`);
  for (const msg of failures) {
    console.error(`  - ${msg}`);
  }
  process.exit(1);
}

console.log(
  `Anti-Slop Audit PASSED across ${guardTargets.length} file(s) (0 em-dash, 0 blur, 0 micro-text, 0 slop patterns, offline fonts intact).`,
);
