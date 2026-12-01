import "server-only";

/** What every Server Action returns. Expected failures are values, not thrown errors. */
export type ActionResult = { ok: true; message?: string } | { ok: false; error: string } | null;

type DbError = { code?: string; message?: string } | null | undefined;

// Messages raised on purpose by our own triggers. Safe to show; everything else stays generic.
const KNOWN_TRIGGER_MESSAGES = new Set([
  "the assignee must be a member of the project",
  "an item cannot be moved to another project",
  "only a lead or project admin can reassign or rename an item",
  "a resolved blocker cannot be reopened; raise a new one",
  "only system administrators can change role, working hours or location",
  // Planned limit (migration 0024): the app checks first with a detailed message; this is the gate.
  "this would take the person past their planned limit for that week",
  // Archive (migration 0023).
  "this project is archived; restore it first",
  "that person is archived and cannot be assigned tasks",
  "that person is archived and cannot be added to a project",
  "only system administrators can archive or restore a project",
  "only system administrators can archive or restore a person",
  "you cannot archive yourself",
  "a system administrator cannot be archived; change their role first",
  // Leave dates (migration 0025).
  "leave cannot be in the past",
  "leave can only be taken on working days (Monday to Friday)",
  "leave can be planned up to one year ahead",
]);

// Wording shown instead of the trigger text (the project role is called "Lead" in the app).
const DISPLAY_MESSAGE: Record<string, string> = {
  "only a lead or project admin can reassign or rename an item": "Only a project lead can reassign or rename an item.",
  "this would take the person past their planned limit for that week":
    "This would take the person past their planned limit for that week. Lower the estimate, choose another due date or assign someone else.",
};

/**
 * Logs a database error server-side (code and context only) and returns a safe message.
 * Never forwards raw database text to the browser, except for our own trigger messages.
 */
export function dbFailure(context: string, error: DbError): ActionResult {
  console.error(`[action] ${context} failed`, { code: error?.code });

  const message = error?.message ?? "";
  if (KNOWN_TRIGGER_MESSAGES.has(message)) {
    if (DISPLAY_MESSAGE[message]) return { ok: false, error: DISPLAY_MESSAGE[message] };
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
