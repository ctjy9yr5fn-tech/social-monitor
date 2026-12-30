// 合併抓取結果，並記錄「哪段時間確定看得到」，避免把「沒抓到」誤報成「沒更新」
const KEEP = 90 * 864e5;

// 置頂貼文會排在最前面但時間很舊：比後面任何一篇舊的都不算進涵蓋範圍
export function reach(times) {
  const rest = times.filter((t, i) => !times.slice(i + 1).some(u => u > t));
  return rest.length ? Math.min(...rest) : null;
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
      if (old.approx && !it.approx) { old.t = it.t; delete old.approx; }
      times.push(old.t);
      continue;
    }
    const item = { a: account, ...it };
    if (!item.approx) delete item.approx;
    times.push(item.t);
    db.items.push(item);
  }

  const from = result.complete ? 0 : reach(times) ?? now;
  if (result.complete) { feed.coverFrom = 0; feed.gaps = []; }
  else if (feed.lastOk == null) feed.coverFrom = from;
  else if (from > feed.lastOk) feed.gaps.push([feed.lastOk, from]);
  feed.lastOk = now;
}

export function prune(db, now) {
  db.items = db.items.filter(i => i.t > now - KEEP).sort((a, b) => b.t - a.t);
  for (const f of Object.values(db.feeds)) f.gaps = f.gaps.filter(g => g[1] > now - KEEP);
}
