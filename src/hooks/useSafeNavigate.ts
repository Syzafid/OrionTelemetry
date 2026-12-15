import { useCallback, type MouseEvent } from "react";
import { useRouter } from "@tanstack/react-router";

/**
 * Router-safe SPA navigation helper that works inside TanStack `<RouterProvider>`
 * for zero-reload client transitions and degrades cleanly to standard navigation
 * when components are rendered standalone (e.g. isolated unit tests).
 */
export function useSafeNavigate() {
  const router = useRouter({ warn: false });

  const navigate = useCallback(
    (href: string) => {
      if (router && typeof router.navigate === "function") {
        void router.navigate({ href });
        return;
      }
      if (typeof window !== "undefined") {
        window.location.assign(href);
      }
    },
    [router],
  );

  const createLinkClickHandler = useCallback(
    (href: string, onBeforeNavigate?: () => void) => {
      return (e: MouseEvent<HTMLAnchorElement>) => {
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey
        ) {
          return;
        }
        onBeforeNavigate?.();
        if (router && typeof router.navigate === "function") {
          e.preventDefault();
          void router.navigate({ href });
        }
      };
    },
    [router],
  );

  return { navigate, createLinkClickHandler };
}
