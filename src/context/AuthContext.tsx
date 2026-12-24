import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { AuthContext, type AuthContextValue } from "@/context/auth-store";
import { prefersReducedMotion } from "@/lib/motion-tokens";
import {
  buildOrionAuthHeaders,
  clearStoredAuthToken,
  fetchAuthMe,
  fetchBranches,
  isAuthRequiredEnv,
  loginWithSanctum,
  logoutWithSanctum,
  normalizeOrionApiBase,
  readStoredActiveBranchId,
  readStoredAuthToken,
  resolveLaravelApiBase,
  setDemoSimulatorBypass,
  writeStoredActiveBranchId,
  writeStoredAuthToken,
  type OrionAuthErrorResult,
  type OrionBranch,
  type OrionPermissionKey,
  type OrionPermissions,
  type OrionUser,
} from "@/lib/orion-auth";

const DEFAULT_API_BASE_FALLBACK = "http://localhost:8080/api/v1";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<OrionUser | null>(null);
  const [permissions, setPermissions] = useState<OrionPermissions>({});
  const [branches, setBranches] = useState<OrionBranch[]>([]);
  const [activeBranchId, setActiveBranchIdState] = useState<number | null>(null);
  const [apiBaseOverride, setApiBaseOverride] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [branchVersion, setBranchVersion] = useState<number>(0);
  const logoutTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (logoutTimerRef.current !== null) {
        window.clearTimeout(logoutTimerRef.current);
      }
    };
  }, []);

  const authRequired = isAuthRequiredEnv();
  const apiBase = useMemo(() => {
    if (apiBaseOverride && apiBaseOverride.trim()) {
      return normalizeOrionApiBase(apiBaseOverride) ?? resolveLaravelApiBase();
    }
    return resolveLaravelApiBase() ?? (authRequired ? DEFAULT_API_BASE_FALLBACK : null);
  }, [apiBaseOverride, authRequired]);

  const clearSession = useCallback(() => {
    clearStoredAuthToken();
    setToken(null);
    setUser(null);
    setPermissions({});
    setBranches([]);
    setActiveBranchIdState(null);
    writeStoredActiveBranchId(null);
  }, []);

  const hydrateSession = useCallback(
    async (candidateToken: string, base: string, preferredBranchId: number | null) => {
      const meRes = await fetchAuthMe(base, candidateToken, preferredBranchId);
      if (!meRes.ok) {
        if (meRes.status === 401 || meRes.status === 403) {
          clearSession();
        }
        return false;
      }

      setToken(candidateToken);
      setUser(meRes.data.user);
      setPermissions(meRes.data.permissions);

      const resolvedBranch =
        meRes.data.user.role === "SUPER_ADMIN"
          ? preferredBranchId
          : (meRes.data.user.branch_id ?? meRes.data.active_branch_id);
      setActiveBranchIdState(resolvedBranch);
      if (meRes.data.user.role !== "SUPER_ADMIN") {
        writeStoredActiveBranchId(null);
      }

      const branchList = await fetchBranches(base, candidateToken);
      setBranches(branchList);
      return true;
    },
    [clearSession],
  );

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const storedToken = readStoredAuthToken();
      const storedBranch = readStoredActiveBranchId();
      if (!storedToken || !apiBase) {
        if (!cancelled) setIsLoading(false);
        return;
      }
      await hydrateSession(storedToken, apiBase, storedBranch);
      if (!cancelled) setIsLoading(false);
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [apiBase, hydrateSession]);

  const login = useCallback(
    async (
      email: string,
      password: string,
      explicitBase?: string,
    ): Promise<{ ok: true } | OrionAuthErrorResult> => {
      const targetBase =
        normalizeOrionApiBase(explicitBase) ??
        normalizeOrionApiBase(apiBase) ??
        (authRequired ? "" : DEFAULT_API_BASE_FALLBACK);

      if (!targetBase) {
        return {
          ok: false,
          status: 0,
          message:
            "Konfigurasi URL server API tidak valid. Pastikan VITE_ORION_API_BASE diawali https://.",
        };
      }

      const res = await loginWithSanctum(targetBase, email, password);
      if (!res.ok) return res;

      setDemoSimulatorBypass(false);
      writeStoredAuthToken(res.data.token);
      setToken(res.data.token);
      setUser(res.data.user);
      setPermissions(res.data.permissions);
      setApiBaseOverride(targetBase);

      const initialBranch =
        res.data.user.role === "SUPER_ADMIN" ? readStoredActiveBranchId() : res.data.user.branch_id;
      setActiveBranchIdState(initialBranch);
      if (res.data.user.role !== "SUPER_ADMIN") {
        writeStoredActiveBranchId(null);
      }

      const branchList = await fetchBranches(targetBase, res.data.token);
      setBranches(branchList);
      setBranchVersion((v) => v + 1);
      return { ok: true };
    },
    [apiBase, authRequired],
  );

  const logout = useCallback(async () => {
    setIsLoggingOut(true);
    const delayMs =
      typeof window === "undefined" || prefersReducedMotion() || import.meta.env.MODE === "test"
        ? 0
        : 260;

    const revokePromise = token && apiBase ? logoutWithSanctum(apiBase, token) : Promise.resolve();
    const fadePromise =
      delayMs > 0
        ? new Promise<void>((resolve) => {
            if (logoutTimerRef.current !== null) {
              window.clearTimeout(logoutTimerRef.current);
            }
            logoutTimerRef.current = window.setTimeout(() => {
              logoutTimerRef.current = null;
              resolve();
            }, delayMs);
          })
        : Promise.resolve();

    await Promise.all([revokePromise, fadePromise]);
    clearSession();
    setBranchVersion((v) => v + 1);
    setIsLoggingOut(false);
  }, [token, apiBase, clearSession]);

  const refreshSession = useCallback(
    async (overrideBase?: string) => {
      const storedToken = token ?? readStoredAuthToken();
      const targetBase = overrideBase ?? apiBase;
      if (!storedToken || !targetBase) return;
      await hydrateSession(storedToken, targetBase, activeBranchId);
    },
    [token, apiBase, activeBranchId, hydrateSession],
  );

  const setActiveBranchId = useCallback(
    (nextBranchId: number | null) => {
      if (user?.role !== "SUPER_ADMIN") return;
      const normalized =
        typeof nextBranchId === "number" && Number.isFinite(nextBranchId) && nextBranchId > 0
          ? Math.floor(nextBranchId)
          : null;
      setActiveBranchIdState(normalized);
      writeStoredActiveBranchId(normalized);
      setBranchVersion((v) => v + 1);
    },
    [user?.role],
  );

  const hasPermission = useCallback(
    (key: OrionPermissionKey): boolean => {
      // Unauthenticated simulator/demo sessions remain operable unless auth is explicitly required.
      if (!user) {
        return !authRequired;
      }
      return Boolean(permissions[key]);
    },
    [user, permissions, authRequired],
  );

  const getAuthHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> =>
      buildOrionAuthHeaders({
        token,
        role: user?.role ?? null,
        activeBranchId,
        ...(extra ? { extra } : {}),
      }),
    [token, user?.role, activeBranchId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      permissions,
      branches,
      activeBranchId,
      apiBase,
      authRequired,
      isAuthenticated: Boolean(token && user),
      isLoading,
      isLoggingOut,
      branchVersion,
      login,
      logout,
      refreshSession,
      setActiveBranchId,
      setApiBaseOverride,
      hasPermission,
      getAuthHeaders,
      clearSessionOnUnauthorized: clearSession,
    }),
    [
      token,
      user,
      permissions,
      branches,
      activeBranchId,
      apiBase,
      authRequired,
      isLoading,
      isLoggingOut,
      branchVersion,
      login,
      logout,
      refreshSession,
      setActiveBranchId,
      hasPermission,
      getAuthHeaders,
      clearSession,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {isLoggingOut && (
        <div
          role="status"
          aria-live="polite"
          className="orion-fade-up fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background text-foreground"
        >
          <OrionLogo variant="emblem" className="h-9 w-9" />
          <p className="text-xs font-medium tracking-[0.06em] text-muted-foreground">
            Mengakhiri sesi...
          </p>
        </div>
      )}
    </AuthContext.Provider>
  );
}
