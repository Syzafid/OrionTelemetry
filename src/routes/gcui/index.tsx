import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";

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
    <main className="flex min-h-screen items-center justify-center bg-[#f8f9fa] px-4 text-[#202124]">
      <div className="rounded-[8px] border border-[#dadce0] bg-white p-6 text-center shadow-sm">
        <p className="text-sm font-medium">Mengalihkan ke ORION Cloud Console...</p>
        <p className="mt-1 text-xs text-[#5f6368]">
          Jika halaman tidak berpindah otomatis, gunakan tautan di bawah ini.
        </p>
        <Link
          to="/gcui/dashboard"
          className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-[4px] bg-[#1a73e8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1557b0]"
        >
          Buka ORION Cloud Console
        </Link>
      </div>
    </main>
  );
}
