import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, MotionConfig } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  Server,
  ShieldAlert,
  Sun,
  WifiOff,
} from "lucide-react";
import { LoginTelemetryShowcase } from "@/components/auth/LoginTelemetryShowcase";
import {
  persistGcuiTheme,
  readInitialGcuiTheme,
  type GcuiTheme,
} from "@/components/gcui/gcui-theme";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { ThemeToggle } from "@/components/hmi/ThemeToggle";
import { useAuth } from "@/context/auth-store";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTheme } from "@/context/theme-store";
import { DURATION, EASE_SMOOTH, prefersReducedMotion } from "@/lib/motion-tokens";
import { setDemoSimulatorBypass } from "@/lib/orion-auth";
import { runViewTransition } from "@/lib/view-transition";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Masuk - ORION Telemetry & Digital Twin Workbench" },
      {
        name: "description",
        content:
          "Masuk ke konsol pemantauan aki 12V, telemetri OBD-II, dan manajemen cabang ORION.",
      },
    ],
  }),
  component: LoginPage,
});

type LoginErrorKind = "INVALID_CREDENTIALS" | "RATE_LIMIT" | "NETWORK" | "GENERIC";

function classifyLoginError(status: number, message: string): LoginErrorKind {
  if (status === 429) return "RATE_LIMIT";
  if (status === 401) return "INVALID_CREDENTIALS";
  if (status === 0 || /failed to fetch|networkerror|tidak dapat terhubung/i.test(message)) {
    return "NETWORK";
  }
  return "GENERIC";
}

function resolveSafeRedirectTarget(fallbackPath: string): string {
  if (typeof window === "undefined") return fallbackPath;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("redirect")?.trim() ?? "";
    if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/login")) {
      return raw;
    }
  } catch {
    // Ignore malformed query strings
  }
  return fallbackPath;
}

const LOGIN_SUCCESS_REDIRECT_DELAY_MS = 420;

