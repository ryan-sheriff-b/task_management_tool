// External references on tasks (FR-ITEM-01): a ticket id ("JIRA-123") or a web address. Only
// http(s) addresses are ever turned into links, so a stored value can never run script.

export const EXTERNAL_REF_MAX = 500;

/**
 * The address to open for an external reference, or null when it should be shown as plain text.
 * "https://…" and "http://…" are used as they are; "www.…" gets https:// in front. Anything with
 * another scheme (javascript:, data:, file:, …) or that is not a valid address is not linked.
 */
export function externalRefUrl(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const value = ref.trim();
  const candidate = /^https?:\/\//i.test(value) ? value : /^www\.[^\s]+\.[^\s]+/i.test(value) ? `https://${value}` : null;
  if (!candidate || /\s/.test(candidate)) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Validation message for an external reference, or null when it is fine. Any text is accepted
 * (ids, addresses, notes; duplicates allowed since migration 0037) up to EXTERNAL_REF_MAX. Safety
 * does not depend on this: only http(s) addresses are ever rendered as links (externalRefUrl).
 */
export function externalRefError(ref: string | null): string | null {
  if (ref === null) return null;
  if (ref.length > EXTERNAL_REF_MAX) return `Use ${EXTERNAL_REF_MAX} characters or fewer.`;
  return null;
}

/** Short text for a link: host and path without the scheme, e.g. "acme.atlassian.net/browse/PAY-12". */
export function externalRefLabel(url: string): string {
  const u = new URL(url);
  const text = `${u.host}${u.pathname === "/" ? "" : u.pathname}${u.search}`;
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}
