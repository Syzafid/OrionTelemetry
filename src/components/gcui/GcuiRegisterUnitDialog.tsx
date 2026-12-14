import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { PCB_ADC_PRESETS } from "@/lib/config-validation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GcuiTheme } from "./gcui-theme";

const registerSchema = z.object({
  unit_id: z
    .string()
    .trim()
    .min(4, "Minimal 4 karakter")
    .max(48, "Maksimal 48 karakter")
    .regex(/^[A-Z0-9_-]+$/i, "Gunakan huruf, angka, tanda hubung (-), atau garis bawah (_)"),
  model: z.string().trim().min(2, "Model kendaraan wajib diisi"),
  trim: z.string().trim().min(1, "Varian / trim wajib diisi"),
  vin: z.string().trim().min(8, "VIN minimal 8 karakter").max(24, "VIN maksimal 24 karakter"),
  color: z.string().trim().min(2, "Warna unit wajib diisi"),
  bay: z.string().trim().min(2, "Lokasi bay wajib diisi"),
  pcb_version: z.enum(["2", "1"]),
  crit_v: z.number().min(5.5, "Min 5.5 V").max(15.5, "Maks 15.5 V"),
  sleep_cfg: z.number().min(10, "Min 10 detik").max(86400, "Maks 86400 detik"),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

interface GcuiRegisterUnitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gcuiTheme: GcuiTheme;
}

export function GcuiRegisterUnitDialog({
  open,
  onOpenChange,
  gcuiTheme,
}: GcuiRegisterUnitDialogProps) {
  const { registerUnit } = useTelemetry();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      unit_id: "MITSUBISHI-STOCK-02",
      model: "MIRAGE",
      trim: "EXCEED CVT",
      vin: "MMBXNA03AFH001202",
      color: "White Diamond",
      bay: "A-02",
      pcb_version: "2",
      crit_v: 11.8,
      sleep_cfg: 300,
    },
  });

  const handleSubmit = form.handleSubmit(async (values) => {
    setSubmitting(true);
    try {
      const preset = PCB_ADC_PRESETS[values.pcb_version];
      const res = await registerUnit({
        unit_id: values.unit_id.toUpperCase(),
        model: values.model.toUpperCase(),
        trim: values.trim.toUpperCase(),
        vin: values.vin.toUpperCase(),
        color: values.color,
        bay: values.bay.toUpperCase(),
        pcb_version: values.pcb_version,
        cal_slope: preset.slope,
        cal_offset: preset.offset,
        crit_v: values.crit_v,
        sleep_cfg: values.sleep_cfg,
      });

      if (res.ok) {
        toast.success(`Unit ${values.unit_id.toUpperCase()} berhasil didaftarkan`);
        onOpenChange(false);
        form.reset();
      } else {
        toast.error(res.error ?? "Gagal mendaftarkan unit ke server");
      }
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-gcui-theme={gcuiTheme}
        className="gcui-portal border-[var(--gc-border)] bg-[var(--gc-surface)] text-[var(--gc-ink)] sm:max-w-[540px]"
      >
        <DialogHeader>
          <DialogTitle className="text-base font-medium text-[var(--gc-ink)]">
            Daftarkan Node ORION Baru
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--gc-ink-muted)]">
            Pasangkan perangkat ESP32 baru dengan unit kendaraan Mitsubishi di gudang stok.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Unit ID Node</span>
              <input
                type="text"
                {...form.register("unit_id")}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)]"
              />
              {form.formState.errors.unit_id && (
                <span className="text-[11px] text-[var(--gc-danger)]">
                  {form.formState.errors.unit_id.message}
                </span>
              )}
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Lokasi Bay</span>
              <input
                type="text"
                {...form.register("bay")}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Model Kendaraan</span>
              <input
                type="text"
                {...form.register("model")}
                placeholder="MIRAGE / XPANDER / XFORCE"
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Varian / Trim</span>
              <input
                type="text"
                {...form.register("trim")}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Nomor Rangka (VIN)</span>
              <input
                type="text"
                {...form.register("vin")}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Warna</span>
              <input
                type="text"
                {...form.register("color")}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-[var(--gc-border)] pt-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Versi Hardware PCB</span>
              <select
                {...form.register("pcb_version")}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)]"
              >
                <option value="2">PCB v2.0 (100k/27k)</option>
                <option value="1">PCB v1.0 (300k/68k)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Ambang Kritis (V)</span>
              <input
                type="number"
                step="0.05"
                {...form.register("crit_v", { valueAsNumber: true })}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Sleep (detik)</span>
              <input
                type="number"
                step="30"
                {...form.register("sleep_cfg", { valueAsNumber: true })}
                className="gcui-focus h-9 w-full rounded-[4px] border border-[var(--gc-border)] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)]"
              />
            </label>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="gcui-focus gcui-btn-secondary min-h-[38px] rounded-[4px] px-4 text-xs font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="gcui-focus gcui-btn-primary min-h-[38px] rounded-[4px] px-4 text-xs font-medium disabled:opacity-60"
            >
              {submitting ? "Menyimpan..." : "Simpan & Daftarkan"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
