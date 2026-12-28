import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();
const args = new Set(process.argv.slice(2));
const skipPhp = args.has("--skip-php") || process.env["ORION_SKIP_PHP"] === "1";
const outputPublicDir = path.join(rootDir, ".output", "public");
const serverEntryPath = path.join(rootDir, ".output", "server", "index.mjs");
const backendSrcDir = path.join(rootDir, "backend", "dipo_api");
const backendDestDir = path.join(outputPublicDir, "dipo_api");
const docsBuildDir = path.join(rootDir, "docs", "build");
const docsDestDir = path.join(outputPublicDir, "docs");

const PUBLIC_PHP_FILES = new Set([
  "db.php",
  "vin_decoder.php",
  "get_data.php",
  "get_live_status.php",
  "simpan_data.php",
  "ui_settings.php",
  "update_config.php",
  "export_csv.php",
  "export_excel.php",
]);

const HTACCESS_CONTENT = `DirectoryIndex index.php index.html
DirectorySlash Off
Options -Indexes

<FilesMatch "^(db\\.php|vin_decoder\\.php|migrate\\.php|.*\\.sql|\\..*)$">
  Require all denied
</FilesMatch>

<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/plain text/css text/javascript application/javascript application/json image/svg+xml application/xml
</IfModule>

<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType text/html "access plus 0 seconds"
  ExpiresByType text/css "access plus 1 year"
  ExpiresByType text/javascript "access plus 1 year"
  ExpiresByType application/javascript "access plus 1 year"
  ExpiresByType image/jpeg "access plus 1 year"
  ExpiresByType image/png "access plus 1 year"
  ExpiresByType image/webp "access plus 1 year"
  ExpiresByType image/svg+xml "access plus 1 year"
  ExpiresByType font/woff2 "access plus 1 year"
</IfModule>

<IfModule mod_headers.c>
  Header always set X-Content-Type-Options "nosniff"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set X-Frame-Options "SAMEORIGIN"
  Header always set Permissions-Policy "geolocation=(), microphone=(), camera=()"

  <FilesMatch "\\.html$">
    Header set Cache-Control "no-cache, must-revalidate"
  </FilesMatch>

  <FilesMatch "^.+-[A-Za-z0-9_-]{8}\\.(?:js|css|jpg|jpeg|png|webp|svg|woff2?)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
</IfModule>

<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /

  # Redirect HTTP -> HTTPS on Heroku router
  RewriteCond %{HTTP:X-Forwarded-Proto} =http
  RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]

  # Block direct HTTP access to internal helpers, migrations, SQL dumps, and dotfiles
  RewriteRule ^dipo_api/(?:db\\.php|vin_decoder\\.php|migrate\\.php|.*\\.sql|\\..*)$ - [F,L]

  # Serve PHP backend endpoints directly
  RewriteRule ^dipo_api/ - [L]

  # Serve Docusaurus static documentation under /docs/
  RewriteRule ^docs/?$ /docs/index.html [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{DOCUMENT_ROOT}/docs/$1/index.html -f
  RewriteRule ^docs/(.+?)/?$ /docs/$1/index.html [L]

  # Serve static assets directly
  RewriteCond %{REQUEST_FILENAME} -f
  RewriteRule ^ - [L]

  # Serve pre-rendered /dashboard without directory trailing-slash redirect
  RewriteRule ^dashboard(?:/.*)?$ /dashboard/index.html [L]

  # Serve explicit permanent Classic HMI route /classic
  RewriteRule ^classic(?:/.*)?$ /classic/index.html [L]

  # Serve pre-rendered /login and /dtc routes without falling back to Landing Page HTML
  RewriteRule ^login(?:/.*)?$ /login/index.html [L]
  RewriteRule ^dtc(?:/.*)?$ /dtc/index.html [L]

  # Serve pre-rendered /gcui and /gcui/dashboard (Google Cloud Console UI)
  RewriteRule ^gcui/?$ /gcui/index.html [L]
  RewriteRule ^gcui/dashboard(?:/.*)?$ /gcui/dashboard/index.html [L]

  # Root & SPA fallback
  RewriteRule ^ /index.html [L]
</IfModule>
`;

async function prerenderRoute(server, routePath, outFile) {
  const req = new Request(`http://localhost${routePath}`);
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const res = await server.fetch(req, {}, ctx);
  if (!res.ok) {
    throw new Error(`Failed to pre-render ${routePath}: HTTP ${res.status}`);
  }
  const html = await res.text();
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, html, "utf8");
  console.log(
    `[heroku-prep] Pre-rendered ${routePath} -> ${path.relative(rootDir, outFile)} (${html.length} bytes)`,
  );
}

async function main() {
  const serverMod = await import(pathToFileURL(serverEntryPath).href);
  const server = serverMod.default;
  if (!server || typeof server.fetch !== "function") {
    throw new Error(`Invalid SSR entry at ${serverEntryPath}`);
  }

  await mkdir(outputPublicDir, { recursive: true });
  await prerenderRoute(server, "/", path.join(outputPublicDir, "index.html"));
  await prerenderRoute(server, "/dashboard", path.join(outputPublicDir, "dashboard", "index.html"));
  await prerenderRoute(server, "/classic", path.join(outputPublicDir, "classic", "index.html"));
  await prerenderRoute(server, "/login", path.join(outputPublicDir, "login", "index.html"));
  await prerenderRoute(server, "/dtc", path.join(outputPublicDir, "dtc", "index.html"));
  await prerenderRoute(server, "/gcui", path.join(outputPublicDir, "gcui", "index.html"));
  await prerenderRoute(
    server,
    "/gcui/dashboard",
    path.join(outputPublicDir, "gcui", "dashboard", "index.html"),
  );

  await rm(backendDestDir, { recursive: true, force: true });
  if (skipPhp) {
    console.log("[vercel-prep] Skipped copying backend/dipo_api/*.php (--skip-php)");
  } else {
    await mkdir(backendDestDir, { recursive: true });
    await cp(backendSrcDir, backendDestDir, {
      recursive: true,
      force: true,
      filter: (src) => src === backendSrcDir || PUBLIC_PHP_FILES.has(path.basename(src)),
    });
    console.log(
      `[heroku-prep] Copied ${PUBLIC_PHP_FILES.size} whitelisted PHP files -> ${path.relative(rootDir, backendDestDir)}`,
    );
  }

  const docsIndexPath = path.join(docsBuildDir, "index.html");
  if (!existsSync(docsIndexPath)) {
    throw new Error(
      `Missing built Docusaurus index at ${docsIndexPath}; run "npm run docs:build" first.`,
    );
  }
  await rm(docsDestDir, { recursive: true, force: true });
  await mkdir(docsDestDir, { recursive: true });
  await cp(docsBuildDir, docsDestDir, { recursive: true, force: true });
  console.log(
    `[heroku-prep] Copied Docusaurus static build -> ${path.relative(rootDir, docsDestDir)}`,
  );

  const htaccessPath = path.join(outputPublicDir, ".htaccess");
  if (skipPhp) {
    await rm(htaccessPath, { force: true });
  } else {
    await writeFile(htaccessPath, HTACCESS_CONTENT, "utf8");
    console.log(`[heroku-prep] Generated ${path.relative(rootDir, htaccessPath)}`);
  }

  const pkgCheck = JSON.parse(await readFile(path.join(rootDir, "package.json"), "utf8"));
  console.log(
    `[${skipPhp ? "vercel-prep" : "heroku-prep"}] Ready for ${skipPhp ? "Vercel" : "Heroku"} deployment (${pkgCheck.name})`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[heroku-prep] Error:", err);
    process.exit(1);
  });
