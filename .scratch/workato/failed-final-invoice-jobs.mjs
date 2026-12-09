#!/usr/bin/env node
/**
 * List FAILED jobs of the Workato recipe
 *   "Chargebee → Rocketlane final invoice ID field sync" (recipe 4193043, EU data centre)
 * and pull out the invoice identifiers each job was working on.
 *
 * Usage:
 *   export WORKATO_API_TOKEN='...'          # never hardcode; rotate if it was ever shared
 *   node failed-final-invoice-jobs.mjs                 # last 30 days, failed only
 *   node failed-final-invoice-jobs.mjs --days 7 --csv failed.csv
 *   node failed-final-invoice-jobs.mjs --status all    # include succeeded, for comparison
 *
 * Requires Node 18+ (built-in fetch). No dependencies.
 *
 * API used (Workato Developer API, verify against your workspace docs):
 *   GET /api/recipes/:recipe_id/jobs?status=failed&offset_job_id=...   (list, paged)
 *   GET /api/recipes/:recipe_id/jobs/:job_handle                       (job detail)
 */

import { writeFileSync } from 'node:fs';

const BASE_URL = process.env.WORKATO_BASE_URL ?? 'https://app.eu.workato.com/api';
const TOKEN = process.env.WORKATO_API_TOKEN;

// ---- args -----------------------------------------------------------------
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const RECIPE_ID = arg('recipe', '4193043');
const DAYS = Number(arg('days', '30'));
const STATUS = arg('status', 'failed'); // failed | succeeded | all
const CSV_PATH = arg('csv', null);
const MAX_PAGES = Number(arg('max-pages', '50'));

if (!TOKEN) {
  console.error('Set WORKATO_API_TOKEN first (export WORKATO_API_TOKEN=...).');
  process.exit(1);
}
if (!Number.isFinite(DAYS) || DAYS <= 0) {
  console.error('--days must be a positive number');
  process.exit(1);
}

// ---- http -----------------------------------------------------------------
async function api(path, params = {}, attempt = 1) {
  const url = new URL(BASE_URL + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' },
  });
  if (res.status === 429 && attempt <= 5) {
    const wait = Number(res.headers.get('retry-after') ?? 2 ** attempt) * 1000;
    console.error(`Rate limited, retrying in ${wait / 1000}s…`);
    await new Promise((r) => setTimeout(r, wait));
    return api(path, params, attempt + 1);
  }
  if (!res.ok) {
    // Do not print headers or the token; body is Workato's error message only.
    const body = (await res.text()).slice(0, 500);
    throw new Error(`GET ${url.pathname} → HTTP ${res.status}: ${body}`);
  }
  return res.json();
}

// ---- invoice id extraction -----------------------------------------------
const PATTERNS = {
  invoiceNo: /\bINV-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g, // e.g. INV-PTV0001185, INV-DE-2026-105155
  draftId: /\bdraft_inv_[A-Za-z0-9]+\b/g,         // Chargebee draft invoice id
};

/** Walk any JSON and collect values whose key looks like an invoice id field. */
function collectInvoiceFields(node, path = '', out = new Map()) {
  if (node === null || node === undefined) return out;
  if (Array.isArray(node)) {
    node.forEach((v, i) => collectInvoiceFields(v, `${path}[${i}]`, out));
  } else if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      const p = path ? `${path}.${k}` : k;
      if (/invoice.*(id|number|no)$|^final.*invoice/i.test(k) && (typeof v === 'string' || typeof v === 'number')) {
        const key = k.toLowerCase();
        if (!out.has(key)) out.set(key, new Set());
        out.get(key).add(String(v));
      }
      collectInvoiceFields(v, p, out);
    }
  }
  return out;
}

function matchAll(text, re) {
  return [...new Set(text.match(re) ?? [])];
}

// ---- main -----------------------------------------------------------------
const since = Date.now() - DAYS * 24 * 60 * 60 * 1000;
const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

