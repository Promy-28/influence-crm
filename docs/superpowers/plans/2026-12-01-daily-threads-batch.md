# Daily Threads Batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Once a day the CRM collects Threads sources, writes one unique text per eligible FARM Threads account, and submits each to FARM's approval queue through the partner API.

**Architecture:** A batch per target day (America/New_York) moves through `collecting → writing → submitting → done`, one step per call of a token-protected tick route that a new pg_cron job hits every 5 minutes. Pure logic (text checks, rotation, assignment, the state machine with injected deps) lives in `src/lib/content/*.ts` without `server-only`, so `node --test` runs it; thin server wrappers wire Supabase, Apify, OpenAI and FARM.

**Tech Stack:** Next.js 15 (Vercel), Supabase (Postgres, pg_cron, pg_net), `node --experimental-strip-types --test`, OpenAI via `src/lib/ai.ts` `aiJson`, Apify via `src/lib/apify.ts`, FARM via `src/lib/farm-server.ts` `farmRequest`.

**Spec:** `docs/superpowers/specs/2026-12-01-daily-farm-content-design.md` (phase 1 only: Threads. Reddit waits for FARM image posting.)

## Global Constraints

- Approval and publishing stay in FARM; no `scheduled_at` is sent; nothing calls approve/publish.
- One post per eligible Threads account per target day; eligible = FARM `platform: "threads"` and `status` ∈ `warming`, `ready`, `live`.
- `external_id` = `daily:<YYYY-MM-DD>:threads:<account_id>` (target day in America/New_York). Never a new id for the same slot.
- Threads text: English, 1–500 characters, no URL, no `@mention`, no "link in bio"/"dm me", no dangling promise ("steps below", "thread below", "part 2", "🧵"), no earnings claim with a number (`$`, "k/month", "per video" with a figure).
- Repeats: texts unique within a batch; an account never gets a text it had; same idea to the same account not within 30 days; a source not reused within 90 days; at most 2 sources from one author per batch. Near repeat = token-trigram Jaccard ≥ 0.6 on normalised text (lowercase, strip emoji/punctuation, collapse whitespace).
- Fewer good drafts than accounts → smaller batch; leftover accounts get a `skipped` row with the reason. No padding.
- Apify for this job: one run per day, at most `content_apify_cents` (default 50), inside the existing 200-cent daily total.
- Secrets never in logs, responses or the browser; tests never call FARM, Apify, OpenAI or Google (fixtures/fakes only).
- Pure modules import siblings with the `.ts` extension and never import `server-only` (pattern of `src/lib/farm-plans.ts`).
- Gate before each commit: `npm test` and `npm run typecheck` pass.

## Review Focus

1. FARM times out or answers 5xx/429 mid-submit → that post is `uncertain`; the next tick reads `GET /posts/{external_id}` before any resend; never two FARM posts for one slot. (Task 6 test `uncertain is reconciled before resend`.)
2. An account turns `paused`/`needs_human` between writing and submit, or FARM answers 409 → `skipped` with the reason, not `uncertain`, not retried. (Task 6 test `409 skips`.)
3. Apify refused by the budget, or the run fails/times out → the batch goes on with sheet sources; with zero sources it ends `done` with every account `skipped: no sources` and the reason shown. (Task 6 test `collection failure falls back`.)
4. Two ticks at once (cron + the manual button) → one wins the batch lease; the other returns without side effects. (Task 6 test `lease blocks a second tick`.)
5. Day boundary: at 23:30 New York the target day is that New York date, not the UTC date; a batch for that day is built once. (Task 2 test `targetDay uses New York`.)

---

### Task 1: Brief, settings and schema

**Files:**
- Create: `docs/DAILY_CONTENT_BRIEF.md`
- Create: `supabase/migrations/20261202000000_daily_content.sql`
- Modify: `src/lib/settings.ts` (DEFAULTS)
- Modify: `docs/CONFIGURATION.md`, `docs/REDDIT_FARM.md` (one paragraph each: the new settings, the cron job, rollback)

**Interfaces:**
- Produces settings: `content_batch_enabled: false`, `content_batch_hour_ny: 6`, `threads_actor: ""`, `threads_sheet_csv_url: ""`, `content_apify_cents: 50`, `content_cron_url: ""`.
- Produces tables (RLS on, all revoked from public/anon/authenticated, granted to service_role):
  - `content_batches(day date primary key, state text check in ('collecting','writing','submitting','done'), lease_until timestamptz, apify_run_id text, queries text[], note text, created_at timestamptz default now(), updated_at timestamptz default now())`
  - `content_sources(id uuid pk default gen_random_uuid(), day date, origin text check in ('threads_search','sheet'), query text, author text, posted_at timestamptz null, url text, text text, metrics jsonb, collected_at timestamptz default now(), unique(url))`
  - `content_posts(external_id text pk, day date, account_id text, handle text, source_id uuid null references content_sources, text text, form text, state text check in ('prepared','sending','awaiting_approval','uncertain','skipped', <FARM states>), error text, farm_state text, updated_at timestamptz default now())` + index `(account_id, day)`.
