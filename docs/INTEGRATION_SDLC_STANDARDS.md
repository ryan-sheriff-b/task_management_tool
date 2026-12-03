# Integration projects in StandupHub – SDLC best practices (one page)

**Audience:** Leads, developers, QA, PMs · **Applies to:** client integration work (e.g. RL → Jira) · **Owner:** Delivery Head (for review)

## 1. Structure: client → integration → task

| Level | Where it lives in StandupHub | Rule | RL → Jira example |
|---|---|---|---|
| **Client** | **Project** – `client_code` = client code | One project per client by default | Project "C-031 – Integrations", code `C-031` |
| **Integration** | **Title prefix** on every task: `[SRC→DST]` | Same prefix on every task of that integration | `[RL→JIRA]` |
| **Task** | **Task** – one owner, one Phase at a time | 2–24 h, one deliverable, never "the whole integration" | `[RL→JIRA] Status mapping engine` |
| **Client ticket** | **External ref** | Always fill when the client tracks it | `JIRA-412` |

**Give a large integration its own project** (same `client_code`, name `C-031 – RL→Jira`) only if **any** of these is true: own team or Lead · own go-live or SOW · more than ~3–4 weeks of work. RL → Jira meets these, so the demo project `RL x Jira Integration` (key `RLJ`) is a project of its own.

**Don't:**
- One task per integration: one assignee, stuck in one Phase for weeks, and the 80% planned limit blocks it.
- One project per small integration: too many standups, members and permissions to maintain.

## 2. Standard task set per integration (copy for every new integration)

| Phase | Tasks (prefix each with `[SRC→DST]`) | Type | Exit criteria (Definition of Done) |
|---|---|---|---|
| 1 Backlog | Ideas, later scope (e.g. comment sync) | story | Not planned yet; doesn't count in load |
| 2 Requirements | Field-mapping spec (RL task ↔ Jira issue), status mapping, volumes and SLAs | story | Client signs off the mapping; open questions logged as blockers |
| 3 Design | Auth design (OAuth 2.0 3LO, token refresh), webhook event schema, error/retry and idempotency design | task | Design reviewed by the Lead; secrets plan agreed |
| 4 Development | One task per flow/endpoint: API client, create sync, status mapping, retry queue with backoff, attachments, custom fields | story / task | Code + unit tests, no hard-coded secrets, logs without PII/tokens |
| 5 Code review | PR review per Development task; webhook signature verification, pagination, rate limits | task | Reviewed PR, OWASP checklist passed, CI green |
| 6 QA / Testing | Regression pack, conflict tests, rate-limit and failure tests, negative cases | task | Test evidence attached; no open Critical/Major bugs |
| 7 UAT | Pilot in the client's sandbox, admin settings, runbook and monitoring/alerts | support / story | Client UAT sign-off; go-live checklist done |

Status inside each Phase: **To do → In progress → Done**. Move a task to the next Phase, or create a follow-up task for the next Phase when a different person owns it (e.g. Dev → QA).

## 3. Working rules

- **Estimates:** 2–24 h per task. Split anything larger. Estimates are planning ranges, not commitments.
- **Planned load:** stay at or under 80% (enforced). Keep 20% free for client support and ad hoc work.
- **Blockers:** raise a blocker on the task the same day (client access, sandbox, credentials, unclear mapping). The assignee owns it; the Lead chases external parties.
- **Daily update:** before standup on My Day – yesterday, today's picks, blockers, status.
- **Due dates:** set them only for client-committed milestones. Delivery dates and SLAs are confirmed by the PM/Delivery Head, never by the engineer.
- **Bugs found in QA/UAT:** new `bug` task with the same prefix and the client ref. Don't reopen the original.
- **Naming:** `[SRC→DST] Verb + object`, e.g. `[RL→JIRA] Add retry queue with exponential backoff`.

## 4. Security and compliance checklist (every integration)

- [ ] API keys, OAuth client secrets and tokens kept in a secrets manager or environment variables – never in code, tickets, task titles or chat
- [ ] Webhooks verified (signature/HMAC) and replay-protected; TLS only
- [ ] Least-privilege scopes on both systems (RL and Jira service accounts)
- [ ] PII and client data masked in logs; sync audit log kept
- [ ] Rate limits, pagination, retries and idempotency tested
- [ ] Client data stays in the client's project. Never reuse another client's data or config (ISO 27001 / SOC 2 / GDPR / DPDP).

## 5. Weekly reporting (Lead → PM)

Per integration prefix: tasks per Phase · open blockers and their age · items stale for more than 3 days · UAT readiness. Use RAG status, blockers, next steps and asks.
