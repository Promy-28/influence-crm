import "server-only";
// One-off owner request (11.12): casting creators go to the team's Joi AI campaigns instead of the generic Promy arms.
// Anyone who already got a generic email stays where they are. Each call handles a bounded chunk; rerun until done.
import { db, log } from "./db";
import { inst } from "./instantly";

export const JOI_CAMPAIGNS = { blonde_woman: "abe349a2-d217-43f7-bee5-d45ff66e8d37", rugged_man: "f6cbb87a-940e-4d52-80fd-c648ac3525a4" } as const;
type Lead = { id: string; email: string; campaign?: string | null; timestamp_last_contact?: string | null; email_reply_count?: number | null };

export async function moveCastingToJoi(chunk = 60) {
  const started = Date.now();
  const joiIds = Object.values(JOI_CAMPAIGNS) as string[];
  const { data: arms } = await db.from("arms").select("inst_campaign_id").not("inst_campaign_id", "is", null);
  const ours = new Set((arms ?? []).map((a) => a.inst_campaign_id as string));
  const { data: rows } = await db.from("creators").select("id,email,first_name,notes,inst_campaign_id").eq("source", "casting:joi").is("first_sent_at", null).eq("do_not_contact", false).not("notes", "like", "%→ Joi%").limit(chunk);
  const out = { moved: 0, kept_contacted: 0, kept_other_campaign: 0, failed: 0, left: 0 };
  if (!rows?.length) return out;
  const leads = await inst<{ items?: Lead[] }>("/api/v2/leads/list", { method: "POST", body: JSON.stringify({ contacts: rows.map((r) => r.email), limit: 100 }) });
  const byEmail = new Map<string, Lead[]>();
  for (const l of leads.items ?? []) { const k = l.email.toLowerCase(); byEmail.set(k, [...(byEmail.get(k) ?? []), l]); }
  for (const c of rows) {
    if (Date.now() - started > 45000) break;
    const mark = (note: string, patch: Record<string, unknown> = {}) => db.from("creators").update({ ...patch, notes: `${c.notes ?? ""} → Joi: ${note}`.slice(0, 500) }).eq("id", c.id);
    const seg = c.notes?.includes("rugged_man") ? "rugged_man" : "blonde_woman";
    const ls = byEmail.get(c.email.toLowerCase()) ?? [];
    if (ls.some((l) => l.timestamp_last_contact || (l.email_reply_count ?? 0) > 0)) { await mark("не переносим, уже получил письмо"); out.kept_contacted++; continue; }
    if (ls.some((l) => l.campaign && !ours.has(l.campaign) && !joiIds.includes(l.campaign))) { await mark("не переносим, есть в другой кампании"); out.kept_other_campaign++; continue; }
    try {
      for (const l of ls) if (l.campaign && ours.has(l.campaign)) await inst(`/api/v2/leads/${l.id}`, { method: "DELETE" });
      const already = ls.find((l) => l.campaign === JOI_CAMPAIGNS[seg]);
      const lead = already ?? await inst<{ id?: string }>("/api/v2/leads", { method: "POST", body: JSON.stringify({ campaign: JOI_CAMPAIGNS[seg], email: c.email, first_name: c.first_name || "there", skip_if_in_workspace: true }) });
      if (!lead?.id) throw new Error("Instantly не создал лида");
      await mark(seg === "rugged_man" ? "Males Joi AI" : "Joi AI Paid UGC", { inst_campaign_id: JOI_CAMPAIGNS[seg], inst_lead_id: lead.id, arm_id: null });
      await db.from("events").delete().eq("creator_id", c.id).eq("type", "queued");
      out.moved++;
    } catch (e) { out.failed++; await mark(`ошибка: ${String(e).slice(0, 120)}`); }
  }
  const { count } = await db.from("creators").select("id", { count: "exact", head: true }).eq("source", "casting:joi").is("first_sent_at", null).eq("do_not_contact", false).not("notes", "like", "%→ Joi%");
  out.left = count ?? 0;
  await log("casting_to_joi", `Кастинг → Joi: перенесено ${out.moved}, уже получили письмо ${out.kept_contacted}, в чужой кампании ${out.kept_other_campaign}, ошибок ${out.failed}, осталось ${out.left}`, null, null, "Кастинг");
  return out;
}

// Owner request (11.12): alex.t and diana also send the Joi AI letter to women.
export async function addJoiWomenBoxes(extra = ["alex.t@joinpromy.co", "diana@joinpromy.co"]) {
  const id = JOI_CAMPAIGNS.blonde_woman;
  const c = await inst<{ email_list?: string[]; daily_limit?: number }>(`/api/v2/campaigns/${id}`);
  const list = [...new Set([...(c.email_list ?? []), ...extra])];
  const daily_limit = Math.max(Number(c.daily_limit) || 0, list.length * 30);
  await inst(`/api/v2/campaigns/${id}`, { method: "PATCH", body: JSON.stringify({ email_list: list, daily_limit }) });
  await log("casting_to_joi", `Joi AI Paid UGC: ящики ${list.join(", ")}, лимит ${daily_limit}/день`, null, null, "Кастинг");
  return { email_list: list, daily_limit, before: { email_list: c.email_list, daily_limit: c.daily_limit } };
}
