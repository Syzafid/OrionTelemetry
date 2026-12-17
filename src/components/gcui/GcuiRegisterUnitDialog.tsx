import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useTelemetry } from "@/context/TelemetryContext";
import { PCB_ADC_PRESETS } from "@/lib/config-validation";
import { suggestNextUnitSlot } from "@/lib/log-filters";
import { decodeVinClient } from "@/lib/vin-decoder";
import { GcuiStatusPill } from "./GcuiPrimitives";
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
  const { units, dataSource, registerUnit } = useTelemetry();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      unit_id: "MITSUBISHI-STOCK-13",
      model: "",
      trim: "",
      vin: "",
      color: "White Diamond",
      bay: "B-01",
      pcb_version: "2",
      crit_v: 11.8,
      sleep_cfg: 300,
    },
  });

  useEffect(() => {
    if (!open) return;
    const suggestion = suggestNextUnitSlot(units);
    form.reset({
      unit_id: suggestion.unitId,
      model: "",
      trim: "",
      vin: "",
      color: "White Diamond",
      bay: suggestion.bay,
      pcb_version: "2",
      crit_v: 11.8,
      sleep_cfg: 300,
    });
  }, [open, units, form]);

  const handleLoadSimulatorExample = () => {
    const suggestion = suggestNextUnitSlot(units);
    form.setValue("unit_id", suggestion.unitId, { shouldValidate: true });
    form.setValue("bay", suggestion.bay, { shouldValidate: true });
    form.setValue("model", "XFORCE", { shouldValidate: true });
    form.setValue("trim", "ULTIMATE CVT", { shouldValidate: true });
    form.setValue("vin", "MMBXFUJ40SH000877", { shouldValidate: true });
    form.setValue("color", "White Diamond", { shouldValidate: true });
  };

  const watchedVin = form.watch("vin");
  const decodedVin = decodeVinClient(watchedVin ?? "");

  const handleSubmit = form.handleSubmit(async (values) => {
    const normalizedId = values.unit_id.trim().toUpperCase();
    const normalizedVin = values.vin.trim().toUpperCase();

    if (units.some((u) => u.unit_id.trim().toUpperCase() === normalizedId)) {
      form.setError("unit_id", {
        type: "manual",
        message: `Unit ID ${normalizedId} sudah terdaftar di armada`,
      });
      return;
    }
    if (units.some((u) => u.vin.trim().toUpperCase() === normalizedVin)) {
      form.setError("vin", {
        type: "manual",
        message: `Nomor rangka VIN ${normalizedVin} sudah terdaftar di unit lain`,
      });
      return;
    }

    setSubmitting(true);
    try {
      const preset = PCB_ADC_PRESETS[values.pcb_version];
      const res = await registerUnit({
        unit_id: normalizedId,
        model: values.model.toUpperCase(),
        trim: values.trim.toUpperCase(),
        vin: normalizedVin,
        color: values.color,
        bay: values.bay.toUpperCase(),
        pcb_version: values.pcb_version,
        cal_slope: preset.slope,
        cal_offset: preset.offset,
        crit_v: values.crit_v,
        sleep_cfg: values.sleep_cfg,
      });

      if (res.ok) {
        toast.success(`Unit ${normalizedId} berhasil didaftarkan`);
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
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-base font-medium text-[var(--gc-ink)]">
              Daftarkan Node ORION Baru
            </DialogTitle>
            {dataSource === "SIMULATOR" && (
              <button
                type="button"
                onClick={handleLoadSimulatorExample}
                className="gcui-focus gcui-btn-secondary min-h-[32px] rounded-[6px] px-2.5 text-xs font-medium"
              >
                Isi Contoh Simulasi
              </button>
            )}
          </div>
          <DialogDescription className="text-xs text-[var(--gc-ink-muted)]">
            Pasangkan perangkat ESP32 baru dengan unit kendaraan Mitsubishi di gudang stok
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Unit ID Node</span>
              <input
                type="text"
                {...form.register("unit_id")}
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
              />
              {form.formState.errors.unit_id && (
                <span className="text-xs text-[var(--gc-danger)]">
                  {form.formState.errors.unit_id.message}
                </span>
              )}
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Lokasi Bay</span>
              <input
                type="text"
                {...form.register("bay")}
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Model Kendaraan</span>
              <input
                type="text"
                {...form.register("model")}
                placeholder="MIRAGE / XPANDER / XFORCE"
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
              />
              {form.formState.errors.model && (
                <span className="text-xs text-[var(--gc-danger)]">
                  {form.formState.errors.model.message}
                </span>
              )}
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Varian / Trim</span>
              <input
                type="text"
                {...form.register("trim")}
                placeholder="EXCEED CVT / ULTIMATE"
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
              />
              {form.formState.errors.trim && (
                <span className="text-xs text-[var(--gc-danger)]">
                  {form.formState.errors.trim.message}
                </span>
              )}
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Nomor Rangka (VIN)</span>
              <input
                type="text"
                {...form.register("vin")}
                placeholder="17 karakter VIN"
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
              />
              {form.formState.errors.vin && (
                <span className="text-xs text-[var(--gc-danger)]">
                  {form.formState.errors.vin.message}
                </span>
              )}
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Warna</span>
              <input
                type="text"
                {...form.register("color")}
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 text-xs text-[var(--gc-ink)] lg:h-9"
              />
            </label>
          </div>

          {decodedVin && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--gc-border)] bg-[var(--gc-surface-alt)] px-4 py-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[var(--gc-ink)]">{decodedVin.summary}</span>
                  {decodedVin.is_placeholder && <GcuiStatusPill label="VIN Demo" tone="neutral" />}
                </div>
                {(decodedVin.chassis_code || decodedVin.engine_family) && (
                  <p className="gcui-mono text-xs text-[var(--gc-ink-muted)]">
                    {[
                      decodedVin.chassis_code ? `Sasis ${decodedVin.chassis_code}` : null,
                      decodedVin.engine_family,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
              {decodedVin.model && (
                <button
                  type="button"
                  onClick={() =>
                    form.setValue("model", decodedVin.model!.replace(/^MITSUBISHI\s+/i, ""), {
                      shouldValidate: true,
                    })
                  }
                  className="gcui-focus gcui-btn-secondary min-h-[36px] shrink-0 rounded-[6px] px-3 text-xs font-medium"
                >
                  Terapkan Model VIN
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 border-t border-[var(--gc-border)] pt-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Versi Hardware PCB</span>
              <select
                {...form.register("pcb_version")}
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2 text-xs text-[var(--gc-ink)] lg:h-9"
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
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium text-[var(--gc-ink-secondary)]">Sleep (detik)</span>
              <input
                type="number"
                step="30"
                {...form.register("sleep_cfg", { valueAsNumber: true })}
                className="gcui-focus gcui-control h-11 w-full rounded-[6px] bg-[var(--gc-surface)] px-2.5 gcui-mono text-xs text-[var(--gc-ink)] lg:h-9"
              />
            </label>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="gcui-focus gcui-btn-secondary min-h-[44px] rounded-[6px] px-4 text-xs font-medium lg:min-h-[36px]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="gcui-focus gcui-btn-primary min-h-[44px] rounded-[6px] px-4 text-xs font-medium disabled:opacity-60 lg:min-h-[36px]"
            >
              {submitting ? "Menyimpan..." : "Simpan & Daftarkan"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
