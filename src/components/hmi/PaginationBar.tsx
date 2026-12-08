import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buildPaginationTokens, paginateSlice } from "@/lib/pagination";
import { cn } from "@/lib/utils";

export interface PaginationBarProps {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage0Based: number) => void;
  pageSizeOptions?: ReadonlyArray<number>;
  onPageSizeChange?: (nextSize: number) => void;
  itemLabel?: string;
  ariaLabel?: string;
  leftExtra?: ReactNode;
  guideTarget?: string;
  compact?: boolean;
  className?: string;
}

export function PaginationBar({
  page,
  totalItems,
  pageSize,
  onPageChange,
  pageSizeOptions,
  onPageSizeChange,
  itemLabel = "unit",
  ariaLabel = "Navigasi halaman",
  leftExtra,
  guideTarget,
  compact = false,
  className,
}: PaginationBarProps) {
  const { safePage, totalPages, startItem, endItem } = paginateSlice(
    Array.from({ length: totalItems }),
    page,
    pageSize,
  );

  if (totalItems === 0) return null;
  if (totalPages <= 1 && !pageSizeOptions && !leftExtra) return null;

  const tokens = buildPaginationTokens(safePage + 1, totalPages, 1);

  return (
    <nav
      aria-label={ariaLabel}
      data-guide-target={guideTarget}
      className={cn(
        "shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-hairline bg-card/90 num text-[11px]",
        compact ? "px-2.5 py-1.5" : "px-3 py-1.5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <span>
          Menampilkan{" "}
          <strong className="font-semibold text-foreground">
            {startItem}-{endItem}
          </strong>{" "}
          dari <strong className="font-semibold text-foreground">{totalItems}</strong> {itemLabel}
        </span>
        {leftExtra}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
        {pageSizeOptions && pageSizeOptions.length > 0 && onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="hidden sm:inline text-[11px]">Per hal:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={`Jumlah ${itemLabel} per halaman`}
              className="min-h-[44px] md:min-h-[32px] cursor-pointer rounded-[4px] border border-input bg-background px-2 py-1 text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} {itemLabel}
                </option>
              ))}
            </select>
          </label>
        )}

        {totalPages > 1 && (
          <>
            {/* Compact Mobile Pager (< sm, >= 44px touch targets) */}
            <div className="flex items-center gap-1 sm:hidden">
              <button
                type="button"
                aria-label="Halaman sebelumnya"
                disabled={safePage <= 0}
                onClick={() => onPageChange(safePage - 1)}
                className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[4px] border border-input bg-secondary/50 text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={15} strokeWidth={1.6} aria-hidden="true" />
              </button>
              <span className="px-2 text-[11px] text-muted-foreground">
                Hal <strong className="text-foreground">{safePage + 1}</strong> /{" "}
                <strong className="text-foreground">{totalPages}</strong>
              </span>
              <button
                type="button"
                aria-label="Halaman berikutnya"
                disabled={safePage >= totalPages - 1}
                onClick={() => onPageChange(safePage + 1)}
                className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-[4px] border border-input bg-secondary/50 text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={15} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>

            {/* Desktop & Tablet Numbered Pager */}
            <div className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                aria-label="Halaman sebelumnya"
                disabled={safePage <= 0}
                onClick={() => onPageChange(safePage - 1)}
                className="inline-flex min-h-[44px] md:min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center gap-1 rounded-[4px] border border-input bg-secondary/50 px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={14} strokeWidth={1.6} aria-hidden="true" />
                <span className="hidden lg:inline">Sebelumnya</span>
              </button>

              {tokens.map((tok, index) =>
                tok === "ellipsis" ? (
                  <span
                    key={`ellipsis-${index}`}
                    aria-hidden="true"
                    className="inline-flex min-w-[20px] items-center justify-center px-1 text-muted-foreground select-none"
                  >
                    ...
                  </span>
                ) : (
                  <button
                    key={tok}
                    type="button"
                    aria-label={`Halaman ${tok}`}
                    aria-current={tok - 1 === safePage ? "page" : undefined}
                    onClick={() => onPageChange(tok - 1)}
                    className={cn(
                      "inline-flex min-h-[44px] md:min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center rounded-[4px] border px-2 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      tok - 1 === safePage
                        ? "border-foreground/70 bg-foreground/10 font-semibold text-foreground"
                        : "border-input bg-background/60 text-muted-foreground hover:border-foreground/50 hover:text-foreground",
                    )}
                  >
                    {tok}
                  </button>
                ),
              )}

              <button
                type="button"
                aria-label="Halaman berikutnya"
                disabled={safePage >= totalPages - 1}
                onClick={() => onPageChange(safePage + 1)}
                className="inline-flex min-h-[44px] md:min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center gap-1 rounded-[4px] border border-input bg-secondary/50 px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="hidden lg:inline">Berikutnya</span>
                <ChevronRight size={14} strokeWidth={1.6} aria-hidden="true" />
              </button>

              {totalPages > 8 && (
                <select
                  value={safePage + 1}
                  onChange={(e) => onPageChange(Number(e.target.value) - 1)}
                  aria-label="Lompat ke halaman"
                  className="ml-1 min-h-[44px] md:min-h-[32px] cursor-pointer rounded-[4px] border border-input bg-background px-2 py-1 text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                    <option key={p} value={p}>
                      Hal {p}/{totalPages}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </>
        )}
      </div>
    </nav>
  );
}
