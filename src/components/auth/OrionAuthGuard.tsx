import { useEffect, useState, type ReactNode } from "react";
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
        className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-4 text-foreground"
      >
        <p className="font-display text-sm font-medium tracking-[0.08em]">
          Memverifikasi sesi ORION...
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
