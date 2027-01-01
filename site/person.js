// 點名字打開的「近期作品」視窗
import { TYPES, LIST_DAYS, dayOf, dayStart, recent } from './status.js';
import { WATCHED, median } from './insight.js';

const SHORT_NAME = { yt_video: 'YT 長片', yt_short: 'YT 短片', yt_live: 'YT 直播', yt_post: 'YT 貼文', ig_post: 'IG 貼文', ig_reel: 'IG 短片', th_post: 'Threads' };
const SORT = [['t', '最新'], ['views', '觀看'], ['likes', '讚'], ['comments', '留言']];
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmt = (t, o) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hourCycle: 'h23', ...o }).format(t);
const big = n => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '萬' : n.toLocaleString());

// 發布滿 24 小時的觀看數；還沒滿就寫還差多久
export const first24 = i => {
  if (i.v24) return `24 小時觀看 ${i.v24[0].toLocaleString()}${i.views > i.v24[0] ? `，之後 +${(i.views - i.v24[0]).toLocaleString()}` : ''}`;
  const left = 24 - (Date.now() - i.t) / 36e5;
  return left > 0 && WATCHED.includes(i.type) && !i.approx ? `還差 ${Math.ceil(left)} 小時滿一天` : '';
};

let data, acc, icons, type = '', by = 't', days = 14;

export function openPerson(d, a, icon) {
  data = d; acc = a; icons = icon; type = '';
  draw();
  if (!$('person').open) $('person').showModal();
}

function button(id, text, on, go) {
  const b = el('button', '', text);
  b.id = id;
  b.setAttribute('aria-pressed', on);
  b.onclick = () => {
    const x = $('person').querySelector('.chips')?.scrollLeft ?? 0;
    go(); draw();
    $('person').querySelector('.chips').scrollLeft = x;
    $(id)?.focus({ preventScroll: true });
  };
  return b;
}

// YouTube 直接用影片縮圖；IG 用檢查時存下來的小圖；其餘顯示平台圖示
function thumb(i) {
  const group = TYPES.find(t => t.id === i.type).group, box = el('div', `th ${group}${i.thumb ? ' sq' : ''}`);
  box.innerHTML = icons[group];
  const src = /^yt_(video|short|live)$/.test(i.type) ? `https://i.ytimg.com/vi/${encodeURIComponent(i.id)}/mqdefault.jpg` : i.thumb ? `thumbs/${encodeURIComponent(i.id)}.webp?${i.thumb}` : '';
  if (src) {
    const img = el('img');
    img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();
    img.src = src;
    box.append(img);
  }
  return box;
}

function card(i, usual) {
  const link = /^https:\/\//.test(i.url), row = el(link ? 'a' : 'div', 'pi'), main = el('div', 'pm'), info = el('p', 'pd'), nums = el('div', 'pn3');
  if (link) { row.href = i.url; row.target = '_blank'; row.rel = 'noopener'; }
  const when = `${i.approx ? '約 ' : ''}${by === 't' ? '' : fmt(i.t, { month: 'numeric', day: 'numeric' }) + ' '}${i.approx ? '' : fmt(i.t, { hour: '2-digit', minute: '2-digit' })}`;
  info.append(el('span', 'tag ' + TYPES.find(t => t.id === i.type).group, SHORT_NAME[i.type]), when);
  main.append(info, el('p', 'pt2', i.title || '（無標題）'));
  const times = usual[i.type] ? i.views / usual[i.type] : 0;
  if (times >= 2 && i.views >= 100) info.append(el('span', 'best', `平常的 ${times >= 10 ? Math.round(times) : times.toFixed(1)} 倍`));
  if (first24(i)) main.append(el('p', 'pd', first24(i)));
  for (const [k, name] of SORT.slice(1)) {
    const c = el('div', by === k ? 'on' : '');
    if (k !== 'views' || WATCHED.includes(i.type)) c.append(el('b', i[k] == null ? 'num na' : 'num', i[k] == null ? '–' : big(i[k])), el('span', '', name));
    nums.append(c);
  }
  row.append(thumb(i), main, nums);
  return row;
}

