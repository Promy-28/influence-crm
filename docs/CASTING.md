# Casting (look-based collection)

First brief: **joi** — attractive, sexy women ~20–35 (any hair color) and rugged / "redneck" men, US, live, email in bio. 600 total by default (400 / 200).
Nothing here is emailed: rows live only in `casting_creators` and never reach `creators`, Instantly or drafts.

Pipeline (one bounded step per 5-minute tick, after all outreach steps):
1. Seeds from the brief are profile-checked first; hashtags they repeat become extra queries (`settings.casting_learned`).
2. Discovery: one query per run (TikTok hashtag/search or IG hashtag, 100 rows). The segment furthest from its target goes first. Queries with two runs and no match rest a week.
3. Profile check (`castingCheck`): email, public, posted ≤30 days, 1K–50K followers (settings.casting_max_followers), US, English. No "UGC in bio" rule.
4. Look check: avatar + up to 4 covers are copied to the private `casting` storage bucket (CDN links expire) and sent once to `model_fast` (gpt-4o-mini, low detail). Match = segment found, age_min ≥ 20, score ≥ 60 (`lookVerdict`).

Budget: own ceiling `settings.casting_budget_usd` (default $250, whole campaign) enforced in `reserve_casting_apify_run`; separate from the outreach day caps but the Apify account limit is shared. After an Apify/budget refusal the tick waits 2 hours.

UI: `/casting` (tabs, shortlist, CSV export `/api/casting/export?seg=blonde_woman|rugged_man|all[&only=shortlist]`). Pause: `settings.casting_paused_until`; off: `casting_active = ""`.
Rollback: set `casting_active` to "" (stops all casting work); tables can be dropped without touching outreach data.

Schedule: own pg_cron job `influence_casting` (every minute) calls `/api/cron/casting?token=<tick token>`; it is not part of the main tick, so outreach never waits for it.

## Outreach Apify spend (Dec 25)
`reserve_apify_run` now also refuses any run once this month's real outreach run cost (`runs.cost_usd`, running runs counted at $3) plus the new run would pass `settings.apify_month_budget`. Search runs on `search_weekday` and optional `search_weekday2` (-1 = none). The tick writes `settings.tick_progress` before each step and logs `tick_slow` for steps over 15 s.
