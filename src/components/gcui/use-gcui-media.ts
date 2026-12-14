import { useEffect, useState } from "react";

/**
 * Subscribes to a CSS max-width media query after mount so SSR and jsdom stay deterministic.
 */
export function useGcuiIsCompact(maxWidthPx = 767): boolean {
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const query = window.matchMedia(`(max-width: ${maxWidthPx}px)`);
    setIsCompact(query.matches);
    const onChange = (event: MediaQueryListEvent) => {
      setIsCompact(event.matches);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [maxWidthPx]);

  return isCompact;
}
