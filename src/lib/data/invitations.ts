import "server-only";
import { createClient } from "@/lib/supabase/server";
import { DataError } from "@/lib/data/projects";
import { fetchPage, type Page } from "@/lib/data/paging";
import type { PageRequest } from "@/lib/domain/paging";
import type { InvitationStatus, InvitationTimes } from "@/lib/domain/invitations";

// Server-only reads for the invitation screens. RLS decides what comes back: an inviter sees their
// own invitations, a system admin sees all of them. The login preview runs as anon through an RPC
// that returns only the address, the inviter's name, the status and the expiry.

export type InvitationListRow = InvitationTimes & {
  id: string;
  email: string;
  name: string | null;
  globalRole: "user" | "system_admin";
  invitedByName: string;
  createdAt: string;
  projects: { key: string; name: string; role: "admin" | "member" }[];
};

export type InvitePickers = {
  projects: { id: string; key: string; name: string }[];
};

export type InvitePreview = {
  email: string;
  inviterName: string;
  status: InvitationStatus;
};

function fail(context: string, code: string | undefined): never {
  console.error(`[data] ${context} failed`, { code });
  throw new DataError(`Could not load ${context}.`);
}

/** One page of invitations the caller can see, newest first (server-side pagination). */
export async function listInvitations(req: PageRequest): Promise<Page<InvitationListRow>> {
  const supabase = await createClient();
  const result = await fetchPage(req, (from, to) =>
    supabase
      .from("invitations")
      .select(
        "id, email, name, global_role, created_at, expires_at, accepted_at, revoked_at, inviter:profiles!invitations_invited_by_fkey(name), invitation_projects(project_role, projects(key, name))",
        { count: "exact" },
      )
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  if ("error" in result) fail("invitations", result.error.code);
  const { rows: data, ...meta } = result.page;

  const rows = (data ?? []).map((row) => ({
    id: row.id,
    email: row.email,
    name: row.name,
    globalRole: row.global_role,
    invitedByName: row.inviter?.name ?? "A former administrator",
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    revokedAt: row.revoked_at,
    projects: (row.invitation_projects ?? [])
      .filter((p) => p.projects !== null)
      .map((p) => ({ key: p.projects!.key, name: p.projects!.name, role: p.project_role }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  }));
  return { rows, ...meta };
}

/** Projects for the system admin's invite form. */
export async function listInvitePickers(): Promise<InvitePickers> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, key, name").is("archived_at", null).order("name");
  if (error) fail("projects", error.code);
  return { projects: (data ?? []).map((p) => ({ id: p.id, key: p.key, name: p.name })) };
}

/**
 * What the login page may show for an invitation id, run as anon. Returns null for an unknown id,
 * or when the lookup fails (the page then shows no banner rather than an error).
 */
export async function previewInvitation(invitationId: string): Promise<InvitePreview | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invitation_preview", { p_id: invitationId });
  if (error) {
    console.error("[login] invitation preview failed", { code: error.code });
    return null;
  }
  const row = data?.[0];
  if (!row) return null;
  return { email: row.email, inviterName: row.inviter_name, status: row.status as InvitationStatus };
}
