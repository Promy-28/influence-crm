# Reddit Posting / FARM

Owner workspace: `/social/reddit`. Separate from Reddit/form creators and email campaigns. No new provider, subscription, scheduler, or model is added.

## UI

- Posting: one account/community/title/body, exact-text confirmation, then submission to the FARM human approval queue. This is not approval to publish. External IDs deduplicate the exact same request.
- Warmup: actual account state, device/profile, start date, shared program, current ranges and calibrated actions. The editor proposes on/off changes only; it preserves all existing ranges and omits Threads entirely. A human must activate the proposal in FARM.
- Comments: capability explanation. The API does not expose individual comment text submission, thread reading, or a comment inbox. FARM's director selects comments on-device. Do not invent these capabilities.

## Server contract

User-supplied partner OpenAPI/guide received 2026-11-20. Fixed base `https://farm.promy.io/api/v1/partner`; Cloudflare service-token pair plus separate Bearer partner token. Credentials remain server-only. Reads: accounts, last 50 cross-platform post records (UI filters Reddit), programs and program details. The queue is explicitly a recent subset, not a total history count.

Normal owner session is required for both API methods; mutations additionally require same Origin and an explicit confirmation. Request timeout 15 seconds; redirects are never followed; credential headers and upstream bodies are not logged or returned. Errors distinguish access, token, conflict, validation, and 429. No automatic write retries. Cached reads use 600-second revalidation; there is no continuous polling. Partner global limit is 60 requests/minute; 429 asks the user to respect Retry-After.

Post payload is persisted in existing encrypted `promy_bot_records` under `farm:post:<external_id>` before mutation. Same ID + same body may be retried using provider-supported idempotency; changed body is refused. A warmup proposal is locked under `farm:proposal:<request_id>` before mutation, never retried automatically, because proposal creation has no documented idempotency guarantee. Ambiguous results must be reconciled in FARM. Concurrent record writes use the existing CAS mechanism. No schema migration.

No program assignment, subreddit-list mutation, cancellation, image upload, automatic engagement schedule, API approval, or direct publish endpoint is exposed in this release. Other-platform settings are not changed. Adding credentials does not start any action.

## Runtime configuration and acceptance

Use the four FARM variables in CONFIGURATION.md in this Vercel project's Production environment. Local `.env.local` does not configure Vercel. Preview must use isolated credentials. Missing production values show an explicit configuration error rather than fake account data.

Read-only provider checks succeeded 2026-11-20: 25 total accounts, 5 Reddit (4 warming, 1 needs_human), 9 programs, no posts. No real post or warmup proposal was submitted by development tests. A safe real write acceptance test still needs an owner-chosen account and exact post/proposal approval.

Provider docs state Reddit delivery still depends on phone composer rehearsal. Only `delivered` is publication; approval/queued/uncertain are separate states. Confirm actual phone capability with FARM maintainer before expecting live posting.

Rollback: redeploy the previous CRM release. Code rollback does not retract an accepted FARM request or disable existing farm programs. Reconcile and cancel on FARM if required.

## Batch posting and finite daily schedules

The posting composer supports selecting all eligible Reddit accounts or individual accounts; blocked accounts remain visible and link to FARM's human-task queue. Statuses have Russian labels. `needs_human` cannot be cleared by the partner API; investigate the actual task and resolve the underlying account restriction, not just the UI label.

Four owner-provided communities are presets: Ugc_forhire, UGCs, UGCSideHustle, techugc. This records owner approval, not a claim that we independently verified current moderator rules. BrandsCreators and UGCconnect are explicitly labelled candidates with evidence/rules links. Readable community sidebars inspected 2026-11-20: BrandsCreators bans advertising/excessive promotion; UGCconnect requires moderator preapproval before platforms recruit to their service, while own-brand paid gigs need proper flair, pay, deliverables and countries. These are not blanket-approved promotion targets. UGCcreators is excluded from standalone presets: its moderator instructions require opportunities inside the weekly thread, not standalone posts. Rule confirmation is required before batch submission; no claim of automated rule compliance.

A finite plan contains at most 30 exact posts, optionally scheduled on consecutive calendar days in the browser's displayed timezone. Each account/day has an individually editable row before save. The user can save without sending, then review every exact text/time and confirm transmission to FARM once. Server validates current account eligibility, content limits, future ISO schedule and within-plan duplicate target/time. Every item has a stable per-plan external_id. FARM still requires its own human approval; there is no partner approve/publish-now endpoint. After all future posts are accepted and approved, FARM handles the dates without this PC, new cron, subscription or model. Recurring generation/recycling is not enabled.

Plans persist encrypted through existing promy_bot_records (`farm:plan:<id>`; last-ten index `farm:plan_index`). No schema change. Save does not authorize a run. Authenticated same-origin POST with explicit confirmation starts a plan, in six-item bounded chunks, serially advanced by the review page; accepted items are skipped. Keep the page open until transfer finishes; if it closes early, resume the saved plan. Daily delivery after complete transfer uses FARM, not the browser.

