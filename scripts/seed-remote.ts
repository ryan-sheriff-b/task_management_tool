// Seed a CLOUD Supabase project (staging or production) with the demo data, safely.
// Usage:  cp .env.seed-prod.example .env.seed-prod   (fill it in; it is git-ignored)
//         pnpm seed:remote
// Steps: checks the settings, shows the target project, asks you to type its project ref to
// confirm, then runs scripts/seed.ts (PAY/RTL/SEC, Delivery team) and scripts/seed-rlj.ts
// (RL x Jira Integration). Both are re-runnable. Never prints secret values.
// Self-contained, erasable TypeScript only (Node strips the types).

import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const REQUIRED = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ALLOWED_EMAIL_DOMAINS", "SEED_OWNER_EMAILS"];

function fail(message: string): never {
  console.error(`\nseed:remote stopped: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
  if (missing.length) {
    fail(`missing ${missing.join(", ")} in .env.seed-prod (see .env.seed-prod.example).`);
  }

  let host: string;
  try {
    host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;
  } catch {
    fail("NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }
  const ref = host.endsWith(".supabase.co") ? host.split(".")[0] : null;
  if (!ref) {
    fail(`NEXT_PUBLIC_SUPABASE_URL must be a cloud project (https://<ref>.supabase.co), got ${host}. Use pnpm seed for local.`);
  }

  const domains = process.env.ALLOWED_EMAIL_DOMAINS!.split(",").map((d) => d.trim()).filter(Boolean);
  const owners = process.env.SEED_OWNER_EMAILS!.split(",").map((e) => e.trim()).filter(Boolean);

  console.log("Seed a cloud Supabase project with DEMO data");
  console.log(`  project ref:        ${ref}`);
  console.log(`  sign-up domains:    ${domains.join(", ")} (+ standuphub.test for demo accounts; existing ones kept)`);
  console.log(`  owners (full view): ${owners.join(", ")} – each must have signed in on the site once`);
  console.log("  adds:               PAY, RTL, SEC, Delivery team, RL x Jira Integration (RLJ), Integrations team,");
  console.log("                      demo @standuphub.test people (they cannot sign in with Google)");
  console.log("  re-run behaviour:   RLJ data and the demo people's leave/updates are rebuilt each run\n");

  const rl = createInterface({ input: stdin, output: stdout });
  const typed = (await rl.question(`Type the project ref (${ref}) to continue, anything else to cancel: `)).trim();
  rl.close();
  if (typed !== ref) fail("cancelled – nothing was changed.");

  for (const script of ["scripts/seed.ts", "scripts/seed-rlj.ts"]) {
    console.log(`\n── ${script}`);
    // The child inherits this process's environment (loaded from .env.seed-prod).
    const result = spawnSync(process.execPath, [script], { stdio: "inherit", env: process.env });
    if (result.status !== 0) fail(`${script} failed (exit ${result.status ?? "signal"}). Fix the error above and re-run.`);
  }

  console.log("\nDone. Refresh the site. Delete .env.seed-prod (or at least the service-role key) now.");
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
