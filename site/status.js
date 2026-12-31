// 由 data.json 算出某帳號、某項目、某一天的狀態（以台北時間切日）
export const TYPES = [
  { id: 'yt_video', feed: 'yt_video', group: 'YouTube', name: '長影片' },
  { id: 'yt_short', feed: 'yt_short', group: 'YouTube', name: '短影片' },
  { id: 'yt_live', feed: 'yt_live', group: 'YouTube', name: '直播' },
  { id: 'yt_post', feed: 'yt_post', group: 'YouTube', name: '貼文' },
  { id: 'ig_post', feed: 'ig', group: 'Instagram', name: '貼文' },
  { id: 'ig_reel', feed: 'ig', group: 'Instagram', name: '短影片' },
  { id: 'ig_story', feed: 'ig_story', group: 'Instagram', name: '限動' },
  { id: 'th_post', feed: 'th_post', group: 'Threads', name: '發文' },
  { id: 'th_reply', feed: 'th_reply', group: 'Threads', name: '海巡回覆' },
];
// 名單上沒給的平台（YouTube、Threads）不檢查，也不列入計算
export const has = (acc, type) => (type.group === 'YouTube' ? !!acc.youtube : type.group === 'Threads' ? !!acc.threads : true);
export const DAY = 864e5;
const TPE = 8 * 36e5;
export const dayOf = t => Math.floor((t + TPE) / DAY); // 台北日序號
export const dayStart = d => d * DAY - TPE;

// 限動存活 24 小時：某刻 T 看得到，代表 T 之前 24 小時內發過；看不到就代表那段時間沒有
// 平台偶爾整輪擋掉檢查：2 小時內成功讀過就沿用上次結果，不馬上變成「無法判斷」
const broken = f => !!f.error && (f.lastTry ?? Infinity) - (f.lastOk ?? 0) > 2 * 36e5;
const SLOP = 10 * 6e4, NEAR = 90 * 6e4;
function storyCell(f, day) {
  const from = dayStart(day), to = from + DAY;
  if (!f?.spans?.length) return { state: 'unknown', items: [], why: f?.error || '還沒檢查過' };
  const yes = (t, note) => ({ state: 'yes', check: true, items: [{ t, note }] });
  for (const [i, [a, b, on]] of f.spans.entries()) {
    if (!on) continue;
    const lo = Math.max(a - DAY, i ? f.spans[i - 1][1] : 0);
    if (lo >= from - SLOP && a > from && a <= to + SLOP) return yes(a, '這時偵測到新限動');
    if (a <= to + SLOP && b >= to - SLOP) return yes(null, '當天有發限動（時間無法判斷）');
  }
  if (f.spans.some(([a, b, on]) => !on && b >= to && a <= to + NEAR)) return { state: 'no', items: [] };
  const last = f.spans.at(-1);
  if (f.lastOk >= from && f.lastOk < to) {
    if (last[2]) return { state: 'maybe', items: [], why: '目前看得到限動，但可能是昨天發的。限動會保留 24 小時，午夜後就能確定今天有沒有發。' };
    if (!broken(f)) return { state: 'wait', items: [] };
  }
  return { state: 'unknown', items: [], why: f.error || '這段時間沒有監控紀錄' };
}

// state: yes 有更新 / no 沒更新 / wait 今天還沒更新 / unknown 無法判斷
export function cell(data, account, type, day) {
  if (type.id === 'ig_story') return storyCell(data.feeds[`${account}:ig_story`], day);
  const items = data.items.filter(i => i.a === account && i.type === type.id && dayOf(i.t) === day);
  const f = data.feeds[`${account}:${type.feed}`];
  const from = dayStart(day), to = from + DAY;
  const lastOk = f?.lastOk ?? 0;
  const seenFrom = f?.coverFrom != null && f.coverFrom <= from;
  const gap = (f?.gaps || []).some(([a, b]) => a < to && b > from);
  const partial = !seenFrom || gap;
  if (items.length) return { state: 'yes', items, partial, liveNow: items.some(i => i.live && i.live === f?.lastOk) };
  // 跨夜直播算在開播那天，但今天這格要看得出還在播
  const over = type.id === 'yt_live' && lastOk >= from && lastOk < to && data.items.find(i => i.a === account && i.type === type.id && i.live && i.live === f.lastOk);
  if (over) return { state: 'maybe', items, mark: 'LIVE', why: `仍在直播中（前一天開播，算在開播那天）：${over.title}` };
  if (!f || f.lastOk == null) return { state: 'unknown', items, why: f?.error || '還沒檢查過' };
  if (partial) return { state: 'unknown', items, why: '這段時間沒有監控紀錄' };
  if (lastOk >= to) return { state: 'no', items };
  if (broken(f)) return { state: 'unknown', items, why: f.error };
  if (lastOk < from) return { state: 'unknown', items, why: '這天還沒檢查' };
  return { state: 'wait', items };
}

