// Task mentions in daily updates (FR-UPD-01, FR-STD-02): "@PAY-12" in Yesterday, Today or Blockers
// refers to the task with key PAY-12. Mentions are stored as plain text; screens turn them into
// links. Keys are a project key (letter + 1–9 letters/digits) and a number.

const MENTION = /@([A-Za-z][A-Za-z0-9]{1,9}-\d{1,6})\b/g;

export type MentionSegment = { kind: "text"; text: string } | { kind: "mention"; key: string; raw: string };

/** Unique task keys mentioned in the text, upper-cased, in order of first mention. */
export function extractMentionKeys(text: string | null | undefined): string[] {
  if (!text) return [];
  const keys: string[] = [];
  for (const match of text.matchAll(MENTION)) {
    const key = match[1].toUpperCase();
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** Splits text into plain parts and mentions, for rendering mentions as links. */
export function splitMentions(text: string): MentionSegment[] {
  const out: MentionSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION)) {
    const start = match.index ?? 0;
    if (start > last) out.push({ kind: "text", text: text.slice(last, start) });
    out.push({ kind: "mention", key: match[1].toUpperCase(), raw: match[0] });
    last = start + match[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/**
 * The "@query" being typed just before the caret, or null. A mention starts at the beginning of
 * the text or after whitespace/opening punctuation, e.g. "worked on @pay-1" → { query: "pay-1" }.
 */
export function activeMention(textBeforeCaret: string): { query: string; start: number } | null {
  const match = /(^|[\s([{,;])@([A-Za-z0-9-]{0,20})$/.exec(textBeforeCaret);
  if (!match) return null;
  return { query: match[2], start: textBeforeCaret.length - match[2].length - 1 };
}

/** Best matches for a mention query: key prefix first, then key or title containing the words. */
export function rankMentionCandidates<T extends { key: string; title: string }>(tasks: readonly T[], query: string, limit = 8): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return tasks.slice(0, limit);
  const scored = tasks
    .map((t) => {
      const key = t.key.toLowerCase();
      const title = t.title.toLowerCase();
      const score = key.startsWith(q) ? 0 : key.includes(q) ? 1 : title.split(/\s+/).some((w) => w.startsWith(q)) ? 2 : title.includes(q) ? 3 : 9;
      return { t, score };
    })
    .filter((x) => x.score < 9)
    .sort((a, b) => a.score - b.score || a.t.key.localeCompare(b.t.key, undefined, { numeric: true }));
  return scored.slice(0, limit).map((x) => x.t);
}
