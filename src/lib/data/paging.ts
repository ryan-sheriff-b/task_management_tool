import "server-only";
import { rangeFor, type PageRequest } from "@/lib/domain/paging";

export type Page<T> = { rows: T[]; total: number; page: number; size: number };

type QueryResult<T> = { data: T[] | null; count: number | null; error: { code?: string; message?: string } | null };

/**
 * Runs a range query for one page (the query must request `{ count: "exact" }`). If the page is
 * past the end (rows were removed, or an old link), it re-reads the last page instead.
 */
export async function fetchPage<T>(
  req: PageRequest,
  run: (from: number, to: number) => PromiseLike<QueryResult<T>>,
): Promise<{ page: Page<T> } | { error: { code?: string; message?: string } }> {
  const { from, to } = rangeFor(req);
  const first = await run(from, to);
  if (first.error) return { error: first.error };
  const total = first.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / req.size));
  if (req.page > lastPage && total > 0) {
    const last = rangeFor({ page: lastPage, size: req.size });
    const retry = await run(last.from, last.to);
    if (retry.error) return { error: retry.error };
    return { page: { rows: retry.data ?? [], total: retry.count ?? total, page: lastPage, size: req.size } };
  }
  return { page: { rows: first.data ?? [], total, page: Math.min(req.page, lastPage), size: req.size } };
}
