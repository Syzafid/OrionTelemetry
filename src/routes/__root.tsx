import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { PwaUpdateBanner } from "@/components/shared/PwaUpdateBanner";
import { ThemeProvider } from "@/context/ThemeContext";
import { AuthProvider } from "@/context/AuthContext";
import { DashboardUiProvider } from "@/context/DashboardUiContext";
import { registerPwaServiceWorkerSafely } from "@/lib/pwa-install";

import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import appCss from "../styles.css?url";

const THEME_INIT_SCRIPT = `(function(){try{var k='orion_theme';var s=localStorage.getItem(k);var t=(s==='light'||s==='dark')?s:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');var r=document.documentElement;r.dataset.theme=t;r.classList.toggle('dark',t==='dark');r.classList.toggle('light',t==='light');var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',t==='light'?'#F4F5F7':'#0E1116');var i=document.querySelector('link[rel="icon"][type="image/svg+xml"]');if(i)i.setAttribute('href',t==='light'?'/logo/orion_icon_light.svg':'/logo/orion_icon_dark.svg');}catch(e){}})();`;

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-lg rounded-[6px] border border-hairline bg-card p-6 text-center shadow-sm sm:p-8">
        <OrionLogo variant="emblem" className="mx-auto h-12 w-12" />
        <p className="mt-4 num text-5xl font-semibold tracking-tight text-foreground">404</p>
        <h1 className="mt-2 font-display text-xl font-semibold text-foreground">
          Halaman Tidak Ditemukan
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Alamat yang Anda buka tidak tersedia di sistem ORION. Pilih salah satu ruang kerja di
          bawah ini untuk melanjutkan pemantauan.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <Link
            to="/dashboard"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[6px] bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Buka Dashboard
          </Link>
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[6px] border border-input bg-background px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Beranda (/)
          </Link>
          <a
            href="/docs/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[6px] border border-input bg-background px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Dokumentasi Teknis
          </a>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-lg rounded-[6px] border border-hairline bg-card p-6 text-center shadow-sm sm:p-8">
        <OrionLogo variant="emblem" className="mx-auto h-12 w-12" />
        <h1 className="mt-4 font-display text-xl font-semibold tracking-tight text-foreground">
          Halaman Gagal Dimuat
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Terjadi gangguan sementara saat menyiapkan modul ORION. Muat ulang halaman ini atau buka
          ruang kerja cadangan.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[6px] bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Coba Muat Ulang
          </button>
          <a
            href="/gcui/dashboard"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[6px] border border-input bg-background px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Cloud Console
          </a>
          <a
            href="/classic"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[6px] border border-input bg-background px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            HMI Klasik
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ORION: Onboard Reporting for Inventory & Operational Notifications" },
      {
        name: "description",
        content:
          "ORION (Onboard Reporting for Inventory & Operational Notifications): Stock yard digital twin and fleet telemetry monitoring system.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#0E1116" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "ORION" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/logo/orion_icon_dark.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/icons/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    void registerPwaServiceWorkerSafely();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <DashboardUiProvider>
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <Outlet />
            <PwaUpdateBanner />
          </DashboardUiProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
