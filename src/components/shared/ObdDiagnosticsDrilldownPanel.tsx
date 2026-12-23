import { useCallback, useEffect, useState } from "react";
import { useTelemetry } from "@/context/TelemetryContext";
import { useAuth } from "@/context/auth-store";
import { findMetricRegistryItem } from "@/lib/obd-metrics";
import { ObdMetricsOverviewGrid } from "@/components/shared/ObdMetricsOverviewGrid";
import { ObdMetricDetailView } from "@/components/shared/ObdMetricDetailView";
import { ObdMetricLogTable } from "@/components/shared/ObdMetricLogTable";

export interface ObdDiagnosticsDrilldownPanelProps {
  variant?: "gcui" | "classic" | undefined;
}

function readMetricParamsFromUrl(): { metric: string | null; compare: string | null } {
  if (typeof window === "undefined") {
    return { metric: null, compare: null };
  }
  const params = new URLSearchParams(window.location.search);
  const rawMetric = params.get("metric")?.trim().toLowerCase() ?? "";
  const validMetric = rawMetric && findMetricRegistryItem(rawMetric) ? rawMetric : null;
  if (!validMetric) {
    return { metric: null, compare: null };
  }
  const rawCompare = params.get("compare")?.trim().toLowerCase() ?? "";
  const validCompare =
    rawCompare && rawCompare !== validMetric && findMetricRegistryItem(rawCompare)
      ? rawCompare
      : null;
  return { metric: validMetric, compare: validCompare };
}

function writeMetricParamsToUrl(
  metric: string | null,
  compare: string | null,
  mode: "push" | "replace" = "push",
): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (metric) {
    params.set("metric", metric);
    if (compare && compare !== metric) {
      params.set("compare", compare);
    } else {
      params.delete("compare");
    }
  } else {
    params.delete("metric");
    params.delete("compare");
  }
  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  if (mode === "push") {
    window.history.pushState(null, "", nextUrl);
  } else {
    window.history.replaceState(null, "", nextUrl);
  }
}

export function ObdDiagnosticsDrilldownPanel({
  variant = "gcui",
}: ObdDiagnosticsDrilldownPanelProps) {
  const { selected, dataSource } = useTelemetry();
  const auth = useAuth();

  const [selectedMetric, setSelectedMetric] = useState<string | null>(
    () => readMetricParamsFromUrl().metric,
  );
  const [selectedCompare, setSelectedCompare] = useState<string | null>(
    () => readMetricParamsFromUrl().compare,
  );

  useEffect(() => {
    const handlePopState = () => {
      const next = readMetricParamsFromUrl();
      setSelectedMetric(next.metric);
      setSelectedCompare(next.compare);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleSelectMetric = useCallback((metricKey: string) => {
    setSelectedMetric(metricKey);
    setSelectedCompare(null);
    writeMetricParamsToUrl(metricKey, null, "push");
  }, []);

  const handleSelectMetricWithCompare = useCallback((metricKey: string, compareKey: string) => {
    setSelectedMetric(metricKey);
    setSelectedCompare(compareKey);
    writeMetricParamsToUrl(metricKey, compareKey, "push");
  }, []);

  const handleBack = useCallback(() => {
    setSelectedMetric(null);
    setSelectedCompare(null);
    writeMetricParamsToUrl(null, null, "push");
  }, []);

  const handleChangeMetric = useCallback(
    (nextMetricKey: string, nextCompareKey?: string | null) => {
      const resolvedCompare =
        nextCompareKey && nextCompareKey !== nextMetricKey ? nextCompareKey : null;
      setSelectedMetric(nextMetricKey);
      setSelectedCompare(resolvedCompare);
      writeMetricParamsToUrl(nextMetricKey, resolvedCompare, "push");
    },
    [],
  );

  const handleChangeCompare = useCallback(
    (nextCompareKey: string | null) => {
      const resolvedCompare =
        nextCompareKey && nextCompareKey !== selectedMetric ? nextCompareKey : null;
      setSelectedCompare(resolvedCompare);
      writeMetricParamsToUrl(selectedMetric, resolvedCompare, "replace");
    },
    [selectedMetric],
  );

  const unitLabel = `${selected.unit_id} (${selected.model}${selected.bay ? ` · Bay ${selected.bay}` : ""})`;

  if (selectedMetric === null) {
    return (
      <ObdMetricsOverviewGrid
        unitId={selected.unit_id}
        unitLabel={unitLabel}
        dataSource={dataSource}
        apiBase={auth.apiBase}
        simulatorUnit={selected}
        variant={variant}
        onSelectMetric={handleSelectMetric}
        onSelectMetricWithCompare={handleSelectMetricWithCompare}
      />
    );
  }

  return (
    <ObdMetricDetailView
      unitId={selected.unit_id}
      unitLabel={unitLabel}
      metricKey={selectedMetric}
      compareKey={selectedCompare}
      dataSource={dataSource}
      apiBase={auth.apiBase}
      simulatorUnit={selected}
      variant={variant}
      onBack={handleBack}
      onChangeMetric={handleChangeMetric}
      onChangeCompare={handleChangeCompare}
      renderLogSection={({ detail, filters, selectedLogId, onSelectLogId, onChangeLogQuery }) => (
        <ObdMetricLogTable
          detail={detail}
          filters={filters}
          selectedLogId={selectedLogId}
          onSelectLogId={onSelectLogId}
          onChangeLogQuery={onChangeLogQuery}
          variant={variant}
        />
      )}
    />
  );
}
