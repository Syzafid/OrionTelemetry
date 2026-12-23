import { Activity, Building2, Cpu, ShieldCheck } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { OrionLogo } from "@/components/hmi/OrionLogo";

interface LoginTelemetryShowcaseProps {
  theme: "dark" | "light";
}

const SPEC_CARDS = [
  {
    icon: Activity,
    title: "22 Parameter OBD-II",
    description: "Detail grafik fokus, pembanding sumbu Y ganda, dan log paginasi penuh.",
  },
  {
    icon: Building2,
    title: "Isolasi Multi-Cabang",
    description: "Pemisahan akses armada DIPO SM Raja & DIPO Medan.",
  },
  {
    icon: ShieldCheck,
    title: "RBAC 4 Peran + Sanctum",
    description: "Kontrol akses berbasis peran dengan audit dan anti brute-force.",
  },
  {
    icon: Cpu,
    title: "Node ESP32 v1.6.4",
    description: "CAN ISO 11898-2, kalibrasi aki, dan kontrol Deep Sleep jarak jauh.",
  },
] as const;

/**
 * Left split-screen technical showcase for `/login`.
 * Purely static industrial schematic with zero synthetic telemetry numbers and zero network calls.
 */
export function LoginTelemetryShowcase({ theme }: LoginTelemetryShowcaseProps) {
  return (
    <section
      aria-label="Ringkasan arsitektur sistem ORION"
      className="relative hidden h-full min-h-0 flex-col justify-between gap-4 overflow-hidden border-r border-hairline bg-card/60 p-6 lg:col-span-7 lg:flex xl:p-8"
    >
      {/* Subtle 1px CSS blueprint grid (no blur, no external image) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--hairline) 1px, transparent 1px), linear-gradient(to bottom, var(--hairline) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />

      {/* Brand Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <OrionLogo variant="emblem" theme={theme} mode="svg" className="h-8 w-8 shrink-0" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-sm font-semibold tracking-[0.08em] text-foreground">
              ORION
            </span>
            <span className="rounded-[2px] border border-hairline bg-background px-2 py-0.5 font-mono text-xs font-medium tracking-[0.06em] text-muted-foreground">
              ORION TELEMETRY HMI
            </span>
          </div>
        </div>

        <span className="text-xs font-medium text-muted-foreground">
          Mitsubishi DIPO SM Raja &amp; DIPO Medan
        </span>
      </div>

      {/* Headline + Technical CAN/ESP32 Vector Schematic + 2x2 Spec Grid */}
      <div className="relative z-10 max-w-[680px] space-y-3.5 xl:space-y-4">
        <div className="space-y-1.5">
          <h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.015em] text-foreground xl:text-3xl">
            Konsol telemetri aki 12V &amp; diagnostik OBD-II terisolasi per cabang.
          </h2>
          <p className="max-w-[600px] text-sm leading-relaxed text-muted-foreground">
            Pantau kesehatan baterai kendaraan stok, aktivitas keluar-masuk area parkir, dan
            parameter mesin read-only dari node ESP32 langsung ke dashboard operasional dealer.
          </p>
        </div>

        {/* Crisp flat SVG schematic: CAN ISO 11898-2 differential waveform + ESP32 node */}
        <div className="rounded-[2px] border border-hairline bg-background p-3">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-mono font-medium tracking-[0.04em] text-foreground">
              SKEMA BUS CAN ISO 11898-2
            </span>
            <span className="font-mono tabular-nums">READ-ONLY · MODE 0x01 / 0x03 / 0x09</span>
          </div>

          <svg
            aria-hidden="true"
            viewBox="0 0 640 156"
            className="h-auto max-h-[120px] w-full xl:max-h-[144px]"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Scope guide lines */}
            <g stroke="var(--hairline)" strokeWidth="1" strokeDasharray="3 4">
              <line x1="16" y1="28" x2="404" y2="28" />
              <line x1="16" y1="62" x2="404" y2="62" />
              <line x1="16" y1="96" x2="404" y2="96" />
              <line x1="16" y1="128" x2="404" y2="128" />
            </g>

            {/* Vertical frame dividers */}
            <g stroke="var(--hairline)" strokeWidth="1">
              <line x1="96" y1="18" x2="96" y2="136" />
              <line x1="216" y1="18" x2="216" y2="136" />
              <line x1="336" y1="18" x2="336" y2="136" />
            </g>

            {/* CAN_H differential trace */}
            <polyline
              points="16,62 44,62 44,28 76,28 76,62 96,62 96,28 128,28 128,62 152,62 152,28 184,28 184,62 216,62 216,28 244,28 244,62 276,62 276,28 300,28 300,62 336,62 336,28 364,28 364,62 404,62"
              stroke="var(--primary)"
              strokeWidth="1.75"
              strokeLinejoin="miter"
            />

            {/* CAN_L complementary trace */}
            <polyline
              points="16,96 44,96 44,128 76,128 76,96 96,96 96,128 128,128 128,96 152,96 152,128 184,128 184,96 216,96 216,128 244,128 244,96 276,96 276,128 300,128 300,96 336,96 336,128 364,128 364,96 404,96"
              stroke="var(--emerald)"
              strokeWidth="1.5"
              strokeLinejoin="miter"
            />

            {/* Trace labels */}
            <text
              x="20"
              y="22"
              fill="var(--primary)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="11"
            >
              CAN_H
            </text>
            <text
              x="20"
              y="146"
              fill="var(--emerald)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="11"
            >
              CAN_L
            </text>
            <text
              x="128"
              y="146"
              fill="var(--muted-foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="11"
            >
              ARB 0x7E0/0x7E8
            </text>
            <text
              x="252"
              y="146"
              fill="var(--muted-foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="11"
            >
              DATA FRAME
            </text>

            {/* Interconnect lines from scope to transceiver & ESP32 */}
            <line x1="404" y1="62" x2="438" y2="62" stroke="var(--foreground)" strokeWidth="1.25" />
            <line x1="404" y1="96" x2="438" y2="96" stroke="var(--foreground)" strokeWidth="1.25" />
            <circle cx="404" cy="62" r="2.5" fill="var(--primary)" />
            <circle cx="404" cy="96" r="2.5" fill="var(--emerald)" />

            {/* SN65HVD230 Transceiver Box */}
            <rect
              x="438"
              y="34"
              width="82"
              height="88"
              rx="2"
              fill="var(--card)"
              stroke="var(--border)"
              strokeWidth="1.25"
            />
            <text
              x="479"
              y="68"
              textAnchor="middle"
              fill="var(--foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="10.5"
              fontWeight="600"
            >
              SN65HVD
            </text>
            <text
              x="479"
              y="84"
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="10"
            >
              LISTEN-ONLY
            </text>
            <text
              x="479"
              y="102"
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="10"
            >
              NO 120R
            </text>

            {/* TWAI link */}
            <line x1="520" y1="78" x2="546" y2="78" stroke="var(--foreground)" strokeWidth="1.25" />
            <polygon points="546,74 554,78 546,82" fill="var(--foreground)" />

            {/* ESP32 Node Box */}
            <rect
              x="554"
              y="22"
              width="74"
              height="112"
              rx="2"
              fill="var(--card)"
              stroke="var(--primary)"
              strokeWidth="1.5"
            />
            <text
              x="591"
              y="52"
              textAnchor="middle"
              fill="var(--foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="11"
              fontWeight="600"
            >
              ESP32
            </text>
            <text
              x="591"
              y="69"
              textAnchor="middle"
              fill="var(--primary)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="10.5"
            >
              v1.6.4
            </text>
            <line x1="564" y1="82" x2="618" y2="82" stroke="var(--hairline)" strokeWidth="1" />
            <text
              x="591"
              y="100"
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9.5"
            >
              DS3231
            </text>
            <text
              x="591"
              y="116"
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontFamily="JetBrains Mono, monospace"
              fontSize="9.5"
            >
              12V ADC
            </text>
          </svg>
        </div>

        {/* 2x2 Factual Spec Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {SPEC_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="rounded-[2px] border border-hairline bg-background p-3"
              >
                <div className="mb-1.5 flex items-center gap-2">
                  <Icon
                    className="h-4 w-4 shrink-0 text-primary"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <h3 className="font-display text-xs font-semibold tracking-[0.02em] text-foreground tabular-nums">
                    {card.title}
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{card.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Left Footer Links */}
      <footer className="relative z-10 flex flex-wrap items-center gap-4 border-t border-hairline pt-4 text-xs">
        <Link
          to="/"
          className="font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Beranda
        </Link>
        <span className="h-3.5 w-px bg-hairline" aria-hidden="true" />
        <a
          href="/docs/"
          className="font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Dokumen Teknis
        </a>
      </footer>
    </section>
  );
}
