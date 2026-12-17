import { flushSync } from "react-dom";
import { prefersReducedMotion } from "@/lib/motion-tokens";

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => {
    finished?: Promise<void>;
  };
};

/**
 * Wraps a synchronous React state update in `document.startViewTransition`
 * when supported and `prefers-reduced-motion` is not active. Falls back directly
 * to executing the update otherwise.
 */
export function runViewTransition(update: () => void): void {
  if (typeof document === "undefined" || prefersReducedMotion()) {
    update();
    return;
  }

  const doc = document as DocumentWithViewTransition;
  if (typeof doc.startViewTransition !== "function") {
    update();
    return;
  }

  doc.startViewTransition(() => {
    try {
      flushSync(update);
    } catch {
      update();
    }
  });
}
