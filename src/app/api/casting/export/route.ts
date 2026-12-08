import { db, requireSession } from "@/lib/db";
import { getSettings } from "@/lib/settings";
// CSV of the collection: ?seg=blonde_woman|rugged_man|all&only=shortlist
export async function GET(req: Request) {
  await requireSession();
  const u = new URL(req.url), seg = u.searchParams.get("seg") || "all", only = u.searchParams.get("only");
  const c = (await getSettings()).casting_active || "joi";
  let q = db.from("casting_creators").select("segment,status,look_score,platform,handle,name,email,followers,avg_views,profile_url,last_post_at,look").eq("casting", c).in("status", only === "shortlist" ? ["shortlist"] : ["match", "shortlist"]).order("look_score", { ascending: false }).limit(5000);
  if (seg !== "all") q = q.eq("segment", seg);
  const { data } = await q;
  const esc = (v: unknown) => { const t = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["segment", "status", "score", "platform", "handle", "name", "email", "followers", "avg_views", "profile_url", "last_post", "ai_reason"];
  const rows = (data ?? []).map((r) => [r.segment, r.status, r.look_score, r.platform, r.handle, r.name, r.email, r.followers, r.avg_views, r.profile_url, r.last_post_at?.slice(0, 10), (r.look as { reason?: string } | null)?.reason].map(esc).join(","));
  return new Response("﻿" + [head.join(","), ...rows].join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${c}-${seg}.csv"` } });
}
