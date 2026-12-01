# Daily FARM content batch — design

Date: 2026-12-01. Status: draft for owner review (answers of 2026-12-01 included).

## Intent

Today a browser agent prepares the daily Threads and Reddit posts by hand. It reads the team
sheet, searches Threads and Reddit, writes one text per account, types them into FARM's
`/compose-text` page and sends them to approval. The owner wants this to happen on its own once
a day, so the only human step left is approving each post in FARM (`farm.promy.io/approvals`).
A post without a time goes out right after approval, which FARM already does.

## Goals

- Once a day, for the target day (America/New_York), build a batch: one Threads text per eligible
  Threads account, and one Reddit post per eligible Reddit account, each in a different subreddit.
- Collect sources, write the posts, check for repeats against our own history, and submit each
  post to FARM through the partner API, where it waits as `awaiting_approval`.
- Keep a full history: source → account → final post → FARM external id → FARM state, so later
  days do not repeat sources, ideas, images or subreddits.
- Show the batch in the CRM (what was found, what was submitted, what was skipped and why).

## Non-goals

- Approving, publishing, scheduling times, or anything FARM's human approval does.
- Comments, votes, follows, messages to authors or moderators.
- Warm-up programs, account settings, subreddit lists on FARM accounts.
- Driving a browser or a phone. No `/compose-text` page; the partner API only.

## Anti-goals (a failure even if it "works")

- A post that claims someone else's art, income, deals, clients or life as our account's.
- Someone else's art posted in a subreddit that does not allow reposts, or without the credit the
  subreddit requires, or with signatures/watermarks removed, or NSFW, or AI art where banned.
- The same text, idea, source or image reused (see Repeats), or a batch padded with weak or
  repeated material to reach one post per account. A smaller batch is correct.
- A post submitted twice to FARM because of a retry.

## Constraints (measured 2026-12-01)

CRM (`Promy-28/influence-crm`): Next.js on Vercel, Supabase, OpenAI through `src/lib/ai.ts`
(`aiJson`, models from settings), Apify with a $2/day cap (migration
`20261130160000_apify_daily_budget.sql`), a minute scheduler (Supabase `pg_cron` → `/api/cron`),
encrypted `promy_bot_records` with CAS, and a FARM adapter (`src/lib/farm-server.ts`,
`farm-plans.ts`) that already submits Reddit posts idempotently by `external_id`. It does not
handle Threads or images today.

FARM partner API (`docs/partner-api.md` in promy-farm):
- `GET /accounts` (platform, handle, status; only `warming`/`ready`/`live` take posts).
- `POST /images` (bytes) or `POST /images/url` (public https, no redirects, 30 s) → `image_id`.
- `POST /posts` idempotent on `external_id`; Reddit needs `title` (≤300) and `subreddit`,
  optional `flair` (prefix match); Threads text only. 60 requests/minute.
- `GET /posts?state=&limit=50` and `GET /posts/{external_id}`: only a recent subset, so the CRM
  must keep its own history for repeat checks.
- **FARM refuses a Reddit post containing a link.** A subreddit that requires a source link in
  the post cannot be used.
- FARM gates Reddit by account age/karma (14 warm days + 20 karma by default): a post below it
  is accepted but carries a warning and needs a double confirmation in the panel.

**FARM gaps this design depends on:**
1. **Reddit image posts are not built on FARM.** The partner API stores `image_id` on a Reddit
   post, but the phone flow (`agent/flows/reddit_post.py`) types only title and body. Until FARM
   builds and rehearses image posting on a phone, Reddit posts in this batch must be text-only,
   or image posts must be held back (see Phasing).
2. Threads posts from the partner API work today (text). Reddit text posts publish since
   2026-11-20 (FARM #559); the partner doc's line "Reddit posts are not published yet" is stale.

## Approaches considered

- **A. Daily batch inside the CRM (chosen).** A once-a-day job in the CRM collects, writes,
  dedupes and submits through the partner API. Reuses the CRM's models, Apify, scheduler, storage
  and FARM adapter; FARM stays free of content logic.
- B. Build it into the FARM hub. Would put scraping, Apify keys and content rules into FARM, and
  every content tweak becomes a FARM deploy. Rejected.
- C. Keep the browser agent and run it on a timer. Cheapest, but fragile, and its checks still
  depend on an agent reading pages. Rejected.

## Decided

- Approach A, in this repo.
- **Subreddits are a fixed, person-checked list.** A person reads each subreddit's rules once and
  records, per subreddit: reposts of others' art allowed (yes/no), credit format (e.g. "artist
  name in title"), required flair, theme days, format allowed (image/text), AI rule, and the date
  checked. Only subreddits marked "reposts allowed" and "no link required" are used for others'
  art. The job never decides from the model that a subreddit allows reposts.
- The pool is the 26 subreddits in the brief, plus the sheet's Subreddits tab; nothing outside it.
- Approval and publishing stay in FARM.

## Design

### Trigger
A new pg_cron entry (migration) calls a token-protected route once a day, e.g. 06:00
America/New_York, which builds the batch for that day. A manual "Build today's batch" button on
`/social/...` does the same. One batch per target day: a second run for the same day only fills
accounts that have no post yet.

### Steps
1. **Accounts.** Read `GET /accounts`; Threads = `platform: threads`, Reddit = `platform: reddit`;
   keep only `warming`/`ready`/`live`.
2. **History.** Load the CRM's own batch history, plus `GET /posts` (recent) to refresh states of
   earlier submissions by `external_id`.
3. **Collect Threads sources.** Pick today's query group by rotation (the brief's groups:
   UGC, brand deals, creator life, platforms, adjacent, Russian-language), skipping queries used
   in the last N days. Fetch posts from the last 7–30 days (90 if short) through an Apify Threads
   search actor, plus unused rows of the sheet tab "Adjacent topics (Threads)". Target at least
   2× the number of Threads accounts. Store each candidate with its real visible numbers only.
