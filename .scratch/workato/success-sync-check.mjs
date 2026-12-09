#!/usr/bin/env node
/**
 * Audit SUCCEEDED jobs of "Chargebee → Rocketlane: Final Invoice ID Field Sync" (recipe 4193043)
 * per Rocketlane invoice: did the job really write the Final Chargebee Invoice ID?
 *
 * Job paths seen in this recipe:
 *   filtered  – step 3 IF → stop (event not relevant, nothing written)
 *   synced    – search_invoice in RL → update_invoice (Final ID sent to RL)
 *   no_rl_id  – step 3 IF → send_mail "Rocketlane Invoice ID does not exist in Chargebee invoice"
 *
 * Usage:
 *   export WORKATO_API_TOKEN=...   (or a placeholder when a proxy injects it)
 *   node success-sync-check.mjs [--days 30] [--recipe 4193043] [--out-dir .]
 * Writes success-by-rl-invoice.csv and success-jobs.csv (git-ignored: client data).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.WORKATO_BASE_URL ?? 'https://app.eu.workato.com/api';
const TOKEN = process.env.WORKATO_API_TOKEN;
const a = process.argv.slice(2);
const arg = (n, d) => (a.indexOf(`--${n}`) >= 0 ? a[a.indexOf(`--${n}`) + 1] : d);
const RECIPE = arg('recipe', '4193043');
const DAYS = Number(arg('days', '30'));
const OUT = arg('out-dir', new URL('.', import.meta.url).pathname);
const CONCURRENCY = 4;
if (!TOKEN) { console.error('Set WORKATO_API_TOKEN'); process.exit(1); }

async function get(path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' }, signal: AbortSignal.timeout(60000) });
      if ((r.status === 429 || r.status >= 500) && attempt < 6) { await sleep(2000 * attempt); continue; }
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url.pathname}: ${(await r.text()).slice(0, 200)}`);
      return r.json();
    } catch (e) {
      if (attempt >= 6) throw e;
      await sleep(2000 * attempt);
    }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listSucceeded() {
  const since = Date.now() - DAYS * 864e5;
  const out = []; let offset;
  for (let page = 0; page < 50; page++) {
    const d = await get(`/recipes/${RECIPE}/jobs`, { status: 'succeeded', offset_job_id: offset });
    const items = d.items ?? d.jobs ?? [];
    const fresh = items.filter((j) => j.id !== offset);
    if (!fresh.length) break;
    let stop = false;
    for (const j of fresh) { if (Date.parse(j.started_at) < since) { stop = true; break; } out.push(j); }
    if (stop) break;
    offset = fresh.at(-1).id;
  }
  return out;
}

const jobUrl = (id) => `${BASE.replace(/\/api$/, '')}/recipes/${RECIPE}/job/${id}`;
const finalIdKey = (obj) => Object.keys(obj ?? {}).find((k) => /final.*chargebee.*invoice/i.test(k) && !/restricted/i.test(k));

function analyse(job, detail) {
  const lines = detail.lines ?? [];
  const byOp = (op) => lines.find((l) => l.adapter_operation === op);
  let cb = {};
  try { cb = JSON.parse(lines.find((l) => l.adapter_operation === 'parse_json_v2')?.input?.document ?? '{}'); } catch { /* not JSON */ }
  const inv = cb?.content?.invoice ?? {};
  const search = byOp('search_invoice'); const update = byOp('update_invoice'); const mail = byOp('send_mail');
  const rl = update?.output ?? search?.output?.invoices?.[0] ?? {};
  const sentFinal = update ? Object.entries(update.input ?? {}).find(([k]) => k.includes('all_rl_fields'))?.[1] ?? '' : '';
  const fk = finalIdKey(update?.output);
  const restricted = (update?.output?.['Restricted Fields on Approved Invoice'] ?? []).join('; ');
  const path = update ? 'synced' : mail ? 'no_rl_id' : search ? 'searched_not_updated' : 'filtered';
  return {
    rlInvoice: rl['Invoice Number'] ?? '',
    rlInvoiceId: rl['Invoice Id'] ?? search?.input?.invoices ?? '',
    rlStatus: rl['Status'] ?? '',
    chargebeeInvoice: inv.id ?? (mail?.input?.subject?.match(/INV[\w-]+/)?.[0] ?? ''),
    chargebeeStatus: inv.status ?? '',
    eventType: cb.event_type ?? '',
    initialDraftId: rl['Initial Chargebee Invoice ID'] ?? '',
    finalIdSent: sentFinal,
    finalIdInRlAfter: fk ? update.output[fk] : '',
    restrictedOnApproved: restricted,
    path,
    job: job.id,
    jobUrl: jobUrl(job.id),
    startedAt: job.started_at,
  };
}

async function main() {
  console.error(`Listing succeeded jobs of ${RECIPE}, last ${DAYS} days…`);
  const jobs = await listSucceeded();
  console.error(`${jobs.length} jobs; loading details (${CONCURRENCY} at a time)…`);
  const rows = []; let i = 0, done = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (i < jobs.length) {
      const job = jobs[i++];
      try { rows.push(analyse(job, await get(`/recipes/${RECIPE}/jobs/${job.id}`))); }
      catch (e) { rows.push({ job: job.id, startedAt: job.started_at, path: 'detail_error', error: e.message }); }
      if (++done % 100 === 0) console.error(`  ${done}/${jobs.length}`);
    }
  }));
  rows.sort((x, y) => (x.startedAt < y.startedAt ? 1 : -1));

  const csv = (rs) => { const k = [...new Set(rs.flatMap(Object.keys))]; const e = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`; return [k.join(','), ...rs.map((r) => k.map((c) => e(r[c])).join(','))].join('\n'); };
  writeFileSync(join(OUT, 'success-jobs.csv'), csv(rows));

  // One row per RL invoice (latest job first)
  const byRl = new Map();
  for (const r of rows.filter((r) => r.rlInvoice)) {
    const g = byRl.get(r.rlInvoice) ?? { rlInvoice: r.rlInvoice, rlInvoiceId: r.rlInvoiceId, jobs: 0, chargebeeInvoices: new Set(), finalIdsSent: new Set(), finalIdInRlAfter: '', restricted: '', initialDraftId: r.initialDraftId, rlStatus: r.rlStatus, latestJob: r.job, latestJobUrl: r.jobUrl, latestAt: r.startedAt };
    g.jobs++; g.chargebeeInvoices.add(r.chargebeeInvoice); if (r.finalIdSent) g.finalIdsSent.add(r.finalIdSent);
    if (!g.finalIdInRlAfter && r.finalIdInRlAfter) g.finalIdInRlAfter = r.finalIdInRlAfter;
    if (r.restrictedOnApproved) g.restricted = r.restrictedOnApproved;
    byRl.set(r.rlInvoice, g);
  }
  const rl = [...byRl.values()].map((g) => ({ ...g, chargebeeInvoices: [...g.chargebeeInvoices].join(' '), finalIdsSent: [...g.finalIdsSent].join(' ') }));
  writeFileSync(join(OUT, 'success-by-rl-invoice.csv'), csv(rl));

  const count = (k) => rows.reduce((m, r) => (m[r[k]] = (m[r[k]] ?? 0) + 1, m), {});
  console.log(JSON.stringify({ jobs: rows.length, paths: count('path'), rlInvoicesSynced: rl.length, restrictedOnApproved: rl.filter((g) => g.restricted).length, finalIdConfirmedInRl: rl.filter((g) => g.finalIdInRlAfter).length }, null, 1));
}
main().catch((e) => { console.error(e.message); process.exit(1); });
