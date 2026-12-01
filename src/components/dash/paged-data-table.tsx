import type { ReactNode } from "react";
import { DataTable, DataTableBody } from "./data-table";
import { Pager } from "./pager";

export type TablePaging = {
  basePath: string;
  /** The page's current query values, kept on the pager's links. */
  params: Record<string, string>;
  /** Names this table's URL parameters: "" → page/size, "audit" → auditPage/auditSize. */
  prefix?: string;
  page: number;
  size: number;
  total: number;
};

/**
 * A DataTable showing one page of rows that the server already selected (server-side
 * pagination), with a link-based pager under it. Default: page 1, 10 rows.
 */
export function PagedDataTable({
  label,
  header,
  rows,
  paging,
  className,
}: {
  label: string;
  /** The <DataTableHeader> block. */
  header: ReactNode;
  /** The rows of the current page only. */
  rows: ReactNode[];
  paging: TablePaging;
  className?: string;
}) {
  return (
    <>
      <DataTable label={label} className={className}>
        {header}
        <DataTableBody>{rows}</DataTableBody>
      </DataTable>
      <Pager label={label} {...paging} />
    </>
  );
}
