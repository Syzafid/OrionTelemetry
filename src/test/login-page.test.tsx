import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider } from "@/context/AuthContext";
import { DashboardUiProvider } from "@/context/DashboardUiContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { Route as LoginRoute } from "@/routes/login";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      to,
      children,
      className,
    }: {
      to: string;
      children: ReactNode;
      className?: string;
    }) => (
      <a href={to} className={className}>
        {children}
      </a>
    ),
  };
});

function renderLoginPage() {
  const LoginComponent = LoginRoute.options.component!;
  return render(
    <ThemeProvider>
      <AuthProvider>
        <DashboardUiProvider>
          <LoginComponent />
        </DashboardUiProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe("Redesigned /login split-screen console page", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("renders title, inputs, 4 spec cards, navigation links, theme toggle, mirrors Landing Page light default, locks scroll, and makes 0 fetch calls on mount", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { container } = renderLoginPage();

    const root = container.querySelector("[data-login-ui]");
    expect(root).toHaveAttribute("data-login-ui", "gcui");
    expect(root).toHaveAttribute("data-gcui-theme", "light");
    expect(root?.className).toContain("h-dvh");
    expect(root?.className).toContain("overflow-hidden");

    const rightScroll = screen.getByTestId("login-right-scroll");
    expect(rightScroll.className).toContain("min-h-0");
    expect(rightScroll.className).toContain("overflow-y-auto");
    expect(rightScroll.className).not.toContain("justify-center");

    expect(screen.getByRole("heading", { name: "Masuk ke Konsol ORION" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email Operator")).toBeInTheDocument();
    expect(screen.getByLabelText("Kata Sandi")).toBeInTheDocument();

    expect(screen.getByText("22 Parameter OBD-II")).toBeInTheDocument();
    expect(screen.getByText("Isolasi Multi-Cabang")).toBeInTheDocument();
    expect(screen.getByText("RBAC 4 Peran + Sanctum")).toBeInTheDocument();
    expect(screen.getByText("Node ESP32 v1.6.4")).toBeInTheDocument();

    expect(screen.getAllByRole("link", { name: "Beranda" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("link", { name: "Dokumen Teknis" })).toHaveAttribute("href", "/docs/");
    expect(screen.getByRole("button", { name: /Aktifkan Mode/i })).toBeInTheDocument();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("toggles password visibility type and aria-pressed", () => {
    renderLoginPage();

    const passwordInput = screen.getByLabelText("Kata Sandi") as HTMLInputElement;
    const toggleBtn = screen.getByRole("button", { name: "Tampilkan kata sandi" });

    expect(passwordInput.type).toBe("password");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe("text");
    expect(screen.getByRole("button", { name: "Sembunyikan kata sandi" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.click(screen.getByRole("button", { name: "Sembunyikan kata sandi" }));
    expect(passwordInput.type).toBe("password");
  });

  it("surfaces distinct alerts for HTTP 401, HTTP 429, and network failures", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Too Many Attempts." }), {
          status: 429,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    renderLoginPage();

    fireEvent.change(screen.getByLabelText("Email Operator"), {
      target: { value: "admin.smraja@orion.local" },
    });
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "salah123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Masuk ke Dashboard" }));
    const alert401 = await screen.findByRole("alert");
    expect(alert401).toHaveTextContent("Email atau Kata Sandi Salah");

    // Editing email clears the active error alert automatically.
    fireEvent.change(screen.getByLabelText("Email Operator"), {
      target: { value: "admin.medan@orion.local" },
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Masuk ke Dashboard" }));
    const alert429 = await screen.findByRole("alert");
    expect(alert429).toHaveTextContent("Batas Percobaan Tercapai (HTTP 429)");

    // Editing password clears the active error alert automatically.
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "koreksi456" },
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Masuk ke Dashboard" }));
    const alertNet = await screen.findByRole("alert");
    expect(alertNet).toHaveTextContent("Koneksi Server Gagal");

    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("submits valid credentials via Sanctum login endpoint and stores token", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token: "tok-smraja-valid",
          user: {
            id: 2,
            name: "Admin DIPO SM Raja",
            email: "admin.smraja@orion.local",
            role: "BRANCH_ADMIN",
            branch_id: 1,
            is_active: true,
          },
          active_branch_id: 1,
          permissions: { "fleet.view": true, "node.config.manage": true },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderLoginPage();

    fireEvent.change(screen.getByLabelText("Email Operator"), {
      target: { value: "admin.smraja@orion.local" },
    });
    fireEvent.change(screen.getByLabelText("Kata Sandi"), {
      target: { value: "valid-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Masuk ke Dashboard" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\/auth\/login$/),
        expect.objectContaining({ method: "POST" }),
      );
      expect(window.localStorage.getItem("orion_auth_token")).toBe("tok-smraja-valid");
    });
    expect(await screen.findByText("Akses Diterima")).toBeInTheDocument();
  });

  it("toggles GCUI theme on /login without mutating global classic theme key", () => {
    const { container } = renderLoginPage();
    const root = container.querySelector("[data-login-ui]");
    expect(root).toHaveAttribute("data-gcui-theme", "light");

    fireEvent.click(screen.getByRole("button", { name: "Aktifkan Mode Gelap" }));
    expect(root).toHaveAttribute("data-gcui-theme", "dark");
    expect(window.localStorage.getItem("orion_theme")).toBeNull();
  });
});
