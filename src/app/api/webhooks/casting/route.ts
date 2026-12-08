import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runToken } from "@/lib/apify";
import { finishCastingRun } from "@/lib/casting";
export const maxDuration = 60;
export async function POST(req: NextRequest) {
  const run = req.nextUrl.searchParams.get("run") ?? ""; const t = req.nextUrl.searchParams.get("token") ?? ""; const want = runToken(run);
  if (t.length !== want.length || !timingSafeEqual(Buffer.from(t), Buffer.from(want))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  try { return NextResponse.json(await finishCastingRun(run, body.resource)); }
  catch (e) { return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 }); } // the tick retries runs whose hook failed
}
