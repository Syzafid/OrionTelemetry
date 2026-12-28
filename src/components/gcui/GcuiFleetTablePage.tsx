import { useMemo, useState } from "react";
import * as m from "motion/react-m";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/auth-store";
import { useTelemetry } from "@/context/TelemetryContext";
import { getUnitConnectionState, voltageHistory, type VehicleUnit } from "@/data/mockTelemetry";
import {
  buildExportFilename,
  buildTelemetryCsv,
  computeBatteryPrediction,
  resolveExportTimeWindow,
} from "@/lib/battery-analytics";
import { buildFormattedExcelPrettier } from "@/lib/excel-export";
import {
  classifyUnitHealthCategory,
  computeFleetStatusCounts,
  matchesFleetSearch,
  type FleetStatusFilter,
} from "@/lib/fleet-filter";
import { resolveUnitVinMetadata } from "@/lib/vin-decoder";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SPRING_TAB } from "@/lib/motion-tokens";
import { LiveNumber } from "@/components/shared/LiveNumber";
import { useSmoothList } from "@/hooks/useSmoothList";
import {
  formatGcuiPredictionStatus,
  formatGcuiRssi,
  resolveUnitVoltageSeries,
} from "./gcui-formatters";
import type { GcuiTheme } from "./gcui-theme";
import {
  GcuiEmptyState,
  GcuiInfoTip,
  GcuiInlineSparkline,
  GcuiPageHeader,
  GcuiProgressBar,
  GcuiStatusPill,
  type GcuiTone,
} from "./GcuiPrimitives";
import { useGcuiIsCompact } from "./use-gcui-media";
import { cn } from "@/lib/utils";

interface GcuiFleetTablePageProps {
  gcuiTheme: GcuiTheme;
  onInspectUnit: (unitId: string) => void;
  onOpenRegister: () => void;
  onOpenExport?: (format: "EXCEL" | "CSV", unitIds?: string[]) => void;
  onOpenPdiCertificate?: (unitId: string) => void;
}

type ZoneFilter = "ALL" | "YARD" | "TECH_HOTSPOT" | "OFFLINE";
type SavedPresetView = "all" | "action_needed" | "outside" | "offline";

function resolveZoneKey(u: VehicleUnit): Exclude<ZoneFilter, "ALL"> {
  const z = (u.net_zone || u.telemetry.net_zone || (u.in_yard ? "YARD" : "OFFLINE")).toUpperCase();
  if (z === "TECH_HOTSPOT") return "TECH_HOTSPOT";
  if (z === "OFFLINE") return "OFFLINE";
  return u.in_yard ? "YARD" : "OFFLINE";
}

