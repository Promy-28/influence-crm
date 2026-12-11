import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { tickToken } from "@/lib/tick";
import { castingTick, moveCastingToCampaigns } from "@/lib/casting";
import { addJoiWomenBoxes, moveCastingToJoi } from "@/lib/joi-move";
export const maxDuration = 60;
export const dynamic = "force-dynamic";
// Own 5-minute schedule: the main tick often uses its whole time budget on outreach.
const ok = (t: string) => { const w = tickToken(); return t.length === w.length && timingSafeEqual(Buffer.from(t), Buffer.from(w)); };
async function run(req: NextRequest) {
  if (!ok(req.nextUrl.searchParams.get("token") ?? "")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (req.nextUrl.searchParams.get("job") === "joi-boxes") return NextResponse.json(await addJoiWomenBoxes());
  if (req.nextUrl.searchParams.get("job") === "joi-move") return NextResponse.json(await moveCastingToJoi());
  const move = await moveCastingToCampaigns().catch((e) => String(e).slice(0, 200));
  return NextResponse.json({ move, tick: await castingTick() });
}
export const GET = run; export const POST = run;
