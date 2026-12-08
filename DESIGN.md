# ORION Design Direction

Dial: ENERGY 1 / RHYTHM 2 / MOTION 1

## Visual & Operational Identity
- **Product**: ORION (Onboard Reporting for Inventory & Operational Notifications), an automotive workshop & PDI stock-yard HMI workbench built for field technicians and service advisors inspecting 12V battery health, OBD-II CAN bus parameters, engine warm-up priority, and gate presence.
- **Theme Choice (R-21)**: OS-synced dual-theme (`prefers-color-scheme` default with explicit Dark/Light toggle persisted to `localStorage` key `orion_theme`). Dark Mode (`#0E1116` charcoal base) minimizes screen glare during night-time stock-yard inspections (`yard-night.jpg`); Light Mode (`#F4F5F7` cool-neutral workshop paper + `#FFFFFF` crisp card plane) ensures high legibility under direct sunlight in open yards and printed PDI reports (`@media print` also forces `#FFFFFF` / `#0E1116`).
- **Palette (R-25, R-29)**:
  - **Dark Mode**: Background `#0E1116`, Panel Carbon `oklch(0.205 0.01 265)`, Secondary `oklch(0.245 0.012 265)`, Ink `#F2EFE9` (`16.48:1` on bg), Muted `oklch(0.81 0.012 260)`, Dim `oklch(0.74 0.012 260)`, Crimson `#FF7E83` paired with `#0E1116` primary-foreground, Emerald `oklch(0.78 0.155 163)`, Amber `oklch(0.83 0.165 75)`, Border `#3B4252`, Input `#737D90`, Hairline `#333A48`, Chart grid `#3B4252`.
  - **Light Mode**: Background `#F4F5F7`, Panel `#FFFFFF`, Secondary `#E8ECF1`, Ink `#11161F` (`18.13:1` on card, `16.62:1` on bg), Muted `#434E5E` (`8.43:1` on card), Dim `#525E70` (`6.58:1` on card), Crimson `#A8141A` (`7.55:1` on card, `4.74:1` on `crimson/25` hover, paired with `#FFFFFF` primary-foreground), Emerald `#046C4E` (`6.44:1` on card, `4.76:1` on `emerald/20` hover), Amber `#8A4100` (`7.40:1` on card, `4.94:1` on `amber/25` hover), Input `#7B8798` (`3.65:1` on card >= WCAG 1.4.11), Hairline/Border `#BFC9D8`, Ring `#A8141A`, Chart grid `#D5DCE6`.
- **Typography (R-06)**:
  - `Outfit` (`--font-display`) for structured uppercase industrial section & module headers (`tracking-[0.06em]` to `tracking-[0.14em]`).
  - `Space Grotesk` (`--font-sans`) for readable Indonesian technical body copy.
  - `JetBrains Mono` (`--font-mono` / `.num`) with `tabular-nums` for aligned voltase, RPM, coolant, mAh, and timestamp readouts. Minimum interactive/telemetry font floor is `11px`.
- **Radius & Elevation (R-11, R-12)**: Crisp `2px` (`1px`-`2px`) machined corners across panels, buttons, and inputs; flat dark planes separated by hairline borders rather than floating shadows.
- **Dose Caps & Restraint (R-02, R-10, R-13, R-19)**:
  - Zero em dashes (U+2014) in any UI copy, label, or documentation prose.
  - Maximum 1 translucent `backdrop-blur` sticky header surface on a route; modals use solid scrims (`bg-black/80`) without backdrop blur.
  - Zero glowing LED box-shadows and zero infinite pulsing loops; critical transitions fire only as a one-shot attention border flash (`CriticalFlash`) via `MotionConfig reducedMotion="user"`.
  - Charts state the specific engineering question they answer, show real units & thresholds without requiring hover, and never plot synthetic waveforms when real history is absent.
