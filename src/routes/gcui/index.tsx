import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { OrionLogo } from "@/components/hmi/OrionLogo";
import "@/styles/gcui.css";

export const Route = createFileRoute("/gcui/")({
  head: () => ({
    meta: [
      { title: "ORION Cloud Console - Mengalihkan ke Dashboard" },
      { httpEquiv: "refresh", content: "0;url=/gcui/dashboard" },
    ],
  }),
  component: GcuiIndexRedirect,
});

function GcuiIndexRedirect() {
  const navigate = useNavigate();

  useEffect(() => {
    void navigate({ to: "/gcui/dashboard", replace: true });
  }, [navigate]);

  return (
    <main
      data-gcui-theme="light"
      className="gcui-root flex min-h-screen items-center justify-center bg-[#f8f9fa] px-4 text-[#202124]"
    >
      <div className="w-full max-w-sm rounded-[8px] border border-[#dadce0] bg-white p-6 text-center shadow-sm">
        <OrionLogo
          variant="emblem"
          theme="light"
          mode="svg"
          animateDraw
          className="mx-auto mb-3 h-12 w-12"
        />
        <h1 className="text-base font-semibold tracking-tight text-[#202124]">
          ORION Cloud Console
        </h1>
        <p className="mt-1 text-xs text-[#5f6368]">
          Menyiapkan ruang kerja pemantauan armada Mitsubishi Dipo...
        </p>
        <progress
          aria-label="Memuat ORION Cloud Console"
          className="gcui-linear-progress mt-4 h-1 w-full rounded-full"
        />
        <Link
          to="/gcui/dashboard"
          className="gcui-focus mt-5 inline-flex min-h-[44px] items-center justify-center rounded-[4px] bg-[#1967d2] px-4 py-2 text-xs font-medium text-white hover:bg-[#1557b0]"
        >
          Buka ORION Cloud Console
        </Link>
      </div>
    </main>
  );
}
