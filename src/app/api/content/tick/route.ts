import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { advance } from "@/lib/content/batch";
import { buildDeps, contentTickToken, safeError } from "@/lib/content/deps-server";
export const maxDuration = 120;
export const dynamic = "force-dynamic";
const ok = (t: string) => { const w = contentTickToken(); return t.length === w.length && timingSafeEqual(Buffer.from(t), Buffer.from(w)); };
async function run(req: NextRequest) {
  if (!ok(req.nextUrl.searchParams.get("token") ?? "")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try { return NextResponse.json(await advance(buildDeps())); }
  catch (e) { return NextResponse.json({ error: safeError(e) }, { status: 500 }); }
}
export const GET = run; export const POST = run;
