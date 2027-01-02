// 全員比較表與「需要注意」區塊的畫面
import { alerts, label, summary } from './insight.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const big = n => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '萬' : n.toLocaleString());
const KIND = { stop: '斷更', drop: '下滑', low: '觀看低', hit: '爆款' };

export function drawAlerts(box, data, members, now, open) {
  const all = alerts(data, members, now), many = new Set(members.map(m => m.team)).size > 1;
  const col = (title, list, none) => {
    const c = el('div'), h = el('h3', '', title), ul = el('ul'), rest = el('details'), others = el('ul');
    rest.append(el('summary', '', `再看 ${list.length - 3} 則`), others);
    if (list.length) h.append(el('span', 'num', list.length));
    for (const a of list) {
      const li = el('li'), text = el('span'), name = el('button', '', a.acc.name);
      name.onclick = () => open(a.acc);
      text.append(name, many ? el('small', '', a.acc.team) : '', el('span', '', a.text));
      if (a.item && /^https:\/\//.test(a.item.url)) {
        const link = el('a', '', a.item.title || '打開內容');
        link.href = a.item.url; link.target = '_blank'; link.rel = 'noopener';
        text.append(link);
      }
      li.append(a.score === 0 && a.kind === 'stop' ? el('b', 'low', '未開始') : el('b', a.kind, KIND[a.kind]), text); // 0 分：從沒發布過的新頻道
      (a.kind === 'hit' && ul.children.length >= 3 ? others : ul).append(li);
    }
    c.append(h, list.length ? ul : el('p', '', none));
    if (others.children.length) c.append(rest);
    return c;
  };
  box.replaceChildren(col('需要注意', all.filter(a => a.kind !== 'hit'), '目前沒有需要注意的項目。'), col('表現突出', all.filter(a => a.kind === 'hit'), '近 7 天沒有特別突出的內容。'));
}

const views = t => ({ text: s => (s[t] == null ? '–' : big(s[t])), note: s => `${s[t + '_n']} 則` });
const TYPES4 = ['yt_video', 'yt_short', 'yt_live', 'ig_reel'];
const fans = p => ({ text: s => (s[p + '_fans'] == null ? '–' : s[p + '_fans'] ? (s[p + '_fans'] > 0 ? '+' : '−') + Math.abs(s[p + '_fans']).toLocaleString() : '持平'), note: s => (s[p + '_now'] == null ? '沒有紀錄' : `共 ${p === 'yt' && s.yt_now >= 1000 ? '約 ' : ''}${big(s[p + '_now'])} 人`), tone: s => (s[p + '_fans'] > 0 ? 'up' : s[p + '_fans'] < 0 ? 'down' : '') });
let by = 'days', desc = true;

export function drawCompare(box, data, members, last, span, day1, open) {
  const COLS = [
    ['days', 'YT 發布', '天數', { text: s => (s.days == null ? '–' : String(s.days)), note: s => (s.days == null ? '沒有 YT' : `共 ${span} 天`) }],
    ...TYPES4.map(t => (day1 ? [t + '_24', label(t), '24 小時觀看', views(t + '_24')] : [t, label(t), '一般觀看', views(t)])),
    ['rate', '互動率', '讚＋留言', { text: s => (s.rate == null ? '–' : s.rate.toFixed(1) + '%'), note: () => '\u00a0' }],
    ['yt_fans', 'YT 訂閱', '增減', fans('yt')], ['ig_fans', 'IG 粉絲', '增減（較慢）', fans('ig')],
  ];
  // 沒有人用 IG 時，不顯示 IG 欄位
  if (!members.some(m => m.instagram)) COLS.splice(0, COLS.length, ...COLS.filter(c => !c[0].startsWith('ig_')));
  // 切換累積／24 小時時，沿用同一欄的排序
  if (!COLS.some(c => c[0] === by)) by = by.endsWith('_24') ? by.slice(0, -3) : by + '_24';
  if (!COLS.some(c => c[0] === by)) by = 'days';
  const redraw = id => { const x = box.querySelector('.scroll').scrollLeft; drawCompare(box, data, members, last, span, day1, open); box.querySelector('.scroll').scrollLeft = x; document.getElementById(id).focus({ preventScroll: true }); };
  const rows = members.map(m => summary(data, m, last, span));
  const val = s => s[by] ?? null;
  rows.sort((a, b) => (val(a) == null) - (val(b) == null) || (desc ? val(b) - val(a) : val(a) - val(b)));
  const scroll = el('div', 'scroll'), t = el('table'), head = el('tr'), many = new Set(members.map(m => m.team)).size > 1;
  head.append(el('th', '', '成員'));
  for (const [key, name, unit] of COLS) {
    const th = el('th'), b = el('button', '', name);
    b.id = 'by-' + key;
    b.append(el('small', '', unit + (by === key ? (desc ? ' ↓' : ' ↑') : '')));
    th.setAttribute('aria-sort', by === key ? (desc ? 'descending' : 'ascending') : 'none');
    b.onclick = () => { if (by === key) desc = !desc; else { by = key; desc = true; } redraw(b.id); };
    th.append(b);
    head.append(th);
  }
  t.append(head);
  for (const s of rows) {
    const tr = el('tr'), th = el('th'), b = el('button', '', s.acc.name);
    if (many) b.append(el('small', '', s.acc.team));
    b.onclick = () => open(s.acc);
    th.append(b);
    tr.append(th);
    for (const [key, , , c] of COLS) {
      const td = el('td', by === key ? 'on' : ''), max = Math.max(...rows.map(r => r[key] ?? 0));
      td.append(el('b', `num ${c.tone?.(s) || ''}`, c.text(s)), el('small', '', c.note(s)));
      // 小橫條：和這一欄最高的人相比
      if (!c.tone) { const bar = el('i'); bar.style.width = max ? (s[key] ?? 0) / max * 100 + '%' : 0; td.append(bar); }
      tr.append(td);
    }
    t.append(tr);
  }
  scroll.append(t);
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', '全員比較表，可左右捲動');
  box.replaceChildren(scroll, el('p', 'cn', (day1 ? '「24 小時觀看」是每支內容發布滿 24 小時當時的觀看數，新舊內容站在同樣的起點比，取中間那一支。還沒滿 24 小時，或開始記錄前發布的不列入。' : '') + '點欄位名稱可以排序，點名字看所有內容。「一般觀看」取中間那一支的數字，不會被單一爆款拉高。互動率是讚加留言除以觀看數。只算到昨天；粉絲從 12/31 開始記錄，未滿期間前是目前累積的增減。IG 公開的粉絲數會延後更新，短時間內常顯示持平。'));
}
