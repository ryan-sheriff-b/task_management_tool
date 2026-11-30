import "server-only";
import { headers } from "next/headers";
import { publicEnv } from "@/lib/env";

const HOST_RE = /^[a-z0-9.-]+(:\d{1,5})?$/i;

/**
 * Origin of the current request (e.g. https://app.vercel.app), from the proxy headers Vercel sets.
 *
 * OAuth must return to the SAME origin the user started on: the PKCE code verifier cookie lives on
 * that domain, so a callback on another domain (a fixed NEXT_PUBLIC_SITE_URL that differs from the
 * preview/production host) cannot exchange the code. Supabase's redirect allow-list still decides
 * which origins are accepted, so a spoofed Host header cannot redirect anywhere unlisted.
 */
export async function getRequestOrigin(): Promise<string> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  if (host && HOST_RE.test(host)) {
    const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
    const proto = (h.get("x-forwarded-proto") ?? (local ? "http" : "https")).split(",")[0].trim();
    return `${proto === "http" ? "http" : "https"}://${host}`;
  }
  return getCanonicalSiteUrl();
}

/** Canonical public URL for links people share (invites). Falls back to the request origin's default. */
export function getCanonicalSiteUrl(): string {
  return publicEnv.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/** Invite links: the canonical site URL when configured, otherwise the current origin. */
export async function getShareableOrigin(): Promise<string> {
  return publicEnv.NEXT_PUBLIC_SITE_URL ?? (await getRequestOrigin());
}
