import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { COOKIE, readToken } from "@/lib/session";
import { db } from "@/lib/db";
import { farmConfigured } from "@/lib/farm-server";
import { advance } from "@/lib/content/batch";
import { buildDeps, safeError } from "@/lib/content/deps-server";
import { targetDay } from "@/lib/content/rotation";
import { scrub } from "@/lib/content/redact";
export const maxDuration = 120;
export const dynamic = "force-dynamic";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
async function authorized() { return readToken((await cookies()).get(COOKIE)?.value); }
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  if (!await authorized()) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const since = targetDay(new Date(Date.now() - 14 * 864e5));
    const [b, p, s] = await Promise.all([
      db.from("content_batches").select("day,state,queries,note,updated_at").gte("day", since).order("day", { ascending: false }).throwOnError(),
      db.from("content_posts").select("external_id,day,account_id,handle,text,form,state,error,farm_state,source:content_sources(url)").gte("day", since).order("handle").throwOnError(),
      db.from("content_sources").select("day").gte("day", since).limit(5000).throwOnError(),
    ]);
    const counts = new Map<string, number>();
    for (const r of s.data ?? []) counts.set(r.day, (counts.get(r.day) ?? 0) + 1);
    const posts = (p.data ?? []).map((r: Row) => ({ ...r, source: undefined, source_url: r.source?.url ?? null, error: r.error ? scrub(String(r.error)) : null }));
    const batches = (b.data ?? []).map((r: Row) => ({ ...r, note: r.note ? scrub(String(r.note)) : null, sources: counts.get(r.day) ?? 0, posts: posts.filter((x: Row) => x.day === r.day) }));
    return NextResponse.json({ batches }, { headers });
  } catch (e) { return NextResponse.json({ error: safeError(e) }, { status: 500 }); }
}
export async function POST(req: Request) {
  if (!await authorized()) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  if (req.headers.get("origin") !== new URL(req.url).origin) return NextResponse.json({ error: "Недопустимый источник" }, { status: 403 });
  try {
    const body = await req.json().catch(() => null);
    if (body?.action !== "build_now" || body?.confirmed !== true) return NextResponse.json({ error: "Нужно подтверждение" }, { status: 400 });
    if (!farmConfigured()) return NextResponse.json({ error: "FARM не подключён: добавь четыре серверные переменные в Vercel → influence-crm" }, { status: 500 });
    const r = await advance(buildDeps(), { force: true });
    if (r.did === "disabled") return NextResponse.json({ error: "Партия выключена: включи content_batch_enabled" }, { status: 409 });
    return NextResponse.json(r, { headers });
  } catch (e) { return NextResponse.json({ error: safeError(e) }, { status: 500 }); }
}
