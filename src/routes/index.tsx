import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Cable,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Gauge,
  Moon,
  Server,
  Sun,
  Wifi,
} from "lucide-react";
import "@/styles/gcui.css";
import {
  persistGcuiTheme,
  readInitialGcuiTheme,
  type GcuiTheme,
} from "@/components/gcui/gcui-theme";
import { LandingWelcomeModal } from "@/components/LandingWelcomeModal";
import { useDashboardUi } from "@/context/dashboard-ui-store";
import { useTheme } from "@/context/theme-store";
import {
  DASHBOARD_UI_OPTIONS,
  getDashboardUiMeta,
  type DashboardUiId,
} from "@/lib/dashboard-ui-preference";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import { ThemeToggle } from "@/components/hmi/ThemeToggle";
import { Button } from "@/components/ui/button";
import { requestAppFullscreen } from "@/hooks/useFullscreen";
import { runViewTransition } from "@/lib/view-transition";
import { cn } from "@/lib/utils";
import yardDay from "@/assets/yard-day.jpg";
import yardNight from "@/assets/yard-night.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ORION: Sistem Telemetri & Digital Twin Stok Kendaraan" },
      {
        name: "description",
        content:
          "ORION Telemetry Platform: Pemantauan tegangan aki 12V, data diagnostik OBD-II CAN bus, jadwal pemanasan mesin, dan pelacakan posisi unit di area gudang secara real-time.",
      },
      { property: "og:title", content: "ORION: Sistem Telemetri & Digital Twin Stok Kendaraan" },
      {
        property: "og:description",
        content:
          "Pemantauan tegangan aki 12V, data diagnostik OBD-II, jadwal pemanasan mesin, dan posisi kendaraan di area gudang.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

interface PipelineStage {
  step: string;
  stageName: string;
  domain: string;
  hardware: string;
  pinout: string;
  protocol: string;
  signals: string[];
  description: string;
  Icon: typeof Gauge;
}

const HARDWARE_PIPELINE: PipelineStage[] = [
  {
    step: "01",
    stageName: "Port OBD-II & Proteksi Input",
    domain: "Harness kendaraan",
    hardware: "Konektor OBD-II 16-Pin + Fuse 500 mA Time-Lag + 1N5819 & TVS P6KE18A",
    pinout: "2x JST-XH 2-Pin Terpisah: J1_PWR (+12V_F, GND) & J1_CAN (CAN_L, CAN_H)",
    protocol: "SAE J1962 / ISO 15031 · Shunt R5 10 Ω & Jumper JP",
    signals: ["12V Baterai Mentah (11.0V - 14.4V)", "CAN-H & CAN-L Diferensial"],
    description:
      "Tersambung non-invasif ke port OBD-II lewat dua konektor JST-XH 2-pin terpisah (daya & CAN) tanpa mengupas kabel kendaraan. Dioda 1N5819 menahan arus terbalik, TVS P6KE18A meredam lonjakan transien, dan shunt R5 / jumper JP dipakai untuk mengecek arus tidur.",
    Icon: Cable,
  },
  {
    step: "02",
    stageName: "Pembagi Tegangan & Sakelar Daya",
    domain: "Rangkaian depan",
    hardware: "AO3401A (S-D-G) + 2N3904 + WCMCU-230 + MP1584",
    pinout: "Header 1x14 c23 (12 Pin Aktif): GPIO27 (ADC), GPIO26 (CAN), GPIO34",
    protocol: "Pembagi Tegangan R1/R2 (PCB v1.0 300k/68k · v2.0 100k/27k)",
    signals: ["Pulsa Ukur 40ms", "Arus Tidur Shunt < 500 µA", "Regulasi 3.3V Fix"],
    description:
      "Pembagi tegangan 100k/27k diputus fisik oleh MOSFET Q2 AO3401A saat ESP32 masuk mode tidur agar aki tidak tersedot, dan hanya aktif sesaat (40 ms) ketika membaca tegangan aki lewat ADC.",
    Icon: Gauge,
  },
  {
    step: "03",
    stageName: "Pengolahan Data & Memori Cadangan",
    domain: "Modul utama",
    hardware: "ESP32-WROOM-32D Dual-Core + DS3231SN RTC",
    pinout: "I2C SDA (GPIO21) / SCL (GPIO22), CAN TX/RX",
    protocol: "ISO 15765-4 CAN (Auto-Detect 4 Protokol: 11/29-bit, 500/250 kbps)",
    signals: [
      "PID 010C Putaran Mesin (RPM)",
      "PID 0105 Suhu Coolant",
      "2.020 Slot Memori (20 RTC + 2.000 Flash)",
    ],
    description:
      "Membaca putaran mesin dan suhu coolant saat kunci kontak menyala. Ketika sinyal Wi-Fi terputus, memori dua lapis menyimpan hingga 20 data di RTC SRAM dan 2.000 data di LittleFS lalu mengirimkannya saat tersambung kembali.",
    Icon: Cpu,
  },
  {
    step: "04",
    stageName: "Pengiriman Nirkabel Wi-Fi Gudang",
    domain: "Jaringan Wi-Fi",
    hardware: "Transceiver Wi-Fi 2.4 GHz 802.11 b/g/n",
    pinout: "AP Gateway (AP-GUDANG-01, Channel 11)",
    protocol: "WPA2-PSK Enterprise / HTTP JSON",
    signals: ["RSSI -40 dBm s/d -85 dBm", "Kirim Tiap 300s (Cepat 10s)"],
    description:
      "Perangkat bangun secara berkala dari mode tidur untuk mengirim pembaruan status dalam format JSON ke AP gudang. Perpindahan lokasi baru dicatat setelah 3 kali gagal sambung berturut-turut.",
    Icon: Wifi,
  },
  {
    step: "05",
    stageName: "Server Data & Tampilan Dashboard",
    domain: "Server & dashboard",
    hardware: "MySQL Server (dipo_telemetry) + Dashboard Web",
    pinout: "Endpoint simpan_data.php & get_data.php",
    protocol: "Sinkronisasi REST JSON Dua Arah",
    signals: [
      "Peta Kelistrikan & Sensor",
      "Antrean Pemanasan Mesin",
      "Pembaruan Setelan Jarak Jauh",
    ],
    description:
      "Server menyimpan riwayat bacaan ke basis data MySQL, memperbarui peta kelistrikan tiap unit, melacak posisi bay parkir, dan menampilkan peringatan saat tegangan aki turun di bawah batas.",
    Icon: Server,
  },
];

interface BatterySopTier {
  level: string;
  voltageRange: string;
  tone: "emerald" | "amber" | "crimson";
  statusText: string;
  sampleBay: string;
  sampleModel: string;
  sampleVoltage: string;
  shuntCurrent: string;
  sopProcedure: string;
}

const BATTERY_SOP_MATRIX: BatterySopTier[] = [
  {
    level: "Tier 1: Normal",
    voltageRange: "≥ 12.40 V",
    tone: "emerald",
    statusText: "Kondisi Sehat",
    sampleBay: "Bay A-01",
    sampleModel: "Mirage Exceed CVT",
    sampleVoltage: "12.60 V",
    shuntCurrent: "410 µA",
    sopProcedure:
      "Siap siaga pasif dengan pengecekan berkala 14 hari. Kondisi baterai mencukupi untuk serah terima PDI.",
  },
  {
    level: "Tier 2: Peringatan",
    voltageRange: "11.80 V s/d 12.39 V",
    tone: "amber",
    statusText: "Tegangan Mulai Turun",
    sampleBay: "Bay A-04",
    sampleModel: "Xforce Ultimate CVT",
    sampleVoltage: "12.18 V",
    shuntCurrent: "440 µA",
    sopProcedure:
      "Tanda kuning muncul di dashboard. Unit dijadwalkan untuk pemanasan mesin dalam 48 jam ke depan.",
  },
  {
    level: "Tier 3: Kritis",
    voltageRange: "< 11.80 V",
    tone: "crimson",
    statusText: "Perlu Pemanasan Segera",
    sampleBay: "Bay B-02",
    sampleModel: "Xpander Cross Elite",
    sampleVoltage: "11.65 V",
    shuntCurrent: "490 µA",
    sopProcedure:
      "Peringatan merah aktif. Unit diprioritaskan untuk pemanasan mesin minimal 10 menit (pengisian alternator >= 13,5 V).",
  },
];

const EDGE_FAILSAFE_SPECS = [
  {
    param: "Memori Cadangan Offline",
    val: "2.020 Slot",
    sub: "20 RTC SRAM + 2.000 LittleFS",
    desc: "Menyimpan data saat kendaraan berada di area tanpa sinyal Wi-Fi gudang agar riwayat catatan tidak hilang.",
  },
  {
    param: "Toleransi Hilang Sinyal",
    val: "3 Kali Gagal",
    sub: "15 Menit (Interval 300s)",
    desc: "Menahan perubahan status hingga 3 siklus kirim gagal beruntun sebelum kendaraan ditandai keluar area.",
  },
  {
    param: "Kalibrasi Pembacaan Aki",
    val: "±0.02 V Akurasi",
    sub: "Regresi Linear OLS (SOP C.1)",
    desc: "Rumus V_bat = ADC_raw × cal_slope + cal_offset disesuaikan per unit untuk mengoreksi selisih toleransi resistor.",
  },
];

const SOP_TONE_STYLES: Record<"emerald" | "amber" | "crimson", { text: string; badge: string }> = {
  emerald: {
    text: "text-foreground",
    badge: "border-hairline text-muted-foreground bg-secondary/70",
  },
  amber: {
    text: "text-amber",
    badge: "border-amber/40 text-amber bg-amber/10",
  },
  crimson: {
    text: "text-crimson",
    badge: "border-crimson/40 text-crimson bg-crimson/10",
  },
};

const FEATURES = [
  "22 Parameter OBD-II: detail grafik fokus, pembanding sumbu Y ganda, dan log paginasi penuh",
  "Isolasi Multi-Cabang (DIPO SM Raja & DIPO Medan) dengan RBAC 4 Peran dan autentikasi Sanctum",
  "Asisten AI operasional terhubung ke basis pengetahuan teknis dan data live per cabang",
  "Node ESP32 v1.6.4 dengan CAN ISO 11898-2 read-only dan kontrol Mode Deep Sleep ON/OFF jarak jauh",
];

const UI_HIGHLIGHTS: Record<DashboardUiId, ReadonlyArray<string>> = {
  gcui: [
    "Sidebar ringkas dengan pencarian cepat / & Ctrl+K serta konteks multi-cabang",
    "Tabel inventaris armada cepat, 22 parameter OBD-II, dan laci detail unit",
    "Tema terang default Cloud Console, Asisten AI, dan kontrol Mode Deep Sleep ON/OFF",
  ],
  classic: [
    "Bilah atas instrumen bengkel dengan akses modul 01-06 dan konteks cabang langsung",
    "Peta topologi kelistrikan CAD 2D interaktif dengan mode cetak",
    "Kartu armada 3-kolom, detail 22 parameter OBD-II, dan panduan interaktif 40 langkah",
  ],
};

function Landing() {
  const {
    primaryUi,
    source: uiSource,
    updatedAt: uiUpdatedAt,
    isSaving: isSavingUi,
    setPrimaryUi,
  } = useDashboardUi();
  const { theme: classicTheme } = useTheme();
  // Match SSR initial render ("light") first to avoid React #418 hydration mismatch, then sync saved preference.
  const [gcuiTheme, setGcuiTheme] = useState<GcuiTheme>("light");
  const [uiSwitchNotice, setUiSwitchNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const saved = readInitialGcuiTheme();
    if (saved !== "light") {
      setGcuiTheme(saved);
    }
  }, []);

  const isGcuiPrimary = primaryUi === "gcui";
  const isLightHero = isGcuiPrimary ? gcuiTheme === "light" : classicTheme === "light";
  const primaryMeta = getDashboardUiMeta(primaryUi);

  const handleToggleGcuiTheme = () => {
    runViewTransition(() => {
      setGcuiTheme((prev) => {
        const next: GcuiTheme = prev === "light" ? "dark" : "light";
        persistGcuiTheme(next);
        return next;
      });
    });
  };

  const handleOpenDashboard = () => {
    void requestAppFullscreen();
  };

  const handleSetPrimary = async (nextUi: DashboardUiId, label: string) => {
    let syncedGlobal = false;
    let message = "";
    const res = await setPrimaryUi(nextUi, { updatedBy: "Landing Page" });
    syncedGlobal = res.syncedGlobal;
    message = res.message;
    runViewTransition(() => {
      setUiSwitchNotice({
        ok: syncedGlobal,
        text: `${label}: ${message}`,
      });
    });
  };

  return (
    <div
      data-landing-ui={primaryUi}
      {...(isGcuiPrimary ? { "data-gcui-theme": gcuiTheme } : {})}
      className={cn(
        "min-h-screen antialiased",
        isGcuiPrimary
          ? "gcui-root selection:bg-[var(--gc-active-bg)]"
          : "bg-background text-foreground selection:bg-crimson/30",
      )}
    >
      <header
        className={cn(
          "sticky top-0 z-50 border-b",
          isGcuiPrimary
            ? "border-[var(--gc-border)] bg-[var(--gc-surface)]"
            : "border-hairline bg-background",
        )}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            to="/"
            className="group flex min-h-[40px] shrink-0 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[36px]"
            aria-label="Beranda ORION Telemetry"
          >
            <OrionLogo
              variant="emblem"
              animated="idle"
              {...(isGcuiPrimary ? { theme: gcuiTheme, mode: "svg" as const } : {})}
              className="h-8 w-8 shrink-0"
            />
            <div className="flex items-center leading-tight">
              <span className="font-display text-base font-semibold tracking-tight text-foreground">
                ORION
              </span>
              <span
                className={cn(
                  "hidden lg:inline-block border-l ml-3 pl-3 text-xs text-muted-foreground",
                  isGcuiPrimary ? "border-[var(--gc-border)]" : "border-hairline",
                )}
              >
                {isGcuiPrimary ? "Cloud Telemetry · Mitsubishi" : "Telemetri Aki & Stock Yard"}
              </span>
            </div>
          </Link>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-4 lg:gap-5 text-sm text-muted-foreground"
          >
            <a
              href="#alur"
              className="inline-flex min-h-[44px] items-center px-1 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Cara Kerja
            </a>
            <a
              href="#metrik"
              className="inline-flex min-h-[44px] items-center px-1 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Batas Tegangan
            </a>
            <a
              href="#antarmuka"
              className="inline-flex min-h-[44px] items-center px-1 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Antarmuka
            </a>
            <a
              href="#operasional"
              className="inline-flex min-h-[44px] items-center px-1 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Operasional
            </a>
            <a
              href="/docs/"
              className="inline-flex min-h-[40px] items-center px-1 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[36px]"
            >
              Dokumen Teknis
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            {isGcuiPrimary ? (
              <button
                type="button"
                onClick={handleToggleGcuiTheme}
                aria-label={gcuiTheme === "light" ? "Aktifkan Mode Gelap" : "Aktifkan Mode Terang"}
                title={
                  gcuiTheme === "light" ? "Beralih ke Dark Console" : "Beralih ke Light Console"
                }
                className="inline-flex min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] cursor-pointer items-center justify-center rounded-[4px] border border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] transition-colors hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gc-primary)]"
              >
                {gcuiTheme === "light" ? (
                  <Moon size={16} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            ) : (
              <ThemeToggle />
            )}
            <Button
              asChild
              size="sm"
              className={cn(
                "min-h-[44px] md:min-h-[36px] px-4 text-xs font-medium rounded-[4px] transition-colors",
                isGcuiPrimary
                  ? "bg-[var(--gc-primary)] text-[var(--gc-primary-ink)] hover:bg-[var(--gc-primary-hover)]"
                  : "bg-foreground hover:bg-foreground/90 text-background",
              )}
            >
              <Link to="/dashboard" onClick={handleOpenDashboard}>
                Buka Dashboard
              </Link>
            </Button>
          </div>
        </div>
        <nav
          aria-label="Navigasi bagian seluler"
          className={cn(
            "flex md:hidden items-center justify-around border-t px-2 text-xs text-muted-foreground whitespace-nowrap",
            isGcuiPrimary ? "border-[var(--gc-border)]" : "border-hairline",
          )}
        >
          <a
            href="#alur"
            className="inline-flex min-h-[44px] items-center px-1.5 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Cara Kerja
          </a>
          <a
            href="#metrik"
            className="inline-flex min-h-[44px] items-center px-1.5 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Tegangan
          </a>
          <a
            href="#antarmuka"
            className="inline-flex min-h-[44px] items-center px-1.5 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Antarmuka
          </a>
          <a
            href="#operasional"
            className="inline-flex min-h-[44px] items-center px-1.5 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Operasional
          </a>
          <a
            href="/docs/"
            className="inline-flex min-h-[44px] items-center px-1.5 hover:text-foreground hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Docs
          </a>
        </nav>
        <div aria-hidden="true" className="orion-scroll-progress" />
      </header>

      <main>
        <section className="relative isolate flex items-center overflow-hidden py-8 sm:py-10 md:min-h-[500px] md:py-12 xl:min-h-[600px] xl:py-16">
          <img
            src={isLightHero ? yardDay : yardNight}
            alt={
              isLightHero
                ? "Unit Mitsubishi Mirage di bay inspeksi stock yard Dipo pada siang hari"
                : "Armada SUV Mitsubishi di stock yard Dipo pada malam hari"
            }
            width={1920}
            height={1088}
            fetchPriority="high"
            decoding="async"
            className={cn(
              "absolute inset-0 -z-10 h-full w-full object-cover",
              isLightHero ? "object-[72%_center] opacity-90" : "object-[65%_center]",
            )}
          />
          {isLightHero ? (
            <div
              className="absolute inset-0 -z-10"
              style={{
                background:
                  "linear-gradient(90deg, var(--background) 0%, color-mix(in oklab, var(--background) 93%, transparent) 44%, color-mix(in oklab, var(--background) 48%, transparent) 74%, color-mix(in oklab, var(--background) 22%, transparent) 100%)",
              }}
            />
          ) : (
            <>
              <div
                className="absolute inset-0 -z-10"
                style={{
                  background:
                    "linear-gradient(90deg, var(--background) 0%, color-mix(in oklab, var(--background) 92%, transparent) 42%, color-mix(in oklab, var(--background) 54%, transparent) 72%, color-mix(in oklab, var(--background) 32%, transparent) 100%)",
                }}
              />
              <div className="absolute inset-x-0 bottom-0 h-24 -z-10 bg-gradient-to-t from-background/85 to-transparent" />
            </>
          )}

          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 items-center gap-6 lg:gap-8">
            <div className="lg:col-span-7">
              <h1 className="max-w-3xl font-display text-3xl font-medium leading-[1.08] tracking-[-0.025em] sm:text-4xl lg:text-[44px] xl:text-[50px] text-foreground">
                Sistem Telemetri &amp; Pemantauan Stok Kendaraan
              </h1>

              <p className="mt-3 max-w-xl text-sm leading-relaxed text-foreground/85 sm:text-base">
                Memantau tegangan aki 12V, 22 parameter diagnostik OBD-II CAN bus, multi-cabang
                terisolasi (DIPO SM Raja &amp; DIPO Medan), serta kontrol Mode Deep Sleep ESP32
                v1.6.4 secara langsung.
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <Button
                  asChild
                  className={cn(
                    "orion-press hmi-press min-h-[42px] px-5 text-sm font-medium rounded-[2px] transition-colors",
                    isGcuiPrimary
                      ? "bg-[var(--gc-primary)] text-[var(--gc-primary-ink)] hover:bg-[var(--gc-primary-hover)]"
                      : "bg-foreground hover:bg-foreground/90 text-background",
                  )}
                >
                  <Link to="/dashboard" onClick={handleOpenDashboard}>
                    Buka Dashboard
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  className={cn(
                    "hmi-press min-h-[42px] px-4 text-sm font-medium rounded-[2px] transition-colors",
                    isGcuiPrimary
                      ? "border-[var(--gc-control-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] hover:bg-[var(--gc-hover)]"
                      : "border-input bg-card/90 text-foreground hover:bg-secondary",
                  )}
                >
                  <Link to="/login">Masuk Konsol</Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  className={cn(
                    "hmi-press min-h-[42px] px-4 text-sm font-medium rounded-[2px] transition-colors",
                    isGcuiPrimary
                      ? "border-[var(--gc-border-strong)] bg-[var(--gc-surface)] text-[var(--gc-ink-secondary)] hover:bg-[var(--gc-hover)] hover:text-[var(--gc-ink)]"
                      : "border-hairline bg-card/80 text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <a href="#antarmuka">Pilih Antarmuka</a>
                </Button>
              </div>

              <div className="mt-4 flex flex-col items-start gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 num text-xs text-muted-foreground">
                <span>
                  UI Utama:{" "}
                  <strong className="font-medium text-foreground">{primaryMeta.label}</strong>
                </span>
                <span aria-hidden="true" className="hidden sm:inline">
                  |
                </span>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <Link
                    to="/gcui/dashboard"
                    onClick={handleOpenDashboard}
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center underline decoration-muted-foreground/50 underline-offset-4 hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Cloud Console
                  </Link>
                  <span aria-hidden="true" className="text-muted-foreground/60">
                    ·
                  </span>
                  <Link
                    to="/classic"
                    onClick={handleOpenDashboard}
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center underline decoration-muted-foreground/50 underline-offset-4 hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    HMI Klasik
                  </Link>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div
                aria-label="Pratinjau contoh kartu telemetri unit target Mirage"
                className={cn(
                  "rounded-[6px] border p-5",
                  isGcuiPrimary
                    ? "border-[var(--gc-border)] bg-[var(--gc-surface)] shadow-[var(--gc-shadow-sm)]"
                    : "border-hairline bg-card",
                )}
              >
                <div
                  className={cn(
                    "flex items-center justify-between gap-2 pb-3 border-b",
                    isGcuiPrimary ? "border-[var(--gc-border)]" : "border-hairline",
                  )}
                >
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">
                      Bay A-01 · Mirage Exceed CVT
                    </span>
                    <p className="mt-0.5 num text-xs text-muted-foreground">
                      MITSUBISHI-STOCK-01 · ISO 3779 A03A ·{" "}
                      <span className="whitespace-nowrap">1.2L 3A92 MIVEC</span>
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-[4px] border px-2 py-0.5 num text-xs font-medium",
                      isGcuiPrimary
                        ? "border-[var(--gc-border)] bg-[var(--gc-surface-alt)] text-[var(--gc-ink)]"
                        : "border-hairline bg-secondary/70 text-foreground",
                    )}
                  >
                    12.60 V
                  </span>
                </div>

                {/* Voltage health scale bar vs critical threshold 11.80 V */}
                <div className="mt-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span>Contoh acuan voltase baterai</span>
                    <span className="num whitespace-nowrap text-right font-medium text-foreground">
                      +0.80 V di atas 11.80 V
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className={cn(
                      "relative h-2 w-full overflow-hidden rounded-full",
                      isGcuiPrimary ? "bg-[var(--gc-surface-alt)]" : "bg-secondary",
                    )}
                  >
                    <div
                      className={cn(
                        "h-full rounded-full",
                        isGcuiPrimary ? "bg-[var(--gc-primary)]" : "bg-emerald",
                      )}
                      style={{ width: "80%" }}
                    />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4">
                  <div>
                    <div className="label-hmi">Bus diagnostik</div>
                    <div className="mt-1 num text-sm font-medium text-foreground">
                      ISO 15765-4 · 500k
                    </div>
                  </div>
                  <div>
                    <div className="label-hmi">Arus tidur R5 (10 Ω)</div>
                    <div className="mt-1 num text-sm font-medium text-foreground">410 µA</div>
                  </div>
                  <div>
                    <div className="label-hmi">Sakelar sensor</div>
                    <div className="mt-1 num text-sm font-medium text-foreground">
                      AO3401A (40 ms)
                    </div>
                  </div>
                  <div>
                    <div className="label-hmi">Memori cadangan</div>
                    <div className="mt-1 num text-sm font-medium text-foreground">2.020 slot</div>
                  </div>
                </div>
                <p className="mt-3 border-t border-hairline pt-2.5 text-xs text-muted-foreground">
                  Angka di atas adalah acuan awal uji meja, bukan bacaan langsung sebelum API
                  dibuka.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="alur" className="border-t border-hairline bg-background py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-hairline">
              <div className="max-w-2xl">
                <span className="label-hmi">Alur perangkat &amp; data</span>
                <h2 className="mt-2 font-display text-2xl font-medium tracking-[-0.015em] sm:text-3xl text-foreground">
                  Alur Pengambilan Data dari Kendaraan ke Dashboard
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  Urutan pembacaan data mulai dari port OBD-II di kendaraan, pengolahan di modul
                  ESP32, pengiriman lewat Wi-Fi gudang, hingga tampil di layar pemantauan.
                </p>
              </div>
              <div className="rounded-[4px] border border-hairline bg-card px-4 py-2.5 num text-xs text-foreground shrink-0">
                J1962 -&gt; AO3401A -&gt; ESP32 -&gt; 2.4GHz -&gt; MySQL
              </div>
            </div>

            <div className="hmi-stagger-grid mt-8 md:mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
              {HARDWARE_PIPELINE.map((p) => {
                const Icon = p.Icon;
                const isCoreUnit = p.step === "03";
                const colSpanClass =
                  p.step === "01" || p.step === "02" || p.step === "03"
                    ? "lg:col-span-2"
                    : p.step === "04"
                      ? "lg:col-span-3"
                      : "md:col-span-2 lg:col-span-3";

                return (
                  <div
                    key={p.step}
                    className={cn(
                      "orion-interactive-card rounded-[6px] border border-hairline bg-card p-5 flex flex-col justify-between hover:border-input",
                      colSpanClass,
                      isCoreUnit &&
                        (isGcuiPrimary
                          ? "border-t-2 border-t-[var(--gc-primary)]"
                          : "border-t-2 border-t-crimson/80"),
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between pb-3 border-b border-hairline">
                        <div className="flex items-center gap-2">
                          <span className="num text-xs font-medium text-foreground">
                            {p.step} / 05
                          </span>
                          {isCoreUnit && (
                            <span className="rounded-[4px] border border-hairline bg-secondary px-2 py-0.5 num text-xs font-medium text-foreground">
                              Edge node
                            </span>
                          )}
                        </div>
                        <span className="label-hmi">{p.domain}</span>
                      </div>

                      <div className="mt-4 flex items-center gap-3">
                        <div className="rounded-[4px] p-2 border border-hairline bg-secondary text-muted-foreground shrink-0">
                          <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
                        </div>
                        <h3 className="font-display text-sm font-medium text-foreground leading-snug">
                          {p.stageName}
                        </h3>
                      </div>

                      <div className="mt-4 rounded-[4px] bg-secondary/70 border border-hairline p-3 text-xs space-y-1">
                        <div className="num font-medium text-foreground">{p.hardware}</div>
                        <div className="num text-muted-foreground">{p.pinout}</div>
                      </div>

                      <div className="mt-4 space-y-1.5">
                        {p.signals.map((sig) => (
                          <div
                            key={sig}
                            className="flex items-center gap-2 text-xs text-muted-foreground"
                          >
                            <span
                              aria-hidden="true"
                              className="h-1 w-1 rounded-full bg-muted-foreground shrink-0"
                            />
                            <span>{sig}</span>
                          </div>
                        ))}
                      </div>

                      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                        {p.description}
                      </p>
                    </div>

                    <div className="mt-5 pt-3 border-t border-hairline flex items-center justify-between text-xs">
                      <span className="num text-muted-foreground">{p.protocol}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 rounded-[6px] border border-hairline bg-card p-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 num text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="label-hmi">Jalur data:</span>
                  <span className="text-foreground font-medium">OBD-II Pin 16 (12V)</span>
                  <span className="text-muted-foreground font-mono">
                    --[2x JST-XH (500 mA &amp; P6KE18A)]--&gt;
                  </span>
                  <span className="text-foreground font-medium">AO3401A (Pulsa 40ms)</span>
                  <span className="text-muted-foreground font-mono">--[ADC Pin 34]--&gt;</span>
                  <span className="text-foreground font-medium">ESP32 &amp; DS3231</span>
                  <span className="text-muted-foreground font-mono">--[Wi-Fi 802.11n]--&gt;</span>
                  <span className="text-foreground font-medium">AP-GUDANG-01</span>
                  <span className="text-muted-foreground font-mono">--[REST API]--&gt;</span>
                  <span className="text-foreground font-medium">MySQL &amp; Dashboard</span>
                </div>
                <div className="text-muted-foreground text-xs shrink-0 tabular-nums">
                  SOP Blueprint v3.3, Firmware v1.6.4
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="metrik" className="border-y border-hairline bg-card/45 py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl pb-8 border-b border-hairline">
              <span className="label-hmi">Acuan kondisi aki</span>
              <h2 className="mt-2 font-display text-2xl font-medium tracking-[-0.015em] sm:text-3xl text-foreground">
                Batas Tegangan Aki &amp; Panduan Penanganan
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                Klasifikasi status tegangan aki 12V untuk inspeksi stok gudang (toleransi kalibrasi
                ±0,02 V). Angka kendaraan di bawah ini adalah contoh acuan skenario pengecekan,
                bukan pembacaan unit yang sedang terpasang.
              </p>
            </div>

            <div className="mt-8 overflow-hidden rounded-[6px] border border-hairline bg-card">
              <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-5 py-4 border-b border-hairline bg-secondary/60 text-xs font-medium text-muted-foreground">
                <div className="col-span-3">Tingkat &amp; batas voltase</div>
                <div className="col-span-3">Contoh skenario acuan</div>
                <div className="col-span-2">Arus tidur (shunt 10 Ω)</div>
                <div className="col-span-4">Tindakan penanganan &amp; PDI</div>
              </div>

              <div className="divide-y divide-hairline">
                {BATTERY_SOP_MATRIX.map((row) => {
                  const styles = SOP_TONE_STYLES[row.tone];
                  return (
                    <div
                      key={row.level}
                      className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start lg:items-center hover:bg-secondary/35 transition-colors"
                    >
                      <div className="lg:col-span-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-medium text-foreground">
                            {row.level}
                          </span>
                          <span
                            className={`text-xs num font-medium px-2 py-0.5 rounded-[4px] border ${styles.badge}`}
                          >
                            {row.statusText}
                          </span>
                        </div>
                        <div className={`mt-1.5 num text-base font-medium ${styles.text}`}>
                          {row.voltageRange}
                        </div>
                      </div>

                      <div className="lg:col-span-3 border-t lg:border-t-0 pt-3 lg:pt-0 border-hairline">
                        <div className="text-xs font-medium text-muted-foreground lg:hidden mb-1">
                          Contoh skenario:
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="num font-medium text-foreground text-xs">
                            {row.sampleBay}
                          </span>
                          <span className="text-muted-foreground text-xs">/</span>
                          <span className="text-xs text-foreground font-medium">
                            {row.sampleModel}
                          </span>
                        </div>
                        <div className="num text-xs text-muted-foreground mt-1">
                          Contoh tegangan:{" "}
                          <span className={`font-medium ${styles.text}`}>{row.sampleVoltage}</span>
                        </div>
                      </div>

                      <div className="lg:col-span-2 border-t lg:border-t-0 pt-3 lg:pt-0 border-hairline">
                        <div className="text-xs font-medium text-muted-foreground lg:hidden mb-1">
                          Arus tidur:
                        </div>
                        <div className="num text-xs font-medium text-foreground">
                          {row.shuntCurrent}
                        </div>
                        <div className="num text-xs text-muted-foreground mt-0.5">
                          Batas acuan: &lt; 500 µA
                        </div>
                      </div>

                      <div className="lg:col-span-4 border-t lg:border-t-0 pt-3 lg:pt-0 border-hairline">
                        <div className="text-xs font-medium text-muted-foreground lg:hidden mb-1">
                          Tindakan penanganan:
                        </div>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          {row.sopProcedure}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <dl className="mt-6 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-hairline rounded-[6px] border border-hairline bg-background/80">
              {EDGE_FAILSAFE_SPECS.map((spec) => (
                <div key={spec.param} className="p-5">
                  <dt className="label-hmi">{spec.param}</dt>
                  <dd className="mt-2 flex flex-wrap items-baseline gap-2">
                    <span className="num text-xl font-medium text-foreground">{spec.val}</span>
                    <span className="num text-xs text-muted-foreground">({spec.sub})</span>
                  </dd>
                  <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {spec.desc}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="antarmuka" className="border-b border-hairline bg-background py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8 border-b border-hairline">
              <div className="max-w-2xl">
                <span className="label-hmi">Fleksibilitas antarmuka</span>
                <h2 className="mt-2 font-display text-2xl font-medium tracking-[-0.015em] sm:text-3xl text-foreground">
                  Dua Antarmuka Dashboard, Satu Data Telemetri
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  Tim IT, manajer stok, dan teknisi bengkel dapat memilih tampilan konsol cloud atau
                  instrumen HMI klasik tanpa memisahkan database maupun konfigurasi perangkat.
                </p>
              </div>
              <div className="num text-xs text-muted-foreground shrink-0">
                Sumber preferensi:{" "}
                <strong className="font-medium text-foreground">
                  {uiSource === "server"
                    ? "Global Server MySQL"
                    : uiSource === "local"
                      ? "Simpan Lokal Browser"
                      : "Default Sistem"}
                </strong>
                {uiUpdatedAt ? ` · ${uiUpdatedAt}` : ""}
              </div>
            </div>

            {uiSwitchNotice && (
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  "mt-6 rounded-[4px] border px-4 py-2.5 text-xs font-medium",
                  uiSwitchNotice.ok
                    ? "border-emerald/40 bg-emerald/10 text-emerald"
                    : "border-amber/40 bg-amber/10 text-amber",
                )}
              >
                {uiSwitchNotice.text}
              </div>
            )}

            <div className="hmi-stagger-grid mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
              {DASHBOARD_UI_OPTIONS.map((opt) => {
                const isPrimary = primaryUi === opt.id;
                const highlights = UI_HIGHLIGHTS[opt.id];
                return (
                  <article
                    key={opt.id}
                    className={cn(
                      "orion-interactive-card rounded-[6px] border p-6 flex flex-col justify-between gap-5",
                      isPrimary
                        ? isGcuiPrimary
                          ? "border-[var(--gc-primary)] bg-[var(--gc-surface)] shadow-[var(--gc-shadow-sm)]"
                          : "border-crimson/65 bg-card"
                        : "border-hairline bg-card/85",
                    )}
                  >
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                        <div>
                          <h3 className="font-display text-lg font-medium text-foreground">
                            {opt.label}
                          </h3>
                          <p className="mt-0.5 num text-xs text-muted-foreground">
                            {opt.badgeText}
                          </p>
                        </div>
                        {isPrimary ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-xs font-medium",
                              isGcuiPrimary
                                ? "border-[var(--gc-success-border)] bg-[var(--gc-success-bg)] text-[var(--gc-success)]"
                                : "border-emerald/40 bg-emerald/15 text-emerald",
                            )}
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>UI Utama Aktif</span>
                          </span>
                        ) : (
                          <span className="num text-xs text-muted-foreground">{opt.route}</span>
                        )}
                      </div>

                      <p className="text-sm leading-relaxed text-muted-foreground">
                        {opt.description}
                      </p>

                      <ul className="space-y-2 text-xs text-foreground">
                        {highlights.map((item) => (
                          <li key={item} className="flex items-start gap-2.5">
                            <CheckCircle2
                              size={16}
                              strokeWidth={1.5}
                              aria-hidden="true"
                              className="mt-0.5 shrink-0 text-emerald"
                            />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
                      <button
                        type="button"
                        disabled={isPrimary || isSavingUi}
                        onClick={() => void handleSetPrimary(opt.id, opt.label)}
                        className={cn(
                          "hmi-press inline-flex min-h-[44px] items-center justify-center rounded-[6px] px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isPrimary
                            ? "cursor-default border border-hairline bg-secondary text-foreground/80"
                            : isGcuiPrimary
                              ? "cursor-pointer bg-[var(--gc-primary)] text-[var(--gc-primary-ink)] hover:bg-[var(--gc-primary-hover)] disabled:cursor-not-allowed disabled:opacity-65"
                              : "cursor-pointer bg-foreground text-background hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-65",
                        )}
                      >
                        {isPrimary ? "Sedang Menjadi UI Utama" : "Jadikan UI Utama"}
                      </button>

                      <Button
                        asChild
                        variant="outline"
                        className="hmi-press min-h-[44px] gap-1.5 rounded-[6px] border-input bg-background px-4 text-xs font-medium text-foreground hover:bg-secondary"
                      >
                        <Link to={opt.route} onClick={handleOpenDashboard}>
                          <span>Buka {opt.shortLabel}</span>
                          <ExternalLink size={14} aria-hidden="true" />
                        </Link>
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="operasional" className="py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-12 items-center">
            <div className="md:col-span-7">
              <h2 className="font-display text-2xl font-medium tracking-[-0.015em] sm:text-3xl text-foreground">
                Tampilan Pemantauan untuk Tim Gudang &amp; PDI
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Membantu memantau kondisi aki unit stok secara berkala agar penurunan tegangan
                terdeteksi lebih awal sebelum jadwal pengiriman kendaraan.
              </p>

              <div className="mt-6 space-y-3">
                {FEATURES.map((feat) => (
                  <div key={feat} className="flex items-start gap-3">
                    <CheckCircle2
                      size={16}
                      strokeWidth={1.5}
                      aria-hidden="true"
                      className="mt-0.5 text-emerald shrink-0"
                    />
                    <span className="text-sm text-foreground">{feat}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="md:col-span-5">
              <div className="rounded-[6px] border border-hairline bg-card p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between pb-3 border-b border-hairline">
                    <span className="label-hmi">Dashboard pemantauan</span>
                    <span className="num text-xs font-medium text-emerald">
                      Mode Live &amp; Simulasi
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-medium text-foreground">
                    Masuk ke Halaman Pemantauan Unit
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Lihat peta kelistrikan tiap kendaraan, daftar antrean pemanasan mesin, grafik
                    tegangan 24 jam, serta pengaturan kalibrasi alat.
                  </p>
                </div>

                <div className="space-y-3 pt-2">
                  <Button
                    asChild
                    className={cn(
                      "min-h-[44px] w-full justify-center px-5 text-sm font-medium rounded-[6px] transition-colors",
                      isGcuiPrimary
                        ? "bg-[var(--gc-primary)] text-[var(--gc-primary-ink)] hover:bg-[var(--gc-primary-hover)]"
                        : "bg-foreground hover:bg-foreground/90 text-background",
                    )}
                  >
                    <Link to="/dashboard" onClick={handleOpenDashboard}>
                      Buka Dashboard
                    </Link>
                  </Button>
                  <p className="num text-center text-xs text-muted-foreground">
                    Mendukung mode Live MySQL API dan data simulasi lokal
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline bg-card py-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <OrionLogo
                variant="emblem"
                {...(isGcuiPrimary ? { theme: gcuiTheme, mode: "svg" as const } : {})}
                className="h-6 w-6 shrink-0"
              />
              <span className="font-display text-xs font-medium tracking-[0.08em] text-foreground">
                ORION
              </span>
              <span className="num text-xs text-muted-foreground">
                v3.3 (Telemetri Aki &amp; Stock Yard)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span>Pemantauan Stock Yard &amp; PDI</span>
              <span className="hidden sm:inline-block text-muted-foreground">/</span>
              <a
                href="#alur"
                className="inline-flex min-h-[44px] items-center px-1 hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Cara Kerja
              </a>
              <span className="hidden sm:inline-block text-muted-foreground">/</span>
              <Link
                to="/dashboard"
                className="inline-flex min-h-[44px] items-center px-1 hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Dashboard
              </Link>
            </div>
          </div>
          <p className="border-t border-hairline pt-4 text-center sm:text-left num text-xs text-muted-foreground">
            Proyek ORION (Magang D4 TRPL TI: Sistem Pemantauan Stock Yard). Perangkat dan dashboard
            independen; bukan produk resmi dari dan tidak berafiliasi dengan Mitsubishi Motors.
          </p>
        </div>
      </footer>
      <LandingWelcomeModal uiMode={primaryUi} gcuiTheme={gcuiTheme} />
    </div>
  );
}
