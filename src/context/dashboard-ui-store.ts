import { createContext, useContext, useMemo, useState } from "react";
import {
  parseDashboardUiId,
  readCachedPrimaryUi,
  resolveUiSettingsEndpointUrl,
  writeCachedPrimaryUi,
  type DashboardUiId,
  type DashboardUiSource,
} from "@/lib/dashboard-ui-preference";
import { readStoredAuthToken } from "@/lib/orion-auth";

export interface SetPrimaryUiOptions {
  apiUrl?: string | undefined;
  updatedBy?: string | undefined;
}

export interface SetPrimaryUiResult {
  ok: boolean;
  syncedGlobal: boolean;
  message: string;
}

export interface DashboardUiContextValue {
  primaryUi: DashboardUiId;
  source: DashboardUiSource;
  updatedAt: string | null;
  isSaving: boolean;
  isHydrated: boolean;
  setPrimaryUi: (
    nextUi: DashboardUiId,
    options?: SetPrimaryUiOptions,
  ) => Promise<SetPrimaryUiResult>;
  refreshPrimaryUi: (apiUrl?: string) => Promise<void>;
}

export const DashboardUiContext = createContext<DashboardUiContextValue | null>(null);

export async function fetchGlobalPrimaryUi(
  endpointUrl: string,
): Promise<{ ui: DashboardUiId; source: "server" | "default"; updatedAt: string | null } | null> {
  if (typeof fetch !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const token = readStoredAuthToken();
    const res = await fetch(endpointUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.toLowerCase().includes("application/json")) return null;
    const json = (await res.json()) as {
      status?: unknown;
      primary_dashboard_ui?: unknown;
      source?: unknown;
      updated_at?: unknown;
    };
    if (json.status !== "OK") return null;
    const ui = parseDashboardUiId(json.primary_dashboard_ui);
    if (!ui) return null;
    return {
      ui,
      source: json.source === "database" ? "server" : "default",
      updatedAt: typeof json.updated_at === "string" ? json.updated_at : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function postGlobalPrimaryUi(
  endpointUrl: string,
  nextUi: DashboardUiId,
  updatedBy: string,
): Promise<{ ok: boolean; updatedAt: string | null }> {
  if (typeof fetch !== "function") {
    return { ok: false, updatedAt: null };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const token = readStoredAuthToken();
    const res = await fetch(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        primary_dashboard_ui: nextUi,
        updated_by: updatedBy,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, updatedAt: null };
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.toLowerCase().includes("application/json")) return { ok: false, updatedAt: null };
    const json = (await res.json()) as {
      status?: unknown;
      primary_dashboard_ui?: unknown;
      updated_at?: unknown;
    };
    if (json.status !== "OK") return { ok: false, updatedAt: null };
    return {
      ok: true,
      updatedAt: typeof json.updated_at === "string" ? json.updated_at : null,
    };
  } catch {
    return { ok: false, updatedAt: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Returns the primary dashboard UI preference state.
 * Safe outside `<DashboardUiProvider>` (falls back to local storage cache for isolated component tests).
 */
export function useDashboardUi(): DashboardUiContextValue {
  const ctx = useContext(DashboardUiContext);
  const cached = useMemo(() => readCachedPrimaryUi(), []);
  const [fallbackUi, setFallbackUi] = useState<DashboardUiId>(cached.ui);
  const [fallbackSource, setFallbackSource] = useState<DashboardUiSource>(cached.source);
  const [fallbackUpdatedAt, setFallbackUpdatedAt] = useState<string | null>(cached.updatedAt);

  if (ctx) return ctx;

  return {
    primaryUi: fallbackUi,
    source: fallbackSource,
    updatedAt: fallbackUpdatedAt,
    isSaving: false,
    isHydrated: true,
    refreshPrimaryUi: async () => {},
    setPrimaryUi: async (nextUi, options) => {
      setFallbackUi(nextUi);
      setFallbackSource("local");
      writeCachedPrimaryUi(nextUi, "local", null);
      const saved = await postGlobalPrimaryUi(
        resolveUiSettingsEndpointUrl(options?.apiUrl),
        nextUi,
        options?.updatedBy?.trim() || "ORION Console",
      );
      if (saved.ok) {
        setFallbackSource("server");
        setFallbackUpdatedAt(saved.updatedAt);
        writeCachedPrimaryUi(nextUi, "server", saved.updatedAt);
        return {
          ok: true,
          syncedGlobal: true,
          message: "Tersimpan global ke server MySQL untuk semua perangkat.",
        };
      }
      return {
        ok: true,
        syncedGlobal: false,
        message: "Tersimpan lokal di browser ini (server MySQL belum terhubung).",
      };
    },
  };
}