async function listJobs() {
  const jobs = [];
  let offset;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await api(`/recipes/${RECIPE_ID}/jobs`, {
      status: STATUS === 'all' ? undefined : STATUS,
      offset_job_id: offset,
    });
    const batch = data.jobs ?? data.items ?? [];
    if (batch.length === 0) break;

    let reachedCutoff = false;
    for (const j of batch) {
      const started = Date.parse(j.started_at ?? j.completed_at ?? '');
      if (Number.isFinite(started) && started < since) { reachedCutoff = true; break; }
      jobs.push(j);
    }
    if (reachedCutoff) break;
    const last = batch[batch.length - 1];
    const next = last.id ?? last.handle;
    if (!next || next === offset) break;
    offset = next;
  }
  return jobs;
}

async function main() {
  console.error(`Recipe ${RECIPE_ID} · status=${STATUS} · last ${DAYS} days · ${BASE_URL}`);
  const jobs = await listJobs();
  console.error(`Found ${jobs.length} job(s). Fetching details…`);

  const rows = [];
  for (const job of jobs) {
    const handle = job.handle ?? job.id;
    let detail = {};
    try {
      detail = await api(`/recipes/${RECIPE_ID}/jobs/${handle}`);
    } catch (e) {
      console.error(`  ! could not load detail for ${handle}: ${e.message}`);
    }
    const blob = JSON.stringify({ job, detail });
    const fields = collectInvoiceFields(detail);
    const lines = Array.isArray(detail.lines) ? detail.lines : [];
    // The recipe logs "Rocketlane Invoice: X | Chargebee Invoice: Y" as the job reference.
    const refText = lines.map((l) => l?.input?.parameters?.reference ?? '').find((r) => r) ?? '';
    const ref = refText.match(/Rocketlane Invoice:\s*([^|]*)\|\s*Chargebee Invoice:\s*(.*)$/i);
    const failedLine = lines.find((l) => l.errors || l.error);
    const fieldText = [...fields].map(([k, v]) => `${k}=${[...v].join('|')}`).join('; ');

    rows.push({
      rlInvoice: ref ? ref[1].trim() : '',
      chargebeeInvoice: ref ? ref[2].trim() : matchAll(blob, PATTERNS.invoiceNo).join(' '),
      failedStep: failedLine ? `${failedLine.recipe_line_number} ${failedLine.adapter_name}.${failedLine.adapter_operation}` : '',
      job: handle,
      status: job.status ?? (job.error ? 'failed' : ''),
      ranBerlin: job.started_at ? berlin.format(new Date(job.started_at)) : '',
      draftIds: matchAll(blob, PATTERNS.draftId).join(' '),
      invoiceFields: fieldText,
      title: (job.title ?? '').replace(/\s+/g, ' ').slice(0, 120),
      error: String(job.error ?? detail.error ?? '').replace(/\s+/g, ' ').slice(0, 300),
    });
  }

  // Markdown table to stdout
  const head = ['Chargebee invoice', 'RL invoice', 'Job', 'Ran (Berlin)', 'Draft ID(s)', 'Failed step', 'Error'];
  console.log(`| ${head.join(' | ')} |`);
  console.log(`| ${head.map(() => '---').join(' | ')} |`);
  for (const r of rows) {
    const cells = [r.chargebeeInvoice || '—', r.rlInvoice || '—', r.job, r.ranBerlin, r.draftIds || '—', r.failedStep || '—', r.error || '—'];
    console.log(`| ${cells.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`);
  }

  if (CSV_PATH) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const keys = Object.keys(rows[0] ?? { rlInvoice: '' });
    const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n');
    writeFileSync(CSV_PATH, csv);
    console.error(`CSV written to ${CSV_PATH}`);
  }

  const failed = rows.filter((r) => /fail/i.test(r.status) || r.error);
  console.error(`\nSummary: ${rows.length} job(s), ${failed.length} failed.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
