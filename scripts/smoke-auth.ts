// Local smoke test for sign-in + project scoping (block 1 check).
// Usage: pnpm smoke   (needs `supabase start`, `pnpm seed`, and `pnpm dev` running)
// Signs in seeded users without email by minting a magic-link token with the
// service role (local only), then requests app pages with the resulting cookies.
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const app = process.env.SMOKE_APP_URL ?? "http://localhost:3000";

if (!url.startsWith("http://127.0.0.1") && !url.startsWith("http://localhost")) {
  throw new Error("smoke-auth only runs against a local Supabase.");
}

const admin = createClient(url, service, { auth: { persistSession: false } });

async function cookiesFor(email: string): Promise<string> {
  const jar = new Map<string, string>();
  const client = createServerClient(url, anon, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`generateLink failed for ${email}: ${error.message}`);
  const { error: verifyError } = await client.auth.verifyOtp({
    type: "magiclink",
    token_hash: data.properties.hashed_token,
  });
  if (verifyError) throw new Error(`verifyOtp failed for ${email}: ${verifyError.message}`);
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

async function get(path: string, cookie?: string): Promise<{ status: number; body: string }> {
  const res = await fetch(app + path, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  return { status: res.status, body: await res.text() };
}

let failures = 0;
function check(label: string, ok: boolean, detail = ""): void {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

const { data: projects, error } = await admin.from("projects").select("id, key");
if (error || !projects) throw new Error("could not read projects");
const idOf = (key: string): string => projects.find((p) => p.key === key)?.id ?? "";

const anonPage = await get("/my-day");
check("signed-out /my-day redirects to /login", anonPage.status === 307);

const dev1 = await cookiesFor("dev1@standuphub.test");
const myDay = await get("/my-day", dev1);
check("dev1 /my-day renders", myDay.status === 200 && myDay.body.includes("Arun"), `status ${myDay.status}`);

const list = await get("/projects", dev1);
check(
  "dev1 /projects lists PAY and RTL, not SEC",
  list.body.includes("Payments revamp") && list.body.includes("Retail portal") && !list.body.includes("Secret client work"),
);

const own = await get(`/projects/${idOf("PAY")}`, dev1);
check("dev1 can open PAY", own.status === 200 && own.body.includes("Payments revamp"), `status ${own.status}`);

const other = await get(`/projects/${idOf("SEC")}`, dev1);
check("dev1 gets 403 on SEC", other.status === 403 && !other.body.includes("Secret client work"), `status ${other.status}`);

const adminPage = await get("/admin", dev1);
check("dev1 gets 403 on /admin", adminPage.status === 403, `status ${adminPage.status}`);

const sys = await cookiesFor("admin@standuphub.test");
const sysAdmin = await get("/admin", sys);
check("system admin opens /admin", sysAdmin.status === 200, `status ${sysAdmin.status}`);

// Real magic-link flow: PKCE request -> Mailpit email -> Supabase verify -> app /auth/callback.
const mailpit = process.env.SMOKE_MAILPIT_URL ?? "http://127.0.0.1:54324";
async function realMagicLinkLogin(email: string): Promise<number> {
  const jar = new Map<string, string>();
  const client = createServerClient(url, anon, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) jar.set(name, value);
      },
    },
  });
  await fetch(`${mailpit}/api/v1/messages`, { method: "DELETE" });
  const { error: otpError } = await client.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${app}/auth/callback`, shouldCreateUser: false },
  });
  if (otpError) throw new Error(`signInWithOtp failed: ${otpError.message}`);
  let link = "";
  for (let i = 0; i < 20 && !link; i += 1) {
    const list = (await (await fetch(`${mailpit}/api/v1/messages?limit=1`)).json()) as {
      messages: { ID: string }[];
    };
    if (list.messages.length > 0) {
      const msg = (await (await fetch(`${mailpit}/api/v1/message/${list.messages[0].ID}`)).json()) as { Text: string };
      link = /(http\S+\/auth\/v1\/verify\S+)/.exec(msg.Text)?.[1]?.replaceAll("&amp;", "&") ?? "";
    }
    if (!link) await new Promise((r) => setTimeout(r, 250));
  }
  if (!link) throw new Error("magic link email not found in Mailpit");
  const verify = await fetch(link, { redirect: "manual" });
  const callback = verify.headers.get("location") ?? "";
  if (!callback.includes("/auth/callback?code=")) throw new Error(`unexpected verify redirect: ${callback.split("?")[0]}`);
  const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; "); // carries the PKCE code verifier
  const res = await fetch(callback, { headers: { cookie }, redirect: "manual" });
  return res.headers.get("location")?.endsWith("/my-day") ? res.status : -res.status;
}

const before = await admin.from("audit_log").select("*", { count: "exact", head: true }).eq("action", "sign_in");
const cbStatus = await realMagicLinkLogin("dev2@standuphub.test");
check("magic link -> /auth/callback signs in and lands on /my-day", cbStatus === 307, `status ${cbStatus}`);
const after = await admin.from("audit_log").select("*", { count: "exact", head: true }).eq("action", "sign_in");
check("callback writes a sign_in audit row (NFR-06)", (after.count ?? 0) === (before.count ?? 0) + 1);

const outsider = await createServerClient(url, anon, { cookies: { getAll: () => [], setAll: () => {} } }).auth.signInWithOtp({
  email: "someone@evil.com",
  options: { shouldCreateUser: true },
});
check("non-company domain cannot sign up (NFR-13 domain hook)", Boolean(outsider.error));

console.log(failures === 0 ? "\nAll smoke checks passed." : `\n${failures} smoke check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
