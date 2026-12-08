import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UNITS, type VehicleUnit } from "@/data/mockTelemetry";
import {
  buildPaginationTokens,
  computeZoneCounts,
  extractBayZone,
  paginateSlice,
} from "@/lib/pagination";
import { PaginationBar } from "@/components/hmi/PaginationBar";
import { UnitQuickSelector } from "@/components/hmi/UnitQuickSelector";

afterEach(() => {
  cleanup();
});

function buildSyntheticFleet(count: number): VehicleUnit[] {
  const zones = ["A", "B", "C", "D"];
  const base = UNITS[0]!;
  return Array.from({ length: count }, (_, idx) => {
    const zone = zones[idx % zones.length]!;
    const slot = String(Math.floor(idx / zones.length) + 1).padStart(2, "0");
    return {
      ...base,
      unit_id: `MITSUBISHI-STOCK-${String(idx + 1).padStart(3, "0")}`,
      bay: `${zone}-${slot}`,
      vin: `MHF000000000${String(idx + 1).padStart(5, "0")}`,
    };
  });
}

describe("Pagination helpers & high-unit-count components", () => {
  it("builds smart ellipsis tokens cleanly for small and large page counts", () => {
    expect(buildPaginationTokens(1, 0)).toEqual([]);
    expect(buildPaginationTokens(1, 4)).toEqual([1, 2, 3, 4]);
    expect(buildPaginationTokens(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    // 20 pages: leading edge, middle, and trailing edge
    expect(buildPaginationTokens(1, 20)).toEqual([1, 2, 3, 4, 5, "ellipsis", 20]);
    expect(buildPaginationTokens(10, 20)).toEqual([1, "ellipsis", 9, 10, 11, "ellipsis", 20]);
    expect(buildPaginationTokens(19, 20)).toEqual([1, "ellipsis", 16, 17, 18, 19, 20]);
  });

  it("slices arrays with clamped page bounds and 1-based range metadata", () => {
    const items = ["a", "b", "c", "d", "e", "f", "g"];
    expect(paginateSlice(items, 0, 3)).toEqual({
      items: ["a", "b", "c"],
      safePage: 0,
      totalPages: 3,
      totalItems: 7,
      startItem: 1,
      endItem: 3,
    });
    expect(paginateSlice(items, 99, 3)).toEqual({
      items: ["g"],
      safePage: 2,
      totalPages: 3,
      totalItems: 7,
      startItem: 7,
      endItem: 7,
    });
    expect(paginateSlice([], 2, 3)).toEqual({
      items: [],
      safePage: 0,
      totalPages: 1,
      totalItems: 0,
      startItem: 0,
      endItem: 0,
    });
  });

  it("extracts bay zone codes and aggregates zone counts", () => {
    expect(extractBayZone("A-01")).toBe("A");
    expect(extractBayZone("b-14")).toBe("B");
    expect(extractBayZone("123")).toBe("LAIN");
    const counts = computeZoneCounts([
      { bay: "C-01" },
      { bay: "A-01" },
      { bay: "A-02" },
      { bay: "B-01" },
    ]);
    expect(counts).toEqual([
      { zone: "A", count: 2 },
      { zone: "B", count: 1 },
      { zone: "C", count: 1 },
    ]);
  });

  it("renders interactive numbered PaginationBar with direct page jump when totalPages > 8", () => {
    function DemoPager() {
      const [page, setPage] = useState(0);
      const [size, setSize] = useState(3);
      return (
        <PaginationBar
          page={page}
          totalItems={60}
          pageSize={size}
          onPageChange={setPage}
          pageSizeOptions={[3, 6, 10]}
          onPageSizeChange={(next) => {
            setSize(next);
            setPage(0);
          }}
        />
      );
    }

    render(<DemoPager />);
    expect(screen.getByText("1-3")).toBeInTheDocument();
    expect(screen.getByText("60")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Halaman 1" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const jumpSelect = screen.getByLabelText("Lompat ke halaman") as HTMLSelectElement;
    fireEvent.change(jumpSelect, { target: { value: "10" } });
    expect(screen.getByText("28-30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Halaman 10" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const perPageSelect = screen.getByLabelText("Jumlah unit per halaman") as HTMLSelectElement;
    fireEvent.change(perPageSelect, { target: { value: "10" } });
    expect(screen.getByText("1-10")).toBeInTheDocument();
  });

  it("keeps pills for <= 12 units and switches to Zone + Select + Stepper for 60 units", () => {
    const smallFleet = buildSyntheticFleet(6);
    const onSelectSmall: string[] = [];
    render(
      <UnitQuickSelector
        units={smallFleet}
        selectedId={smallFleet[0]!.unit_id}
        onSelect={(id) => onSelectSmall.push(id)}
        label="Pilih Unit:"
        getOptionLabel={(u) => u.bay}
        renderPillContent={(u) => <span>{u.bay}</span>}
      />,
    );
    expect(screen.getByRole("button", { name: "A-01" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    cleanup();

    const largeFleet = buildSyntheticFleet(60);
    function LargeSelectorHarness() {
      const [selectedId, setSelectedId] = useState(largeFleet[0]!.unit_id);
      return (
        <div>
          <div data-testid="selected-unit">{selectedId}</div>
          <UnitQuickSelector
            units={largeFleet}
            selectedId={selectedId}
            onSelect={setSelectedId}
            label="Pilih Unit:"
            getOptionLabel={(u) => `Bay ${u.bay} - ${u.model}`}
            renderPillContent={(u) => <span>{u.bay}</span>}
          />
        </div>
      );
    }

    render(<LargeSelectorHarness />);
    expect(screen.getByRole("button", { name: "Semua (60)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zona A (15)" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Pilih unit kendaraan" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Unit berikutnya" }));
    expect(screen.getByTestId("selected-unit")).toHaveTextContent("MITSUBISHI-STOCK-002");

    fireEvent.click(screen.getByRole("button", { name: "Zona B (15)" }));
    expect(screen.getByTestId("selected-unit")).toHaveTextContent("MITSUBISHI-STOCK-002");
  });
});