- Produces SQL function `reserve_content_apify_run(p_run_id uuid, p_cents integer) returns boolean`: same day/23:45/total-≤200 rules as `reserve_apify_run`, adds column `apify_daily_budget.content_reserved boolean not null default false`, allows one content reservation per day independent of `auto_reserved`, refuses unless `settings.content_batch_enabled` is `true`.
- Produces cron: `content_batch_wake()` posts to `settings.content_cron_url` (pattern of `0002_cron.sql`), scheduled `'*/5 * * * *'` as job `content-batch`.

- [ ] **Step 1:** Write `docs/DAILY_CONTENT_BRIEF.md`: the six Threads query groups with their queries verbatim from the owner's brief (UGC; brand deals; creator life; platforms; adjacent; Russian-language), the selection rules (7–30 days, 90 if short, ≥2× candidates, real numbers only), the writing rules (Global Constraints), and the repeat windows.
- [ ] **Step 2:** Write the migration as above; trim nothing else in existing tables.
- [ ] **Step 3:** Add the six DEFAULTS keys; none goes in `SECRET`.
- [ ] **Step 4:** Run `npm run typecheck` → exit 0.
- [ ] **Step 5:** Commit `feat(content): schema, settings and brief for the daily Threads batch`.

### Task 2: Text checks and day/rotation helpers (pure)

**Files:**
- Create: `src/lib/content/text.ts`, `src/lib/content/rotation.ts`
- Test: `tests/content-text.test.ts`, `tests/content-rotation.test.ts`

**Interfaces:**
- Produces `normalize(s: string): string`, `similarity(a: string, b: string): number` (trigram Jaccard 0..1), `isNearRepeat(a: string, b: string): boolean` (≥ 0.6), `threadsTextProblem(s: string): string | null` (null = ok; else a short English reason).
- Produces `targetDay(now: Date): string` (YYYY-MM-DD in America/New_York), `QUERY_GROUPS: Record<string, string[]>` (from the brief), `pickQueries(day: string, recent: {day: string; query: string}[], count = 4): string[]` (deterministic for a day; rotates group by day number; skips a query used within 3 days unless nothing else is left).

- [ ] **Step 1: Write the failing tests**

```ts
test('near repeat ignores case, emoji, punctuation', () => {
  assert.equal(isNearRepeat('UGC rates are WILD rn 😅', 'ugc rates are wild rn!!'), true);
  assert.equal(isNearRepeat('How do you price usage rights?', 'What filming setup do you use?'), false);
});
test('one changed word is still a repeat', () => {
  assert.equal(isNearRepeat('net 60 payment terms should be illegal for small creators', 'net 90 payment terms should be illegal for small creators'), true);
});
test('threadsTextProblem', () => {
  assert.equal(threadsTextProblem('What do you charge for raw footage?'), null);
  assert.match(threadsTextProblem('x'.repeat(501))!, /500/);
  assert.match(threadsTextProblem('see www.site.com')!, /link/);
  assert.match(threadsTextProblem('ask @brand about it')!, /mention/);
  assert.match(threadsTextProblem('7 steps below 👇')!, /promise/);
  assert.match(threadsTextProblem('I made $4k/month from UGC')!, /earning/);
});
test('targetDay uses New York', () => {
  assert.equal(targetDay(new Date('2026-12-02T04:30:00Z')), '2026-12-01');
  assert.equal(targetDay(new Date('2026-12-02T05:30:00Z')), '2026-12-02');
});
test('pickQueries rotates and skips recent', () => {
  const a = pickQueries('2026-12-01', []), b = pickQueries('2026-12-02', []);
  assert.equal(a.length, 4); assert.notDeepEqual(a, b);
  assert.deepEqual(pickQueries('2026-12-01', []), a);
  const recent = a.map(q => ({ day: '2026-11-30', query: q }));
  assert.equal(pickQueries('2026-12-01', recent).some(q => a.includes(q)), false);
});
```

- [ ] **Step 2:** Run `npm test` → the new tests FAIL (modules missing).
- [ ] **Step 3:** Implement both modules (`Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'})` for the day).
- [ ] **Step 4:** Run `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(content): text checks, New York day and query rotation`.

