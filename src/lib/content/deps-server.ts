import "server-only";
import { createHmac } from "node:crypto";
import { db } from "../db";
import { getSetting } from "../settings";
import { aiJson } from "../ai";
import { farmRequest, FarmHttpError } from "../farm-server";
import type { FarmAccount, FarmPost } from "../farm-contract";
import type { Batch, BatchDeps, ContentPost } from "./batch.ts";
import type { HistoryPost } from "./assign.ts";
import { targetDay } from "./rotation.ts";
import type { Candidate } from "./sources.ts";
import { collectedItems, loadSheetCandidates, startThreadsCollection } from "./sources-server";
import { writeDrafts } from "./writer.ts";
import { shortReason } from "./redact.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const OPEN_STATES = ["awaiting_approval", "approved", "queued", "running", "draft", "uncertain", "sending"];
const shiftDay = (day: string, days: number) => new Date(Date.parse(day + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10);

export const contentTickToken = () => createHmac("sha256", process.env.SESSION_SECRET!).update("content-tick").digest("hex").slice(0, 32);

export function safeError(e: unknown): string {
  const m = e instanceof Error ? e.message : "";
  if (!m || /supabase|openai|apify|token|secret|key|bearer/i.test(m)) return "Не удалось выполнить шаг партии";
  return m.slice(0, 200);
}

const toBatch = (r: Row): Batch => ({ day: r.day, state: r.state, apifyRunId: r.apify_run_id ?? null, queries: r.queries ?? [], note: r.note ?? null });
const toCandidate = (r: Row): Candidate => ({ origin: r.origin, query: r.query ?? "", author: r.author ?? "", postedAt: r.posted_at ?? null, url: r.url, text: r.text ?? "", metrics: r.metrics ?? {} });
const toPost = (r: Row): ContentPost => ({ externalId: r.external_id, day: r.day, accountId: r.account_id, handle: r.handle ?? "", sourceUrl: r.source?.url ?? null, text: r.text, form: r.form ?? "", state: r.state, error: r.error ?? null });

export function buildDeps(): BatchDeps {
  return {
    now: () => new Date(),
    async settings() {
      return { enabled: (await getSetting("content_batch_enabled")) === true, hourNy: Number(await getSetting("content_batch_hour_ny")) };
    },
    async claim(day, leaseMs) {
      await db.from("content_batches").upsert({ day, state: "collecting", queries: [] }, { onConflict: "day", ignoreDuplicates: true });
      const now = new Date();
      const { data } = await db.from("content_batches")
        .update({ lease_until: new Date(now.getTime() + leaseMs).toISOString() })
        .eq("day", day).or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`).select();
      return data?.[0] ? toBatch(data[0]) : null;
    },
    async release(day) { await db.from("content_batches").update({ lease_until: null }).eq("day", day); },
    async save(b) {
      await db.from("content_batches").update({ state: b.state, apify_run_id: b.apifyRunId, queries: b.queries, note: b.note, updated_at: new Date().toISOString() }).eq("day", b.day);
    },
    accounts: () => farmRequest<FarmAccount[]>("/accounts"),
    async history(sinceDay) {
      const { data } = await db.from("content_posts").select("account_id,day,text,source:content_sources(url)").gte("day", sinceDay).neq("state", "skipped").throwOnError();
      const own: HistoryPost[] = (data ?? []).map((r: Row) => ({ accountId: r.account_id, day: r.day, text: r.text, sourceUrl: r.source?.url ?? null }));
      const farm = (await farmRequest<FarmPost[]>("/posts?limit=50&offset=0")).filter((p) => p.platform === "threads");
      return [...own, ...farm.map((p) => ({ accountId: p.account_id, day: targetDay(new Date(p.created_at)), text: p.text, sourceUrl: null }))];
    },
    async recentQueries(sinceDay) {
      const { data } = await db.from("content_batches").select("day,queries").gte("day", sinceDay).throwOnError();
      return (data ?? []).flatMap((r: Row) => ((r.queries ?? []) as string[]).map((query) => ({ day: r.day as string, query })));
    },
    async startCollection(day, queries) {
      const r = await startThreadsCollection(day, queries);
      return "refused" in r ? { refused: shortReason(r.refused, "Apify") } : { apifyRunId: r.apifyRunId };
    },
    async collected(id) {
      const r = await collectedItems(id);
      return r.status === "done" ? r.items : r.status;
    },
    sheet: () => loadSheetCandidates(),
    async saveSources(day, c) {
      if (!c.length) return;
      const byUrl = new Map(c.map((x) => [x.url, { day, origin: x.origin, query: x.query, author: x.author, posted_at: x.postedAt, url: x.url, text: x.text, metrics: x.metrics }]));
      await db.from("content_sources").upsert([...byUrl.values()], { onConflict: "url" });
    },
    async sources(day) {
      const { data } = await db.from("content_sources").select("origin,query,author,posted_at,url,text,metrics").gte("day", shiftDay(day, -14)).lte("day", day).throwOnError();
      return (data ?? []).map(toCandidate);
    },
    async write(c, n) {
      try { return await writeDrafts(c, n, (s, u) => aiJson(s, u, { model: "write", temperature: 0.8 })); }
      catch (e) { throw new Error(shortReason(e instanceof Error ? e.message : "", "OpenAI")); }
    },
    async posts(day) {
      const { data } = await db.from("content_posts").select("*,source:content_sources(url)").eq("day", day).throwOnError();
      return (data ?? []).map(toPost);
    },
    async savePost(p) {
      let sourceId: string | null = null;
      if (p.sourceUrl) {
        const { data } = await db.from("content_sources").select("id").eq("url", p.sourceUrl).maybeSingle().throwOnError();
        sourceId = data?.id ?? null;
      }
      await db.from("content_posts").upsert({ external_id: p.externalId, day: p.day, account_id: p.accountId, handle: p.handle, source_id: sourceId, text: p.text, form: p.form, state: p.state, error: p.error, updated_at: new Date().toISOString() }, { onConflict: "external_id" });
    },
    submit: (body) => farmRequest<{ state: string }>("/posts", "POST", body),
    async find(id) {
      try { return await farmRequest<{ state: string }>("/posts/" + id); }
      catch (e) { if (e instanceof FarmHttpError && e.status === 404) return null; throw e; }
    },
    async openPosts(sinceDay, limit) {
      const { data } = await db.from("content_posts").select("*,source:content_sources(url)").in("state", OPEN_STATES).gte("day", sinceDay)
        .order("day").order("updated_at").limit(limit).throwOnError();
      return (data ?? []).map(toPost);
    },
  };
}
