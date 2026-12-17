import { useEffect } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { DURATION_MS, prefersReducedMotion } from "@/lib/motion-tokens";

/**
 * Lightweight list/grid reflow helper built on `@formkit/auto-animate`
 * that respects `prefers-reduced-motion` and stays zero-config on mount.
 */
export function useSmoothList<T extends Element = HTMLDivElement>(enabled = true) {
  const [ref, setEnabled] = useAutoAnimate<T>({
    duration: DURATION_MS.quick,
    easing: "cubic-bezier(0.2, 0, 0, 1)",
  });

  useEffect(() => {
    setEnabled(enabled && !prefersReducedMotion());
  }, [enabled, setEnabled]);

  return ref;
}
