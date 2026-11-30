import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

/**
 * Thin wrappers over the restyled ui/table primitives (the `.data-table` look): label-caps headers,
 * hairline row rules, row-hover tint, and right-aligned tabular numbers when `numeric` is set.
 */
export function DataTable({ label, className, ...props }: ComponentProps<"table"> & { label: string }) {
  return <Table aria-label={label} className={cn(className)} {...props} />
}

export function DataTableHeader(props: ComponentProps<typeof TableHeader>) {
  return <TableHeader {...props} />
}

export function DataTableBody(props: ComponentProps<typeof TableBody>) {
  return <TableBody {...props} />
}

export function DataTableRow(props: ComponentProps<typeof TableRow>) {
  return <TableRow {...props} />
}

export function DataTableHead({
  numeric,
  className,
  ...props
}: ComponentProps<typeof TableHead> & { numeric?: boolean }) {
  return <TableHead scope="col" className={cn(numeric && "text-right", className)} {...props} />
}

export function DataTableCell({
  numeric,
  className,
  ...props
}: ComponentProps<typeof TableCell> & { numeric?: boolean }) {
  return <TableCell className={cn(numeric && "num text-right text-ink", className)} {...props} />
}