4. **Collect Reddit sources.** For each subreddit in today's rotation, read Top (week, month) and
   Hot through Reddit's API (an app-only read-only OAuth client) with the per-subreddit query
   terms from the brief. Keep SFW image posts with a known author; record the author's primary
   source when the post links one.
5. **Write Threads posts** (OpenAI `model_write`, JSON out): one per account, English, ≤500
   characters, keeps the idea not the wording; first-person claims become a question or neutral
   take; no links, mentions, promises of earnings, or "7 steps below" without the steps. Vary the
   form (question, observation, tip, situation, comparison).
6. **Write Reddit posts:** title (≤300) with the credit the subreddit requires (never "my art"/
   "by me"/OC), body if the subreddit wants one, flair from the subreddit list.
7. **Check every post** in code, not by the model: length limits, no URL, banned phrases, exact
   and near repeats (normalised text compare + embedding similarity), the repeat windows below,
   one account/one subreddit/one image per batch, ≤2 materials per author per batch. A post that
   fails is dropped, not rewritten in a loop (one rewrite attempt at most).
8. **Submit** each post with `POST /posts` and a stable `external_id`
   (`daily:<date>:<platform>:<account_id>`), no `scheduled_at`. Save the record before the call
   and after; on an unclear result read `GET /posts/{external_id}` before any retry (the pattern
   `runFarmPlan` already uses).
9. **Record** the result per post: submitted (`awaiting_approval`) or skipped with the reason.
   Later runs refresh states from FARM; only `delivered` counts as published.

### Repeats (from the brief)
- Threads: unique texts in a batch; an account never gets a text it had; emoji/punctuation/one
  word changed is still a repeat; same idea to the same account not within 30 days.
- Reddit: one account → one post → one subreddit per batch; a subreddit at most once per batch; an
  image in at most one subreddit per batch; the same subreddit for the same account not within 7
  days; a work already posted in the target subreddit is not reposted there (search by author,
  title, character; image hash when available — the check is text-based unless an image hash is
  available, and the CRM says so).
- Any source: not reused within 90 days.

### Storage
New Supabase tables (migration): `content_sources`, `content_batches`, `content_posts`
(external_id unique, account, platform, subreddit, source_id, text, title, flair, image ref,
state, error, timestamps), `subreddit_rules` (the person-checked list). The Google Sheet stays a
read-only input; this design does not write the "Posting history" / "Daily plan" tabs.

### CRM page
A "Daily batch" view: per day, sources found, posts submitted with their FARM state, posts
skipped with the reason; and a "Subreddit rules" editor for the fixed list (with "checked on"
dates).

### Phasing (owner, 2026-12-01)
1. **Threads only**: collect, write, dedupe, submit, history, page. Works with FARM today.
2. **Reddit**, art reposts with image and credit, only after FARM ships Reddit image posting on
   the phone (a promy-farm change plus a phone rehearsal). No text-only Reddit stopgap.

### The old route
When the batch ships, the browser agent stops preparing daily posts (owner, 2026-12-01). Hand
posts stay possible as rare exceptions; the batch skips an account that already has a FARM post
for the target day in `GET /posts`.

## Inputs

- **The brief** is the browser agent's prompt (2026-12-01): its query groups, the 26-subreddit
  pool with per-subreddit search terms, the Threads writing rules and the repeat windows are
  copied into `docs/DAILY_CONTENT_BRIEF.md` in this repo as part of the first PR, and seeded into
  settings / `subreddit_rules` from there.
- **The sheet** is `1P-9vrRAypXLEekMWTnqx85qxwwISUBl6clQYE5sB_aI` (tabs "Adjacent topics
  (Threads)" gid 983254166, "Posts", "Reddit posts", "Subreddits"). Builder's call: read it as a
  CSV export like the CRM's existing form sheet if it is link-readable, otherwise through a Google
  service account added as a viewer; a row's key is its tab + source link (or text hash).
- **Query rotation window:** a query is not reused within 3 days (my call).
- **Reddit collection:** Reddit's API if an app-only client can be obtained; otherwise an Apify
  Reddit actor under its own daily cap (builder's call, record which).

## Left to the builder
- Which Apify Threads actor (within the existing $2/day cap, or a separate cap for this job).
- Similarity method and thresholds for "near repeat".
- Exact table columns, page layout, and run time of day.
- Prompt wording.

## Open questions
- FARM image posting for Reddit: built in promy-farm; timing is the FARM owner's.
