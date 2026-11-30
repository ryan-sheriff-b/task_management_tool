import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const DEFAULT_LANDING = "/my-day";

/**
 * Accepts only same-site absolute paths: starts with a single "/", and contains no
 * backslash or control characters (browsers strip those, which turns "/\t/evil.com"
 * into a protocol-relative URL).
 */
function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return DEFAULT_LANDING;
  }
  if (/[\\\u0000-\u001f\u007f]/.test(value)) {
    return DEFAULT_LANDING;
  }
  return value;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  const failure = () => NextResponse.redirect(new URL("/login?error=auth", request.url));

  if (!code) {
    return failure();
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // Log the error code only. Never log the code, tokens or the request URL.
    console.error("[auth/callback] code exchange failed", { code: error.code });
    return failure();
  }

  // Sign-in audit row. A failure here must not block sign-in.
  const { error: logError } = await supabase.rpc("log_sign_in");
  if (logError) {
    console.error("[auth/callback] log_sign_in failed", { code: logError.code });
  }

  return NextResponse.redirect(new URL(next, request.url));
}
