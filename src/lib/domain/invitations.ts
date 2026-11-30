// Invitation status, links and the invitation email (pure functions, no DB access).
// The database decides who may invite and applies the invitation (see migration 20261130000008).

export type InvitationStatus = "pending" | "accepted" | "expired" | "revoked";

export type InvitationTimes = {
  acceptedAt: string | null;
  revokedAt: string | null;
  expiresAt: string;
};

/** The status shown to people. Accepted wins over revoked, and revoked over expired. */
export function invitationStatus(invitation: InvitationTimes, now: Date): InvitationStatus {
  if (invitation.acceptedAt) return "accepted";
  if (invitation.revokedAt) return "revoked";
  if (new Date(invitation.expiresAt).getTime() <= now.getTime()) return "expired";
  return "pending";
}

/** What the invite form returns after a successful create. */
export type InviteOutcome = {
  id: string;
  email: string;
  name: string | null;
  url: string;
  expiresAt: string;
  /** True when the address already had an account, so access was added at once. */
  applied: boolean;
};

/** The link a person opens to start signing in: `<site>/login?invite=<id>`. */
export function inviteUrl(siteUrl: string, invitationId: string): string {
  const url = new URL("/login", siteUrl);
  url.searchParams.set("invite", invitationId);
  return url.toString();
}

/** "14 Dec 2026" in the given time zone (the viewer's own zone is passed in by the caller). */
export function formatInviteExpiry(expiresAt: string, timeZone: string): string {
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
  const date = new Date(expiresAt);
  try {
    return new Intl.DateTimeFormat("en-GB", { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(date);
  }
}

export const INVITE_SUBJECT = "You're invited to StandupHub";

/**
 * A mailto: link with the invitation wording. Everything is percent-encoded, so the body keeps its
 * line breaks and the link survives in mail clients.
 */
export function inviteMailto(args: {
  email: string;
  name: string | null;
  inviterName: string;
  url: string;
  expiresLabel: string;
}): string {
  const greeting = args.name ? `Hi ${args.name},` : "Hello,";
  const body = [
    greeting,
    "",
    `${args.inviterName} invited you to StandupHub, the daily standup and delivery dashboard.`,
    "",
    `Sign in with your Google account ${args.email} here:`,
    args.url,
    "",
    `This link expires on ${args.expiresLabel}.`,
  ].join("\n");

  const query = `subject=${encodeURIComponent(INVITE_SUBJECT)}&body=${encodeURIComponent(body)}`;
  return `mailto:${encodeURIComponent(args.email)}?${query}`;
}

/** The wording on the login page for an invitation, by status. */
export function loginBanner(
  status: InvitationStatus,
  inviterName: string,
  email: string,
): string {
  switch (status) {
    case "pending":
      return `${inviterName} invited you to StandupHub. Sign in with Google as ${email}.`;
    case "accepted":
      return "This invitation was already used – just sign in.";
    case "expired":
    case "revoked":
      return `This invitation has expired or was withdrawn. Ask ${inviterName} for a new one.`;
  }
}
