import {
  Activity,
  Flame,
  LayoutDashboard,
  MapPin,
  Server,
  ShieldAlert,
  SlidersHorizontal,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import type { GcuiViewId } from "./gcui-types";

export const GCUI_NAV_ICON_MAP: Record<GcuiViewId, LucideIcon> = {
  overview: LayoutDashboard,
  fleet: Server,
  monitoring: Activity,
  warmup: Flame,
  diagnostics: Stethoscope,
  dtc: ShieldAlert,
  presence: MapPin,
  config: SlidersHorizontal,
};
