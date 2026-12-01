/** Page count and the clamped 1-based page for `total` rows; `start`/`end` slice the rows. */
export function pageWindow(total: number, page: number, pageSize: number) {
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page)), pages);
  const start = (current - 1) * size;
  return { pages, current, start, end: Math.min(start + size, total) };
}
