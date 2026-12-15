import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const PUBLIC_DIR = path.join(process.cwd(), ".output", "public");
const PORT = Number(process.env.PORT || 4179);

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

if (!fs.existsSync(PUBLIC_DIR)) {
  console.error("Missing .output/public/. Run `npm run build` first.");
  process.exit(1);
}

let primaryUi = "gcui";

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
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
            primaryUi = parsed.default_ui;
          }
        } catch {
          // Ignore malformed POST body
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "OK",
            default_ui: primaryUi,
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
        default_ui: primaryUi,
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

const shutdown = () => {
  server.closeAllConnections?.();
  server.close(() => process.exit(0));
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[preview-static] Serving .output/public on http://127.0.0.1:${PORT}`);
});
