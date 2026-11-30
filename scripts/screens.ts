// Visual QA: signs in seeded users (local Supabase only) and screenshots key pages.
// Usage: pnpm screens [outDir]   (needs `supabase start`, `pnpm seed`, `pnpm dev`)
// Optional: SCREENS_INVITE_ID=<invitation id> also shoots /login?invite=<id>.
import { mkdirSync, readdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { chromium } from "playwright-core";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const app = process.env.SMOKE_APP_URL ?? "http://localhost:3000";
const out = process.argv[2] ?? "screens";
if (!url.startsWith("http://127.0.0.1") && !url.startsWith("http://localhost")) {
  throw new Error("screens only runs against a local Supabase.");
}
mkdirSync(out, { recursive: true });

const admin = createClient(url, service, { auth: { persistSession: false } });

async function cookiesFor(email: string): Promise<{ name: string; value: string }[]> {
  const jar = new Map<string, string>();
  const client = createServerClient(url, anon, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) if (value) jar.set(name, value);
      },
    },
  });
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`generateLink failed: ${error.message}`);
  const { error: e2 } = await client.auth.verifyOtp({ type: "magiclink", token_hash: data.properties.hashed_token });
  if (e2) throw new Error(`verifyOtp failed: ${e2.message}`);
  return [...jar].map(([name, value]) => ({ name, value }));
}

function chromiumPath(): string | undefined {
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(cache)) return undefined;
  const dirs = readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().reverse();
  for (const d of dirs) {
    for (const p of [
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    ]) {
      const full = join(cache, d, p);
      if (existsSync(full)) return full;
    }
  }
  return undefined;
}

const { data: projects } = await admin.from("projects").select("id, key");
const { data: teams } = await admin.from("teams").select("id").limit(1);
const pay = projects?.find((p) => p.key === "PAY")?.id;
const team = teams?.[0]?.id;

const shots: { who: string; path: string; name: string }[] = [
  { who: "", path: "/login", name: "01-login" },
  { who: "dev1@standuphub.test", path: "/my-day", name: "02-my-day-dev1" },
  { who: "dev1@standuphub.test", path: "/projects", name: "03-projects-dev1" },
  { who: "pm@standuphub.test", path: `/projects/${pay}`, name: "04-project-pay-pm" },
  { who: "lead1@standuphub.test", path: "/teams", name: "05-teams-lead1" },
  { who: "lead1@standuphub.test", path: `/teams/${team}/board`, name: "06-team-board-lead1" },
  { who: "admin@standuphub.test", path: "/admin", name: "07-admin" },
  { who: "admin@standuphub.test", path: "/admin/design", name: "08-design-system" },
];
// Optional: the login page with a real invitation (create one first, then pass its id).
if (process.env.SCREENS_INVITE_ID) {
  shots.push({ who: "", path: `/login?invite=${process.env.SCREENS_INVITE_ID}`, name: "09-login-invite" });
}

const browser = await chromium.launch({ executablePath: chromiumPath() });
const theme = process.env.SCREENS_THEME ?? "dark";
for (const s of shots) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((t) => localStorage.setItem("standuphub-theme", t), theme);
  if (s.who) {
    const host = new URL(app).hostname;
    await ctx.addCookies((await cookiesFor(s.who)).map((c) => ({ ...c, domain: host, path: "/" })));
  }
  const page = await ctx.newPage();
  const res = await page.goto(app + s.path, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const file = join(out, `${s.name}-${theme}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log(`${res?.status() ?? "?"}  ${s.path}  ->  ${file}`);
  await ctx.close();
}
await browser.close();