CAS lease prevents concurrent submissions; the server saves before contacting FARM and after each result. On uncertain acceptance the batch stops, and a later explicit resume reads `/posts/<external_id>` before any retry, including when the scheduled date passed. Missing, expired schedules are not silently moved to now. Duplicate retries preserve exact provider payload. A partial/error plan stays visible; no automatic retry loop or new ID is used. Plans are immutable after saving; edits require a new reviewed plan. Prior accepted FARM posts must be managed in FARM, not assumed cancelled by a new plan.

Fixture tests exercise 30 items in five chunks, no duplicate accepted sends, CAS conflicts, fresh account restrictions, ambiguous acceptance reconciliation and missed schedules. Real publishing and warmup mutations are not development tests.

## Threads daily batch

What runs: once per New York day, `content-batch` (pg_cron, every five minutes, calling `/api/content/tick?token=...` through `content_cron_url`) advances one batch: collect sources (one Apify run, at most `content_apify_cents`, plus the optional sheet), write drafts with the model, assign one text per eligible Threads account (FARM status warming, ready or live, and not `can_post: false`; an account FARM marks as unable to post gets no row and costs no model call — a missing field counts as postable), and submit each to FARM with `external_id = daily:<day>:threads:<account_id>`. Nothing is approved or published here; FARM's human approval stays. No `scheduled_at` is sent.

When: only when `content_batch_enabled` is true and the New York hour is at least `content_batch_hour_ny`. While it is false the cron function returns without calling the app, and the button answers "Партия выключена". `content_cron_url` is written by the Settings page ("connect all" / launch); until then the cron job does nothing. The Apify completion hook (`/api/content/apify-hook`) only wakes the same step early.

Before turning it on: FARM's partner API lists only posts created through the partner API, so posts typed by hand (or by the browser agent) into FARM's `/compose-text` are invisible to the batch, which would give those accounts a second post that day. Stop the browser agent before setting `content_batch_enabled` to true.

Settings are not on the Settings page yet; set them with SQL in the `settings` table (keys `content_batch_enabled`, `content_batch_hour_ny`, `threads_actor`, `threads_sheet_csv_url`, `content_apify_cents`), for example `update settings set value = 'true'::jsonb where key = 'content_batch_enabled';`.

Try it: set `content_batch_enabled` to true, press «Собрать партию сейчас» (Threads, tab "Постинг"; each press runs one step), then check https://farm.promy.io/approvals. Stop: set `content_batch_enabled` to false.

Sources are kept by URL and reused for 14 days; a source seen again refreshes its day, text and metrics. A broken optional sheet only adds a note. If the writer was interrupted after the model call, the day's open slots stay skipped with "writer interrupted" instead of paying for a second call. Each step also re-reads up to 10 open posts of the last 7 days from FARM and stores their current state (read only, never resent).

Limits: texts are 1-500 characters, English, no link, mention, earnings figure or promotion ("launching soon", waitlist, sign up, use code, giveaway, "DM for", "check out our"); drafts with the same first four words as an earlier kept draft are dropped; no repeats inside a batch, per account, per source (90 days) or per idea (30 days); at most two sources per author. Fewer good drafts than accounts gives a smaller batch, and the remaining accounts show a skipped row with the reason. One Apify run per day, inside the 200-cent daily total. A five-minute lease stops two ticks working on the same day; an uncertain FARM answer is checked with `GET /posts/<external_id>` before any resend.

Page: Threads, tab "Постинг" shows the last 14 days (state, queries, sources, posts with FARM state, skip reasons) and "Собрать партию сейчас", which asks for confirmation and runs one step with the time gate lifted.

Turn off: set `content_batch_enabled` to false. Rollback: `select cron.unschedule('content-batch')`; posts already submitted must be managed in FARM.

## Optional direct Reddit posting

The existing five-minute Hub tick also checks the three-day schedule for the approved hiring text. This route uses the Reddit Data API independently of FARM. It preserves the form link and activates only with `REDDIT_AUTOPUBLISH_ENABLED=true` and an approved Reddit OAuth application, a posting account's refresh token with `submit` scope, and the required Reddit user agent. Store credentials server-side in Vercel. Set `REDDIT_POST_FLAIR_IDS` to a JSON map from community name to its actual Hiring flair UUID, only for communities where automated recruiting posts at this cadence are permitted.

After the provider returns a post link, the next submission to that community is due 72 hours later. A failed or uncertain submission pauses that community for reconciliation in Reddit. Inspect the tick and `_reddit_autopost:<subreddit>` record. Reconcile a post from its account history before clearing any claim. Disable `REDDIT_AUTOPUBLISH_ENABLED` and redeploy to stop future submissions.
