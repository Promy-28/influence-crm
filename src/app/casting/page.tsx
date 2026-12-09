import { db } from "@/lib/db";
import { castingState } from "@/lib/casting";
import { castingControl, castingDecide } from "@/lib/casting-actions";
import { CASTING_REJECT, SEGMENT_TEXT, type Segment } from "@/lib/casting-rules";
import { ago, fmtTime, n } from "@/lib/format";
import { Submit } from "@/components/ui";

export const dynamic = "force-dynamic";
const TABS: [string, string][] = [["women", "Девушки"], ["men", "Мужчины"], ["shortlist", "Шортлист"], ["check", "На проверке"], ["no", "Не подошли"]];
type Img = { key?: string; src: string; post: string | null };

export default async function Casting({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams, tab = sp.tab || "women", page = Math.max(0, Number(sp.page) || 0), per = 60;
  const st = await castingState();
  let q = db.from("casting_creators").select("id,platform,handle,name,email,followers,avg_views,profile_url,avatar_url,images,status,segment,segment_hint,look_score,look,reject_reason,last_post_at,query,created_at", { count: "exact" }).eq("casting", st.casting);
  if (tab === "women") q = q.in("status", ["match", "shortlist"]).eq("segment", "blonde_woman").order("look_score", { ascending: false });
  else if (tab === "men") q = q.in("status", ["match", "shortlist"]).eq("segment", "rugged_man").order("look_score", { ascending: false });
  else if (tab === "shortlist") q = q.eq("status", "shortlist").order("look_score", { ascending: false });
  else if (tab === "check") q = q.in("status", ["queued", "new"]).order("created_at", { ascending: false });
  else q = q.in("status", ["no_match", "rejected", "rules"]).order("checked_at", { ascending: false, nullsFirst: false });
  const { data: rows, count } = await q.range(page * per, page * per + per - 1);
  const pct = (a: number, b: number) => Math.min(100, Math.round((a / Math.max(1, b)) * 100));
  const paused = false;
  const fail = st.lastFail && Date.now() - new Date(st.lastFail.started_at).getTime() < 6 * 36e5 ? st.lastFail.error : null;
  const tabCount: Record<string, number> = { women: st.women, men: st.men, shortlist: st.shortlist, check: st.queued + st.waitingLook, no: st.noMatch + st.rules + st.rejected };
  const exportSeg = tab === "men" ? "rugged_man" : tab === "women" ? "blonde_woman" : "all";
  return <div className="flex flex-col gap-4" style={{ maxWidth: 1240 }}>
    <header className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
      <div><h1>Кастинг · {st.casting}</h1><p className="sub">Отдельная база по внешности. Никому не пишем, только собираем. Тула сама ищет, проверяет профиль (живой, США, есть почта) и смотрит фото через AI.</p></div>
      <div className="row"><a className="btn" href={`/api/casting/export?seg=${exportSeg}${tab === "shortlist" ? "&only=shortlist" : ""}`}>Скачать CSV</a>
        <form action={castingControl}><input type="hidden" name="a" value="run" /><input type="hidden" name="tab" value={tab} /><Submit className="btn-p">Запустить поиск сейчас</Submit></form></div>
    </header>
    {sp.msg && <div className="okbox" role="status">{sp.msg}</div>}
    <section className="cast-kpis">
      <div className="panel cast-kpi"><span className="muted">{SEGMENT_TEXT.blonde_woman}</span><b>{st.women} <small>/ {st.targetWomen}</small></b><i><em style={{ width: pct(st.women, st.targetWomen) + "%" }} /></i></div>
      <div className="panel cast-kpi"><span className="muted">{SEGMENT_TEXT.rugged_man}</span><b>{st.men} <small>/ {st.targetMen}</small></b><i><em style={{ width: pct(st.men, st.targetMen) + "%" }} /></i></div>
      <div className="panel cast-kpi"><span className="muted">В работе</span><b>{st.queued + st.waitingLook}</b><small className="muted">{st.queued} ждут проверки профиля · {st.waitingLook} ждут AI</small></div>
      <div className="panel cast-kpi"><span className="muted">Apify на кастинг</span><b>${st.spent.toFixed(2)} <small>/ ${st.budget}</small></b><i><em style={{ width: pct(st.spent, st.budget) + "%" }} /></i></div>
    </section>
    <div className="panel" style={{ padding: "12px 16px", fontSize: 13 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span>{st.running.length ? `Идёт: ${st.running.map((r) => r.stage === "discover" ? `поиск ${r.query?.replace(/^(hashtag|search):/, (m) => m.startsWith("hashtag") ? "#" : "")}` : `проверка профилей ${r.platform}`).join(", ")}` : paused ? "На паузе" : "Сейчас ничего не запущено, тула стартует следующий шаг в течение 5 минут"}{fail && <span className="tag warn" style={{ marginLeft: 8 }}>Последняя ошибка: {fail.slice(0, 120)}</span>}</span>
        <details><summary className="l" style={{ cursor: "pointer" }}>Цели и бюджет</summary>
          <form action={castingControl} className="row" style={{ marginTop: 8 }}><input type="hidden" name="a" value="budget" /><label className="muted">Девушек <input className="in" name="women" type="number" defaultValue={st.targetWomen} style={{ width: 80 }} /></label><label className="muted">Мужчин <input className="in" name="men" type="number" defaultValue={st.targetMen} style={{ width: 80 }} /></label><label className="muted">Макс. подписчиков <input className="in" name="maxf" type="number" defaultValue={st.maxFollowers} style={{ width: 100 }} /></label><label className="muted">Бюджет $ <input className="in" name="budget" type="number" defaultValue={st.budget} style={{ width: 80 }} /></label><Submit>Сохранить</Submit></form></details>
      </div>
    </div>
    <nav className="tabs row">{TABS.map(([k, l]) => <a key={k} className={"btn" + (tab === k ? " btn-p" : "")} href={`/casting?tab=${k}`}>{l} · {tabCount[k]}</a>)}</nav>
    <div className="cast-grid">{(rows ?? []).map((c) => { const imgs = ((c.images as Img[]) ?? []).slice(0, 4); const look = c.look as { reason?: string; hair?: string; age_min?: number; age_max?: number } | null; const seg = (c.segment || c.segment_hint) as Segment | null;
      return <article key={c.id} className="panel cast-card">
        <div className="cast-imgs">{imgs.length ? imgs.map((im, i) => <a key={i} href={im.post || c.profile_url || "#"} target="_blank" rel="noreferrer"><img src={im.key ? `/api/casting/img/${im.key}` : im.src} alt="" referrerPolicy="no-referrer" loading="lazy" /></a>) : <div className="cast-noimg muted">Фото появятся после проверки профиля</div>}</div>
        <div className="cast-body">
          <div className="row" style={{ justifyContent: "space-between" }}><a className="l" href={c.profile_url ?? "#"} target="_blank" rel="noreferrer"><b>@{c.handle}</b></a>{c.look_score !== null && <span className={"tag " + ((c.look_score ?? 0) >= 75 ? "good" : "")}>{c.look_score}</span>}</div>
          <div className="muted" style={{ fontSize: 12 }}>{c.platform === "tiktok" ? "TikTok" : "Instagram"} · {n(c.followers)} подп.{c.avg_views ? ` · ~${n(c.avg_views)} просм.` : ""}{c.last_post_at ? ` · пост ${ago(c.last_post_at)}` : ""}</div>
          {c.email && <div style={{ fontSize: 12.5 }}>{c.email}</div>}
          {seg && <div className="muted" style={{ fontSize: 12 }}>{SEGMENT_TEXT[seg]}{look?.age_min ? ` · на вид ${look.age_min}–${look.age_max}` : ""}{look?.hair ? ` · ${look.hair}` : ""}</div>}
          {look?.reason && <div style={{ fontSize: 12.5 }}>AI: {look.reason}</div>}
          {c.status === "rules" && <div className="muted" style={{ fontSize: 12 }}>Отсеяно правилами: {CASTING_REJECT[c.reject_reason ?? ""] ?? c.reject_reason}</div>}
          {c.status === "queued" && <div className="muted" style={{ fontSize: 12 }}>Ждёт проверки профиля · найден {fmtTime(c.created_at)}</div>}
          {c.status === "new" && <div className="muted" style={{ fontSize: 12 }}>Ждёт оценки AI</div>}
          <div className="row" style={{ marginTop: 6 }}>
            {c.status !== "shortlist" && c.status !== "queued" && c.status !== "new" && <form action={castingDecide}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="d" value="shortlist" /><Submit className="btn-p">В шортлист</Submit></form>}
            {c.status === "shortlist" && <form action={castingDecide}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="d" value="match" /><Submit>Из шортлиста</Submit></form>}
            {["match", "shortlist"].includes(c.status) && <form action={castingDecide}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="d" value="rejected" /><Submit>Не подходит</Submit></form>}
            {["no_match", "rejected"].includes(c.status) && <form action={castingDecide}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="d" value="match" /><Submit>Подходит</Submit></form>}
          </div>
        </div></article>; })}
      {!rows?.length && <p className="muted" style={{ padding: 20 }}>Пока пусто. {tab === "women" || tab === "men" ? "Подходящие появятся после поиска и проверки AI." : ""}</p>}</div>
    {(count ?? 0) > per && <div className="row">{page > 0 && <a className="btn" href={`/casting?tab=${tab}&page=${page - 1}`}>← Назад</a>}<span className="muted">{page * per + 1}–{Math.min(count ?? 0, page * per + per)} из {count}</span>{(page + 1) * per < (count ?? 0) && <a className="btn" href={`/casting?tab=${tab}&page=${page + 1}`}>Дальше →</a>}</div>}
  </div>;
}
