// 數據曲線頁：每種內容、每個數據各一張折線圖，並和前一期比較
import { TYPES, series, dayStart, has } from './status.js';

const GROUPS = [
  ['yt_live', ['views', 'likes', 'comments']], ['yt_video', ['views', 'likes', 'comments']], ['yt_short', ['views', 'likes', 'comments']],
  ['ig_reel', ['views', 'likes', 'comments']], ['yt_post', ['likes', 'comments']], ['ig_post', ['likes', 'comments']],
];
const NAME = { views: '觀看', likes: '讚', comments: '留言' };
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const svg = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const date = d => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(dayStart(d));
const short = n => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '萬' : n.toLocaleString());

const label = type => { const yt = type.group === 'YouTube'; return [el('span', `tag ${type.group}`, yt ? 'YT' : 'IG'), type.name]; };

// 回傳 [樣式, 變化, 說明, 總覽用短字]
function trend(s, span) {
  if (s.pending) return ['wait', '補查中', `還差 ${s.pending} 則`];
  if (s.prev == null) return ['wait', '還不能比較', `前 ${span} 天紀錄不足`];
  const before = `前 ${span} 天 ${short(s.prev)}`, gap = Math.abs(s.total - s.prev);
  if (!gap) return ['same', '持平', before];
  // 前期是 0 或基數太小時，百分比會失真，改寫增減的數量
  const up = s.total > s.prev;
  return [up ? 'up' : 'down', `${up ? '▲ 增加' : '▼ 減少'} ${s.prev && gap < s.prev * 10 ? (Math.round(gap / s.prev * 100) || '不到 1') + '%' : short(gap)}`, before];
}

function chart(box, s, label) {
  const W = box.clientWidth, H = 124, L = 8, R = 10, T = 24, B = 22;
  if (!W) return;
  const max = Math.max(...s.points.map(p => p.v ?? 0));
  const x = i => L + 6 + i * (W - L - R - 6) / (s.points.length - 1), y = v => H - B - (max ? v / max : 0) * (H - T - B);
  const g = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `${label}每日折線圖，最高 ${max}` });
  g.append(svg('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), class: 'axis' }));
  for (const k of [.5, 1]) g.append(svg('line', { x1: L, x2: W - R, y1: y(max * k), y2: y(max * k), class: 'grid' }));
  const text = (tx, ty, t, anchor, cls = '') => { const e = svg('text', { x: tx, y: ty, 'text-anchor': anchor, class: cls }); e.textContent = t; g.append(e); };
  const end = s.points.length - 1, mid = Math.floor(end / 2);
  for (const [i, anchor] of [[0, 'start'], [mid, 'middle'], [end, 'end']]) text(anchor === 'start' ? L : anchor === 'end' ? W - R : x(i), H - 5, date(s.points[i].day), anchor);
  // 沒有紀錄的日子斷開，不連成假的趨勢
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      const line = run.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join('');
      g.append(svg('path', { d: `${line}L${run.at(-1)[0]} ${y(0)}L${run[0][0]} ${y(0)}Z`, class: 'area' }), svg('path', { d: line, class: 'line' }));
    }
    run = [];
  };
  s.points.forEach((p, i) => { if (p.v == null) flush(); else run.push([x(i), y(p.v)]); });
  flush();
  s.points.forEach((p, i) => { if (p.v != null && p.n) g.append(svg('circle', { cx: x(i), cy: y(p.v), r: 4, class: 'dot' })); });
  const top = s.points.findIndex(p => p.v === max);
  text(x(top), y(max) - 9, short(max), x(top) < 30 ? 'start' : x(top) > W - 34 ? 'end' : 'middle', 'peak');

  const rule = svg('line', { y1: T, y2: H - B, class: 'rule', visibility: 'hidden' }), tip = el('div', 'tip');
  tip.hidden = true;
  g.append(rule);
  let at = -1;
  const show = i => {
    at = Math.max(0, Math.min(s.points.length - 1, i));
    const p = s.points[at];
    rule.setAttribute('x1', x(at)); rule.setAttribute('x2', x(at)); rule.setAttribute('visibility', 'visible');
    tip.textContent = `${date(p.day)}　${p.v == null ? '沒有紀錄' : `${p.v.toLocaleString()}${p.n ? `（${p.n} 則）` : '（沒發布）'}`}`;
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(at) - tip.offsetWidth / 2)) + 'px';
  };
  const hide = () => { tip.hidden = true; rule.setAttribute('visibility', 'hidden'); };
  const near = e => show(Math.round((e.clientX - g.getBoundingClientRect().left - L - 6) / ((W - L - R - 6) / (s.points.length - 1))));
  g.addEventListener('pointermove', near);
  g.addEventListener('pointerdown', near);
  g.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  g.addEventListener('focus', () => { if (at < 0) show(s.points.length - 1); });
  g.addEventListener('blur', hide);
  g.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(at + d); } });
  box.replaceChildren(g, tip);
}

