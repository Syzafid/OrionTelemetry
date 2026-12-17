import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, ".output", "public");
const AXE_PATH = path.join(ROOT, "node_modules", "axe-core", "axe.min.js");
const OUT_DIR = path.join(ROOT, "scratch", "ui_craft_audit");
const CAPTURE_SCREENSHOTS = process.argv.includes("--screenshots");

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
    process.env.PUPPETEER_EXECUTABLE_PATH,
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
  throw new Error(
    `No Chromium binary found. Checked: ${candidates.join(", ")}. Set CHROME_PATH if installed elsewhere.`,
  );
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    let defaultUi = "gcui";
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      if (urlObj.pathname === "/dipo_api/ui_settings.php") {
        if (req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk;
          });
          req.on("end", () => {
            try {
              const parsed = JSON.parse(body || "{}");
              if (parsed.default_ui === "gcui" || parsed.default_ui === "classic") {
                defaultUi = parsed.default_ui;
              }
            } catch {
              // Ignore malformed POST body in audit mock
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                status: "OK",
                default_ui: defaultUi,
                updated_at: "2026-12-15T00:00:00Z",
              }),
            );
          });
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "OK",
            default_ui: defaultUi,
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
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        setDefaultUi(ui) {
          defaultUi = ui;
        },
      });
    });
  });
}

