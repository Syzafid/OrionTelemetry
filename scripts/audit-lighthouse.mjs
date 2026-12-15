import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import lighthouse from "lighthouse";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, ".output", "public");
const OUT_DIR = path.join(ROOT, "scratch", "ui_craft_audit");

const MIME_MAP = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".mjs", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".woff2", "font/woff2"],
  [".woff", "font/woff"],
  [".json", "application/json; charset=utf-8"],
]);

function resolveBrowserBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error("No Chromium binary found for Lighthouse.");
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      if (urlObj.pathname === "/dipo_api/ui_settings.php") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "OK",
            default_ui: "gcui",
            updated_at: "2026-12-15T00:00:00Z",
          }),
        );
        return;
      }
      const relPath = decodeURIComponent(urlObj.pathname).replace(/^\/+/, "");
      let filePath = path.join(PUBLIC_DIR, relPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        const dirIndex = path.join(filePath, "index.html");
        filePath = fs.existsSync(dirIndex) ? dirIndex : path.join(PUBLIC_DIR, "index.html");
      } else if (!fs.existsSync(filePath)) {
        filePath = path.join(PUBLIC_DIR, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_MAP.get(ext) || "application/octet-stream",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function launchChromeForLighthouse(browserBin, userDataDir) {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
  ];
  if (process.platform !== "win32") {
    args.push("--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage");
  }
  args.push("about:blank");

  const proc = spawn(browserBin, args, { stdio: ["ignore", "pipe", "pipe"] });
  const debugPort = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => {
      reject(new Error(`Lighthouse Chrome timeout. stderr:\n${stderrBuf}`));
    }, 20000);
    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
      const match = stderrBuf.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}). stderr:\n${stderrBuf}`));
    });
  });
  return { proc, debugPort };
}

async function main() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    throw new Error(
      "Missing .output/public/. Run `npm run build` before `npm run audit:lighthouse`.",
    );
  }

  const browserBin = resolveBrowserBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orion-lh-"));
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  let chromeProc = null;

  try {
    const launched = await launchChromeForLighthouse(browserBin, userDataDir);
    chromeProc = launched.proc;

    const routes = ["/", "/gcui/dashboard", "/classic"];
    const results = [];

    for (const route of routes) {
      const runnerResult = await lighthouse(`${baseUrl}${route}`, {
        port: launched.debugPort,
        output: "json",
        logLevel: "error",
        onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
        formFactor: "desktop",
        screenEmulation: {
          mobile: false,
          width: 1440,
          height: 900,
          deviceScaleFactor: 1,
          disabled: false,
        },
      });
      const lhr = runnerResult?.lhr;
      if (!lhr) {
        throw new Error(`Lighthouse returned empty LHR for ${route}`);
      }
      const item = {
        route,
        performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
        accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
        bestPractices: Math.round((lhr.categories["best-practices"]?.score ?? 0) * 100),
        seo: Math.round((lhr.categories.seo?.score ?? 0) * 100),
        lcpMs: Math.round(lhr.audits["largest-contentful-paint"]?.numericValue ?? 0),
        tbtMs: Math.round(lhr.audits["total-blocking-time"]?.numericValue ?? 0),
        cls: Number((lhr.audits["cumulative-layout-shift"]?.numericValue ?? 0).toFixed(4)),
      };
      results.push(item);
    }

    if (fs.existsSync(path.join(ROOT, "scratch"))) {
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(
        path.join(OUT_DIR, "lighthouse_report.json"),
        JSON.stringify(results, null, 2),
        "utf8",
      );
    }

    console.log(JSON.stringify(results, null, 2));

    const failures = results.filter(
      (r) => r.accessibility < 95 || r.bestPractices < 90 || r.seo < 90 || r.cls > 0.1,
    );
    if (failures.length > 0) {
      console.error("Lighthouse threshold failed:", JSON.stringify(failures, null, 2));
      process.exit(1);
    }
  } finally {
    if (chromeProc) {
      try {
        chromeProc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    server.closeAllConnections?.();
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
