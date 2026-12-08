import { db, requireSession } from "@/lib/db";
export async function GET(_r: Request, { params }: { params: Promise<{ key: string }> }) {
  await requireSession();
  const { key } = await params;
  if (!/^[0-9a-f-]{36}-[0-4]\.jpg$/.test(key)) return new Response(null, { status: 404 });
  const { data } = await db.storage.from("casting").download(key).catch(() => ({ data: null }));
  return data ? new Response(data, { headers: { "Content-Type": data.type || "image/jpeg", "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" } }) : new Response(null, { status: 404 });
}