### Task 3: Sources — Threads search via Apify and the sheet CSV

**Files:**
- Create: `src/lib/content/sources.ts` (pure parsers), `src/lib/content/sources-server.ts` (`server-only`: fetchers)
- Modify: `src/lib/apify.ts` (`startActor` options)
- Test: `tests/content-sources.test.ts`, fixtures `tests/fixtures/threads-actor-items.json`, `tests/fixtures/adjacent-topics.csv`

**Interfaces:**
- Produces type `Candidate = {origin: 'threads_search' | 'sheet'; query: string; author: string; postedAt: string | null; url: string; text: string; metrics: Record<string, number>}`.
- Produces `parseThreadsItems(items: unknown[], query: string, now: Date): Candidate[]` (drops items without text/url/author, older than 90 days, or with a date in the future; keeps only numeric metrics present in the item), `parseSheetCsv(csv: string): Candidate[]` (text = column whose header contains "variant" (case-insensitive), url = first header matching `/link|url|source/i`; rows without text dropped; author = header matching `/author|account|handle/i` or `""`).
- Produces `rankCandidates(c: Candidate[], now: Date): Candidate[]`: 7–30-day items first, then by a reaction score (likes + 2·replies + 3·reposts when present), then newer.
- Modifies `startActor(actor, input, runId, maxUsd, maxItems?, automatic = false, opts: {hook?: string; reserve?: 'default' | 'content'} = {})`: `hook` replaces the webhook path (default the existing `/api/webhooks/apify`), `reserve: 'content'` calls `reserve_content_apify_run` instead. Existing callers unchanged.
- Produces (server) `startThreadsCollection(day: string, queries: string[]): Promise<{runId: string; apifyRunId: string} | {refused: string}>` (actor from `threads_actor`; empty → `{refused: 'threads_actor not set'}`; hook `/api/content/apify-hook`), `collectedItems(apifyRunId: string): Promise<{status: 'running'} | {status: 'failed'} | {status: 'done'; items: unknown[]}>`, `loadSheetCandidates(): Promise<Candidate[]>` (`threads_sheet_csv_url` empty → `[]`; 2 MB cap and `text/csv` check like `reddit-form-sync.ts`).

