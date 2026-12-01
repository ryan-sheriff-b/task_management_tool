"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/native-select";
import { DataTable, DataTableBody } from "./data-table";
import { cn } from "@/lib/utils";
import { pageWindow } from "@/lib/domain/paging";

export const PAGE_SIZES = [10, 25, 50] as const;

/**
 * A DataTable that shows `pageSize` rows at a time (page 1, 10 rows by default) with a pager
 * under it. Rows are rendered on the server and passed in; paging happens in the browser.
 * The pager is hidden when everything fits on one page of the smallest size.
 */
export function PagedDataTable({
  label,
  header,
  rows,
  initialPageSize = 10,
  className,
}: {
  label: string;
  /** The <DataTableHeader> block. */
  header: ReactNode;
  /** One keyed <DataTableRow> per item. */
  rows: ReactNode[];
  initialPageSize?: number;
  className?: string;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const total = rows.length;
  const { pages, current, start, end } = pageWindow(total, page, pageSize);

  return (
    <>
      <DataTable label={label} className={className}>
        {header}
        <DataTableBody>{rows.slice(start, end)}</DataTableBody>
      </DataTable>
      {total > PAGE_SIZES[0] ? (
        <nav
          aria-label={`${label} pages`}
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-3 text-xs text-ink-3"
        >
          <span className="num" aria-live="polite">
            Showing {start + 1}–{end} of {total}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              Rows per page
              <NativeSelect
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 w-auto rounded-[8px] pr-7 text-xs"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => setPage(current - 1)}
                disabled={current <= 1}
                aria-label="Previous page"
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <span className={cn("num min-w-[88px] text-center text-ink-2")}>
                Page {current} of {pages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => setPage(current + 1)}
                disabled={current >= pages}
                aria-label="Next page"
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        </nav>
      ) : null}
    </>
  );
}