function LoginPage() {
  const { login, apiBase } = useAuth();
  const { primaryUi } = useDashboardUi();
  const { theme: classicTheme } = useTheme();

  // Mirror Landing Page theme policy: GCUI defaults strictly to light, Classic follows ThemeProvider.
  const [gcuiTheme, setGcuiTheme] = useState<GcuiTheme>("light");
  useEffect(() => {
    const saved = readInitialGcuiTheme();
    if (saved !== "light") {
      setGcuiTheme(saved);
    }
  }, []);

  const isGcuiPrimary = primaryUi === "gcui";
  const resolvedTheme: "dark" | "light" = isGcuiPrimary ? gcuiTheme : classicTheme;

  const handleToggleGcuiTheme = () => {
    runViewTransition(() => {
      setGcuiTheme((prev) => {
        const next: GcuiTheme = prev === "light" ? "dark" : "light";
        persistGcuiTheme(next);
        return next;
      });
    });
  };

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [endpointUrl, setEndpointUrl] = useState(apiBase ?? "http://localhost:8080/api/v1");
  const [showEndpoint, setShowEndpoint] = useState(false);

  useEffect(() => {
    if (apiBase && !showEndpoint) {
      setEndpointUrl(apiBase);
    }
  }, [apiBase, showEndpoint]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loginTransitionTarget, setLoginTransitionTarget] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ kind: LoginErrorKind; message: string } | null>(
    null,
  );
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const targetDashboardRoute = primaryUi === "classic" ? "/classic" : "/gcui/dashboard";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || loginTransitionTarget) return;
    setErrorState(null);

    if (!email.trim() || !password) {
      setErrorState({
        kind: "GENERIC",
        message: "Email dan kata sandi wajib diisi.",
      });
      return;
    }

    setSubmitting(true);
    const res = await login(email, password, showEndpoint ? endpointUrl : (apiBase ?? endpointUrl));
    setSubmitting(false);

    if (!res.ok) {
      const kind = classifyLoginError(res.status, res.message);
      const friendlyMessage =
        kind === "NETWORK"
          ? "Server API tidak terjangkau. Periksa koneksi & alamat endpoint."
          : kind === "RATE_LIMIT"
            ? "Terlalu banyak percobaan. Tunggu 1 menit lalu coba lagi."
            : kind === "INVALID_CREDENTIALS"
              ? "Periksa kembali email dan kata sandi Anda."
              : res.message;
      setErrorState({ kind, message: friendlyMessage });
      return;
    }

    const nextRoute = resolveSafeRedirectTarget(targetDashboardRoute);
    setLoginTransitionTarget(nextRoute);

    if (typeof window !== "undefined") {
      if (prefersReducedMotion()) {
        window.location.replace(nextRoute);
        return;
      }
      redirectTimerRef.current = window.setTimeout(() => {
        window.location.replace(nextRoute);
      }, LOGIN_SUCCESS_REDIRECT_DELAY_MS);
    }
  };

  const handleOpenDemoSimulator = () => {
    setDemoSimulatorBypass(true);
    if (typeof window !== "undefined") {
      window.location.replace(`${targetDashboardRoute}?source=sim`);
    }
  };

  const errorHeading =
    errorState?.kind === "RATE_LIMIT"
      ? "Batas Percobaan Tercapai (HTTP 429)"
      : errorState?.kind === "NETWORK"
        ? "Koneksi Server Gagal"
        : errorState?.kind === "INVALID_CREDENTIALS"
          ? "Email atau Kata Sandi Salah"
          : "Login Gagal";

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        data-login-ui={primaryUi}
        {...(isGcuiPrimary ? { "data-gcui-theme": gcuiTheme } : {})}
        initial={false}
        animate={loginTransitionTarget ? { opacity: 0.92, scale: 0.994 } : { opacity: 1, scale: 1 }}
        transition={{ duration: 0.42, ease: EASE_SMOOTH }}
        className="h-dvh overflow-hidden bg-background text-foreground lg:grid lg:grid-cols-12"
      >
        {/* Left technical showcase panel (visible on lg+) */}
        <LoginTelemetryShowcase theme={resolvedTheme} />

        {/* Right authentication panel */}
        <div
          data-testid="login-right-panel"
          className="flex h-full min-h-0 flex-col overflow-hidden lg:col-span-5"
        >
          <header className="flex shrink-0 items-center justify-between border-b border-hairline px-4 py-2.5 sm:px-6 lg:border-b-0">
            <Link
              to="/"
              className="group inline-flex min-h-[40px] items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px] lg:pointer-events-none lg:invisible"
            >
              <OrionLogo
                variant="emblem"
                theme={resolvedTheme}
                mode="svg"
                animated={submitting ? "loading" : "enter"}
                className="h-7 w-7 shrink-0"
              />
              <span className="font-display text-sm font-semibold tracking-[0.08em]">ORION</span>
            </Link>

            <div className="flex items-center gap-2">
              <a
                href="/docs/"
                className="orion-press inline-flex min-h-[40px] items-center rounded-[2px] border border-hairline px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px] lg:hidden"
              >
                Dokumen
              </a>
              {isGcuiPrimary ? (
                <button
                  type="button"
                  onClick={handleToggleGcuiTheme}
                  aria-label={
                    gcuiTheme === "light" ? "Aktifkan Mode Gelap" : "Aktifkan Mode Terang"
                  }
                  aria-pressed={gcuiTheme === "light"}
                  title={
                    gcuiTheme === "light"
                      ? "Tema: Terang. Klik untuk beralih ke Gelap"
                      : "Tema: Gelap. Klik untuk beralih ke Terang"
                  }
                  className="orion-press flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-[2px] border border-transparent text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px] sm:min-w-[36px]"
                >
                  {gcuiTheme === "light" ? (
                    <Moon size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Sun size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              ) : (
                <ThemeToggle variant="ghost" />
              )}
            </div>
          </header>

          <main
            data-testid="login-right-scroll"
            className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-2 sm:px-6"
          >
            <div className="mx-auto my-auto w-full max-w-[400px] py-3">
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: DURATION.view, ease: EASE_SMOOTH }}
                className="w-full rounded-[2px] border border-hairline border-t-2 border-t-primary bg-card p-5 sm:p-6"
              >
                {loginTransitionTarget ? (
                  <motion.div
                    key="login-success-state"
                    role="status"
                    aria-live="polite"
                    initial={{ opacity: 0, y: 8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: DURATION.view, ease: EASE_SMOOTH }}
                    className="space-y-4 py-6 text-center"
                  >
                    <div className="mx-auto grid h-11 w-11 place-items-center rounded-[2px] border border-emerald/60 bg-emerald/10">
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="h-5 w-5 text-emerald"
                        fill="none"
                      >
                        <motion.path
                          d="M5 12.5L9.5 17L19 7.5"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="square"
                          strokeLinejoin="miter"
                          initial={{ pathLength: 0 }}
                          animate={{ pathLength: 1 }}
                          transition={{ duration: 0.28, ease: EASE_SMOOTH }}
                        />
                      </svg>
                    </div>

                    <div className="space-y-1">
                      <p className="font-mono text-xs font-medium tracking-[0.08em] text-emerald">
                        SESI TERVERIFIKASI
                      </p>
                      <h1 className="font-display text-lg font-semibold text-foreground sm:text-xl">
                        Akses Diterima
                      </h1>
                      <p className="text-xs leading-snug text-muted-foreground">
                        Menyiapkan workspace ORION...
                      </p>
                    </div>

                    <div className="h-[2px] w-full overflow-hidden bg-hairline">
                      <motion.div
                        className="h-full w-full origin-left bg-primary"
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: 0.48, ease: EASE_SMOOTH }}
                      />
                    </div>
                  </motion.div>
                ) : (
                  <motion.div key="login-form-state" initial={false} animate={{ opacity: 1 }}>
                    <div className="orion-stagger mb-3.5 space-y-1 border-b border-hairline pb-3">
                      <p className="font-mono text-xs font-medium tracking-[0.08em] text-muted-foreground">
                        Akses Operator Cabang
                      </p>
                      <h1 className="font-display text-lg font-semibold tracking-[0.02em] text-foreground sm:text-xl">
                        Masuk ke Konsol ORION
                      </h1>
                      <p className="text-xs leading-snug text-muted-foreground">
                        Gunakan akun operasional cabang untuk mengakses telemetri armada.
                      </p>
                    </div>

                    {errorState && (
                      <div
                        role="alert"
                        className="orion-banner-in mb-3 flex items-start gap-2 rounded-[2px] border border-crimson/60 bg-crimson/10 px-3 py-2 text-xs leading-snug text-crimson"
                      >
                        {errorState.kind === "NETWORK" ? (
                          <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : errorState.kind === "RATE_LIMIT" ? (
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <p className="min-w-0 text-foreground">
                          <strong className="mr-1.5 font-semibold text-crimson">
                            {errorHeading}:
                          </strong>
                          {errorState.message}
                        </p>
                      </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
                      <div className="space-y-1">
                        <label
                          htmlFor="login-email"
                          className="block font-display text-xs font-medium tracking-[0.03em] text-foreground"
                        >
                          Email Operator
                        </label>
                        <div className="relative">
                          <Mail
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <input
                            id="login-email"
                            name="email"
                            type="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              if (errorState) setErrorState(null);
                            }}
                            placeholder="nama@orion.local"
                            className="h-10 w-full rounded-[2px] border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="login-password"
                          className="block font-display text-xs font-medium tracking-[0.03em] text-foreground"
                        >
                          Kata Sandi
                        </label>
                        <div className="relative">
                          <Lock
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <input
                            id="login-password"
                            name="password"
                            type={showPassword ? "text" : "password"}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (errorState) setErrorState(null);
                            }}
                            placeholder="Masukkan kata sandi"
                            className="h-10 w-full rounded-[2px] border border-input bg-background pl-9 pr-11 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-10"
                          />
                          <button
                            type="button"
                            aria-pressed={showPassword}
                            aria-label={
                              showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"
                            }
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute right-0 top-1/2 grid h-10 w-10 -translate-y-1/2 cursor-pointer place-items-center rounded-[2px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:right-1 sm:h-8 sm:w-8"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5 border-t border-hairline pt-2">
                        <button
                          type="button"
                          onClick={() => setShowEndpoint((prev) => !prev)}
                          aria-expanded={showEndpoint}
                          className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px]"
                        >
                          <Server className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {showEndpoint
                              ? "Sembunyikan Endpoint API"
                              : "Atur Endpoint Laravel API"}
                          </span>
                          <ChevronDown
                            className={`orion-chevron h-3.5 w-3.5 ${showEndpoint ? "rotate-180" : ""}`}
                            aria-hidden="true"
                          />
                        </button>

                        {showEndpoint && (
                          <div className="orion-collapse-in space-y-1">
                            <label
                              htmlFor="login-api-base"
                              className="block text-xs text-muted-foreground"
                            >
                              Base URL API v1
                            </label>
                            <input
                              id="login-api-base"
                              type="url"
                              value={endpointUrl}
                              onChange={(e) => setEndpointUrl(e.target.value)}
                              spellCheck={false}
                              className="num h-9 w-full rounded-[2px] border border-input bg-background px-3 text-xs text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="orion-press orion-chip-interactive group flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[2px] bg-primary px-4 text-xs font-semibold tracking-[0.06em] text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {submitting && (
                          <Loader2
                            className="h-4 w-4 motion-safe:animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        <span>{submitting ? "Memverifikasi Sesi..." : "Masuk ke Dashboard"}</span>
                        {!submitting && (
                          <ArrowRight className="orion-icon-shift h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </form>

                    <div className="mt-3.5 space-y-2 border-t border-hairline pt-3">
                      <button
                        type="button"
                        onClick={handleOpenDemoSimulator}
                        className="orion-press orion-chip-interactive flex min-h-[40px] w-full cursor-pointer items-center justify-center rounded-[2px] border border-input bg-background px-4 text-xs font-medium text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-h-0"
                      >
                        Buka Mode Simulator Demo
                      </button>
                      <p className="text-xs leading-snug text-muted-foreground">
                        Akses otomatis sesuai peran:{" "}
                        <span className="font-mono text-foreground">SUPER_ADMIN</span>,{" "}
                        <span className="font-mono text-foreground">BRANCH_ADMIN</span>,{" "}
                        <span className="font-mono text-foreground">SERVICE_TECH</span>,{" "}
                        <span className="font-mono text-foreground">YARD_STAFF</span>.
                      </p>
                    </div>
                  </motion.div>
                )}
              </motion.div>

              {/* Mobile compact footer links (desktop uses left showcase footer) */}
              <div className="mt-3 flex items-center justify-center gap-4 text-xs text-muted-foreground lg:hidden">
                <Link
                  to="/"
                  className="inline-flex min-h-[40px] items-center px-2 font-medium transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0 sm:px-0"
                >
                  Beranda
                </Link>
                <span className="h-3 w-px bg-hairline" aria-hidden="true" />
                <span>DIPO SM Raja &amp; DIPO Medan</span>
              </div>
            </div>
          </main>
        </div>
      </motion.div>
    </MotionConfig>
  );
}