- [ ] **Step 1:** Builder picks the Apify Threads search actor (pay-per-event, so `startActor`'s price check passes); save 5–10 real dataset items from one run into the fixture (no secrets), and write the CSV fixture with headers `Topic,Original post,Link,Our variant (1 word changed)` plus one empty-variant row.
- [ ] **Step 2: Write the failing tests**

```ts
test('parseThreadsItems keeps real fields only', () => {
  const c = parseThreadsItems(items, 'ugc rates', new Date('2026-12-01T12:00:00Z'));
  assert.ok(c.length > 0);
  for (const x of c) { assert.ok(x.text && x.url && x.author); assert.equal(x.origin, 'threads_search'); }
  assert.ok(c.every(x => Object.values(x.metrics).every(Number.isFinite)));
});
test('parseSheetCsv reads the variant column and skips empty rows', () => {
  const c = parseSheetCsv(csv);
  assert.equal(c.length, rowsWithVariant);
  assert.ok(c.every(x => x.origin === 'sheet' && x.text.length > 0));
});
test('rankCandidates prefers 7–30 days', () => { /* one 10-day item outranks a 60-day item with more likes */ });
```

- [ ] **Step 3:** Run `npm test` → FAIL.
- [ ] **Step 4:** Implement the parsers, the `startActor` options and the server fetchers.
- [ ] **Step 5:** Run `npm test` and `npm run typecheck` → PASS.
- [ ] **Step 6:** Commit `feat(content): Threads and sheet sources`.

### Task 4: Writer

**Files:**
- Create: `src/lib/content/writer.ts`
- Test: `tests/content-writer.test.ts`

**Interfaces:**
- Consumes `Candidate`, `threadsTextProblem`.
- Produces `type Draft = {sourceUrl: string; text: string; form: 'question' | 'observation' | 'tip' | 'situation' | 'comparison'}`.
- Produces `writerPrompt(cands: Candidate[], count: number): {system: string; user: string}` (system carries the brief's writing rules verbatim; user lists candidates as numbered JSON with url/text only).
- Produces `writeDrafts(cands: Candidate[], count: number, ai: (system: string, user: string) => Promise<unknown>): Promise<Draft[]>`: one call for `count` drafts; drops drafts whose `sourceUrl` is not among `cands`, whose `form` is unknown, or that fail `threadsTextProblem`; one second call only for the number dropped; never more than two calls.
- Server wiring passes `(s, u) => aiJson(s, u, {model: 'write', temperature: 0.8})`.

- [ ] **Step 1: Write the failing tests** with a fake `ai`:

```ts
test('drops drafts with unknown source or broken rules, retries once', async () => {
  let calls = 0;
  const ai = async () => (++calls === 1
    ? { drafts: [ok(1), { ...ok(2), sourceUrl: 'https://x/unknown' }, { ...ok(3), text: 'link in bio' }] }
    : { drafts: [ok(4), ok(5)] });
  const d = await writeDrafts(cands, 3, ai);
  assert.equal(calls, 2); assert.equal(d.length, 3);
});
test('never more than two calls', async () => {
  let calls = 0; const d = await writeDrafts(cands, 3, async () => (++calls, { drafts: [] }));
  assert.equal(calls, 2); assert.equal(d.length, 0);
});
test('prompt carries the rules', () => {
  const p = writerPrompt(cands, 3);
  assert.match(p.system, /500 characters/); assert.match(p.system, /first person/i);
});
```

- [ ] **Step 2:** Run `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(content): Threads writer with rule checks`.

### Task 5: Assignment against history (pure)

**Files:**
- Create: `src/lib/content/assign.ts`
- Test: `tests/content-assign.test.ts`

**Interfaces:**
- Consumes `Draft`, `Candidate`, `isNearRepeat`.
- Produces `type HistoryPost = {accountId: string; day: string; text: string; sourceUrl: string | null}`, `type Slot = {accountId: string; handle: string}`.
- Produces `assign(day: string, slots: Slot[], drafts: Draft[], cands: Candidate[], history: HistoryPost[]): {assigned: {slot: Slot; draft: Draft}[]; skipped: {slot: Slot; reason: string}[]}` applying, in order: drop drafts near-repeating another draft in this batch (keep the first); drop drafts whose source was used in the last 90 days; cap 2 per author; per slot pick the first draft that does not near-repeat any of that account's posts in the last 30 days and was never that account's text; unassigned slots → `skipped` with `'not enough unique material'`.

- [ ] **Step 1: Write the failing tests**: `batch texts are unique`, `source within 90 days is not reused`, `two per author max`, `account's 30-day idea is not repeated`, `fewer drafts than slots skips the rest` (3 slots, 2 drafts → 2 assigned, 1 skipped with that reason).
- [ ] **Step 2:** Run `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(content): assign drafts to accounts with repeat windows`.

### Task 6: The batch state machine (pure, injected deps)

**Files:**
- Create: `src/lib/content/batch.ts`
- Modify: `src/lib/farm-contract.ts` (add `validateThreadsPost`)
- Test: `tests/content-batch.test.ts`

**Interfaces:**
- Consumes everything above.
- Produces `validateThreadsPost(input: unknown, accounts: FarmAccount[]): {external_id: string; account_id: string; text: string}` (Threads account in `warming|ready|live`; `threadsTextProblem` null; id regex as `validatePost`).
- Produces `type BatchDeps = { now(): Date; settings(): Promise<{enabled: boolean; hourNy: number}>; claim(day: string, leaseMs: number): Promise<Batch | null> /* creates if missing; null if leased */; save(b: Batch): Promise<void>; accounts(): Promise<FarmAccount[]>; history(sinceDay: string): Promise<HistoryPost[]> /* content_posts since that day plus FARM `GET /posts?limit=50&offset=0` Threads posts mapped by created_at's New York day */; startCollection(day: string, queries: string[]): Promise<{apifyRunId: string} | {refused: string}>; collected(apifyRunId: string): Promise<'running' | 'failed' | unknown[]>; sheet(): Promise<Candidate[]>; saveSources(day: string, c: Candidate[]): Promise<void>; sources(day: string): Promise<Candidate[]>; write(c: Candidate[], n: number): Promise<Draft[]>; posts(day: string): Promise<ContentPost[]>; savePost(p: ContentPost): Promise<void>; submit(body: {external_id: string; account_id: string; text: string}): Promise<{state: string}>; find(externalId: string): Promise<{state: string} | null> }`.
- Produces `type Batch = {day: string; state: 'collecting' | 'writing' | 'submitting' | 'done'; apifyRunId: string | null; queries: string[]; note: string | null}`, `type ContentPost = {externalId: string; day: string; accountId: string; handle: string; sourceUrl: string | null; text: string; form: string; state: string; error: string | null}`.
- Produces `advance(deps: BatchDeps, opts?: {force?: boolean}): Promise<{day: string; state: string; did: string}>`. Behaviour:
  - not enabled (and not `force`) or before `hourNy` New York → `did: 'idle'`, no claim.
  - `claim` null → `did: 'leased'`.
  - `collecting`: no run yet → `pickQueries`, `startCollection` (refused → note it, go `writing`); run `'running'` → stay; `'failed'` or items → save parsed sources (+ `sheet()`), go `writing`.
  - `writing`: slots = eligible Threads accounts without a `content_posts` row for the day and without a FARM post for the day in history; `write(rankCandidates(sources), min(2 × slots, sources))`; `assign`; save `prepared` and `skipped` rows; go `submitting`.
  - `submitting`: at most 6 posts per call; `uncertain`/`sending` → `find` first (found → take its state; not found → resend same body); `prepared` → save `sending`, then `submit`; ok → `awaiting_approval`; `FarmHttpError` 409/422 → `skipped` with the message; other error → `uncertain`. None left → `done`.
- `submit`'s server wiring is `farmRequest('/posts', 'POST', body)`; `find` is `farmRequest('/posts/' + id)` with 404 → null.

- [ ] **Step 1: Write the failing tests** with in-memory fakes: `idle when disabled`, `idle before the hour`, `lease blocks a second tick`, `collection failure falls back` (refused → sheet sources used; zero sources → all slots `skipped`), `full happy path ends done with N awaiting_approval and N distinct external_ids`, `uncertain is reconciled before resend` (first submit throws a network error → `uncertain`; next call: `find` returns `{state:'awaiting_approval'}` → no second `submit`), `409 skips`, `six per call`, `already-posted account gets no slot`.
- [ ] **Step 2:** Run `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test` and `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(content): daily batch state machine`.

### Task 7: Server wiring, routes and the Threads page

**Files:**
- Create: `src/lib/content/deps-server.ts` (`server-only`: `BatchDeps` over `db`, settings, `startThreadsCollection`, `collectedItems`, `loadSheetCandidates`, `aiJson`, `farmRequest`; `claim` = `insert … on conflict do nothing` then `update content_batches set lease_until = now()+lease where day = $1 and (lease_until is null or lease_until < now()) returning *`)
- Create: `src/app/api/content/tick/route.ts` (GET/POST; `?token=` checked with `timingSafeEqual` against `createHmac('sha256', SESSION_SECRET).update('content-tick')` first 32 hex; calls `advance`; `maxDuration = 120`)
- Create: `src/app/api/content/apify-hook/route.ts` (token as `runToken`; returns 200 and calls `advance` once; never throws to Apify)
- Create: `src/app/api/content/batch/route.ts` (session + same-origin like `api/farm/plans`; `GET` = last 14 days of batches + posts; `POST {action: 'build_now', confirmed: true}` = `advance(deps, {force: true})`)
- Create: `src/components/ThreadsDailyBatch.tsx`
- Modify: `src/app/social/[platform]/page.tsx` (Threads `posting` tab renders `ThreadsDailyBatch`; tag "FARM · ежедневная партия"), the Settings page writes `content_cron_url` the way it writes `cron_url`
- Modify: `docs/REDDIT_FARM.md` → section "Threads daily batch" (what runs, when, limits, how to turn off: `content_batch_enabled = false`; rollback: `cron.unschedule('content-batch')`)

**Interfaces:**
- Consumes `advance`, `BatchDeps`.
- The page shows per day: state, queries, sources count, and a table of posts (account handle, text, source link, state in Russian via `postStates` plus `prepared: 'Подготовлен'`, `skipped: 'Пропущен'`, `sending: 'Отправляется'`), skipped reasons, a link to `https://farm.promy.io/approvals`, and a «Собрать партию сейчас» button with a confirm.

- [ ] **Step 1:** Implement deps and the three routes.
- [ ] **Step 2:** Implement the component and page change.
- [ ] **Step 3:** Run `npm test`, `npm run typecheck`, `npm run build` → all pass.
- [ ] **Step 4:** Local check with `npm run dev` against a development Supabase and **no** FARM/Apify/OpenAI credentials: the Threads posting tab renders, «Собрать партию сейчас» shows the explicit configuration error, nothing is sent.
- [ ] **Step 5:** Commit `feat(content): daily Threads batch routes and page`.

### Task 8: Hand-off (no production writes)

- [ ] **Step 1:** Push the branch to a fork or the repo (human), open one PR with the spec, plan and a test summary.
- [ ] **Step 2:** In the PR body, list what the repo owner does after merge: apply the migration; set `threads_actor`; publish the "Adjacent topics (Threads)" tab as CSV and paste the link into `threads_sheet_csv_url`; open Settings once (writes `content_cron_url`); press «Собрать партию сейчас» once and read the result in FARM approvals before setting `content_batch_enabled = true`; stop the browser agent.