function draw() {
  const box = $('person'), today = dayOf(Date.now());
  const { items: all, short } = recent(data, acc.id, today, days);
  if (type && !all.some(i => i.type === type)) type = '';
  const items = all.filter(i => !type || i.type === type).sort((a, b) => (b[by] ?? -1) - (a[by] ?? -1) || b.t - a.t);
  // 「平常」用他自己近 30 天同類型的中間值，至少 5 則才比
  const month = recent(data, acc.id, today, 30).items, usual = {};
  for (const t of WATCHED) { const v = month.filter(i => i.type === t && i.views != null).map(i => i.views); if (v.length >= 5) usual[t] = median(v); }

  const top = el('div', 'pt'), line = el('div', 'pl'), h = el('h2', '', acc.name), close = el('button', 'close', '關閉');
  h.id = 'pname';
  close.onclick = () => box.close();
  line.append(h);
  const mates = data.accounts.filter(a => a.team === acc.team), at = mates.findIndex(a => a.id === acc.id);
  if (mates.length > 1) for (const [id, step, name] of [['pp', -1, '‹'], ['pq', 1, '›']]) {
    const to = mates[(at + step + mates.length) % mates.length], b = button(id, name, false, () => { acc = to; });
    b.className = 'step';
    b.removeAttribute('aria-pressed');
    b.setAttribute('aria-label', `${step < 0 ? '上一位' : '下一位'}：${to.name}`);
    line.append(b);
  }
  line.append(close);
  const range = el('div', 'seg'), sort = el('div', 'seg'), tools = el('div', 'po'), chips = el('nav', 'chips');
  for (const n of LIST_DAYS) range.append(button('pr-' + n, `${n} 天`, n === days, () => { days = n; }));
  sort.append(el('span', '', '排序'));
  for (const [k, name] of SORT) { const b = button('ps-' + k, name, k === by, () => { by = k; }); b.setAttribute('aria-label', k === 't' ? '依時間排序' : `依${name}數排序`); sort.append(b); }
  range.setAttribute('role', 'group'); range.setAttribute('aria-label', '選擇期間');
  sort.setAttribute('role', 'group'); sort.setAttribute('aria-label', '排序方式');
  tools.append(range, sort);
  chips.setAttribute('aria-label', '篩選類型');
  for (const [id, name] of [['', '全部'], ...Object.entries(SHORT_NAME)]) {
    const n = all.filter(i => !id || i.type === id).length;
    if (!id || n) chips.append(button('pf-' + id, `${name} ${n}`, id === type, () => { type = id; }));
  }
  top.append(line, tools, chips);

  const list = el('div'), sum = el('div', 'ps'), total = k => items.reduce((n, i) => n + (i[k] ?? 0), 0);
  list.id = 'plist';
  for (const [name, v] of [['則數', items.length], ['觀看', total('views')], ['讚', total('likes')], ['留言', total('comments')]]) {
    const c = el('div');
    c.append(el('span', '', name), el('b', 'num', big(v)));
    sum.append(c);
  }
  list.append(sum);
  let day = null;
  for (const i of items) {
    const d = dayOf(i.t);
    if (by === 't' && d !== day) {
      day = d;
      const n = items.filter(x => dayOf(x.t) === d).length, date = fmt(dayStart(d), { month: 'numeric', day: 'numeric', weekday: 'short' });
      const head = el('h3', '', d === today ? `今天 ${date}` : d === today - 1 ? `昨天 ${date}` : date);
      head.append(el('span', '', `${n} 則`));
      list.append(head);
    }
    list.append(card(i, usual));
  }
  if (!items.length) list.append(el('p', 'pn', '這段期間沒有內容。'));
  list.append(el('p', 'pn', `「–」是還沒查到或作者關閉。貼文都沒有公開觀看數。「平常」是他自己近 30 天同類型的中間值。${short.length ? short.join('、') + ' 較早的內容在開始監控前就看不到了，所以沒有列出。' : ''}`));
  box.replaceChildren(top, list);
}
