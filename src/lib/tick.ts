import "server-only";
import {runRedditAutopost} from "./reddit-autopost";
import {runRedditAutoOutreach} from './reddit-auto-outreach';
import { createHmac } from "node:crypto";
import { db, log } from "./db";
import { getSettings, setSetting } from "./settings";
import { getRun } from "./apify";
import { finishRun, linesForApproved, pipelineState, resolveBioLinks, scoreCreators, startDiscovery, startProfiles } from "./sourcing";
import { mailboxHealth, pushLeads, syncAnalytics, syncArms } from "./instantly";
import { sendApifyAutopilot } from "./draft-workspace";
import { retryUnlabeled, sendDue } from "./replies";
import { digest, pingEvent } from "./notify";
import { monthSpend } from "./sourcing";
import { searchDays } from "./settings";

export const tickToken = () => createHmac("sha256", process.env.SESSION_SECRET!).update("tick").digest("hex").slice(0, 32);

// Every 5 minutes: keep the pipeline full from search to send, one bounded step at a time.
export async function tick() {
  const t0 = Date.now(); const out: Record<string, unknown> = {};
  const s = await getSettings();
  const step = async (name: string, fn: () => Promise<unknown>) => {
    if (Date.now() - t0 > 45000) { out[name] = "отложено"; return; }
    // Trace which step is running, so a tick cut off by the 60s limit shows where it hung.
    await setSetting("tick_progress", { step: name, at: new Date().toISOString(), since_start_ms: Date.now() - t0 }).catch(() => undefined);
    const s0 = Date.now();
    try { out[name] = await fn(); if (Date.now() - s0 > 15000) await log("tick_slow", `${name}: ${Math.round((Date.now() - s0) / 1000)}с`, null, null, "Автоматика"); } catch (e) { out[name] = String(e).slice(0, 200); await log("tick_failed", `${name}: ${String(e).slice(0, 250)}`, null, null, "Автоматика"); }
  };

  await step("apify_auto_replies", sendApifyAutopilot);
  await step("reddit_auto_outreach", runRedditAutoOutreach);
  await step("reddit_autopost", runRedditAutopost);
  await step("stale_runs", async () => {
    const { data } = await db.from("runs").select("id,apify_run_id,started_at").eq("status", "running").lt("started_at", new Date(Date.now() - 15 * 6e4).toISOString());
    let n = 0;
    for (const r of data ?? []) {
      if (!r.apify_run_id) { await db.from("runs").update({ status: "failed", error: "Не стартовал", finished_at: new Date().toISOString() }).eq("id", r.id); continue; }
      const a = await getRun(r.apify_run_id);
      if (!["READY", "RUNNING"].includes(a.status)) { await finishRun(r.id, a); n++; }
      else if (Date.now() - new Date(r.started_at).getTime() > 3 * 36e5) { await db.from("runs").update({ status: "failed", error: "Дольше 3 часов", finished_at: new Date().toISOString() }).eq("id", r.id); }
    }
    return n;
  });

  if (s.apify_key && s.search_mode !== "off" && s.apify_month_budget > 0) {
    // Days follow New York time, the same clock as the Apify budget ledger.
    const nyDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
    const nyDow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date()));
    await step("discover", async () => {
      if (s.search_mode === "weekly") {
        const days = searchDays(s);
        if (!days.includes(nyDow)) return "сегодня не день поиска";
        const st = await pipelineState(s);
        // Enough creators to last until the next search day, plus one.
        const next = days.map((d) => ((d - nyDow + 7) % 7) || 7).sort((a, b) => a - b)[0];
        const target = Math.min(next, s.send_weekends ? 7 : 5) + 1;
        if (st.daysCovered >= target || st.inQueue > s.profile_batch * 2) return { enough: Math.round(st.daysCovered * 10) / 10, target };
        const { data: running } = await db.from("runs").select("platform").eq("status", "running").eq("stage", "discover");
        const busy = new Set((running ?? []).map((r) => r.platform));
        const { data: last } = await db.from("runs").select("platform").eq("stage", "discover").order("started_at", { ascending: false }).limit(1).maybeSingle();
        const order = s.platforms.filter((p) => !busy.has(p)) as ("tiktok" | "instagram")[];
        if (order.length > 1 && order[0] === last?.platform) order.push(order.shift()!);
        return order[0] ? startDiscovery(order[0], s, { gapMin: 30 }) : "уже идёт";
      }
      // "auto": one small run a day.
      const platform = s.platforms.includes("instagram") ? "instagram" : s.platforms.includes("tiktok") ? "tiktok" : null;
      if (!platform) return "Нет площадки для поиска";
      const { data, error } = await db.from("apify_daily_budget").select("auto_reserved, reserved_cents").eq("budget_day", nyDay).maybeSingle();
      if (error) throw new Error("Не удалось проверить суточный бюджет Apify");
      if (data?.auto_reserved || (data?.reserved_cents ?? 0) > 100) return "Автосбор на сегодня завершён";
      return startDiscovery(platform, s, { automatic: true });
    });
    // Without the profile check, discovered accounts never become creators: bio, email and fresh posts come from here.
    await step("profiles", async () => {
      // Don't knock on a closed door every 5 minutes: if today's Apify cap can't fit even the smallest run, wait for the next day.
      const { data: b } = await db.from("apify_daily_budget").select("reserved_cents").eq("budget_day", nyDay).maybeSingle();
      const searchDay = s.search_mode === "weekly" && searchDays(s).includes(nyDow);
      const capCents = Math.round((searchDay ? s.apify_search_day_cap : s.apify_daily_cap) * 100);
      if ((b?.reserved_cents ?? 0) + 50 > capCents) return "дневной лимит Apify исчерпан, проверка профилей завтра";
      const res: Record<string, unknown> = {};
      for (const p of s.platforms as ("tiktok" | "instagram")[]) {
        const { count: running } = await db.from("runs").select("id", { count: "exact", head: true }).eq("status", "running").eq("stage", "profile").eq("platform", p);
        if (running) continue;
        const { data: q } = await db.from("profile_queue").select("created_at").eq("platform", p).eq("status", "new").order("created_at").limit(Math.ceil(s.profile_batch / 3));
        if (!q?.length) continue;
        if (q.length < Math.ceil(s.profile_batch / 3) && Date.now() - new Date(q[0].created_at).getTime() < 30 * 6e4) continue;
        res[p] = await startProfiles(p, s).catch((e) => String(e).slice(0, 160));
      }
      return res;
    });
  }
  await step("bio_links", () => resolveBioLinks(8));
  if (s.openai_key) await step("score", () => scoreCreators(16));
  if (s.instantly_key) {
    await step("sync_arms", () => syncArms());
    if (s.openai_key) await step("lines", () => linesForApproved(12));
    await step("push", () => pushLeads());
    await step("autopilot", () => sendDue());
    await step("relabel", () => retryUnlabeled());
    if (!s.last_analytics_at || Date.now() - new Date(s.last_analytics_at).getTime() > 55 * 6e4) {
      await step("analytics", () => syncAnalytics());
      await step("mailboxes", () => mailboxHealth(true));
    }
  }
  await step("alerts", async () => {
    if (!s.tg_token || !s.tg_chat) return "Telegram не подключён";
    const now = new Date(); const wawDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(now);
    const wawHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", hour12: false }).format(now));
    const out: string[] = [];
    const month = wawDay.slice(0, 7); const spend = await monthSpend();
    if (spend >= s.apify_month_budget * 0.9 && s.budget_alert_month !== month) { await pingEvent("Apify: бюджет почти исчерпан", `Потрачено $${spend.toFixed(0)} из $${s.apify_month_budget} за месяц`); await setSetting("budget_alert_month", month); out.push("budget"); }
    // Daily summary at 18:00 Warsaw, when the US day is starting.
    if (wawHour >= 18 && s.last_digest !== wawDay) {
      const since = new Date(now.getTime() - 864e5).toISOString();
      const c = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
      const [sent, replies, auto, human, registered, profiles, approvedReady] = await Promise.all([
        c(db.from("events").select("id", { count: "exact", head: true }).eq("type", "sent").gte("at", since)),
        c(db.from("events").select("id", { count: "exact", head: true }).eq("type", "replied").gte("at", since)),
        c(db.from("drafts").select("id", { count: "exact", head: true }).eq("status", "sent").eq("decided_by", "Автопилот").gte("decided_at", since)),
        c(db.from("creators").select("id", { count: "exact", head: true }).eq("needs_human", true)),
        c(db.from("events").select("id", { count: "exact", head: true }).eq("type", "registered").gte("at", since)),
        c(db.from("events").select("id", { count: "exact", head: true }).eq("type", "profile_done").gte("at", since)),
        c(db.from("creators").select("id", { count: "exact", head: true }).eq("review_status", "approved").is("queued_at", null).eq("do_not_contact", false)),
      ]);
      await digest({ sent, replies, auto, human, registered, profiles, approvedReady }); await setSetting("last_digest", wawDay); out.push("digest");
    }
    return out;
  });
  await setSetting("last_tick_at", new Date().toISOString());
  return { ms: Date.now() - t0, ...out };
}
