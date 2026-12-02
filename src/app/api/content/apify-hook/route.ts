import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runToken } from "@/lib/apify";
import { advance } from "@/lib/content/batch";
import { buildDeps } from "@/lib/content/deps-server";
export const maxDuration = 120;
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  const run = req.nextUrl.searchParams.get("run") ?? ""; const t = req.nextUrl.searchParams.get("token") ?? ""; const want = runToken(run);
  if (t.length !== want.length || !timingSafeEqual(Buffer.from(t), Buffer.from(want))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try { return NextResponse.json(await advance(buildDeps())); }
  catch { return NextResponse.json({ ok: false }); }
}
