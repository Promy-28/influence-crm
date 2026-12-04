import "server-only";
import { createHmac } from "node:crypto";
import { db, log } from "./db";
import { getSettings, setSetting } from "./settings";
import { getRun } from "./apify";
import { finishRun, resolveBioLinks, scoreCreators, startDiscovery } from "./sourcing";
import { mailboxHealth, pushLeads, syncAnalytics, syncArms } from "./instantly";
import { retryUnlabeled, sendDue } from "./replies";
import { digest, pingEvent } from "./notify";
import { sendAutomaticFollowups } from "./auto-mail";
import { monthSpend } from "./sourcing";

export const tickToken = () => createHmac("sha256", process.env.SESSION_SECRET!).update("tick").digest("hex").slice(0, 32);

// Every 5 minutes: keep the pipeline full from search to send, one bounded step at a time.
export async function tick() {
  const t0 = Date.now(); const out: Record<string, unknown> = {};
  const s = await getSettings();
  const step = async (name: string, fn: () => Promise<unknown>) => {
    if (Date.now() - t0 > 45000) { out[name] = "отложено"; return; }
    try { out[name] = await fn(); } catch (e) { out[name] = String(e).slice(0, 200); await log("tick_failed", `${name}: ${String(e).slice(0, 250)}`, null, null, "Автоматика"); }
  };

  await step("automatic_followups", sendAutomaticFollowups);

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
    await step("discover", async () => {
      const platform = s.platforms.includes("instagram") ? "instagram" : s.platforms.includes("tiktok") ? "tiktok" : null;
      if (!platform) return "Нет площадки для поиска";
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
      const { data, error } = await db.from("apify_daily_budget").select("auto_reserved, reserved_cents").eq("budget_day", day).maybeSingle();
      if (error) throw new Error("Не удалось проверить суточный бюджет Apify");
      if (data?.auto_reserved || (data?.reserved_cents ?? 0) > 100) return "Автосбор на сегодня завершён";
      return startDiscovery(platform, s, { automatic: true });
    });
  }
  await step("bio_links", () => resolveBioLinks(8));
  if (s.openai_key) await step("score", () => scoreCreators(16));
  if (s.instantly_key) {
    await step("sync_arms", () => syncArms());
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
