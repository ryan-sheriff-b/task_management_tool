import "server-only";

/** What every Server Action returns. Expected failures are values, not thrown errors. */
export type ActionResult = { ok: true; message?: string } | { ok: false; error: string } | null;

type DbError = { code?: string; message?: string } | null | undefined;

// Messages raised on purpose by our own triggers. Safe to show; everything else stays generic.
const KNOWN_TRIGGER_MESSAGES = new Set([
  "Planned allocation above the limit: a person's total across projects cannot exceed the planned limit, so time stays free for ad hoc work.",
  "The week must start on a Monday.",
  "Choose this week only or from this week onwards.",
  "Each allocation must be between 0 and 100 percent.",
  "Too many changes at once.",
  "the person must be a member of the project before they can be allocated",
  "only project administrators can move an allocation to another person or project",
  "only system administrators can change a global role",
  "the assignee must be a member of the project",
  "an item cannot be moved to another project",
  "only a lead or project admin can reassign or rename an item",
  "a resolved blocker cannot be reopened; raise a new one",
]);

/**
 * Logs a database error server-side (code and context only) and returns a safe message.
 * Never forwards raw database text to the browser, except for our own trigger messages.
 */
export function dbFailure(context: string, error: DbError): ActionResult {
  console.error(`[action] ${context} failed`, { code: error?.code });

  const message = error?.message ?? "";
  if (KNOWN_TRIGGER_MESSAGES.has(message)) {
    const text = message.charAt(0).toUpperCase() + message.slice(1);
    return { ok: false, error: text.endsWith(".") ? text : `${text}.` };
  }

  switch (error?.code) {
    case "42501":
      return { ok: false, error: "You do not have permission to do that." };
    case "23505":
      return { ok: false, error: "That already exists." };
    case "23503":
      return { ok: false, error: "That refers to a person or record that is not valid here." };
    case "23514":
      return { ok: false, error: "Those values are not allowed. Check them and try again." };
    default:
      return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Use when an update or delete matched no rows: RLS hid the row, or it no longer exists. */
export const NOT_FOUND_OR_DENIED: ActionResult = {
  ok: false,
  error: "That item was not found, or you do not have permission to change it.",
};

export const SIGNED_OUT: ActionResult = { ok: false, error: "Your session has ended. Sign in again." };
