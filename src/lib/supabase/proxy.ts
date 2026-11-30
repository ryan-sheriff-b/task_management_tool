import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

// Paths that work without a session. Everything else requires sign-in.
const PUBLIC_PATHS = ["/login"];
const PUBLIC_PREFIXES = ["/auth/"];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

/**
 * Refreshes the Supabase session cookies on each request and applies the
 * coarse "signed in or not" redirects. This is a UX gate only. RLS in Postgres
 * is the real access control.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          // Rebuild the response so the refreshed cookies are visible to downstream rendering.
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            supabaseResponse.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers)) {
            supabaseResponse.headers.set(key, value);
          }
        },
      },
    },
  );

  // getClaims() refreshes the session if needed. It must run before any redirect decision.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);
  const { pathname } = request.nextUrl;

  // When Supabase rejects the requested redirect URL it falls back to the Site URL, so the OAuth
  // `code` can arrive on `/` or `/login` instead of `/auth/callback`. Forward it to the callback,
  // keeping only the code (the target path is fixed, so this is not an open redirect).
  const code = request.nextUrl.searchParams.get("code");
  if (!signedIn && code && !pathname.startsWith("/auth/") && /^[A-Za-z0-9-]{8,200}$/.test(code)) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    url.search = "";
    url.searchParams.set("code", code);
    return redirectWithCookies(request, url, supabaseResponse);
  }

  if (!signedIn && !isPublicPath(pathname)) {
    return redirectWithCookies(request, "/login", supabaseResponse);
  }

  if (signedIn && pathname === "/login") {
    return redirectWithCookies(request, "/my-day", supabaseResponse);
  }

  return supabaseResponse;
}

/** Redirects while keeping any refreshed or cleared auth cookies on the response. */
function redirectWithCookies(
  request: NextRequest,
  target: string | URL,
  from: NextResponse,
): NextResponse {
  let url: URL;
  if (typeof target === "string") {
    url = request.nextUrl.clone();
    url.pathname = target;
  } else {
    url = target;
  }
  const response = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  return response;
}
