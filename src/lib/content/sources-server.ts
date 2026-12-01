import "server-only";
import { randomUUID } from "node:crypto";
import { startActor, getRun, datasetItems } from "../apify.ts";
import { getSetting } from "../settings.ts";
import { parseSheetCsv, type Candidate } from "./sources.ts";

const MAX_CSV_BYTES = 2 * 1024 * 1024;

export async function startThreadsCollection(day: string, queries: string[]): Promise<{ runId: string; apifyRunId: string } | { refused: string }> {
  const actor = String(await getSetting("threads_actor") ?? "").trim();
  if (!actor) return { refused: "threads_actor not set" };
  const cents = Number(await getSetting("content_apify_cents"));
  const runId = randomUUID();
  try {
    const run = await startActor(actor, { searchTerms: queries, maxPostsPerSource: 25 }, runId, cents / 100, 100, false, { hook: "/api/content/apify-hook", reserve: "content" });
    return { runId, apifyRunId: run.id };
  } catch (e) {
    return { refused: `${day}: ${e instanceof Error ? e.message : "Apify start failed"}` };
  }
}

export async function collectedItems(apifyRunId: string): Promise<{ status: "running" } | { status: "failed" } | { status: "done"; items: unknown[] }> {
  const run = await getRun(apifyRunId);
  if (run.status === "SUCCEEDED") return { status: "done", items: await datasetItems(run.defaultDatasetId) };
  if (["FAILED", "ABORTED", "TIMED-OUT"].includes(run.status)) return { status: "failed" };
  return { status: "running" };
}

export async function loadSheetCandidates(): Promise<Candidate[]> {
  const url = String(await getSetting("threads_sheet_csv_url") ?? "").trim();
  if (!url) return [];
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.headers.get("content-type")?.includes("text/csv")) throw new Error("Sheet unavailable");
  const reader = response.body!.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_CSV_BYTES) { await reader.cancel(); throw new Error("Sheet larger than 2 MB"); }
    chunks.push(value);
  }
  return parseSheetCsv(Buffer.concat(chunks).toString("utf8"));
}
