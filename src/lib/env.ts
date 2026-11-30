import { z } from "zod";

// Each NEXT_PUBLIC_* value is referenced as a literal `process.env.X` so Next can
// inline it into the client bundle. Never add secrets to this schema.
const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  // Optional: canonical URL for shared links. OAuth uses the request origin (src/lib/site-url.ts).
  NEXT_PUBLIC_SITE_URL: z.url().optional(),
  NEXT_PUBLIC_ENABLE_DEV_LOGIN: z.enum(["true", "false"]).default("false"),
});

const parsed = publicEnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  NEXT_PUBLIC_ENABLE_DEV_LOGIN: process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN || undefined,
});

if (!parsed.success) {
  // Name the variables only. Never print their values.
  const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
  throw new Error(
    `Missing or invalid environment variables: ${names.join(", ")}. ` +
      "Copy .env.example to .env.local and fill in the values.",
  );
}

export const publicEnv = parsed.data;

/**
 * Optional Google `hd` hint (company domain). Server-side only: this is read
 * lazily, so it is never bundled for the browser.
 */
export function getAllowedDomainHint(): string | undefined {
  const value = process.env.ALLOWED_EMAIL_DOMAIN_HINT?.trim();
  return value ? value : undefined;
}
