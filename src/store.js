// 合併抓取結果，並記錄「哪段時間確定看得到」，避免把「沒抓到」誤報成「沒更新」
const KEEP = 90 * 864e5;

// 置頂貼文會排在最前面但時間很舊：比後面任何一篇舊的都不算進涵蓋範圍
export function reach(times) {
  const rest = times.filter((t, i) => !times.slice(i + 1).some(u => u > t));
  return rest.length ? Math.min(...rest) : null;
}

// 發布滿 24 小時的觀看數：取滿 24 小時後第一次讀到的數字，超過 27 小時才讀到就不記，才能公平比較
// 直播的開播時間若是推算的（rough），誤差約 1 小時，仍然採用
const H = 36e5;
export const wants24 = (i, now) => !i.v24 && !i.approx && !i.live && now - i.t >= 24 * H && now - i.t <= 27 * H;
export function mark24(i, now) {
  if (wants24(i, now) && Number.isInteger(i.views)) i.v24 = [i.views, Math.round((now - i.t) / H * 10) / 10];
}

export function mergeFeed(db, key, account, result, now) {
  const feed = db.feeds[key] ??= { lastOk: null, coverFrom: null, gaps: [] };
  feed.lastTry = now;
  if (result.error) { feed.error = result.error; return; }
  delete feed.error;

  const known = new Map(db.items.map(i => [i.id, i]));
  const times = [];
  for (const it of result.items) {
    const old = known.get(it.id);
    if (old) {
      for (const k of ['likes', 'comments', 'views', 'watching']) if (it[k] !== undefined) old[k] = it[k];
      if (it.type === 'yt_live') {
        if (it.live) { old.live = it.live; if (old.rough && !it.rough) { old.t = it.t; delete old.rough; } }
        else if (old.dur == null) { old.dur = it.dur; delete old.live; delete old.watching; }
      } else if (old.approx && !it.approx) { old.t = it.t; delete old.approx; }
      if (it.views != null) mark24(old, now);
      times.push(old.t);
      continue;
    }
    const item = { a: account, ...it };
    if (!item.approx) delete item.approx;
    if (!item.rough) delete item.rough;
    if (it.views != null) mark24(item, now);
    times.push(item.t);
    db.items.push(item);
  }

  const from = result.complete ? 0 : reach(times) ?? now;
  if (result.complete) { feed.coverFrom = 0; feed.gaps = []; }
  else if (feed.lastOk == null) feed.coverFrom = from;
  else if (from > feed.lastOk) feed.gaps.push([feed.lastOk, from]);
  // 之後看到更早的內容（例如分批補查），涵蓋範圍往前延伸
  if (from <= (feed.lastOk ?? from) && from < feed.coverFrom && !feed.gaps.some(g => g[1] > from)) feed.coverFrom = from;
  feed.lastOk = now;
}

// 限動只查得到「現在有沒有」，所以存成連續時段 [開始, 結束, 有無]
const STORY_GAP = 90 * 6e4;
export function mergeStory(db, key, result, now) {
  const feed = db.feeds[key] ??= { lastOk: null, spans: [] };
  feed.lastTry = now;
  if (result.error || result.story == null) { feed.error = result.error || 'Instagram 沒有提供限動狀態'; return; }
  delete feed.error;
  const last = feed.spans.at(-1);
  if (last && last[2] === result.story && now - last[1] <= STORY_GAP) last[1] = now;
  else feed.spans.push([now, now, result.story]);
  feed.lastOk = now;
}

// 粉絲數只在變動時存一筆 [時間, 數量]；換了帳號（who 不同）就從頭記，避免算出假的暴增暴跌
export function mergeFans(db, key, n, now, who) {
  if (!Number.isInteger(n)) return;
  const f = (db.fans ??= {})[key] ??= { last: now, pts: [] };
  if (who && f.who && f.who !== who) f.pts = [];
  if (who) f.who = who;
  if (f.pts.at(-1)?.[1] !== n) f.pts.push([now, n]);
  f.last = now;
}

export function prune(db, now) {
  db.items = db.items.filter(i => i.t > now - KEEP).sort((a, b) => b.t - a.t);
  for (const f of Object.values(db.fans ?? {})) f.pts = f.pts.filter((p, i) => p[0] > now - KEEP || !(f.pts[i + 1]?.[0] <= now - KEEP));
  for (const f of Object.values(db.feeds)) {
    if (f.gaps) f.gaps = f.gaps.filter(g => g[1] > now - KEEP);
    if (f.spans) f.spans = f.spans.filter(s => s[1] > now - KEEP);
  }
}
