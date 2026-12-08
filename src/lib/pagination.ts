export type PaginationToken = number | "ellipsis";

export interface PaginateSliceResult<T> {
  items: T[];
  safePage: number;
  totalPages: number;
  totalItems: number;
  startItem: number;
  endItem: number;
}

export interface ZoneCount {
  zone: string;
  count: number;
}

/**
 * Build a compact, non-duplicate sequence of 1-based page numbers and ellipsis
 * markers for large-fleet pagination bars.
 */
export function buildPaginationTokens(
  currentPage1Based: number,
  totalPages: number,
  siblingCount = 1,
): PaginationToken[] {
  if (totalPages <= 0) return [];
  const safeTotal = Math.floor(totalPages);
  const current = Math.max(1, Math.min(safeTotal, Math.floor(currentPage1Based)));
  const siblings = Math.max(0, Math.floor(siblingCount));

  if (safeTotal <= 7) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }

  const leftSibling = Math.max(current - siblings, 1);
  const rightSibling = Math.min(current + siblings, safeTotal);

  const showLeftEllipsis = leftSibling > 3;
  const showRightEllipsis = rightSibling < safeTotal - 2;

  if (!showLeftEllipsis && showRightEllipsis) {
    const leftCount = 3 + 2 * siblings;
    const leftRange = Array.from({ length: leftCount }, (_, i) => i + 1);
    return [...leftRange, "ellipsis", safeTotal];
  }

  if (showLeftEllipsis && !showRightEllipsis) {
    const rightCount = 3 + 2 * siblings;
    const rightStart = safeTotal - rightCount + 1;
    const rightRange = Array.from({ length: rightCount }, (_, i) => rightStart + i);
    return [1, "ellipsis", ...rightRange];
  }

  if (showLeftEllipsis && showRightEllipsis) {
    const middleRange = Array.from(
      { length: rightSibling - leftSibling + 1 },
      (_, i) => leftSibling + i,
    );
    return [1, "ellipsis", ...middleRange, "ellipsis", safeTotal];
  }

  return Array.from({ length: safeTotal }, (_, i) => i + 1);
}

/**
 * Slice an array for 0-based pagination with clamped bounds and 1-based range metadata.
 */
export function paginateSlice<T>(
  items: readonly T[],
  page0Based: number,
  pageSize: number,
): PaginateSliceResult<T> {
  const safeSize = Math.max(1, Math.floor(Number.isFinite(pageSize) ? pageSize : 1));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const rawPage = Number.isFinite(page0Based) ? Math.floor(page0Based) : 0;
  const safePage = Math.max(0, Math.min(totalPages - 1, rawPage));

  if (totalItems === 0) {
    return {
      items: [],
      safePage: 0,
      totalPages: 1,
      totalItems: 0,
      startItem: 0,
      endItem: 0,
    };
  }

  const startIndex = safePage * safeSize;
  const sliced = items.slice(startIndex, startIndex + safeSize);
  return {
    items: sliced,
    safePage,
    totalPages,
    totalItems,
    startItem: startIndex + 1,
    endItem: startIndex + sliced.length,
  };
}

/**
 * Extract top-level bay zone code (e.g. "A-01" -> "A", "B-03" -> "B").
 */
export function extractBayZone(bay: string): string {
  const match = bay.trim().match(/^([A-Za-z]+)/);
  return match && match[1] ? match[1].toUpperCase() : "LAIN";
}

/**
 * Aggregate unit counts per yard zone sorted alphabetically.
 */
export function computeZoneCounts<T extends { bay: string }>(units: readonly T[]): ZoneCount[] {
  const map = new Map<string, number>();
  for (const unit of units) {
    const zone = extractBayZone(unit.bay);
    map.set(zone, (map.get(zone) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([zone, count]) => ({ zone, count }));
}
