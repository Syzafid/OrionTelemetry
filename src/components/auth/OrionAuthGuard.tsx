import { useEffect, useState, type ReactNode } from "react";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { useAuth } from "@/context/auth-store";
import { readDemoSimulatorBypass } from "@/lib/orion-auth";

interface OrionAuthGuardProps {
  children: ReactNode;
}

/**
 * Redirects unauthenticated visitors to `/login` when Laravel authentication is required
 * (`VITE_ORION_AUTH_REQUIRED=true`), unless the user explicitly selected demo Simulator mode.
 */
export function OrionAuthGuard({ children }: OrionAuthGuardProps) {
  const { authRequired, isAuthenticated, isLoading } = useAuth();
  const [checkedBypass, setCheckedBypass] = useState(false);
  const [hasBypass, setHasBypass] = useState(false);

  useEffect(() => {
    setHasBypass(readDemoSimulatorBypass());
    setCheckedBypass(true);
  }, []);

  const shouldBlock = authRequired && !isAuthenticated && (!checkedBypass || !hasBypass);

  useEffect(() => {
    if (!authRequired || isLoading || isAuthenticated || !checkedBypass || hasBypass) return;
    if (typeof window !== "undefined") {
      window.location.replace("/login");
    }
  }, [authRequired, isLoading, isAuthenticated, checkedBypass, hasBypass]);

  if (!authRequired || isAuthenticated || (checkedBypass && hasBypass)) {
    return <>{children}</>;
  }

  if (isLoading || shouldBlock) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground"
      >
        <div className="orion-fade-up flex w-full max-w-xs flex-col items-center gap-3 rounded-[2px] border border-hairline border-t-2 border-t-primary bg-card px-6 py-5 text-center">
          <OrionLogo variant="emblem" animated="loading" className="h-8 w-8 shrink-0" />
          <p className="font-display text-sm font-medium tracking-[0.04em]">
            Memverifikasi sesi ORION...
          </p>
          <div className="orion-skeleton-bar h-1 w-full" aria-hidden="true" />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
