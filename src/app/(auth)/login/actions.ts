"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getAllowedDomainHint, publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { getRequestOrigin } from "@/lib/site-url";
import { getEnabledProviders } from "@/lib/auth/providers";
import { loginHintSchema } from "@/lib/validation/invitations";

export type DevLoginState = { ok: boolean; error?: string };

async function callbackUrl(): Promise<string> {
  return new URL("/auth/callback", await getRequestOrigin()).toString();
}

export async function signInWithGoogle(formData: FormData): Promise<void> {
  if (!(await getEnabledProviders()).google) redirect("/login?error=provider");
  const supabase = await createClient();
  const domainHint = getAllowedDomainHint();
  // The invited address, when the login page came from an invitation. A hint only: it pre-selects
  // the Google account. It is validated and never trusted for access.
  const loginHint = loginHintSchema.safeParse(formData.get("loginHint"));

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: await callbackUrl(),
      queryParams: {
        prompt: "select_account",
        ...(domainHint ? { hd: domainHint } : {}),
        ...(loginHint.success ? { login_hint: loginHint.data } : {}),
      },
    },
  });

  if (error || !data.url) {
    console.error("[login] google sign-in start failed", { code: error?.code });
    redirect("/login?error=oauth");
  }

  redirect(data.url);
}

const devLoginSchema = z.object({
  email: z.email().max(254),
});

/** Dev-only magic link. Refused unless NEXT_PUBLIC_ENABLE_DEV_LOGIN is 'true'. */
export async function sendDevMagicLink(
  _previous: DevLoginState,
  formData: FormData,
): Promise<DevLoginState> {
  if (publicEnv.NEXT_PUBLIC_ENABLE_DEV_LOGIN !== "true") {
    return { ok: false, error: "Dev sign-in is disabled." };
  }

  const parsed = devLoginSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) {
    return { ok: false, error: "Enter a valid email address." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      emailRedirectTo: await callbackUrl(),
      shouldCreateUser: false,
    },
  });

  if (error) {
    // Do not log the email address. Log only the error code.
    console.error("[login] dev magic link failed", { code: error.code });
    return {
      ok: false,
      error: "Could not send the sign-in link. Check that this address is a seeded user.",
    };
  }

  return { ok: true };
}
