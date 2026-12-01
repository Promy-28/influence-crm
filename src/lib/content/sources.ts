import { createHash } from "node:crypto";
import { parseCsv } from "../text.ts";
import { normalize } from "./text.ts";

export type Candidate = {
  origin: "threads_search" | "sheet";
  query: string;
  author: string;
  postedAt: string | null;
  url: string;
  text: string;
  metrics: Record<string, number>;
};

const DAY = 864e5;
const METRIC_FIELDS: [string, string][] = [["likes", "like_count"], ["replies", "reply_count"], ["reposts", "repost_count"], ["quotes", "quote_count"], ["shares", "share_count"]];
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseThreadsItems(items: unknown[], query: string, now: Date): Candidate[] {
  const out: Candidate[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const it = raw as Record<string, unknown>;
    if (it.status !== "ok" || it.is_reply === true) continue;
    const text = str(it.text), url = str(it.url), author = str(it.author_username);
    if (!text || !url || !author) continue;
    let postedAt: string | null = null;
    if (typeof it.published_at === "string") {
      const t = Date.parse(it.published_at);
      if (Number.isFinite(t)) {
        if (t > now.getTime() || now.getTime() - t > 90 * DAY) continue;
        postedAt = new Date(t).toISOString();
      }
    }
    const metrics: Record<string, number> = {};
    for (const [key, field] of METRIC_FIELDS) {
      const v = it[field];
      if (typeof v === "number" && Number.isFinite(v)) metrics[key] = v;
    }
    out.push({ origin: "threads_search", query: str(it.search_term) || query, author, postedAt, url, text, metrics });
  }
  return out;
}

export function parseSheetCsv(csv: string): Candidate[] {
  const rows = parseCsv(csv.replace(/^\uFEFF/, ""));
  const head = rows[0];
  if (!head) return [];
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const textCol = col(/variant/i), urlCol = col(/link|url|source/i), authorCol = col(/author|account|handle/i), topicCol = col(/topic/i);
  if (textCol < 0) return [];
  const out: Candidate[] = [];
  for (const r of rows.slice(1)) {
    const text = (r[textCol] ?? "").trim();
    if (!text) continue;
    const link = urlCol >= 0 ? (r[urlCol] ?? "").trim() : "";
    out.push({
      origin: "sheet",
      query: topicCol >= 0 ? (r[topicCol] ?? "").trim() : "",
      author: authorCol >= 0 ? (r[authorCol] ?? "").trim() : "",
      postedAt: null,
      url: link || "sheet:" + createHash("sha1").update(normalize(text)).digest("hex"),
      text,
      metrics: {},
    });
  }
  return out;
}

const score = (c: Candidate) => (c.metrics.likes ?? 0) + 2 * (c.metrics.replies ?? 0) + 3 * (c.metrics.reposts ?? 0);

export function rankCandidates(c: Candidate[], now: Date): Candidate[] {
  const time = (x: Candidate) => (x.postedAt ? Date.parse(x.postedAt) : NaN);
  const band = (x: Candidate) => {
    const t = time(x);
    if (!Number.isFinite(t)) return 3;
    const days = (now.getTime() - t) / DAY;
    return days >= 7 && days <= 30 ? 0 : days < 7 ? 1 : 2;
  };
  return [...c].sort((a, b) => band(a) - band(b) || score(b) - score(a) || (time(b) || 0) - (time(a) || 0));
}
