import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import {
  acknowledgeDtcEvent,
  buildSimulatorDtcDataset,
  createDtcTicket,
  downloadDtcLogsCsv,
  DTC_SEVERITY_LABELS,
  DTC_STATUS_LABELS,
  DTC_SYSTEM_LABELS,
  fetchDtcActive,
  fetchDtcDetail,
  fetchDtcLogs,
  fetchDtcSummary,
  formatDtcDuration,
  formatWibTimestamp,
  type DtcEventRecord,
  type DtcSummaryResponse,
} from "@/lib/dtc-diagnostics";
import { toLocalIsoDate } from "@/lib/log-filters";
import { isLaravelApiUrl, resolveLaravelApiBase } from "@/lib/orion-auth";
import { cn } from "@/lib/utils";
import { DtcDetailDrawer } from "./DtcDetailDrawer";

type DtcTabId = "active" | "logs";

interface DtcDiagnosticsWorkspaceProps {
  variant?: "gcui" | "classic";
}

export function DtcDiagnosticsWorkspace({ variant = "gcui" }: DtcDiagnosticsWorkspaceProps) {
  const isGcui = variant === "gcui";
  const { units, dataSource, apiUrl, apiStatus, lastSyncTime, isOfflineSnapshot } = useTelemetry();
  const {
    user,
    branches,
    activeBranchId,
    isAuthenticated,
    hasPermission,
    getAuthHeaders,
    apiBase: authApiBase,
  } = useAuth();

  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const canManageTickets = hasPermission("ops.ticket.manage");
  const apiBase = authApiBase ?? (isLaravelApiUrl(apiUrl) ? resolveLaravelApiBase(apiUrl) : null);
  const isLiveLaravel = dataSource === "LIVE_API" && isAuthenticated && Boolean(apiBase);

  const [tab, setTab] = useState<DtcTabId>("active");
  const [branchFilter, setBranchFilter] = useState<string>(
    activeBranchId ? String(activeBranchId) : "ALL",
  );
  const [search, setSearch] = useState("");
  const [systemFilter, setSystemFilter] = useState("ALL");
  const [severityFilter, setSeverityFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [datePreset, setDatePreset] = useState<"ALL" | "7D" | "30D" | "CUSTOM">("ALL");

  const applyDatePreset = (preset: "ALL" | "7D" | "30D") => {
    setDatePreset(preset);
    if (preset === "ALL") {
      setFromDate("");
      setToDate("");
      return;
    }
    const now = new Date();
    const daysBack = preset === "7D" ? 6 : 29;
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);
    setFromDate(toLocalIsoDate(start));
    setToDate(toLocalIsoDate(now));
  };

  const [summary, setSummary] = useState<DtcSummaryResponse | null>(null);
  const [events, setEvents] = useState<DtcEventRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<DtcEventRecord | null>(null);
  const [unitHistory, setUnitHistory] = useState<DtcEventRecord[]>([]);

  const simEvents = useMemo(() => buildSimulatorDtcDataset(units), [units]);

  useEffect(() => {
    setBranchFilter(activeBranchId ? String(activeBranchId) : "ALL");
  }, [activeBranchId]);

  const loadData = useCallback(async () => {
    if (!isLiveLaravel || !apiBase) {
      setErrorMsg(null);
      const q = search.trim().toUpperCase();
      const filtered = simEvents.filter((ev) => {
        if (systemFilter !== "ALL" && ev.system !== systemFilter) return false;
        if (severityFilter !== "ALL" && ev.severity !== severityFilter) return false;
        if (statusFilter !== "ALL" && ev.status !== statusFilter) return false;
        if (
          q &&
          !ev.unit_id.toUpperCase().includes(q) &&
          !ev.code.toUpperCase().includes(q) &&
          !(ev.bay ?? "").toUpperCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
      setEvents(filtered);
      setTotal(filtered.length);
      setSummary({
        active_count: simEvents.filter((e) => e.status === "active").length,
        acknowledged_count: simEvents.filter((e) => e.status === "acknowledged").length,
        open_count: simEvents.filter((e) => e.status !== "cleared").length,
        critical_count: simEvents.filter((e) => e.severity === "critical").length,
        warning_count: simEvents.filter((e) => e.severity === "warning").length,
        recurring_count: simEvents.filter((e) => e.occurrence_count >= 2).length,
        cleared_7d_count: 0,
        top_codes: [],
      });
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    const headers = getAuthHeaders();
    const filterPayload = {
      ...(isSuperAdmin && branchFilter !== "ALL" ? { branch_id: branchFilter } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(systemFilter !== "ALL" ? { system: systemFilter } : {}),
      ...(severityFilter !== "ALL" ? { severity: severityFilter } : {}),
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(tab === "logs" && fromDate ? { from: fromDate } : {}),
      ...(tab === "logs" && toDate ? { to: toDate } : {}),
      per_page: 50,
    };

    const [sumRes, listRes] = await Promise.all([
      fetchDtcSummary(apiBase, headers, isSuperAdmin ? branchFilter : undefined),
      tab === "active"
        ? fetchDtcActive(apiBase, headers, filterPayload)
        : fetchDtcLogs(apiBase, headers, filterPayload),
    ]);

    if (sumRes.ok) {
      setSummary(sumRes.data);
    }
    if (listRes.ok) {
      setEvents(listRes.data.data);
      setTotal(listRes.data.total);
    } else {
      setEvents([]);
      setTotal(0);
      setErrorMsg(listRes.message);
    }
    setLoading(false);
  }, [
    isLiveLaravel,
    apiBase,
    simEvents,
    getAuthHeaders,
    isSuperAdmin,
    branchFilter,
    search,
    systemFilter,
    severityFilter,
    statusFilter,
    tab,
    fromDate,
    toDate,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleOpenDetail = async (ev: DtcEventRecord) => {
    setSelectedEvent(ev);
    setDrawerOpen(true);
    if (!isLiveLaravel || !apiBase) {
      setUnitHistory(simEvents.filter((item) => item.unit_id === ev.unit_id));
      return;
    }
    setDrawerLoading(true);
    const res = await fetchDtcDetail(apiBase, getAuthHeaders(), ev.id);
    if (res.ok) {
      setSelectedEvent(res.data.event);
      setUnitHistory(res.data.unit_history);
    }
    setDrawerLoading(false);
  };

  const handleAcknowledge = async (eventId: number, note: string) => {
    if (!apiBase) return;
    const res = await acknowledgeDtcEvent(apiBase, getAuthHeaders(), eventId, note);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    setSelectedEvent(res.event);
    toast.success(`DTC ${res.event.code} ditandai sudah ditangani.`);
    void loadData();
  };

  const handleCreateTicket = async (eventId: number, assignedTo: string) => {
    if (!apiBase) return;
    const res = await createDtcTicket(apiBase, getAuthHeaders(), eventId, {
      ...(assignedTo ? { assigned_to: assignedTo } : {}),
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    setSelectedEvent(res.event);
    toast.success(`Tiket servis ${res.ticketCode} berhasil ditautkan.`);
    void loadData();
  };

  const handleExportCsv = async () => {
    if (!isLiveLaravel || !apiBase) {
      toast.info("Ekspor CSV riwayat DTC memerlukan koneksi LIVE_API.");
      return;
    }
    const res = await downloadDtcLogsCsv(apiBase, getAuthHeaders(), {
      ...(isSuperAdmin && branchFilter !== "ALL" ? { branch_id: branchFilter } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(systemFilter !== "ALL" ? { system: systemFilter } : {}),
      ...(severityFilter !== "ALL" ? { severity: severityFilter } : {}),
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
    });
    if (res.ok) toast.success("File CSV log riwayat DTC berhasil diunduh.");
    else toast.error(res.message ?? "Gagal mengunduh CSV DTC.");
  };

  const hasActiveFilter = Boolean(
    search.trim() ||
    systemFilter !== "ALL" ||
    severityFilter !== "ALL" ||
    statusFilter !== "ALL" ||
    fromDate ||
    toDate,
  );

  const resetAllFilters = () => {
    setSearch("");
    setSystemFilter("ALL");
    setSeverityFilter("ALL");
    setStatusFilter("ALL");
    setFromDate("");
    setToDate("");
    setDatePreset("ALL");
  };

  const cardClass = isGcui
    ? "rounded-[2px] border border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
    : "rounded-[2px] border border-hairline bg-card text-foreground";

  const controlClass = isGcui
    ? "gcui-focus gcui-control min-h-[44px] rounded-[2px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] sm:h-9 sm:min-h-0"
    : "min-h-[44px] rounded-[2px] border border-input bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-h-0";

  const mutedClass = isGcui ? "text-[var(--gc-ink-muted)]" : "text-muted-foreground";

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className={cn(cardClass, "flex flex-wrap items-center justify-between gap-3 p-4")}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-crimson" aria-hidden="true" />
            <h2 className="text-base font-semibold">DTC Diagnostics &amp; Log Riwayat</h2>
            {!isLiveLaravel ? (
              <span className="rounded-[2px] border border-amber/50 bg-amber/10 px-1.5 py-0.5 text-xs font-semibold text-amber">
                SIMULATOR
              </span>
            ) : isOfflineSnapshot || apiStatus === "FALLBACK_ERROR" ? (
              <span className="num rounded-[2px] border border-crimson/50 bg-crimson/10 px-1.5 py-0.5 text-xs font-semibold text-crimson">
                Offline {lastSyncTime ? `· ${lastSyncTime} WIB` : ""}
              </span>
            ) : apiStatus === "CONNECTING" ? (
              <span className="rounded-[2px] border border-amber/50 bg-amber/10 px-1.5 py-0.5 text-xs font-semibold text-amber">
                Menyinkronkan...
              </span>
            ) : (
              <span className="num rounded-[2px] border border-emerald/50 bg-emerald/10 px-1.5 py-0.5 text-xs font-semibold text-emerald">
                Live {lastSyncTime ? `· ${lastSyncTime} WIB` : ""}
              </span>
            )}
          </div>
          <p className={cn("mt-0.5 text-xs", mutedClass)}>
            Pemantauan siklus hidup kode gangguan OBD-II SAE J2012 (P/C/B/U) dan catatan penanganan
            teknisi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[2px] border border-current/15 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab("active")}
              className={cn(
                "orion-press min-h-[44px] cursor-pointer rounded-[2px] px-3 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]",
                tab === "active"
                  ? isGcui
                    ? "bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "bg-foreground text-background"
                  : mutedClass,
              )}
            >
              DTC Aktif &amp; Diagnosa
            </button>
            <button
              type="button"
              onClick={() => setTab("logs")}
              className={cn(
                "orion-press min-h-[44px] cursor-pointer rounded-[2px] px-3 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]",
                tab === "logs"
                  ? isGcui
                    ? "bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                    : "bg-foreground text-background"
                  : mutedClass,
              )}
            >
              Log Riwayat DTC
            </button>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className={cn(
              "orion-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[2px] border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px]",
              isGcui
                ? "gcui-focus gcui-btn-secondary"
                : "border-input bg-background text-foreground hover:bg-secondary",
            )}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden="true"
            />
            <span>Segarkan</span>
          </button>
          {tab === "logs" && (
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className={cn(
                "orion-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[2px] px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[36px]",
                isGcui
                  ? "gcui-focus gcui-btn-primary"
                  : "bg-foreground text-background hover:bg-foreground/90",
              )}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="orion-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "DTC Aktif",
            value: summary?.active_count ?? 0,
            hint: `${summary?.acknowledged_count ?? 0} sedang ditangani`,
            tone: (summary?.active_count ?? 0) > 0 ? "text-amber" : "text-emerald",
          },
          {
            label: "Kritis",
            value: summary?.critical_count ?? 0,
            hint: "Perlu tindakan segera",
            tone: (summary?.critical_count ?? 0) > 0 ? "text-crimson" : "text-emerald",
          },
          {
            label: "Berulang",
            value: summary?.recurring_count ?? 0,
            hint: "Kemunculan >= 2 kali",
            tone: "",
          },
          {
            label: "Cleared 7 Hari",
            value: summary?.cleared_7d_count ?? 0,
            hint: "Hilang pada CAN sehat",
            tone: "text-emerald",
          },
        ].map((kpi) => (
          <div key={kpi.label} className={cn(cardClass, "orion-card-lift p-3.5")}>
            <div className={cn("text-xs", mutedClass)}>{kpi.label}</div>
            <div className={cn("num mt-1 text-2xl font-semibold", kpi.tone)}>{kpi.value}</div>
            <div className={cn("mt-0.5 text-xs", mutedClass)}>{kpi.hint}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className={cn(cardClass, "grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-6")}>
        <label className="relative lg:col-span-2">
          <span className="sr-only">Cari unit, bay, atau kode DTC</span>
          <Search
            className={cn("pointer-events-none absolute left-2.5 top-2.5 h-4 w-4", mutedClass)}
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari unit, bay, atau kode DTC..."
            className={cn(controlClass, "w-full pl-8")}
          />
        </label>

        {isSuperAdmin && branches.length > 0 && (
          <select
            aria-label="Filter cabang DTC"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className={controlClass}
          >
            <option value="ALL">Semua Cabang</option>
            {branches.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.code} - {b.name}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Filter sistem DTC"
          value={systemFilter}
          onChange={(e) => setSystemFilter(e.target.value)}
          className={controlClass}
        >
          <option value="ALL">Semua Sistem</option>
          {(["P", "C", "B", "U"] as const).map((sys) => (
            <option key={sys} value={sys}>
              {sys} - {DTC_SYSTEM_LABELS[sys]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter severity DTC"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className={controlClass}
        >
          <option value="ALL">Semua Severity</option>
          <option value="critical">Kritis</option>
          <option value="warning">Peringatan</option>
          <option value="info">Info</option>
        </select>

        <select
          aria-label="Filter status DTC"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={controlClass}
        >
          <option value="ALL">Semua Status</option>
          <option value="active">Aktif</option>
          <option value="acknowledged">Ditangani</option>
          <option value="cleared">Cleared</option>
        </select>

        {tab === "logs" && (
          <>
            <div
              className="flex flex-wrap items-center gap-1.5 sm:col-span-2 lg:col-span-4"
              role="group"
              aria-label="Preset rentang tanggal log DTC"
            >
              {(
                [
                  { id: "7D", label: "7 Hari" },
                  { id: "30D", label: "30 Hari" },
                  { id: "ALL", label: "Semua" },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={datePreset === preset.id}
                  onClick={() => applyDatePreset(preset.id)}
                  className={cn(
                    "orion-press inline-flex min-h-[44px] cursor-pointer items-center rounded-[2px] border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]",
                    datePreset === preset.id
                      ? isGcui
                        ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-ink)]"
                        : "border-foreground bg-foreground text-background"
                      : isGcui
                        ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]"
                        : "border-input bg-background text-foreground hover:bg-secondary",
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              type="date"
              aria-label="Tanggal awal log DTC"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setDatePreset("CUSTOM");
              }}
              className={cn(controlClass, "num")}
            />
            <input
              type="date"
              aria-label="Tanggal akhir log DTC"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setDatePreset("CUSTOM");
              }}
              className={cn(controlClass, "num")}
            />
          </>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="orion-banner-in flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-crimson/50 bg-crimson/10 px-3 py-2 text-xs text-crimson"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="orion-press inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-[2px] border border-crimson/50 bg-background px-3 text-xs font-medium text-crimson hover:bg-crimson/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Coba lagi</span>
          </button>
        </div>
      )}

      {/* Results: Desktop Table + Mobile Cards */}
      <div
        key={tab}
        className={cn(
          cardClass,
          "orion-tab-enter overflow-hidden pb-[env(safe-area-inset-bottom,0px)]",
        )}
      >
        <div className="flex items-center justify-between border-b border-current/10 px-4 py-2.5 text-xs">
          <span className="font-semibold">
            {tab === "active" ? "Daftar DTC Aktif & Diagnosa" : "Kronologi Log Riwayat DTC"}
          </span>
          <span className={cn("num", mutedClass)}>{total} kejadian</span>
        </div>

        {loading && events.length === 0 ? (
          <div className="space-y-2.5 p-4" role="status" aria-live="polite">
            <span className="sr-only">Memuat data DTC...</span>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 rounded-[2px] border border-current/10 px-3 py-3"
              >
                <div className="space-y-1.5">
                  <div className="orion-skeleton-bar h-3.5 w-24" />
                  <div className="orion-skeleton-bar h-3 w-44" />
                </div>
                <div className="orion-skeleton-bar h-5 w-16" />
              </div>
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className={cn("space-y-3 px-4 py-10 text-center text-xs", mutedClass)}>
            <p>Tidak ada kejadian DTC yang cocok dengan filter saat ini.</p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className={cn(
                  "orion-press inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[2px] border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[34px]",
                  isGcui
                    ? "gcui-focus gcui-btn-secondary"
                    : "border-input bg-background text-foreground hover:bg-secondary",
                )}
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-current/15 font-semibold">
                    <th className="px-3 py-2.5">Kode</th>
                    <th className="px-3 py-2.5">Unit / Bay</th>
                    <th className="px-3 py-2.5">Diagnosa (ID)</th>
                    <th className="px-3 py-2.5">Severity</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Muncul</th>
                    <th className="px-3 py-2.5">Durasi</th>
                    <th className="px-3 py-2.5">Waktu WIB</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr
                      key={ev.id}
                      onClick={() => void handleOpenDetail(ev)}
                      className="orion-interactive-row cursor-pointer border-b border-current/10 hover:bg-current/5"
                    >
                      <td className="num px-3 py-2.5 font-semibold">{ev.code}</td>
                      <td className="px-3 py-2.5">
                        <div className="num font-medium">{ev.unit_id}</div>
                        <div className={mutedClass}>Bay {ev.bay ?? "-"}</div>
                      </td>
                      <td className="max-w-xs truncate px-3 py-2.5">{ev.decoded.title_id}</td>
                      <td className="px-3 py-2.5 font-semibold">
                        <span
                          className={
                            ev.severity === "critical"
                              ? "text-crimson"
                              : ev.severity === "warning"
                                ? "text-amber"
                                : ""
                          }
                        >
                          {DTC_SEVERITY_LABELS[ev.severity]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{DTC_STATUS_LABELS[ev.status]}</td>
                      <td className="num px-3 py-2.5">{ev.occurrence_count}x</td>
                      <td className="num px-3 py-2.5 whitespace-nowrap">
                        {formatDtcDuration(ev.duration_minutes)}
                      </td>
                      <td className="num px-3 py-2.5 whitespace-nowrap">
                        <div>{ev.last_seen_wib ?? formatWibTimestamp(ev.last_seen_at)}</div>
                        {tab === "logs" && ev.cleared_at && (
                          <div className="text-emerald">
                            Cleared: {ev.cleared_wib ?? formatWibTimestamp(ev.cleared_at)}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-current/10 md:hidden">
              {events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => void handleOpenDetail(ev)}
                  className="orion-press w-full cursor-pointer space-y-1.5 p-3.5 text-left text-xs hover:bg-current/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="num font-semibold">{ev.code}</span>
                    <span
                      className={cn(
                        "rounded-[2px] border px-1.5 py-0.5 font-semibold",
                        ev.severity === "critical"
                          ? "border-crimson/50 text-crimson"
                          : ev.severity === "warning"
                            ? "border-amber/50 text-amber"
                            : "border-current/20",
                      )}
                    >
                      {DTC_SEVERITY_LABELS[ev.severity]} · {DTC_STATUS_LABELS[ev.status]}
                    </span>
                  </div>
                  <div className="num font-medium">
                    {ev.unit_id} (Bay {ev.bay ?? "-"})
                  </div>
                  <div className={mutedClass}>{ev.decoded.title_id}</div>
                  <div className={cn("num flex justify-between gap-2", mutedClass)}>
                    <span>
                      {ev.occurrence_count}x · {formatDtcDuration(ev.duration_minutes)}
                    </span>
                    <span>{ev.last_seen_wib ?? formatWibTimestamp(ev.last_seen_at)}</span>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <DtcDetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        event={selectedEvent}
        unitHistory={unitHistory}
        loading={drawerLoading}
        canManage={canManageTickets}
        isLiveMode={isLiveLaravel}
        onAcknowledge={handleAcknowledge}
        onCreateTicket={handleCreateTicket}
        variant={variant}
      />
    </div>
  );
}