async function launchChrome(browserBin, userDataDir) {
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

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = "";
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for DevTools WebSocket. stderr:\n${stderrBuf}`));
    }, 20000);

    proc.stderr.on("data", (chunk) => {
      stderrBuf += chunk.toString();
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });

    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}). stderr:\n${stderrBuf}`));
    });
  });

  const parsedWs = new URL(wsUrl);
  const targetsRes = await fetch(`http://127.0.0.1:${parsedWs.port}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === "page") || targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("Could not resolve CDP page target webSocketDebuggerUrl");
  }
  return { proc, pageWsUrl: pageTarget.webSocketDebuggerUrl };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        }
      }
    });
  }

  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.ws.close();
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function evalJs(cdp, expression, awaitPromise = true) {
  const res = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise,
  });
  if (res.exceptionDetails) {
    throw new Error(
      `Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`,
    );
  }
  return res.result?.value;
}

async function setViewport(cdp, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 640,
  });
}

async function capturePng(cdp, filename) {
  if (!CAPTURE_SCREENSHOTS) return;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const res = await cdp.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(res.data, "base64"));
}

async function seedStorageAndNavigate(cdp, url, storageEntries) {
  await cdp.send("Page.navigate", { url });
  await wait(800);
  await evalJs(
    cdp,
    `(() => {
      window.localStorage.clear();
      const entries = ${JSON.stringify(storageEntries)};
      for (const [k, v] of Object.entries(entries)) {
        window.localStorage.setItem(k, v);
      }
      return true;
    })()`,
  );
  await cdp.send("Page.reload", { ignoreCache: false });
  await wait(450);
  await evalJs(
    cdp,
    `new Promise((resolve) => {
      const targetGcuiTheme = ${JSON.stringify(storageEntries.orion_gcui_theme ?? null)};
      const targetLandingUi = ${JSON.stringify(storageEntries.orion_primary_dashboard_ui ?? null)};
      const deadline = Date.now() + 4000;
      function check() {
        const ready = document.readyState === "complete";
        const gcuiEl = document.querySelector("[data-gcui-theme]");
        const themeOk = !targetGcuiTheme || !gcuiEl || gcuiEl.getAttribute("data-gcui-theme") === targetGcuiTheme;
        const landingEl = document.querySelector("[data-landing-ui]");
        const landingOk = !targetLandingUi || !landingEl || landingEl.getAttribute("data-landing-ui") === targetLandingUi;
        if ((ready && themeOk && landingOk) || Date.now() > deadline) {
          setTimeout(resolve, 350);
          return;
        }
        setTimeout(check, 50);
      }
      setTimeout(check, 150);
    })`,
  );
}

async function runPageAudit(cdp, axeSource, label, options = {}) {
  const alreadyLoaded = await evalJs(cdp, `Boolean(window.axe)`);
  if (!alreadyLoaded) {
    await evalJs(cdp, axeSource, false);
  }
  return await evalJs(
    cdp,
    `(async () => {
      const res = await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] }
      });
      const severe = res.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious"
      );

      // Geometry check 1: computed sub-11.5px non-kbd/non-SVG visible UI text
      const microTexts = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const el = node.parentElement;
        if (!el) continue;
        if (el.closest("svg, kbd, .recharts-wrapper, .sr-only") || el.id === "recharts_measurement_span") continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || rect.bottom <= 0 || rect.right <= 0) continue;
        if (cs.position === "absolute" && cs.clipPath === "inset(50%)") continue;
        const px = parseFloat(cs.fontSize);
        if (px > 0 && px < 11.5) {
          microTexts.push({
            text: node.nodeValue.trim().slice(0, 40),
            fontSize: px,
            tag: el.tagName.toLowerCase(),
            className: typeof el.className === "string" ? el.className.slice(0, 80) : "",
          });
          if (microTexts.length >= 5) break;
        }
      }

      // Geometry check 2: small interactive targets (< 28px tall) on mobile viewports
      const tinyTargets = [];
      if (${Boolean(options.checkTapTargets)}) {
        const controls = document.querySelectorAll("header button, header a, main button, main a");
        for (const ctrl of controls) {
          const cs = getComputedStyle(ctrl);
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          const rect = ctrl.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.height < 28) {
            tinyTargets.push({
              text: (ctrl.textContent || ctrl.getAttribute("aria-label") || "").trim().slice(0, 40),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            });
            if (tinyTargets.length >= 5) break;
          }
        }
      }

      return {
        label: ${JSON.stringify(label)},
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        severeCount: severe.length,
        severe: severe.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.slice(0, 3).map((n) => ({
            target: n.target,
            failureSummary: n.failureSummary,
          })),
        })),
        microTextCount: microTexts.length,
        microTexts,
        tinyTargetCount: tinyTargets.length,
        tinyTargets,
      };
    })()`,
  );
}

async function runTabFocusWalk(cdp, routeLabel) {
  await evalJs(cdp, `document.body.focus()`);
  const steps = [];
  for (let i = 0; i < 5; i += 1) {
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    });
    await wait(60);
    const active = await evalJs(
      cdp,
      `(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { isBody: true };
        const cs = getComputedStyle(el);
        return {
          isBody: false,
          tag: el.tagName.toLowerCase(),
          outlineStyle: cs.outlineStyle,
          outlineWidth: cs.outlineWidth,
          boxShadow: cs.boxShadow,
          visibleFocus: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none",
        };
      })()`,
    );
    steps.push(active);
  }
  const focusedAny = steps.some((s) => !s.isBody && s.visibleFocus);
  return { routeLabel, focusedAny, steps };
}

async function checkHeaderNoOverlap(cdp) {
  return await evalJs(
    cdp,
    `(() => {
      const header = document.querySelector("header");
      const firstRow = header ? header.firstElementChild : null;
      const rowEls = firstRow
        ? Array.from(firstRow.querySelectorAll("button, a")).filter((el) => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0;
          })
        : [];
      const overlaps = [];
      for (let i = 0; i < rowEls.length; i += 1) {
        const a = rowEls[i].getBoundingClientRect();
        for (let j = i + 1; j < rowEls.length; j += 1) {
          const b = rowEls[j].getBoundingClientRect();
          const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (xOverlap > 2 && yOverlap > 2) {
            overlaps.push({
              a: (rowEls[i].textContent || "").trim().slice(0, 24),
              b: (rowEls[j].textContent || "").trim().slice(0, 24),
            });
          }
        }
      }
      return {
        headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
        firstRowHeight: firstRow ? Math.round(firstRow.getBoundingClientRect().height) : 0,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overlapCount: overlaps.length,
        overlaps,
      };
    })()`,
  );
}

async function checkReducedMotionVisible(cdp) {
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await cdp.send("Page.reload", { ignoreCache: false });
  await wait(1200);
  const visible = await evalJs(
    cdp,
    `(() => {
      const main = document.querySelector("main") || document.body || document.documentElement;
      const cs = getComputedStyle(main);
      return { opacity: cs.opacity, visibility: cs.visibility };
    })()`,
    false,
  );
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  return visible;
}

async function main() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    throw new Error("Missing .output/public/. Run `npm run build` before `npm run audit:ui`.");
  }

  const axeSource = fs.readFileSync(AXE_PATH, "utf8");
  const browserBin = resolveBrowserBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orion-ui-audit-"));
  const { server, port, setDefaultUi } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  let chromeProc = null;
  let cdp = null;

  try {
    const launched = await launchChrome(browserBin, userDataDir);
    chromeProc = launched.proc;
    cdp = new CdpClient(launched.pageWsUrl);
    await cdp.open();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");

    const externalFontRequests = [];
    const runtimeExceptions = [];

    cdp.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.method === "Network.requestWillBeSent") {
        const reqUrl = msg.params?.request?.url || "";
        if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(reqUrl)) {
          externalFontRequests.push(reqUrl);
        }
      }
      if (msg.method === "Runtime.exceptionThrown") {
        const d = msg.params?.exceptionDetails;
        runtimeExceptions.push({
          text: d?.text,
          url: d?.url,
          description: d?.exception?.description,
        });
      }
    });

    const audits = [];
    const focusWalks = [];

    // 1. Landing Page checks
    await setViewport(cdp, 1440, 900);
    setDefaultUi("gcui");
    await seedStorageAndNavigate(cdp, `${baseUrl}/`, {
      orion_primary_dashboard_ui: "gcui",
      orion_gcui_theme: "light",
      orion_theme: "light",
      orion_welcome_dismissed_forever: "1",
    });
    audits.push(await runPageAudit(cdp, axeSource, "landing-gcui-light-1440"));
    focusWalks.push(await runTabFocusWalk(cdp, "landing-gcui-light"));
    const reducedMotionLanding = await checkReducedMotionVisible(cdp);
    await capturePng(cdp, "landing_day_gcui_light.png");

    await setViewport(cdp, 390, 844);
    await wait(450);
    audits.push(
      await runPageAudit(cdp, axeSource, "landing-gcui-light-mobile-390", {
        checkTapTargets: true,
      }),
    );
    await capturePng(cdp, "landing_mobile_390.png");

    await setViewport(cdp, 1440, 900);
    await seedStorageAndNavigate(cdp, `${baseUrl}/`, {
      orion_primary_dashboard_ui: "gcui",
      orion_gcui_theme: "dark",
      orion_theme: "dark",
      orion_welcome_dismissed_forever: "1",
    });
    audits.push(await runPageAudit(cdp, axeSource, "landing-gcui-dark-1440"));
    await capturePng(cdp, "landing_night_gcui_dark.png");

    setDefaultUi("classic");
    await seedStorageAndNavigate(cdp, `${baseUrl}/`, {
      orion_primary_dashboard_ui: "classic",
      orion_theme: "light",
      orion_welcome_dismissed_forever: "1",
    });
    audits.push(await runPageAudit(cdp, axeSource, "landing-classic-light-1440"));
    await capturePng(cdp, "landing_classic_light.png");

    await seedStorageAndNavigate(cdp, `${baseUrl}/`, {
      orion_primary_dashboard_ui: "classic",
      orion_theme: "dark",
      orion_welcome_dismissed_forever: "1",
    });
    audits.push(await runPageAudit(cdp, axeSource, "landing-classic-dark-1440"));

    // 2. GCUI Dashboard: all 7 views in Light & Dark
    setDefaultUi("gcui");
    const gcuiViews = [
      { id: "overview", label: "Ringkasan" },
      { id: "fleet", label: "Inventaris Armada" },
      { id: "monitoring", label: "Monitoring & Topologi" },
      { id: "warmup", label: "Antrean Pemanasan" },
      { id: "diagnostics", label: "Diagnostik OBD-II" },
      { id: "presence", label: "Kehadiran & Log" },
      { id: "config", label: "Konfigurasi & Kalibrasi" },
    ];

    for (const theme of ["light", "dark"]) {
      await setViewport(cdp, 1440, 900);
      await seedStorageAndNavigate(cdp, `${baseUrl}/gcui/dashboard`, {
        orion_primary_dashboard_ui: "gcui",
        orion_gcui_theme: theme,
      });

      if (theme === "light") {
        focusWalks.push(await runTabFocusWalk(cdp, "gcui-dashboard-light"));
      }

      for (const view of gcuiViews) {
        await evalJs(
          cdp,
          `(() => {
            const nav = document.querySelector('nav[aria-label="Menu utama ORION Cloud Console"]');
            const buttons = Array.from((nav || document).querySelectorAll('button'));
            const match = buttons.find((b) => (b.textContent || '').includes(${JSON.stringify(view.label)}));
            if (match) match.click();
            return Boolean(match);
          })()`,
        );
        await wait(650);
        audits.push(await runPageAudit(cdp, axeSource, `gcui-${view.id}-${theme}`));
        if (view.id === "overview") {
          await capturePng(cdp, `gcui_overview_${theme}.png`);
        }
      }
    }

    // 3. Classic HMI: all 6 modules in Light & Dark + 1024px TopNav check
    setDefaultUi("classic");
    const classicModules = ["01", "02", "03", "04", "05", "06"];
    for (const theme of ["light", "dark"]) {
      await setViewport(cdp, 1440, 900);
      await seedStorageAndNavigate(cdp, `${baseUrl}/classic`, {
        orion_primary_dashboard_ui: "classic",
        orion_theme: theme,
        orion_welcomed_v1: "1",
      });
      if (theme === "light") {
        focusWalks.push(await runTabFocusWalk(cdp, "classic-hmi-light"));
      }
      for (const mod of classicModules) {
        await evalJs(
          cdp,
          `(() => {
            const btns = Array.from(document.querySelectorAll('header button'));
            const match = btns.find((b) => (b.textContent || '').trim().startsWith(${JSON.stringify(mod)}));
            if (match) match.click();
            return Boolean(match);
          })()`,
        );
        await wait(650);
        audits.push(await runPageAudit(cdp, axeSource, `classic-mod-${mod}-${theme}`));
        if (theme === "light" && mod === "02") {
          await capturePng(cdp, "classic_fleet_light.png");
        }
      }
    }

    await setViewport(cdp, 1024, 768);
    await seedStorageAndNavigate(cdp, `${baseUrl}/classic`, {
      orion_primary_dashboard_ui: "classic",
      orion_theme: "light",
      orion_welcomed_v1: "1",
    });
    const topNav1024 = await checkHeaderNoOverlap(cdp);
    await capturePng(cdp, "classic_topnav_1024.png");

    const failedPages = audits.filter(
      (a) => a.severeCount > 0 || a.overflow || a.microTextCount > 0 || a.tinyTargetCount > 0,
    );
    const failedFocus = focusWalks.filter((f) => !f.focusedAny);
    const headerBad =
      topNav1024.firstRowHeight > 64 ||
      topNav1024.scrollWidth > 1024 ||
      topNav1024.overlapCount > 0;
    const motionBroken = reducedMotionLanding.opacity === "0";

    const summary = {
      totalAudits: audits.length,
      externalFontRequests,
      runtimeExceptions,
      topNav1024,
      focusWalks,
      reducedMotionLanding,
      failedPages,
    };

    if (fs.existsSync(path.join(ROOT, "scratch")) || CAPTURE_SCREENSHOTS) {
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(
        path.join(OUT_DIR, "ui_browser_audit_report.json"),
        JSON.stringify(summary, null, 2),
        "utf8",
      );
    }

    console.log(
      JSON.stringify(
        {
          totalAudits: audits.length,
          externalFontRequests: externalFontRequests.length,
          runtimeExceptions: runtimeExceptions.length,
          topNav1024,
          focusWalksPassed: focusWalks.filter((f) => f.focusedAny).length,
          reducedMotionLanding,
          failedPagesCount: failedPages.length,
        },
        null,
        2,
      ),
    );

    if (
      externalFontRequests.length > 0 ||
      runtimeExceptions.length > 0 ||
      failedPages.length > 0 ||
      failedFocus.length > 0 ||
      headerBad ||
      motionBroken
    ) {
      console.error("UI Browser Audit FAILED:");
      if (runtimeExceptions.length > 0) console.error("Runtime exceptions:", runtimeExceptions);
      if (failedPages.length > 0)
        console.error("Failed pages:", JSON.stringify(failedPages, null, 2));
      if (failedFocus.length > 0) console.error("Failed focus walks:", failedFocus);
      if (headerBad) console.error("Header 1024px failure:", topNav1024);
      if (motionBroken) console.error("Reduced motion hid <main>!");
      process.exit(1);
    }
  } finally {
    if (cdp) {
      try {
        cdp.close();
      } catch {
        // ignore
      }
    }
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
