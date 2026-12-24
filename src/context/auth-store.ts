import { createContext, useContext } from "react";
import type {
  OrionAuthErrorResult,
  OrionBranch,
  OrionPermissionKey,
  OrionPermissions,
  OrionUser,
} from "@/lib/orion-auth";

export interface AuthContextValue {
  token: string | null;
  user: OrionUser | null;
  permissions: OrionPermissions;
  branches: OrionBranch[];
  activeBranchId: number | null;
  apiBase: string | null;
  authRequired: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  isLoggingOut?: boolean | undefined;
  branchVersion: number;
  login: (
    email: string,
    password: string,
    apiBaseOverride?: string,
  ) => Promise<{ ok: true } | OrionAuthErrorResult>;
  logout: () => Promise<void>;
  refreshSession: (apiBaseOverride?: string) => Promise<void>;
  setActiveBranchId: (branchId: number | null) => void;
  setApiBaseOverride: (nextApiBase: string | null) => void;
  hasPermission: (key: OrionPermissionKey) => boolean;
  getAuthHeaders: (extra?: Record<string, string>) => Record<string, string>;
  clearSessionOnUnauthorized: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

const FALLBACK_AUTH_CONTEXT: AuthContextValue = {
  token: null,
  user: null,
  permissions: {},
  branches: [],
  activeBranchId: null,
  apiBase: null,
  authRequired: false,
  isAuthenticated: false,
  isLoading: false,
  isLoggingOut: false,
  branchVersion: 0,
  login: async () => ({
    ok: false,
    status: 0,
    message: "AuthProvider belum terpasang.",
  }),
  logout: async () => {},
  refreshSession: async () => {},
  setActiveBranchId: () => {},
  setApiBaseOverride: () => {},
  hasPermission: () => true,
  getAuthHeaders: (extra) => ({ Accept: "application/json", ...(extra ?? {}) }),
  clearSessionOnUnauthorized: () => {},
};

/**
 * Returns authentication & RBAC context. Safe outside `<AuthProvider>` for isolated unit tests.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  return ctx ?? FALLBACK_AUTH_CONTEXT;
}
