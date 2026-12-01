import { Suspense } from "react";
import { CircleAlert, MailIcon } from "lucide-react";
import { signInWithGoogle } from "./actions";
import { DevLoginForm } from "./dev-login-form";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { publicEnv } from "@/lib/env";
import { getEnabledProviders } from "@/lib/auth/providers";
import { previewInvitation } from "@/lib/data/invitations";
import { loginBanner } from "@/lib/domain/invitations";
import { inviteIdSchema } from "@/lib/validation/invitations";
import { SubmitButton } from "@/components/submit-button";

// Generic messages only. Raw provider or database errors are never shown.
const ERROR_MESSAGES: Record<string, string> = {
  auth: "Sign-in did not complete. Please try again.",
  oauth: "Could not start sign-in with that provider. Please try again.",
  provider: "That sign-in option is not set up yet. Ask IT, or use the dev sign-in locally.",
};
const FALLBACK_ERROR = "Something went wrong. Please try again.";

type LoginSearchParams = { error?: string; invite?: string };

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<LoginSearchParams>;
}) {
  return (
    <main className="relative z-[1] flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className="absolute top-5 right-6">
        <ThemeToggle />
      </div>
      <Suspense
        fallback={<section aria-hidden="true" className="surface h-[380px] w-full max-w-[420px] animate-pulse" />}
      >
        <LoginCard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginCard({
  searchParams,
}: {
  searchParams: Promise<LoginSearchParams>;
}) {
  const { error, invite } = await searchParams;
  const errorMessage = error ? (ERROR_MESSAGES[error] ?? FALLBACK_ERROR) : null;
  const devLoginEnabled = publicEnv.NEXT_PUBLIC_ENABLE_DEV_LOGIN === "true";
  const providers = await getEnabledProviders();

  // An invitation link (?invite=<id>). An unknown or malformed id shows nothing.
  const inviteId = inviteIdSchema.safeParse(invite);
  const invitation = inviteId.success ? await previewInvitation(inviteId.data) : null;

  return (
    <div className="flex w-full max-w-[420px] flex-col gap-5">
      <section aria-labelledby="login-title" className="surface flex flex-col gap-6 p-6 sm:p-8">
        <header className="flex flex-col items-center gap-3 text-center">
          <span aria-hidden="true" className="brand-mark !size-10 !rounded-[11px]" />
          <h1 id="login-title" className="text-2xl font-semibold tracking-tight text-ink">
            StandupHub
          </h1>
          <p className="text-[13px] text-ink-3">Daily standup &amp; delivery dashboard</p>
        </header>

        <div className="flex flex-col gap-4">
          <p className="text-center text-[13px] text-ink-2">Sign in with your company account</p>

          {invitation ? (
            <p role="status" className="tone-info tint flex items-start gap-2.5 rounded-[10px] p-3 text-[13px] text-ink">
              <MailIcon aria-hidden="true" className="mt-px size-4 shrink-0 text-(--tone)" />
              <span>{loginBanner(invitation.status, invitation.inviterName, invitation.email)}</span>
            </p>
          ) : null}

          {errorMessage ? (
            <p role="alert" className="tone-critical tint flex items-start gap-2.5 rounded-[10px] p-3 text-[13px] text-ink">
              <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0 text-(--tone)" />
              <span>{errorMessage}</span>
            </p>
          ) : null}

          {providers.google ? (
            <form action={signInWithGoogle}>
              {invitation ? <input type="hidden" name="loginHint" value={invitation.email} /> : null}
              <SubmitButton variant="outline" size="lg" className="h-10 w-full gap-2.5 text-sm">
                <GoogleLogo />
                Sign in with Google
              </SubmitButton>
            </form>
          ) : (
            <p className="rounded-[10px] border border-border bg-control p-3 text-[13px] text-ink-3">
              Google sign-in is not configured yet.
            </p>
          )}

          {devLoginEnabled ? (
            <div className="mt-2 flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="h-px flex-1 bg-border" />
                <span className="label-caps">Local dev sign-in</span>
                <span aria-hidden="true" className="h-px flex-1 bg-border" />
              </div>
              <DevLoginForm defaultEmail={invitation?.email} />
            </div>
          ) : null}
        </div>
      </section>

      <p className="text-center text-xs text-ink-3">Access is limited to company accounts.</p>
    </div>
  );
}

/** Multicolour Google "G" (the one place outside the tokens where brand colours are allowed). */
function GoogleLogo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="18" height="18" className="shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