function table(all, metrics) {
  const more = el('details'), t = el('table'), head = el('tr');
  more.append(el('summary', '', '每日數字'), t);
  head.append(...['日期', '則數', ...metrics.map(m => NAME[m])].map(n => el('th', '', n)));
  t.append(head);
  for (let i = all[0].points.length - 1; i >= 0; i--) {
    const tr = el('tr'), p = all[0].points[i];
    tr.append(el('td', '', date(p.day)), el('td', '', p.covered || p.n ? p.n : '–'), ...all.map(s => el('td', '', s.points[i].v == null ? '–' : s.points[i].v.toLocaleString())));
    t.append(tr);
  }
  return more;
}

export function drawCurves(root, data, acc, today, span) {
  const last = today - 1; // 今天還沒過完，算到昨天才公平
  const jobs = [], idle = [], cards = [];
  const sum = el('section', 'sum'), kpi = el('section', 'kpi'), head = el('header', 'bar-h'), used = [], title = el('div'), t = el('table'), top = el('tr');
  title.append(el('h2', '', `${acc.name} 最近 ${span} 天`), el('p', '', `${date(last - span + 1)}–${date(last)}，和前 ${span} 天相比`));
  head.append(title);
  top.append(...['', '觀看', '讚', '留言'].map(n => el('th', '', n)));
  t.append(top);
  for (const [id, metrics] of GROUPS) {
    const type = TYPES.find(x => x.id === id);
    if (!has(acc, type)) continue;
    const name = `${type.group === 'YouTube' ? 'YT' : 'IG'} ${type.name}`;
    const all = metrics.map(m => series(data, acc.id, type, m, last, span));
    const count = all[0].points.reduce((n, p) => n + p.n, 0);
    if (!count && all[0].prev === 0) { idle.push(name); continue; }

    used.push([metrics, all]);
    // 總覽的一列
    const tr = el('tr'), th = el('th'), go = el('button');
    go.append(...label(type), el('small', '', `${count} 則`));
    go.onclick = () => document.getElementById('cg-' + id).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    th.append(go);
    tr.append(th);
    for (const m of ['views', 'likes', 'comments']) {
      const td = el('td'), s = all[metrics.indexOf(m)];
      if (s) {
        const [cls, words] = trend(s, span);
        td.append(el('b', 'num', s.points.every(p => p.v == null) ? '–' : short(s.total)), ' ', el('span', cls, words.replace(/增加 |減少 /, '')));
      } else td.append(el('span', 'wait', '不公開'));
      tr.append(td);
    }
    t.append(tr);

    // 各項曲線
    const card = el('section', `cg ${type.group}`), bar = el('header', 'bar-h'), grid = el('div', 'cc');
    card.id = 'cg-' + id;
    const h3 = el('h3');
    h3.append(...label(type));
    bar.append(h3, el('span', '', `${span} 天發了 ${count} 則`));
    grid.style.setProperty('--n', metrics.length);
    metrics.forEach((m, k) => {
      const s = all[k], one = el('div', 'cm'), info = el('div', 'ct'), box = el('div', 'cx'), [cls, words, note] = trend(s, span);
      const known = s.points.some(p => p.v != null);
      info.append(el('h4', '', NAME[m]), el('b', 'num', known ? short(s.total) : '–'), el('p', cls, words), el('small', '', note));
      one.append(info, box);
      grid.append(one);
      if (s.points.some(p => p.v)) jobs.push(() => chart(box, s, `${name}${NAME[m]}`));
      else box.append(el('p', 'none', !known ? '還沒有數字' : s.points.some(p => p.v == null) ? '目前查到的都是 0' : count ? `這 ${span} 天都是 0` : `這 ${span} 天沒有發布`));
    });
    card.append(bar, grid, table(all, metrics));
    cards.push(card);
  }
  // 全部內容加總；任何一項還不能比較，總數就不比較
  const tile = (name, list) => {
    const s = { total: list.reduce((n, x) => n + x.total, 0), prev: list.some(x => x.prev == null) ? null : list.reduce((n, x) => n + x.prev, 0), pending: list.reduce((n, x) => n + (x.pending || 0), 0) };
    const box = el('div'), [cls, words, note] = trend(s, span);
    box.append(el('h3', '', name), el('b', 'num', short(s.total)), el('p', cls, words), el('small', '', note));
    return box;
  };
  const pickAll = m => used.filter(([ms]) => ms.includes(m)).map(([ms, all]) => all[ms.indexOf(m)]);
  kpi.append(tile('發布則數', used.map(([, all]) => all[0].posts)), tile('總觀看', pickAll('views')), tile('總讚數', pickAll('likes')), tile('總留言', pickAll('comments')));
  sum.append(head);
  if (cards.length) sum.append(t);
  if (idle.length) sum.append(el('p', 'cn', `最近 ${span * 2} 天都沒有發布：${idle.join('、')}`));
  const help = el('details', 'help');
  help.append(el('summary', '', '這些數字怎麼看'), el('p', '', '曲線上每個點是「那天發布的內容」到現在累積的數字，有圓點代表當天有發布。越新的內容累積時間越短，最近兩三天通常會偏低。今天還沒過完，所以算到昨天。'));
  sum.append(help);
  root.replaceChildren(...(used.length ? [kpi] : []), sum, ...cards);
  jobs.forEach(f => f());
}
