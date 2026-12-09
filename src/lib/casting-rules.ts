// Casting = a look-based creator collection (first brief: joi). Pure helpers, tested without network.
import { bioCountry, daysAgo, extractEmails } from "./text.ts";
import type { Profile } from "./normalize.ts";

export type Segment = "blonde_woman" | "rugged_man";
export type CastingQuery = { platform: "tiktok" | "instagram"; kind: "hashtag" | "search"; value: string; segment: Segment };

export const SEGMENT_TEXT: Record<Segment, string> = { blonde_woman: "Красивые девушки 20–35", rugged_man: "Брутальные мужчины" };

// Seeds from the brief: checked first, and their hashtags feed the search.
export const JOI_SEEDS: { platform: "tiktok" | "instagram"; handle: string; segment: Segment }[] = [
  { platform: "tiktok", handle: "carmenstinson", segment: "blonde_woman" },
  { platform: "instagram", handle: "carmenstinson", segment: "blonde_woman" },
  { platform: "tiktok", handle: "emily.mom22", segment: "blonde_woman" },
  { platform: "instagram", handle: "emilyeleanor_miller", segment: "blonde_woman" },
  { platform: "tiktok", handle: "cressidavaleee", segment: "blonde_woman" },
  { platform: "tiktok", handle: "jaystedtalk", segment: "rugged_man" },
];

const q = (platform: "tiktok" | "instagram", kind: "hashtag" | "search", segment: Segment, values: string[]) => values.map((value) => ({ platform, kind, value, segment }));
export const JOI_QUERIES: CastingQuery[] = [
  ...q("tiktok", "hashtag", "blonde_woman", ["ugccreator", "blondeugc", "ugcgirl", "momugc", "ugcmom", "blondehair", "lifestylecreator", "ugccommunity", "girlnextdoor", "southernmom"]),
  ...q("tiktok", "hashtag", "blonde_woman", ["beautyugc", "fashionugc", "grwm", "fitnessgirl", "modelugc", "brunette", "makeuplook", "glamugc"]),
  ...q("tiktok", "search", "blonde_woman", ["blonde ugc creator", "ugc creator mom", "blonde lifestyle creator", "day in my life blonde", "ugc model", "brunette ugc creator"]),
  ...q("instagram", "hashtag", "blonde_woman", ["ugccreator", "blondeugc", "ugcmom", "blondegirl", "momcreator", "ugcmodel", "beautyugc", "fashionugc"]),
  ...q("tiktok", "hashtag", "rugged_man", ["countryboy", "ranchlife", "rednecklife", "bluecollar", "truckdriver", "huntingseason", "cowboylife", "maleugc", "beardlife", "outdoorsman", "farmlife", "lineman", "welder", "oilfield", "farmer", "mechaniclife", "constructionlife", "bassfishing", "deerhunting", "cattleranch", "dieseltrucks", "countrymen"]),
  ...q("tiktok", "search", "rugged_man", ["country boy", "redneck", "ugc creator men", "trucker life", "blue collar humor", "welder life", "farmer life", "oilfield life", "country guy ugc"]),
  ...q("instagram", "hashtag", "rugged_man", ["countryboy", "ranchlife", "bluecollar", "beardedmen", "huntinglife"]),
];

// Discovery rows from TikTok carry the author's bio: only accounts with an email in it are worth a paid profile check.
export function worthCastingProfile(p: Profile, maxFollowers = 50_000) {
  if (p.private) return false;
  if ((p.followers ?? 0) < 1000 || (p.followers ?? 0) > maxFollowers) return false;
  if (p.region && p.region.toUpperCase() !== "US") return false;
  return !!(p.business_email || extractEmails(p.bio).length);
}

export type CastingCheck = { email: string | null; last_post_at: string | null; avg_views: number | null; reject: string | null };
export const CASTING_REJECT: Record<string, string> = {
  no_email: "Нет почты", private: "Закрытый аккаунт", stale: "Не постит больше 30 дней", too_small: "Меньше 1K подписчиков", too_big: "Слишком крупный аккаунт (дорого)",
  not_us: "Не из США", not_english: "Пишет не на английском", no_images: "Нет фото для оценки",
};

