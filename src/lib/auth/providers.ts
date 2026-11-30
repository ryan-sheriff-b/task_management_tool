import "server-only";
import { publicEnv } from "@/lib/env";

export type SsoProvider = "google";
export type EnabledProviders = Record<SsoProvider, boolean>;

const NONE: EnabledProviders = { google: false };

/**
 * Which SSO providers are switched on in Supabase Auth (GET /auth/v1/settings).
 * Fails closed: on any error no SSO button is shown, so users never land on
 * Supabase's raw "provider is not enabled" response.
 */
export async function getEnabledProviders(): Promise<EnabledProviders> {
  try {
    const res = await fetch(new URL("/auth/v1/settings", publicEnv.NEXT_PUBLIC_SUPABASE_URL), {
      headers: { apikey: publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY },
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("[auth] provider settings request failed", { status: res.status });
      return NONE;
    }
    const body = (await res.json()) as { external?: Partial<Record<string, boolean>> };
    return { google: body.external?.google === true };
  } catch (error) {
    console.error("[auth] provider settings unavailable", { name: (error as Error).name });
    return NONE;
  }
}