export function GcuiFleetTablePage({
  gcuiTheme,
  onInspectUnit,
  onOpenRegister,
  onOpenExport,
  onOpenPdiCertificate,
}: GcuiFleetTablePageProps) {
  const { units, configs, history, auditLogs, tickets, dataSource, pollNow } = useTelemetry();
  const { hasPermission } = useAuth();
  const canManageNodeConfig = hasPermission("node.config.manage");
  const isCompact = useGcuiIsCompact();

  const [savedPreset, setSavedPreset] = useState<SavedPresetView>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FleetStatusFilter>("ALL");
  const [zoneFilter, setZoneFilter] = useState<ZoneFilter>("ALL");
  const [modelFilter, setModelFilter] = useState<string>("ALL");
  const [dtcOnly, setDtcOnly] = useState<boolean>(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({
    vin: false,
    adc_raw_mv: true,
    rtc_temp_c: true,
  });
  const chipsListRef = useSmoothList<HTMLDivElement>();
  const mobileCardsRef = useSmoothList<HTMLUListElement>();

  const statusCounts = useMemo(() => computeFleetStatusCounts(units, configs), [units, configs]);
  const modelOptions = useMemo(
    () => Array.from(new Set(units.map((u) => u.model))).sort(),
    [units],
  );

  const filteredData = useMemo(() => {
    return units.filter((u) => {
      if (!matchesFleetSearch(u, searchQuery)) return false;

      const critV = configs[u.unit_id]?.crit_v ?? 11.8;
      const healthCat = classifyUnitHealthCategory(u, critV);
      const zoneKey = resolveZoneKey(u);
      const conn = getUnitConnectionState(u, dataSource === "LIVE_API");

      if (savedPreset === "action_needed" && healthCat === "HEALTHY") return false;
      if (savedPreset === "outside" && zoneKey === "YARD") return false;
      if (savedPreset === "offline" && conn.isOnline) return false;

      if (statusFilter !== "ALL" && healthCat !== statusFilter) return false;
      if (zoneFilter !== "ALL" && zoneKey !== zoneFilter) return false;
      if (modelFilter !== "ALL" && u.model !== modelFilter) return false;
      if (
        dtcOnly &&
        !(
          u.telemetry.dtc_cnt > 0 ||
          (u.telemetry.dtc && u.telemetry.dtc !== "NONE") ||
          Boolean(u.last_obd_snapshot?.dtc_cnt && u.last_obd_snapshot.dtc_cnt > 0)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [
    units,
    configs,
    searchQuery,
    statusFilter,
    zoneFilter,
    modelFilter,
    dtcOnly,
    savedPreset,
    dataSource,
  ]);

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (searchQuery.trim()) {
      chips.push({
        id: "search",
        label: `Cari: "${searchQuery.trim()}"`,
        onRemove: () => setSearchQuery(""),
      });
    }
    if (statusFilter !== "ALL") {
      const labelMap: Record<Exclude<FleetStatusFilter, "ALL">, string> = {
        CRITICAL: "Status: Kritis",
        WARNING: "Status: Perhatian",
        HEALTHY: "Status: Sehat",
      };
      chips.push({
        id: "status",
        label: labelMap[statusFilter],
        onRemove: () => setStatusFilter("ALL"),
      });
    }
    if (zoneFilter !== "ALL") {
      chips.push({
        id: "zone",
        label: `Zona: ${zoneFilter}`,
        onRemove: () => setZoneFilter("ALL"),
      });
    }
    if (modelFilter !== "ALL") {
      chips.push({
        id: "model",
        label: `Model: ${modelFilter}`,
        onRemove: () => setModelFilter("ALL"),
      });
    }
    if (dtcOnly) {
      chips.push({
        id: "dtc",
        label: "Ada DTC Aktif",
        onRemove: () => setDtcOnly(false),
      });
    }
    if (savedPreset !== "all") {
      const presetMap: Record<Exclude<SavedPresetView, "all">, string> = {
        action_needed: "Tampilan: Perlu Tindakan",
        outside: "Tampilan: Di Luar Gudang",
        offline: "Tampilan: Node Offline",
      };
      chips.push({
        id: "preset",
        label: presetMap[savedPreset],
        onRemove: () => setSavedPreset("all"),
      });
    }
    return chips;
  }, [searchQuery, statusFilter, zoneFilter, modelFilter, dtcOnly, savedPreset]);

  const columns = useMemo<ColumnDef<VehicleUnit>[]>(
    () => [
      {
        id: "select",
        header: ({ table }) => (
          <input
            type="checkbox"
            aria-label="Pilih semua unit di halaman ini"
            checked={table.getIsAllPageRowsSelected()}
            onChange={table.getToggleAllPageRowsSelectedHandler()}
            className="h-4 w-4 rounded-[2px] border border-[var(--gc-control-border)] accent-[var(--gc-primary)]"
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={`Pilih ${row.original.unit_id}`}
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
            onClick={(e) => e.stopPropagation()}
            className="h-4 w-4 rounded-[2px] border border-[var(--gc-control-border)] accent-[var(--gc-primary)]"
          />
        ),
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "unit",
        accessorFn: (row) => `${row.bay} ${row.unit_id} ${row.model}`,
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
            className="gcui-focus inline-flex min-h-[32px] items-center gap-1 font-medium text-[var(--gc-ink-secondary)] hover:text-[var(--gc-ink)]"
          >
            <span>Unit & Model</span>
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ),
        cell: ({ row }) => {
          const u = row.original;
          return (
            <div className="min-w-[180px]">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onInspectUnit(u.unit_id);
                }}
                className="gcui-focus text-left text-sm font-medium text-[var(--gc-primary)] hover:underline"
              >
                {u.model} {u.trim}
              </button>
              <div className="mt-0.5 flex items-center gap-1.5 gcui-mono text-xs text-[var(--gc-ink-muted)]">
                <span>{u.unit_id}</span>
                <span>·</span>
                <span>Bay {u.bay}</span>
              </div>
            </div>
          );
        },
        enableHiding: false,
      },
      {
        id: "vin",
        accessorKey: "vin",
        header: "VIN",
        cell: ({ row }) => {
          const vinMeta = resolveUnitVinMetadata(row.original);
          return (
            <div>
              <span className="gcui-mono text-xs text-[var(--gc-ink)]">{row.original.vin}</span>
              {vinMeta && (
                <span className="mt-0.5 block text-xs text-[var(--gc-ink-muted)]">
                  {[
                    vinMeta.chassis_code ?? vinMeta.brand ?? "ISO 3779",
                    vinMeta.year ? String(vinMeta.year) : null,
                    vinMeta.country,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: "status",
        accessorFn: (row) => classifyUnitHealthCategory(row, configs[row.unit_id]?.crit_v ?? 11.8),
        header: "Status",
        cell: ({ row }) => {
          const u = row.original;
          const cat = classifyUnitHealthCategory(u, configs[u.unit_id]?.crit_v ?? 11.8);
          const tone: GcuiTone =
            cat === "CRITICAL" ? "danger" : cat === "WARNING" ? "warning" : "neutral";
          const label =
            cat === "CRITICAL" ? "Kritis Aki" : cat === "WARNING" ? "Perhatian" : "Sehat";
          return (
            <GcuiStatusPill
              label={label}
              tone={tone}
              icon={cat === "CRITICAL" ? "danger" : cat === "WARNING" ? "warn" : "none"}
            />
          );
        },
      },
      {
        id: "v_bat",
        accessorFn: (row) => row.telemetry.v_bat,
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
            className="gcui-focus inline-flex min-h-[32px] items-center gap-1 font-medium text-[var(--gc-ink-secondary)] hover:text-[var(--gc-ink)]"
          >
            <span>Tegangan Aki</span>
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ),
        cell: ({ row }) => {
          const u = row.original;
          const critV = configs[u.unit_id]?.crit_v ?? 11.8;
          const cat = classifyUnitHealthCategory(u, critV);
          const tone: GcuiTone =
            cat === "CRITICAL" ? "danger" : cat === "WARNING" ? "warning" : "success";
          const hist = resolveUnitVoltageSeries(
            u,
            history[u.unit_id],
            dataSource,
            voltageHistory,
          ).points;
          return (
            <div className="flex items-center gap-3">
              <div className="gcui-mono">
                <span
                  className={cn(
                    "text-sm font-medium",
                    u.telemetry.v_bat < critV ? "text-[var(--gc-danger)]" : "text-[var(--gc-ink)]",
                  )}
                >
                  {u.telemetry.v_bat.toFixed(2)} V
                </span>
                <span className="block text-xs text-[var(--gc-ink-muted)]">
                  Batas {critV.toFixed(2)} V
                </span>
              </div>
              <GcuiInlineSparkline series={hist} critV={critV} tone={tone} />
            </div>
          );
        },
      },
      {
        id: "adc_raw_mv",
        accessorFn: (row) => row.telemetry.adc_raw_mv,
        header: "ADC GPIO34",
        cell: ({ row }) => (
          <span className="gcui-mono text-xs text-[var(--gc-ink-secondary)]">
            {row.original.telemetry.adc_raw_mv} mV
          </span>
        ),
      },
      {
        id: "soc",
        accessorFn: (row) => {
          const hist = resolveUnitVoltageSeries(
            row,
            history[row.unit_id],
            dataSource,
            voltageHistory,
          ).points;
          return computeBatteryPrediction(
            hist,
            row.telemetry.v_bat,
            configs[row.unit_id]?.crit_v ?? 11.8,
            row.telemetry.engine_on,
            row.telemetry.rtc_temp_c,
          ).tempCompensatedSocPct;
        },
        header: () => (
          <div className="inline-flex items-center gap-1">
            <span>SOC 25°C</span>
            <GcuiInfoTip
              label="Info SOC kompensasi 25°C"
              description="Estimasi status isi aki (State of Charge) yang dikompensasi terhadap suhu RTC standar 25°C."
            />
          </div>
        ),
        cell: ({ row }) => {
          const u = row.original;
          const critV = configs[u.unit_id]?.crit_v ?? 11.8;
          const cat = classifyUnitHealthCategory(u, critV);
          const barTone: GcuiTone =
            cat === "CRITICAL" ? "danger" : cat === "WARNING" ? "warning" : "success";
          const hist = resolveUnitVoltageSeries(
            u,
            history[u.unit_id],
            dataSource,
            voltageHistory,
          ).points;
          const pred = computeBatteryPrediction(
            hist,
            u.telemetry.v_bat,
            critV,
            u.telemetry.engine_on,
            u.telemetry.rtc_temp_c,
          );
          return (
            <div className="min-w-[145px] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="gcui-mono text-xs font-medium text-[var(--gc-ink)]">
                  {pred.tempCompensatedSocPct}%
                </span>
              </div>
              <GcuiProgressBar
                value={pred.tempCompensatedSocPct}
                tone={barTone}
                label={`SOC ${u.unit_id}`}
              />
              <span className="block max-w-[180px] truncate text-xs text-[var(--gc-ink-muted)]">
                {formatGcuiPredictionStatus(pred.statusText)}
              </span>
            </div>
          );
        },
      },
      {
        id: "connection",
        accessorFn: (row) => getUnitConnectionState(row, dataSource === "LIVE_API").badgeText,
        header: "Koneksi & Zona",
        cell: ({ row }) => {
          const u = row.original;
          const conn = getUnitConnectionState(u, dataSource === "LIVE_API");
          const rssiInfo = formatGcuiRssi(u.telemetry.rssi, conn.isOnline);
          return (
            <div className="space-y-0.5">
              <GcuiStatusPill
                label={conn.badgeText}
                tone={conn.isOnline ? "success" : "neutral"}
                icon={conn.isOnline ? "dot" : "none"}
              />
              <span className="block gcui-mono text-xs text-[var(--gc-ink-muted)]">
                {rssiInfo.value} · {resolveZoneKey(u)}
              </span>
            </div>
          );
        },
      },
      {
        id: "rtc_temp_c",
        accessorFn: (row) => row.telemetry.rtc_temp_c,
        header: "Suhu RTC",
        cell: ({ row }) => (
          <span className="gcui-mono text-xs text-[var(--gc-ink-secondary)]">
            {row.original.telemetry.rtc_temp_c.toFixed(1)} °C
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5">
            {onOpenPdiCertificate && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenPdiCertificate(row.original.unit_id);
                }}
                aria-label={`Sertifikat PDI ${row.original.unit_id}`}
                className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-2.5 text-xs font-medium lg:min-h-[32px]"
              >
                PDI
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInspectUnit(row.original.unit_id);
              }}
              className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[4px] px-3 text-xs font-medium lg:min-h-[32px]"
            >
              Inspeksi
            </button>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [configs, history, dataSource, onInspectUnit, onOpenPdiCertificate],
  );

  const table = useReactTable({
    data: filteredData,
    columns,
    state: {
      sorting,
      rowSelection,
      columnVisibility,
    },
    initialState: {
      pagination: {
        pageSize: 10,
      },
    },
    getRowId: (row) => row.unit_id,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const selectedIds = Object.keys(rowSelection).filter((id) => rowSelection[id]);

  const handleExportExcel = (targetIds?: string[]) => {
    const targetUnits =
      targetIds && targetIds.length > 0
        ? units.filter((u) => targetIds.includes(u.unit_id))
        : filteredData;
    const xls = buildFormattedExcelPrettier(targetUnits, configs, history, "ALL", {
      isLiveApi: dataSource === "LIVE_API",
      tickets,
      auditLogs,
    });
    const blob = new Blob([xls], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildExportFilename(
      "ORION_TELEMETRY_REPORT",
      targetIds && targetIds.length > 0 ? targetIds.join(",") : "ALL",
      resolveExportTimeWindow(),
      "xls",
    );
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Berhasil mengekspor ${targetUnits.length} unit ke Excel`);
  };

  const handleExportCsv = () => {
    const csv = buildTelemetryCsv(filteredData, history, "ALL", {
      isLiveApi: dataSource === "LIVE_API",
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildExportFilename("ORION_TELEMETRY", "ALL", resolveExportTimeWindow(), "csv");
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Berhasil mengekspor ${filteredData.length} unit ke CSV`);
  };

  const resetAllFilters = () => {
    setSavedPreset("all");
    setSearchQuery("");
    setStatusFilter("ALL");
    setZoneFilter("ALL");
    setModelFilter("ALL");
    setDtcOnly(false);
  };

  const pageIndex = table.getState().pagination.pageIndex;
  const pageSize = table.getState().pagination.pageSize;
  const totalRows = table.getFilteredRowModel().rows.length;
  const startRow = totalRows === 0 ? 0 : pageIndex * pageSize + 1;
  const endRow = Math.min(totalRows, (pageIndex + 1) * pageSize);

  return (
    <div className="flex flex-col">
      <GcuiPageHeader
        groupLabel="Pemantauan"
        title="Inventaris Armada"
        subtitle="Daftar sumber daya kendaraan lengkap dengan filter chip, tampilan tersimpan, dan laci inspeksi"
        actions={
          <>
            {dataSource === "LIVE_API" && (
              <button
                type="button"
                onClick={pollNow}
                className="gcui-focus orion-press gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Segarkan</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="gcui-focus orion-press gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cetak</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenExport
                  ? onOpenExport(
                      "CSV",
                      filteredData.map((u) => u.unit_id),
                    )
                  : handleExportCsv()
              }
              className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenExport
                  ? onOpenExport(
                      "EXCEL",
                      filteredData.map((u) => u.unit_id),
                    )
                  : handleExportExcel()
              }
              className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ekspor Excel</span>
            </button>
            {canManageNodeConfig && (
              <button
                type="button"
                onClick={onOpenRegister}
                className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3.5 text-xs font-medium lg:min-h-[36px]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Daftarkan Unit</span>
              </button>
            )}
          </>
        }
      />

      {/* Saved View Tabs (GCP Compute Engine style) */}
      <div
        role="tablist"
        aria-label="Tampilan preset inventaris armada"
        className="gcui-no-print gcui-tablist flex overflow-x-auto border-b border-[var(--gc-border)] bg-[var(--gc-surface)] px-4 sm:px-6"
      >
        {(
          [
            { id: "all", label: "Semua Unit" },
            { id: "action_needed", label: "Perlu Tindakan" },
            { id: "outside", label: "Di Luar Gudang" },
            { id: "offline", label: "Node Offline" },
          ] as const
        ).map((tab) => {
          const isActive = savedPreset === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={(e) => {
                setSavedPreset(tab.id);
                e.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
              }}
              className={cn(
                "gcui-focus gcui-tab-item after:hidden shrink-0 px-4 py-3 text-xs font-medium transition-colors whitespace-nowrap",
                isActive
                  ? "text-[var(--gc-primary)]"
                  : "text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)]",
              )}
            >
              <span>{tab.label}</span>
              {isActive && (
                <m.span
                  layoutId="gcui-fleet-tab-indicator"
                  transition={SPRING_TAB}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[var(--gc-primary)]"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="p-4 sm:p-6">
        <div className="gcui-card overflow-hidden">
          {/* GCP Filter & Token Bar */}
          <div className="gcui-no-print flex flex-col gap-3 border-b border-[var(--gc-border)] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                <Search
                  className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-[var(--gc-ink-muted)] lg:top-2.5"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter model, bay, unit ID, atau VIN"
                  aria-label="Filter inventaris armada"
                  className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] pl-8 pr-9 text-xs text-[var(--gc-ink)] placeholder:text-[var(--gc-ink-muted)] sm:w-[260px] lg:h-9"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Hapus kata kunci filter"
                    className="absolute right-2 top-3 text-[var(--gc-ink-muted)] hover:text-[var(--gc-ink)] lg:top-2.5"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Filter status kesehatan aki"
              >
                {(
                  [
                    { key: "ALL", label: `Semua (${statusCounts.ALL})` },
                    { key: "CRITICAL", label: `Kritis (${statusCounts.CRITICAL})` },
                    { key: "WARNING", label: `Perhatian (${statusCounts.WARNING})` },
                    { key: "HEALTHY", label: `Sehat (${statusCounts.HEALTHY})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setStatusFilter(item.key)}
                    className={cn(
                      "gcui-focus min-h-[44px] rounded-[6px] border px-3 text-xs font-medium transition-colors lg:min-h-[36px]",
                      statusFilter === item.key
                        ? "border-[var(--gc-primary)] bg-[var(--gc-active-bg)] text-[var(--gc-active-fg)]"
                        : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter model kendaraan"
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
              >
                <option value="ALL">Semua Model</option>
                {modelOptions.map((modelName) => (
                  <option key={modelName} value={modelName}>
                    {modelName}
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-pressed={dtcOnly}
                onClick={() => setDtcOnly((prev) => !prev)}
                className={cn(
                  "gcui-focus min-h-[44px] rounded-[6px] border px-3 text-xs font-medium transition-colors lg:min-h-[36px]",
                  dtcOnly
                    ? "border-[var(--gc-danger)] bg-[var(--gc-danger-bg)] text-[var(--gc-danger)]"
                    : "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)]",
                )}
              >
                Hanya Ada DTC
              </button>

              <select
                aria-label="Filter zona jaringan"
                value={zoneFilter}
                onChange={(e) => setZoneFilter(e.target.value as ZoneFilter)}
                className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
              >
                <option value="ALL">Semua Zona</option>
                <option value="YARD">Di Dalam Yard (YARD)</option>
                <option value="TECH_HOTSPOT">Hotspot Teknisi</option>
                <option value="OFFLINE">Luar Yard / Offline</option>
              </select>

              {!isCompact && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                    >
                      <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kolom</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    data-gcui-theme={gcuiTheme}
                    align="end"
                    className="gcui-portal w-48 border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)]"
                  >
                    <DropdownMenuLabel className="text-xs font-medium">
                      Tampilkan Kolom
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator className="bg-[var(--gc-border)]" />
                    {[
                      { id: "vin", label: "Nomor Rangka (VIN)" },
                      { id: "status", label: "Status Aki" },
                      { id: "v_bat", label: "Tegangan Aki" },
                      { id: "adc_raw_mv", label: "ADC GPIO34" },
                      { id: "soc", label: "SOC 25°C" },
                      { id: "connection", label: "Koneksi & Zona" },
                      { id: "rtc_temp_c", label: "Suhu RTC" },
                    ].map((col) => {
                      const column = table.getColumn(col.id);
                      if (!column) return null;
                      return (
                        <DropdownMenuCheckboxItem
                          key={col.id}
                          checked={column.getIsVisible()}
                          onCheckedChange={(val) => column.toggleVisibility(Boolean(val))}
                          className="text-xs"
                        >
                          {col.label}
                        </DropdownMenuCheckboxItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>

          {/* Removable Active Filter Chips Strip */}
          {activeChips.length > 0 && (
            <div
              ref={chipsListRef}
              className="gcui-no-print flex flex-wrap items-center gap-2 border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-2 text-xs"
            >
              <span className="font-medium text-[var(--gc-ink-muted)]">Filter aktif:</span>
              {activeChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  className="gcui-focus inline-flex min-h-[44px] items-center gap-1 rounded-[6px] border border-[var(--gc-info-border)] bg-[var(--gc-info-bg)] px-3 py-0.5 text-xs font-medium text-[var(--gc-info)] hover:opacity-90 lg:min-h-[32px] lg:px-2.5"
                >
                  <span>{chip.label}</span>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={resetAllFilters}
                className="gcui-focus ml-1 min-h-[44px] px-2 text-xs font-medium text-[var(--gc-primary)] hover:underline lg:min-h-[32px]"
              >
                Reset semua
              </button>
            </div>
          )}

          {/* Sticky Bulk Selection Toolbar */}
          {selectedIds.length > 0 && (
            <div className="gcui-no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gc-info-border)] bg-[var(--gc-info-bg)] px-4 py-2 text-xs text-[var(--gc-info)] shadow-sm">
              <div className="flex items-center gap-3">
                <span className="font-medium">{selectedIds.length} unit dipilih</span>
                <button
                  type="button"
                  onClick={() => setRowSelection({})}
                  className="gcui-focus min-h-[44px] px-1.5 text-xs font-medium underline hover:opacity-80 lg:min-h-[32px]"
                >
                  Batal Pilih
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onOpenExport
                      ? onOpenExport("EXCEL", selectedIds)
                      : handleExportExcel(selectedIds)
                  }
                  className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] items-center gap-1 rounded-[6px] px-2.5 text-xs font-medium lg:min-h-[36px]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ekspor Terpilih</span>
                </button>
              </div>
            </div>
          )}

          {/* Data Table (Desktop/Tablet) or Responsive Card List (Mobile < 768px) */}
          {table.getRowModel().rows.length === 0 ? (
            <div className="p-6">
              <GcuiEmptyState
                title="Tidak ada unit yang cocok dengan filter"
                description="Ubah kata kunci pencarian, tab tampilan, atau filter zona untuk menampilkan unit lain"
                action={
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-3 text-xs font-medium lg:min-h-[36px]"
                  >
                    Reset Filter
                  </button>
                }
              />
            </div>
          ) : isCompact ? (
            <ul
              ref={mobileCardsRef}
              aria-label="Daftar inventaris armada"
              className="divide-y divide-[var(--gc-border)]"
            >
              {table.getRowModel().rows.map((row) => {
                const u = row.original;
                const critV = configs[u.unit_id]?.crit_v ?? 11.8;
                const cat = classifyUnitHealthCategory(u, critV);
                const tone: GcuiTone =
                  cat === "CRITICAL" ? "danger" : cat === "WARNING" ? "warning" : "success";
                const healthLabel =
                  cat === "CRITICAL" ? "Kritis Aki" : cat === "WARNING" ? "Perhatian" : "Sehat";
                const hist = resolveUnitVoltageSeries(
                  u,
                  history[u.unit_id],
                  dataSource,
                  voltageHistory,
                ).points;
                const pred = computeBatteryPrediction(
                  hist,
                  u.telemetry.v_bat,
                  critV,
                  u.telemetry.engine_on,
                  u.telemetry.rtc_temp_c,
                );
                const conn = getUnitConnectionState(u, dataSource === "LIVE_API");
                const rssiInfo = formatGcuiRssi(u.telemetry.rssi, conn.isOnline);
                const checked = row.getIsSelected();

                return (
                  <li
                    key={u.unit_id}
                    className={cn("space-y-3 p-4", checked && "bg-[var(--gc-active-bg)]/40")}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          aria-label={`Pilih ${u.unit_id}`}
                          onClick={() => row.toggleSelected(!checked)}
                          className="gcui-focus -ml-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[6px]"
                        >
                          <span
                            className={cn(
                              "flex h-5 w-5 items-center justify-center rounded-[4px] border",
                              checked
                                ? "border-[var(--gc-primary)] bg-[var(--gc-primary)] text-[var(--gc-primary-ink)]"
                                : "border-[var(--gc-control-border)] bg-[var(--gc-surface)]",
                            )}
                          >
                            {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          </span>
                        </button>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[var(--gc-ink)]">
                            {u.model} {u.trim}
                          </p>
                          <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                            {u.unit_id} · Bay {u.bay}
                          </p>
                        </div>
                      </div>
                      <GcuiStatusPill
                        label={healthLabel}
                        tone={cat === "HEALTHY" ? "neutral" : tone}
                        icon={cat === "CRITICAL" ? "danger" : cat === "WARNING" ? "warn" : "none"}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] p-3 text-xs">
                      <div className="space-y-1">
                        <span className="text-[var(--gc-ink-muted)]">Tegangan Aki</span>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={cn(
                              "gcui-mono text-sm font-medium",
                              u.telemetry.v_bat < critV
                                ? "text-[var(--gc-danger)]"
                                : "text-[var(--gc-ink)]",
                            )}
                          >
                            <LiveNumber value={u.telemetry.v_bat} decimals={2} suffix=" V" />
                          </span>
                          <GcuiInlineSparkline
                            series={hist}
                            critV={critV}
                            tone={tone}
                            width={56}
                            height={20}
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[var(--gc-ink-muted)]">SOC 25°C</span>
                          <span className="gcui-mono font-medium text-[var(--gc-ink)]">
                            {pred.tempCompensatedSocPct}%
                          </span>
                        </div>
                        <GcuiProgressBar
                          value={pred.tempCompensatedSocPct}
                          tone={tone}
                          label={`SOC ${u.unit_id}`}
                        />
                        <p className="truncate text-[var(--gc-ink-muted)]">
                          {formatGcuiPredictionStatus(pred.statusText)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--gc-ink-muted)]">
                      <span className="gcui-mono">
                        {conn.badgeText} · {rssiInfo.value} · {resolveZoneKey(u)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectUnit(u.unit_id)}
                        className="gcui-focus gcui-btn-primary inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[6px] px-3 text-xs font-medium"
                      >
                        Inspeksi
                      </button>
                      {onOpenPdiCertificate && (
                        <button
                          type="button"
                          onClick={() => onOpenPdiCertificate(u.unit_id)}
                          className="gcui-focus gcui-btn-secondary inline-flex min-h-[44px] items-center justify-center rounded-[6px] px-3 text-xs font-medium"
                        >
                          Sertifikat PDI
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Tabel inventaris armada"
              className="gcui-table-region gcui-scroll-fade-x overflow-x-auto"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-xs font-medium text-[var(--gc-ink-secondary)]">
                  {table.getHeaderGroups().map((headerGroup) => (
                    <tr key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <th key={header.id} className="px-4 py-2.5 whitespace-nowrap">
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody className="divide-y divide-[var(--gc-border)]">
                  {table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => onInspectUnit(row.original.unit_id)}
                      className={cn(
                        "orion-interactive-row cursor-pointer hover:bg-[var(--gc-hover)]",
                        row.getIsSelected() && "bg-[var(--gc-active-bg)]/50",
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-2.5 align-middle whitespace-nowrap">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* GCP Pagination Footer */}
          <footer className="gcui-no-print flex flex-col gap-3 border-t border-[var(--gc-border)] px-4 py-3 text-xs text-[var(--gc-ink-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <span>Baris per halaman:</span>
              <select
                aria-label="Jumlah baris per halaman"
                value={pageSize}
                onChange={(e) => table.setPageSize(Number(e.target.value))}
                className="gcui-focus gcui-control h-11 rounded-[6px] bg-[var(--gc-surface)] px-2 gcui-mono text-xs text-[var(--gc-ink)] lg:h-8"
              >
                {[10, 25, 50].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-4 sm:justify-end">
              <span className="gcui-mono">
                {startRow}-{endRow} dari {totalRows} unit
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                  aria-label="Halaman sebelumnya"
                  className="gcui-focus gcui-btn-secondary inline-flex h-11 w-11 items-center justify-center rounded-[6px] disabled:opacity-40 lg:h-8 lg:w-8"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                  aria-label="Halaman berikutnya"
                  className="gcui-focus gcui-btn-secondary inline-flex h-11 w-11 items-center justify-center rounded-[6px] disabled:opacity-40 lg:h-8 lg:w-8"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
