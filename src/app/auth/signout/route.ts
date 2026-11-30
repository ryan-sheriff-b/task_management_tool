import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// POST only. A cross-site GET cannot sign the user out. SameSite=Lax cookies are also not sent on cross-site POSTs.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("[auth/signout] sign-out failed", { code: error.code });
  }
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
