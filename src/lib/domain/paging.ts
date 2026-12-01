/** Rows per page offered in every table pager; the first is the default. */
export const PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = PAGE_SIZES[0];

export type PageRequest = { page: number; size: number };

/**
 * Reads `?page=` / `?size=` (or prefixed names) from the URL. Anything invalid falls back to
 * page 1 and the default size; sizes outside PAGE_SIZES are not allowed.
 */
export function parsePageRequest(pageRaw: string | undefined, sizeRaw: string | undefined): PageRequest {
  const page = Number(pageRaw);
  const size = Number(sizeRaw);
  return {
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_PAGE_SIZE,
  };
}

/** Inclusive row range for a database query (`.range(from, to)`). */
export function rangeFor({ page, size }: PageRequest): { from: number; to: number } {
  const from = (page - 1) * size;
  return { from, to: from + size - 1 };
}

/** Page count and the clamped 1-based page for `total` rows; `start`/`end` slice the rows. */
export function pageWindow(total: number, page: number, pageSize: number) {
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page)), pages);
  const start = (current - 1) * size;
  return { pages, current, start, end: Math.min(start + size, total) };
}

/** One page of an already-computed list (for lists sorted or filtered by computed values). */
export function slicePage<T>(rows: T[], req: PageRequest): { rows: T[]; total: number; page: number; size: number } {
  const { current, start, end } = pageWindow(rows.length, req.page, req.size);
  return { rows: rows.slice(start, end), total: rows.length, page: current, size: req.size };
}
