"use client";

import { MailIcon } from "lucide-react";
import { CopyLinkButton } from "@/components/invitations/copy-link-button";
import { Dot } from "@/components/dash/pill";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatInviteExpiry, inviteMailto, type InviteOutcome } from "@/lib/domain/invitations";

/**
 * Shown after an invitation is created: the link (copyable), and a mailto: link with the wording.
 * For an address that already had an account, access was added at once and no link is needed,
 * but the link is still offered.
 */
export function InviteResultCard({
  invite,
  inviterName,
  timeZone,
}: {
  invite: InviteOutcome;
  inviterName: string;
  timeZone: string;
}) {
  const expiresLabel = formatInviteExpiry(invite.expiresAt, timeZone);
  const who = invite.name ?? invite.email;
  const mailto = inviteMailto({
    email: invite.email,
    name: invite.name,
    inviterName,
    url: invite.url,
    expiresLabel,
  });

  return (
    <section
      aria-label="Invitation created"
      className="tone-good tint flex flex-col gap-4 rounded-[12px] border border-border p-4"
    >
      <div className="flex items-start gap-2.5">
        <Dot tone="good" className="mt-[7px]" />
        <p className="text-[13px] text-ink">
          {invite.applied
            ? `${who} already has an account – access was added now; no link needed.`
            : `Invitation created for ${invite.email}. Send the link below. It expires on ${expiresLabel}.`}
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          readOnly
          value={invite.url}
          aria-label="Invitation link"
          className="font-mono text-xs"
          onFocus={(event) => event.currentTarget.select()}
        />
        <CopyLinkButton url={invite.url} />
      </div>

      <div>
        <a href={mailto} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <MailIcon aria-hidden="true" />
          Email invite
        </a>
      </div>
    </section>
  );
}
