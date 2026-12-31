// 全員比較與「需要注意」的判斷。只用已經記錄到的資料，資料不夠就不下結論
import { TYPES, dayOf, growth, has } from './status.js';

const DAY = 864e5;
const CONTENT = ['yt_video', 'yt_short', 'yt_live', 'yt_post', 'ig_post', 'ig_reel'];
export const WATCHED = ['yt_video', 'yt_short', 'yt_live', 'ig_reel']; // 有公開觀看數的類型
const typeOf = id => TYPES.find(t => t.id === id);
export const label = id => `${typeOf(id).group === 'YouTube' ? 'YT' : 'IG'} ${typeOf(id).name}`;

export function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

// 最近 span 個完整的日子（到 last 為止）
export function summary(data, acc, last, span) {
  const items = data.items.filter(i => i.a === acc.id && dayOf(i.t) <= last && dayOf(i.t) > last - span);
  const out = { acc, days: acc.youtube ? new Set(items.filter(i => /^yt_(video|short|live)$/.test(i.type)).map(i => dayOf(i.t))).size : null };
  for (const t of WATCHED) {
    const views = items.filter(i => i.type === t && i.views != null).map(i => i.views);
    out[t] = median(views);
    out[t + '_n'] = items.filter(i => i.type === t).length;
    const day1 = items.filter(i => i.type === t && i.v24).map(i => i.v24[0]);
    out[t + '_24'] = median(day1);
    out[t + '_24_n'] = day1.length;
  }
  const full = items.filter(i => i.views > 0 && i.likes != null && WATCHED.includes(i.type));
  const views = full.reduce((n, i) => n + i.views, 0);
  out.rate = views >= 100 ? full.reduce((n, i) => n + i.likes + (i.comments ?? 0), 0) / views * 100 : null;
  for (const p of ['yt', 'ig']) {
    const g = growth(data.fans?.[`${acc.id}:${p}`], last + 1, span);
    out[p + '_fans'] = g?.diff ?? null;
    out[p + '_now'] = g?.now ?? null;
  }
  return out;
}

export function alerts(data, members, now) {
  const today = dayOf(now), out = [];
  const add = (acc, kind, score, text, item) => out.push({ acc, kind, score, text, item });
  for (const acc of members) {
    const mine = data.items.filter(i => i.a === acc.id && CONTENT.includes(i.type));
    // 最近一天沒有成功檢查過的來源，不判斷有沒有發
    const fresh = t => now - (data.feeds[`${acc.id}:${typeOf(t).feed}`]?.lastOk ?? 0) < DAY;
    const idle = list => today - 1 - Math.max(...list.map(i => dayOf(i.t))); // 已經空了幾個完整的日子
    const all = CONTENT.filter(t => has(acc, typeOf(t))).every(fresh);
    if (!acc.youtube && !acc.instagram) continue;
    if (all && !mine.length) { add(acc, 'stop', 0, '還沒有發布過任何內容'); continue; }
    const quiet = all && idle(mine) >= 2;
    if (quiet) add(acc, 'stop', 100 + idle(mine), `${[acc.youtube && 'YT', acc.instagram && 'IG'].filter(Boolean).join(' 和 ')} 已經 ${idle(mine)} 天沒有新內容`);

    const hits = [];
    for (const t of WATCHED) {
      const list = mine.filter(i => i.type === t), name = label(t);
      // 這種內容平常固定會發，卻停了超過平常間隔的 3 倍
      const days = [...new Set(list.map(i => dayOf(i.t)).filter(d => d > today - 45))].sort((a, b) => a - b);
      if (!quiet && fresh(t) && days.length >= 4) {
        const usual = median(days.slice(1).map((d, k) => d - days[k])), gap = idle(list);
        if (gap >= 3 && gap >= usual * 3) add(acc, 'stop', gap, `${name}停了 ${gap} 天，平常${usual <= 1 ? '幾乎每天' : `約 ${usual} 天`}一次`);
      }
      const seen = list.filter(i => i.views != null), between = (a, b) => seen.filter(i => dayOf(i.t) >= today - a && dayOf(i.t) <= today - b).map(i => i.views);
      // 一般觀看下滑：前 2～8 天和再往前 14 天比。最近兩天還在累積，不列入
      // 兩邊都有夠多「24 小時觀看」時改用它比，新舊內容的累積時間才一樣
      const day1 = (x, y) => list.filter(i => i.v24 && dayOf(i.t) >= today - x && dayOf(i.t) <= today - y).map(i => i.v24[0]);
      const fair = day1(8, 2).length >= 3 && day1(22, 9).length >= 3, pick = fair ? day1 : between;
      const recent = pick(8, 2), before = pick(22, 9), a = median(recent), b = median(before);
      if (recent.length >= 3 && before.length >= 3 && b >= 50 && a <= b / 2) add(acc, 'drop', 50 + (1 - a / b) * 40, `${name}${fair ? ' 24 小時' : '一般'}觀看從 ${b.toLocaleString()} 降到 ${a.toLocaleString()}`);
      // 發得不少但幾乎沒人看：前 2～15 天
      const two = between(15, 2);
      if (two.length >= 5 && median(two) <= 20) add(acc, 'low', 40 - median(two), `${name}近兩週 ${two.length} 則，一般只有 ${median(two)} 次觀看`);
      // 爆款：近 7 天某一支達到自己平常的 5 倍以上，每人只列最突出的一支
      const base = median(between(35, 1));
      const hit = seen.filter(i => dayOf(i.t) >= today - 7).sort((x, y) => y.views - x.views)[0];
      if (hit && between(35, 1).length >= 5 && hit.views >= 200 && hit.views >= base * 5) hits.push([hit.views, `${name} ${hit.views.toLocaleString()} 次觀看，平常約 ${base.toLocaleString()}`, hit]);
    }
    if (hits.length) add(acc, 'hit', ...hits.sort((a, b) => b[0] - a[0])[0]);
  }
  const order = { stop: 0, drop: 1, low: 2, hit: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || b.score - a.score);
}
