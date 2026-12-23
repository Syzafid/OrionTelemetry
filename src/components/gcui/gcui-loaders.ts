export const loadGcuiOverviewPage = () =>
  import("@/components/gcui/GcuiOverviewPage").then((m) => ({
    default: m.GcuiOverviewPage,
  }));

export const loadGcuiFleetTablePage = () =>
  import("@/components/gcui/GcuiFleetTablePage").then((m) => ({
    default: m.GcuiFleetTablePage,
  }));

export const loadGcuiMonitoringPage = () =>
  import("@/components/gcui/GcuiMonitoringPage").then((m) => ({
    default: m.GcuiMonitoringPage,
  }));

export const loadGcuiWarmupPage = () =>
  import("@/components/gcui/GcuiWarmupPage").then((m) => ({
    default: m.GcuiWarmupPage,
  }));

export const loadGcuiDiagnosticsPage = () =>
  import("@/components/gcui/GcuiDiagnosticsPage").then((m) => ({
    default: m.GcuiDiagnosticsPage,
  }));

export const loadGcuiDtcPage = () =>
  import("@/components/gcui/GcuiDtcPage").then((m) => ({
    default: m.GcuiDtcPage,
  }));

export const loadGcuiPresencePage = () =>
  import("@/components/gcui/GcuiPresencePage").then((m) => ({
    default: m.GcuiPresencePage,
  }));

export const loadGcuiConfigPage = () =>
  import("@/components/gcui/GcuiConfigPage").then((m) => ({
    default: m.GcuiConfigPage,
  }));
