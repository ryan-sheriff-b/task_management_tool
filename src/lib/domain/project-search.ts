// Project list search and sort (Projects page). Pure helpers: they turn the URL into a safe,
// database-ready search and order; the page runs the query with the user's session (RLS applies).

export const PROJECT_SORT_COLUMNS = ["key", "name", "client"] as const;
export type ProjectSortColumn = (typeof PROJECT_SORT_COLUMNS)[number];
export type SortDirection = "asc" | "desc";

export type ProjectListQuery = {
  /** Cleaned search text ("" = no search). */
  q: string;
  sort: ProjectSortColumn;
  dir: SortDirection;
};

/** Database column for each sortable column. */
export const PROJECT_SORT_DB_COLUMN: Record<ProjectSortColumn, "key" | "name" | "client_code"> = {
  key: "key",
  name: "name",
  client: "client_code",
};

export const PROJECT_SEARCH_MAX = 60;

/**
 * Keeps letters, digits, spaces and a few name characters (- . & ' /). Everything that has a
 * meaning in a database filter (commas, brackets, quotes, wildcards, backslashes, colons) is
 * dropped, so the text can be used safely inside an `ilike` filter. Spaces are collapsed.
 */
export function cleanSearch(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} .&'/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PROJECT_SEARCH_MAX)
    .trim();
}

/** Reads `?q=&sort=&dir=`; anything invalid falls back to no search, sorted by name A→Z. */
export function parseProjectListQuery(q: string | undefined, sort: string | undefined, dir: string | undefined): ProjectListQuery {
  return {
    q: cleanSearch(q),
    sort: (PROJECT_SORT_COLUMNS as readonly string[]).includes(sort ?? "") ? (sort as ProjectSortColumn) : "name",
    dir: dir === "desc" ? "desc" : "asc",
  };
}

/**
 * PostgREST `or` filter matching the text anywhere in key, name or client code
 * (case-insensitive), or null when there is no search. The value is quoted; cleanSearch has
 * already removed characters that could change the filter.
 */
export function projectSearchFilter(q: string): string | null {
  if (q === "") return null;
  const pattern = `"%${q}%"`;
  return [`key.ilike.${pattern}`, `name.ilike.${pattern}`, `client_code.ilike.${pattern}`].join(",");
}

/** Direction a column header link should switch to: same column flips, a new column starts A→Z. */
export function nextSort(current: ProjectListQuery, column: ProjectSortColumn): SortDirection {
  return current.sort === column && current.dir === "asc" ? "desc" : "asc";
}
