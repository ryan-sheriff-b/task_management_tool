import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { buttonVariants } from "@/components/ui/button";
import { Button } from "@/components/ui/button";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, pageWindow } from "@/lib/domain/paging";
import { cn } from "@/lib/utils";

/**
 * Server-side pager under a table: "Showing 11–20 of 37 · Rows per page · ‹ Page 2 of 4 ›".
 * Plain links and a GET form, so it works without JavaScript and every page has its own URL.
 * `params` are the page's other query values (filters, other tables' pages), kept on every link.
 * `prefix` names this table's parameters (`page`/`size`, or e.g. `auditPage`/`auditSize`).
 */
export function Pager({
  label,
  basePath,
  params,
  prefix = "",
  page,
  size,
  total,
}: {
  label: string;
  basePath: string;
  params: Record<string, string>;
  prefix?: string;
  page: number;
  size: number;
  total: number;
}) {
  if (total <= PAGE_SIZES[0]) return null;
  const pageKey = prefix ? `${prefix}Page` : "page";
  const sizeKey = prefix ? `${prefix}Size` : "size";
  const { pages, current, start, end } = pageWindow(total, page, size);

  const others = Object.fromEntries(Object.entries(params).filter(([k]) => k !== pageKey && k !== sizeKey && k !== "item"));
  const hrefFor = (p: number) => {
    const q = new URLSearchParams(others);
    if (p > 1) q.set(pageKey, String(p));
    if (size !== DEFAULT_PAGE_SIZE) q.set(sizeKey, String(size));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const step = cn(buttonVariants({ variant: "outline", size: "icon-sm" }));
  const disabledStep = cn(step, "pointer-events-none opacity-50");

  return (
    <nav
      aria-label={`${label} pages`}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-3 text-xs text-ink-3"
    >
      <span className="num">
        Showing {start + 1}–{end} of {total}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <form method="get" action={basePath} className="flex items-center gap-2">
          {Object.entries(others).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <label className="flex items-center gap-2">
            Rows per page
            <AutoSubmitSelect name={sizeKey} defaultValue={String(size)} className="h-8 w-auto rounded-[8px] pr-7 text-xs">
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </AutoSubmitSelect>
          </label>
          <noscript>
            <Button type="submit" variant="outline" size="sm">
              Apply
            </Button>
          </noscript>
        </form>
        <div className="flex items-center gap-1">
          {current > 1 ? (
            <Link href={hrefFor(current - 1)} scroll={false} className={step} aria-label="Previous page" rel="prev">
              <ChevronLeft aria-hidden="true" />
            </Link>
          ) : (
            <span className={disabledStep} aria-hidden="true">
              <ChevronLeft />
            </span>
          )}
          <span className="num min-w-[88px] text-center text-ink-2" aria-current="page">
            Page {current} of {pages}
          </span>
          {current < pages ? (
            <Link href={hrefFor(current + 1)} scroll={false} className={step} aria-label="Next page" rel="next">
              <ChevronRight aria-hidden="true" />
            </Link>
          ) : (
            <span className={disabledStep} aria-hidden="true">
              <ChevronRight />
            </span>
          )}
        </div>
      </div>
    </nav>
  );
}

/** Flattens Next's searchParams (string | string[] | undefined) to the first value of each key. */
export function flatParams(sp: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first !== undefined && first !== "") out[k] = first;
  }
  return out;
}
