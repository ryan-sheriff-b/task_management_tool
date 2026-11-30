import { Suspense } from "react";
import { signInWithGoogle } from "./actions";
import { DevLoginForm } from "./dev-login-form";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { publicEnv } from "@/lib/env";
import { getEnabledProviders } from "@/lib/auth/providers";

// Generic messages only. Raw provider or database errors are never shown.
const ERROR_MESSAGES: Record<string, string> = {
  auth: "Sign-in did not complete. Please try again.",
  oauth: "Could not start sign-in with that provider. Please try again.",
  provider: "That sign-in option is not set up yet. Ask IT, or use the dev sign-in locally.",
};
const FALLBACK_ERROR = "Something went wrong. Please try again.";

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-6">
      <Suspense fallback={<Card className="w-full max-w-md h-96 animate-pulse" />}>
        <LoginCard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginCard({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const errorMessage = error ? (ERROR_MESSAGES[error] ?? FALLBACK_ERROR) : null;
  const devLoginEnabled = publicEnv.NEXT_PUBLIC_ENABLE_DEV_LOGIN === "true";
  const providers = await getEnabledProviders();

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="gap-2 text-center">
        <CardTitle className="text-4xl font-semibold tracking-tight">StandupHub</CardTitle>
        <CardDescription className="text-lg">Sign in with your company account</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {errorMessage ? (
          <p role="alert" className="rounded-md border border-destructive/40 p-3 text-base text-destructive">
            {errorMessage}
          </p>
        ) : null}

        {providers.google ? (
          <form action={signInWithGoogle}>
            <Button type="submit" size="lg" className="h-12 w-full text-lg">
              Sign in with Google
            </Button>
          </form>
        ) : null}

        {!providers.google ? (
          <p className="rounded-md border p-3 text-base text-muted-foreground">
            Google sign-in is not configured yet.
          </p>
        ) : null}

        {devLoginEnabled ? (
          <>
            {providers.google ? <Separator className="my-2" /> : null}
            <p className="text-base font-medium">Dev sign-in (magic link)</p>
            <DevLoginForm />
          </>
        ) : null}
      </CardContent>

      <CardFooter className="justify-center text-sm text-muted-foreground">
        Access is limited to company accounts.
      </CardFooter>
    </Card>
  );
}