// 某人近幾天的內容（海巡回覆不算）
export const LIST_DAYS = [7, 14, 30];
export function recent(data, account, today, span = 14) {
  const from = today - span + 1;
  const items = data.items.filter(i => i.a === account && i.type !== 'th_reply' && dayOf(i.t) >= from && dayOf(i.t) <= today);
  // 開始監控前看不到的部分：列出哪些來源的紀錄不滿這段期間
  const short = [['ig', 'IG'], ['th_post', 'Threads'], ['yt_post', 'YT 貼文'], ['yt_video', 'YT 長片'], ['yt_live', 'YT 直播']]
    .filter(([f]) => { const feed = data.feeds[`${account}:${f}`]; return feed && (feed.coverFrom == null || feed.coverFrom > dayStart(from)); }).map(([, name]) => name);
  return { items, short };
}

export const fanAt = (f, t) => f?.pts.findLast(p => p[0] <= t)?.[1] ?? null;
// 所選日期往前 span 天的增減；紀錄不滿就從第一筆算起
export function growth(f, day, span = 7) {
  const end = f && Math.min(dayStart(day + 1), f.last);
  const now = f ? fanAt(f, end) : null;
  if (now == null) return null;
  const from = Math.max(end - span * DAY, f.pts[0][0]);
  return { now, diff: now - fanAt(f, from), days: (end - from) / DAY };
}
// 直播期間的訂閱增減：開播前最後一次檢查，比對結束後的下一次檢查
export function liveGain(f, start, end) {
  const a = fanAt(f, start), b = f && fanAt(f, Math.min(f.last, end + 35 * 6e4));
  return a == null || b == null || f.last < start ? null : b - a;
}

// 每日數據：某天發布的內容，到目前累積的觀看／讚／留言。last 是最後一天，往前 span 天，並附前一期總和
const NEEDS_CHECK = /^(yt_(video|short|live)|ig_reel)$/;
export function series(data, account, type, metric, last, span) {
  const feed = data.feeds[`${account}:${type.feed}`];
  const items = data.items.filter(i => i.a === account && i.type === type.id);
  let pending = 0;
  const at = day => {
    const list = items.filter(i => dayOf(i.t) === day), from = dayStart(day);
    const covered = feed?.coverFrom != null && feed.coverFrom <= from && !(feed.gaps || []).some(([a, b]) => a < from + DAY && b > from);
    const known = list.filter(i => i[metric] != null);
    // 還沒逐支查過的才算「補查中」；查過仍沒有，是作者關閉或平台不公開
    pending += list.filter(i => i[metric] == null && !i.statsAt && NEEDS_CHECK.test(type.id)).length;
    const v = known.length ? known.reduce((n, i) => n + i[metric], 0) : !list.length && covered ? 0 : null;
    return { day, v, n: list.length, covered };
  };
  const range = end => Array.from({ length: span }, (_, i) => at(end - span + 1 + i));
  const points = range(last), before = range(last - span);
  const sum = l => l.reduce((n, p) => n + (p.v ?? 0), 0);
  const count = l => l.reduce((n, p) => n + p.n, 0), full = [...points, ...before].every(p => p.covered);
  return { points, total: sum(points), prev: full ? sum(before) : null, pending, posts: { total: count(points), prev: full ? count(before) : null } };
}
