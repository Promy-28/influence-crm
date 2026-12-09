"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, log, requireSession } from "./db";
import { getSettings, setSetting } from "./settings";
import { castingLook, startCastingDiscover } from "./casting";

const S = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function castingDecide(f: FormData) {
  const who = await requireSession();
  const id = S(f, "id"), d = S(f, "d");
  if (!["shortlist", "rejected", "match"].includes(d)) return;
  const patch: Record<string, unknown> = { status: d, decided_by: who };
  // Bringing back a creator the AI skipped needs a segment: take the one its search was for.
  if (d === "match" || d === "shortlist") { const { data } = await db.from("casting_creators").select("segment,segment_hint").eq("id", id).single(); if (!data?.segment) patch.segment = data?.segment_hint ?? null; }
  await db.from("casting_creators").update(patch).eq("id", id);
  revalidatePath("/casting");
}

export async function castingControl(f: FormData) {
  const who = await requireSession();
  const a = S(f, "a"); let msg = "";
  if (a === "run") { const r = await startCastingDiscover(await getSettings()).catch((e) => ({ error: String(e).slice(0, 200) })); msg = "error" in r ? `Не запустилось: ${r.error}` : "skipped" in r ? String(r.skipped) : `Поиск запущен: ${r.started}`; }
  if (a === "look") { const r = await castingLook(12); msg = `AI проверил: ${JSON.stringify(r)}`; }
  if (a === "pause") { await setSetting("casting_paused_until", new Date(Date.now() + 3650 * 864e5).toISOString()); msg = "Поиск на паузе"; }
  if (a === "resume") { await setSetting("casting_paused_until", ""); msg = "Поиск включён"; }
  if (a === "budget") {
    const b = Number(S(f, "budget")), w = Number(S(f, "women")), m = Number(S(f, "men"));
    if (b > 0 && b <= 2000) await setSetting("casting_budget_usd", b);
    if (w >= 0 && w <= 5000) await setSetting("casting_target_women", w);
    if (m >= 0 && m <= 5000) await setSetting("casting_target_men", m);
    const mf = Number(S(f, "maxf")); if (mf >= 1000 && mf <= 5_000_000) await setSetting("casting_max_followers", mf);
    msg = "Сохранено";
  }
  await log("casting_control", `${a}: ${msg}`.slice(0, 300), null, null, who);
  redirect("/casting?msg=" + encodeURIComponent(msg) + (S(f, "tab") ? "&tab=" + S(f, "tab") : ""));
}
