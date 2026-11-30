import { describe, expect, it } from "vitest";
import { formatInviteExpiry, inviteMailto, inviteUrl, invitationStatus, loginBanner } from "./invitations";

const now = new Date("2026-12-01T10:00:00Z");

describe("invitationStatus", () => {
  it("is pending before expiry", () => {
    expect(invitationStatus({ acceptedAt: null, revokedAt: null, expiresAt: "2026-12-10T00:00:00Z" }, now)).toBe("pending");
  });

  it("is expired at or after expiry", () => {
    expect(invitationStatus({ acceptedAt: null, revokedAt: null, expiresAt: "2026-12-01T10:00:00Z" }, now)).toBe("expired");
    expect(invitationStatus({ acceptedAt: null, revokedAt: null, expiresAt: "2026-11-01T00:00:00Z" }, now)).toBe("expired");
  });

  it("is revoked when withdrawn", () => {
    expect(invitationStatus({ acceptedAt: null, revokedAt: "2026-11-20T00:00:00Z", expiresAt: "2026-12-10T00:00:00Z" }, now)).toBe("revoked");
  });

  it("is accepted once used, even if it later expired", () => {
    expect(invitationStatus({ acceptedAt: "2026-11-25T00:00:00Z", revokedAt: null, expiresAt: "2026-11-01T00:00:00Z" }, now)).toBe("accepted");
  });
});

describe("inviteUrl", () => {
  it("builds the login link with the invitation id", () => {
    expect(inviteUrl("http://localhost:3000", "7c9e6679-7425-40de-944b-e07fc1f90ae7")).toBe(
      "http://localhost:3000/login?invite=7c9e6679-7425-40de-944b-e07fc1f90ae7",
    );
  });
});

describe("formatInviteExpiry", () => {
  it("formats the date in the given time zone", () => {
    expect(formatInviteExpiry("2026-12-14T20:30:00Z", "Asia/Kolkata")).toBe("15 Dec 2026");
    expect(formatInviteExpiry("2026-12-14T20:30:00Z", "UTC")).toBe("14 Dec 2026");
  });

  it("falls back to UTC for an unknown time zone", () => {
    expect(formatInviteExpiry("2026-12-14T20:30:00Z", "Not/AZone")).toBe("14 Dec 2026");
  });
});

describe("inviteMailto", () => {
  const link = "http://localhost:3000/login?invite=abc";
  const href = inviteMailto({
    email: "nina@example.com",
    name: "Nina",
    inviterName: "Priya PM",
    url: link,
    expiresLabel: "14 Dec 2026",
  });

  it("addresses the invitee and carries the subject", () => {
    expect(href.startsWith("mailto:nina%40example.com?")).toBe(true);
    expect(href).toContain("subject=You're%20invited%20to%20StandupHub");
  });

  it("encodes the body so line breaks and the link survive", () => {
    const body = decodeURIComponent(href.split("&body=")[1]);
    expect(body.startsWith("Hi Nina,\n\nPriya PM invited you to StandupHub")).toBe(true);
    expect(body).toContain("Sign in with your Google account nina@example.com here:\n" + link);
    expect(body).toContain("This link expires on 14 Dec 2026.");
  });

  it("uses a neutral greeting when there is no name", () => {
    const noName = inviteMailto({ email: "a@b.co", name: null, inviterName: "Priya PM", url: link, expiresLabel: "1 Jan 2027" });
    expect(decodeURIComponent(noName.split("&body=")[1]).startsWith("Hello,\n\n")).toBe(true);
  });
});

describe("loginBanner", () => {
  it("names the inviter and the email for a pending invitation", () => {
    expect(loginBanner("pending", "Priya PM", "nina@example.com")).toBe(
      "Priya PM invited you to StandupHub. Sign in with Google as nina@example.com.",
    );
  });

  it("says an accepted invitation was used", () => {
    expect(loginBanner("accepted", "Priya PM", "nina@example.com")).toBe("This invitation was already used – just sign in.");
  });

  it("asks for a new invitation when expired or revoked", () => {
    expect(loginBanner("expired", "Priya PM", "x@y.co")).toBe("This invitation has expired or was withdrawn. Ask Priya PM for a new one.");
    expect(loginBanner("revoked", "Priya PM", "x@y.co")).toBe("This invitation has expired or was withdrawn. Ask Priya PM for a new one.");
  });
});
