import "server-only";
import { cache } from "react";
import { forbidden, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// These guards are UX and routing helpers. Postgres RLS remains the real access control.

export type SessionUser = { id: string; email: string };

export type Profile = {
  id: string;
  name: string;
  email: string;
  global_role: "user" | "system_admin";
  hours_per_day: number;
  timezone: string;
};

/** The signed-in user (verified with Supabase Auth), or null. Memoised per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  // getUser() checks the token with the Auth server. Do not replace it with getSession().
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return null;
  }
  return { id: data.user.id, email: data.user.email ?? "" };
});

/** Returns the signed-in user, or redirects to /login. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

/** The caller's own profiles row. Throws if it is missing, because the auth trigger should always create it. */
export const getProfile = cache(async (): Promise<Profile> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, name, email, global_role, hours_per_day, timezone")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[guards] profile lookup failed", { code: error.code });
    throw new Error("Could not load your profile.");
  }
  if (!data) {
    console.error("[guards] profile row missing", { userId: user.id });
    throw new Error("Your profile is not set up yet. Contact an administrator.");
  }
  return data as Profile;
});

/** Returns the caller's profile if they are a system admin. Otherwise renders the 403 page. */
export async function requireSysadmin(): Promise<Profile> {
  const profile = await getProfile();
  if (profile.global_role !== "system_admin") {
    forbidden();
  }
  return profile;
}
