// 數據曲線頁：每種內容、每個數據各一張折線圖，並和前一期比較
import { TYPES, series, dayStart } from './status.js';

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

function trend(s, span) {
  if (s.pending) return ['wait', `還有 ${s.pending} 則數字補查中，先不比較`];
  if (s.prev == null) return ['wait', `前 ${span} 天紀錄不足，還不能比較`];
  const before = `前 ${span} 天 ${short(s.prev)}`;
  if (s.total === s.prev) return ['same', '持平', before];
  const up = s.total > s.prev;
  const pct = s.prev ? ` ${Math.round(Math.abs(s.total - s.prev) / s.prev * 100).toLocaleString()}%` : '';
  return [up ? 'up' : 'down', `${up ? '▲ 增加' : '▼ 減少'}${pct || ' ' + short(Math.abs(s.total - s.prev))}`, before];
}

function chart(box, s, label) {
  const W = box.clientWidth, H = 104, L = 4, R = 8, T = 16, B = 20;
  if (!W) return;
  const max = Math.max(...s.points.map(p => p.v ?? 0));
  const x = i => L + 6 + i * (W - L - R - 6) / (s.points.length - 1), y = v => H - B - (max ? v / max : 0) * (H - T - B);
  const g = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `${label}每日折線圖，最高 ${max}` });
  g.append(svg('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), class: 'axis' }));
  if (max) g.append(svg('line', { x1: L, x2: W - R, y1: y(max), y2: y(max), class: 'grid' }));
  const text = (tx, ty, t, anchor) => { const e = svg('text', { x: tx, y: ty, 'text-anchor': anchor }); e.textContent = t; g.append(e); };
  text(L, 12, max ? `最高 ${short(max)}` : '', 'start');
  text(L, H - 5, date(s.points[0].day), 'start');
  text(W - R, H - 5, date(s.points.at(-1).day), 'end');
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
  s.points.forEach((p, i) => { if (p.v != null) g.append(svg('circle', { cx: x(i), cy: y(p.v), r: s.points.length > 7 ? 2.5 : 3.5, class: 'dot' })); });

  const rule = svg('line', { y1: T, y2: H - B, class: 'rule', visibility: 'hidden' }), tip = el('div', 'tip');
  tip.hidden = true;
  g.append(rule);
  let at = -1;
  const show = i => {
    at = Math.max(0, Math.min(s.points.length - 1, i));
    const p = s.points[at];
    rule.setAttribute('x1', x(at)); rule.setAttribute('x2', x(at)); rule.setAttribute('visibility', 'visible');
    tip.textContent = `${date(p.day)}　${p.v == null ? '沒有紀錄' : `${p.v.toLocaleString()}（${p.n} 則）`}`;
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
  const jobs = [];
  root.replaceChildren(el('p', 'cn', `每個點是「那天發布的內容」到現在累積的數字，算到 ${date(last)}。越新的內容累積時間越短，最近兩三天通常會偏低。`));
  for (const [id, metrics] of GROUPS) {
    const type = TYPES.find(t => t.id === id), card = el('section', `cg ${type.group}`), head = el('header'), grid = el('div', 'cc');
    const all = metrics.map(m => series(data, acc.id, type, m, last, span));
    const count = all[0].points.reduce((n, p) => n + p.n, 0);
    head.append(el('h3', '', `${type.group === 'YouTube' ? 'YT' : 'IG'} ${type.name}`), el('span', '', `${span} 天發了 ${count} 則`));
    card.append(head);
    if (!count && all[0].prev === 0) card.append(el('p', 'cn', `最近 ${span * 2} 天都沒有發布。`));
    else {
      metrics.forEach((m, k) => {
        const s = all[k], one = el('div', 'cm'), top = el('div', 'ct'), box = el('div', 'cx'), [cls, words, before] = trend(s, span);
        const num = el('div');
        num.append(el('span', '', NAME[m]), el('b', 'num', s.points.every(p => p.v == null) ? '–' : short(s.total)));
        const diff = el('p', cls, words);
        if (before) diff.append(el('small', '', before));
        top.append(num, diff);
        one.append(top, box);
        grid.append(one);
        jobs.push(() => chart(box, s, `${type.group} ${type.name}${NAME[m]}`));
      });
      card.append(grid, table(all, metrics));
    }
    root.append(card);
  }
  jobs.forEach(f => f());
}
