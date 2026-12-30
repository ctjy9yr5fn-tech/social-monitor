// 由 data.json 算出某帳號、某項目、某一天的狀態（以台北時間切日）
export const TYPES = [
  { id: 'yt_video', feed: 'yt_video', group: 'YouTube', name: '長影片' },
  { id: 'yt_short', feed: 'yt_short', group: 'YouTube', name: '短影片' },
  { id: 'yt_post', feed: 'yt_post', group: 'YouTube', name: '貼文' },
  { id: 'ig_post', feed: 'ig', group: 'Instagram', name: '貼文' },
  { id: 'ig_reel', feed: 'ig', group: 'Instagram', name: '短影片' },
  { id: 'th_post', feed: 'th_post', group: 'Threads', name: '發文' },
  { id: 'th_reply', feed: 'th_reply', group: 'Threads', name: '海巡回覆' },
];
export const DAY = 864e5;
const TPE = 8 * 36e5;
export const dayOf = t => Math.floor((t + TPE) / DAY); // 台北日序號
export const dayStart = d => d * DAY - TPE;

// state: yes 有更新 / no 沒更新 / wait 今天還沒更新 / unknown 無法判斷
export function cell(data, account, type, day) {
  const items = data.items.filter(i => i.a === account && i.type === type.id && dayOf(i.t) === day);
  const f = data.feeds[`${account}:${type.feed}`];
  const from = dayStart(day), to = from + DAY;
  const lastOk = f?.lastOk ?? 0;
  const seenFrom = f?.coverFrom != null && f.coverFrom <= from;
  const gap = (f?.gaps || []).some(([a, b]) => a < to && b > from);
  const partial = !seenFrom || gap;
  if (items.length) return { state: 'yes', items, partial };
  if (!f || f.lastOk == null) return { state: 'unknown', items, why: f?.error || '還沒檢查過' };
  if (partial) return { state: 'unknown', items, why: '這段時間沒有監控紀錄' };
  if (lastOk >= to) return { state: 'no', items };
  if (f.error) return { state: 'unknown', items, why: f.error };
  if (lastOk < from) return { state: 'unknown', items, why: '這天還沒檢查' };
  return { state: 'wait', items };
}