// Live US creator with an email. No "UGC in bio" rule: the brief is about the look.
export function castingCheck(p: Profile, maxFollowers = 50_000): CastingCheck {
  const email = (p.business_email ? p.business_email.toLowerCase() : null) ?? extractEmails(p.bio)[0] ?? null;
  const dated = p.posts.filter((x) => x.at);
  const last_post_at = dated[0]?.at ?? null;
  const views = p.posts.map((x) => x.views).filter((v): v is number => typeof v === "number");
  const avg_views = views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : null;
  const langs = p.posts.map((x) => x.lang).filter((l): l is string => !!l && l !== "un");
  let reject: string | null = null;
  if (!email) reject = "no_email";
  else if (p.private) reject = "private";
  else if (daysAgo(last_post_at) > 30) reject = "stale";
  else if ((p.followers ?? 0) < 1000) reject = "too_small";
  else if ((p.followers ?? 0) > maxFollowers) reject = "too_big";
  else if ((p.region && p.region.toUpperCase() !== "US") || bioCountry(p.bio) === "other") reject = "not_us";
  else if (langs.length >= 2 && langs.filter((l) => l.startsWith("en")).length / langs.length < 0.5) reject = "not_english";
  return { email, last_post_at, avg_views, reject };
}

// The pictures the look check sees: avatar first, then the latest covers.
export function castingImages(p: Profile) {
  const out: { src: string; post: string | null }[] = [];
  if (p.avatar) out.push({ src: p.avatar, post: null });
  for (const x of p.posts) { if (out.length >= 5) break; if (x.cover) out.push({ src: x.cover, post: x.url || null }); }
  return out;
}

export type Look = { people_visible: boolean; gender: "female" | "male" | "unclear"; age_min: number; age_max: number; hair: string; segment: Segment | "none"; score: number; reason: string };

// A creator is a match only when the model is sure enough and sees an adult in the target age.
export function lookVerdict(l: Look): { status: "match" | "no_match"; segment: Segment | null; score: number } {
  const score = Math.max(0, Math.min(100, Math.round(Number(l.score) || 0)));
  if (!l.people_visible || l.segment === "none" || !["blonde_woman", "rugged_man"].includes(l.segment)) return { status: "no_match", segment: null, score };
  if (!(Number(l.age_min) >= 20)) return { status: "no_match", segment: null, score };
  if (l.segment === "blonde_woman" && (l.gender !== "female" || Number(l.age_max) > 40)) return { status: "no_match", segment: null, score };
  if (l.segment === "rugged_man" && l.gender !== "male") return { status: "no_match", segment: null, score };
  return score >= 60 ? { status: "match", segment: l.segment, score } : { status: "no_match", segment: null, score };
}

// Next search: the segment with the largest missing share of its target, then never-run queries, then the best yield, then the longest-rested.
export type QueryStat = { key: string; runs: number; candidates: number; matches: number; lastAt: number };
export const queryKey = (x: { platform: string; kind: string; value: string }) => `${x.platform}:${x.kind}:${x.value.toLowerCase()}`;
export function pickCastingQuery(queries: CastingQuery[], stats: Map<string, QueryStat>, need: Record<Segment, number>, platforms: string[], now = Date.now(), target?: Record<Segment, number>) {
  // Share of the target still missing, so both segments fill in parallel.
  const left = (s: Segment) => need[s] / Math.max(1, target?.[s] ?? need[s]);
  const order = (Object.keys(need) as Segment[]).filter((s) => need[s] > 0).sort((a, b) => left(b) - left(a) || need[b] - need[a]);
  for (const seg of order) {
    const pool = queries.filter((x) => x.segment === seg && platforms.includes(x.platform)).filter((x) => {
      const st = stats.get(queryKey(x));
      // A query that ran twice and found no match rests a week; a fresh one rests 2 days between runs.
      if (st && st.runs >= 2 && st.matches === 0) return now - st.lastAt > 7 * 864e5;
      return !st || now - st.lastAt > 2 * 864e5;
    });
    if (!pool.length) continue;
    const score = (x: CastingQuery) => { const st = stats.get(queryKey(x)); return st ? ((st.matches + 1) / (st.runs + 1)) * 100 + (now - st.lastAt) / 864e5 : 1e9; };
    return pool.sort((a, b) => score(b) - score(a))[0];
  }
  return null;
}

// Hashtags the seeds use become extra queries for their segment.
export function seedTags(captions: string[], known: Set<string>, n = 4) {
  const count = new Map<string, number>();
  for (const c of captions) for (const m of c.toLowerCase().matchAll(/#([a-z0-9_]{3,30})/g)) count.set(m[1], (count.get(m[1]) ?? 0) + 1);
  const generic = new Set(["fyp", "foryou", "foryoupage", "viral", "trending", "fy", "fypシ", "explore", "reels", "tiktok", "explorepage", "xyzbca"]);
  return [...count.entries()].filter(([t, k]) => k >= 2 && !generic.has(t) && !known.has(t)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([t]) => t);
}
