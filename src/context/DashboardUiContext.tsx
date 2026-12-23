import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/auth-store";
import { readStoredAuthToken } from "@/lib/orion-auth";
import {
  DEFAULT_PRIMARY_DASHBOARD_UI,
  PRIMARY_UI_STORAGE_KEY,
  readCachedPrimaryUi,
  resolveUiSettingsEndpointUrl,
  writeCachedPrimaryUi,
  type DashboardUiId,
  type DashboardUiSource,
} from "@/lib/dashboard-ui-preference";
import {
  DashboardUiContext,
  fetchGlobalPrimaryUi,
  postGlobalPrimaryUi,
  type DashboardUiContextValue,
  type SetPrimaryUiOptions,
  type SetPrimaryUiResult,
} from "./dashboard-ui-store";

export function DashboardUiProvider({ children }: { children: ReactNode }) {
  const { token, apiBase } = useAuth();
  const [primaryUi, setPrimaryUiState] = useState<DashboardUiId>(DEFAULT_PRIMARY_DASHBOARD_UI);
  const [source, setSource] = useState<DashboardUiSource>("default");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const localMutationTickRef = useRef(0);

  const refreshPrimaryUi = useCallback(
    async (apiUrl?: string) => {
      const effectiveToken = token ?? readStoredAuthToken();
      if (!effectiveToken) {
        return;
      }
      const startTick = localMutationTickRef.current;
      const targetEndpoint = resolveUiSettingsEndpointUrl(apiUrl ?? apiBase ?? undefined);
      const remote = await fetchGlobalPrimaryUi(targetEndpoint);
      if (!remote || startTick !== localMutationTickRef.current) return;

      const cached = readCachedPrimaryUi();
      if (remote.source === "server") {
        setPrimaryUiState(remote.ui);
        setSource("server");
        setUpdatedAt(remote.updatedAt);
        writeCachedPrimaryUi(remote.ui, "server", remote.updatedAt);
      } else if (cached.source === "local") {
        // Preserve explicit local preference when server still holds unconfigured default
        setPrimaryUiState(cached.ui);
        setSource("local");
      } else {
        setPrimaryUiState(remote.ui);
        setSource("default");
      }
    },
    [apiBase, token],
  );

  useEffect(() => {
    const cached = readCachedPrimaryUi();
    setPrimaryUiState(cached.ui);
    setSource(cached.source);
    setUpdatedAt(cached.updatedAt);
    setIsHydrated(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== PRIMARY_UI_STORAGE_KEY) return;
      const latest = readCachedPrimaryUi();
      setPrimaryUiState(latest.ui);
      setSource(latest.source);
      setUpdatedAt(latest.updatedAt);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    const effectiveToken = token ?? readStoredAuthToken();
    if (!effectiveToken) return;
    void refreshPrimaryUi(apiBase ?? undefined);
  }, [apiBase, refreshPrimaryUi, token]);

  const setPrimaryUi = useCallback(
    async (nextUi: DashboardUiId, options?: SetPrimaryUiOptions): Promise<SetPrimaryUiResult> => {
      localMutationTickRef.current += 1;
      setPrimaryUiState(nextUi);
      setSource("local");
      writeCachedPrimaryUi(nextUi, "local", updatedAt);
      setIsSaving(true);

      try {
        const endpoint = resolveUiSettingsEndpointUrl(options?.apiUrl ?? apiBase ?? undefined);
        const saved = await postGlobalPrimaryUi(
          endpoint,
          nextUi,
          options?.updatedBy?.trim() || "ORION Console",
        );
        if (saved.ok) {
          setSource("server");
          setUpdatedAt(saved.updatedAt);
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
      } finally {
        setIsSaving(false);
      }
    },
    [apiBase, updatedAt],
  );

  const value = useMemo<DashboardUiContextValue>(
    () => ({
      primaryUi,
      source,
      updatedAt,
      isSaving,
      isHydrated,
      setPrimaryUi,
      refreshPrimaryUi,
    }),
    [primaryUi, source, updatedAt, isSaving, isHydrated, setPrimaryUi, refreshPrimaryUi],
  );

  return <DashboardUiContext.Provider value={value}>{children}</DashboardUiContext.Provider>;
}
