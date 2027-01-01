import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import * as P from './parse.js';
import { mergeFeed, mergeStory, mergeFans, prune, mark24, wants24 } from './store.js';
import { needsThumb, saveThumbs } from './thumbs.js';

const root = new URL('../', import.meta.url);
const DATA = new URL('site/data.json', root);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SHORTS_BACKFILL = 30 * 864e5;
const SHORTS_NEW = 10; // 14 天前的舊 Shorts 每輪每人最多補查幾支，分批補齊
const now = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function retry(fn, times = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= times || (e.message === BLOCKED && refused >= 4)) throw e;
      await sleep(3000 * i);
    }
  }
}

// 下載並解析放在一起重試：YouTube 偶爾會回 200 但內容殘缺
// 同時最多 8 個請求，避免被 YouTube 當成攻擊
let busy = 0;
const queue = [];
async function limit(fn) {
  if (busy >= 8) await new Promise(r => queue.push(r)); else busy++;
  try { return await fn(); } finally { const next = queue.shift(); if (next) next(); else busy--; }
}
const get = (url, parse) => retry(() => limit(async () => {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-US,en' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`YouTube 回應 ${r.status}`);
  return parse(P.ytData(await r.text()));
}));

const commentCount = token => limit(async () => {
  const r = await fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
    method: 'POST',
    headers: { 'user-agent': UA, 'content-type': 'application/json' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20261222.00.00', hl: 'en', gl: 'US' } }, continuation: token }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`YouTube 回應 ${r.status}`);
  return P.ytCommentCount(await r.json());
});

// 每個 feed 各自成敗，一個失敗不影響其他
async function feed(fn) {
  try { return await fn(); } catch (e) { return { error: String(e.message).split('\n')[0].slice(0, 120) }; }
}

async function youtube(acc, known) {
  let exact = new Map();
  const load = slug => feed(async () => ({ data: await get(`${acc.youtube}/${slug}?hl=en&gl=US`, d => (P.ytTab(d, slug), d)) }));
  const [videos, shorts, posts, streams] = await Promise.all(['videos', 'shorts', 'posts', 'streams'].map(load));

  // RSS 有精確時間但常常掛掉，所以只當加分項
  const channelId = [videos, shorts, posts].map(d => d.data?.metadata?.channelMetadataRenderer?.externalId).find(Boolean);
  if (channelId) {
    try {
      const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, { signal: AbortSignal.timeout(15000) });
      if (r.ok) exact = P.ytRss(await r.text());
    } catch {}
  }
  const refine = it => (exact.has(it.id) ? { ...it, t: exact.get(it.id), approx: false } : it);
  const tab = (d, slug, fn) => feed(async () => {
    if (d.error) throw new Error(d.error);
    const content = P.ytTab(d.data, slug);
    if (!content) return { items: [], complete: true };
    const items = await fn(content);
    return { items, complete: !items.length };
  });

  return {
    fans: P.ytSubs([videos, shorts, posts, streams].find(d => d.data)?.data),
    yt_video: await tab(videos, 'videos', c => P.ytVideos(c, now).map(refine)),
    yt_short: await tab(shorts, 'shorts', async c => {
      const out = [];
      let old = 0;
      for (const s of P.ytShorts(c)) {
        let it = known.get(s.id) ? { ...s, t: known.get(s.id).t, approx: known.get(s.id).approx } : s;
        it = refine(it);
        if (!it.t) {
          const time = await get(s.url + '?hl=en&gl=US', d => {
            const r = P.ytShortTime(d, now);
            if (!r) throw new Error('Shorts 發布時間讀不到');
            return r;
          });
          it = { ...s, ...time };
        }
        out.push(it);
        if (it.t < now - 14 * 864e5 && !known.get(s.id)) old++;
        if (it.t < now - SHORTS_BACKFILL || old >= SHORTS_NEW) break;
      }
      return out;
    }),
    yt_live: await tab(streams, 'streams', c => Promise.all(P.ytLives(c, now).map(async it => {
      if (!it.live) return it;
      const old = known.get(it.id);
      if (old && !old.rough) return { ...it, t: old.t };
      const start = await get(it.url + '&hl=en&gl=US', d => P.ytLiveStart(d, now)).catch(() => null);
      return { ...it, ...(start || { t: old?.t ?? now, rough: true }) };
    }))),
    yt_post: await tab(posts, 'posts', c => P.ytPosts(c, now)),
  };
}

// 訂閱數抓不到就當這輪沒有，下一輪再試
async function telegram(name) {
  try {
    const r = await fetch(`https://t.me/${name}`, { headers: { 'user-agent': UA, 'accept-language': 'en' }, signal: AbortSignal.timeout(15000) });
    return r.ok ? P.telegramFans(await r.text()) : null;
  } catch { return null; }
}

// IG / Threads 被限流時（429 或直接拒絕），連續 4 次就整輪停手，下一輪換機器再試
let refused = 0;
const BLOCKED = '平台暫時限制讀取';
async function open(page, url) {
  if (refused >= 4) throw new Error(BLOCKED);
  let status;
  try { status = (await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 })).status(); }
  catch (e) { if (!/ERR_HTTP_RESPONSE_CODE_FAILURE/.test(e.message)) throw e; status = 429; }
  if (status === 429) { refused++; throw new Error(BLOCKED); }
  if (status >= 400) throw new Error(`平台回應 ${status}`);
  refused = 0;
}

async function withPage(browser, fn) {
  const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1280, height: 1800 } });
  // 只需要文字資料，不下載圖片影片
  await ctx.route('**/*', r => (['image', 'media', 'font'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
  try { return await fn(await ctx.newPage()); } finally { await ctx.close(); }
}

const instagram = (browser, user) => feed(() => retry(() => withPage(browser, async page => {
  await open(page, `https://www.instagram.com/${user}/embed/`);
  const result = P.igEmbed(await page.content(), user);
  if (!result.items.length && !result.complete) throw new Error('Instagram 沒有回傳貼文');
  return result;
}), 2));

const threads = (browser, user, type) => feed(() => retry(() => withPage(browser, async page => {
  await open(page, `https://www.threads.com/@${user}${type === 'th_reply' ? '/replies' : ''}`);
  // 內容就在網頁內嵌資料裡，出現就往下走，不用固定等待
  await page.waitForFunction(() => [...document.querySelectorAll('script[type="application/json"]')].some(x => x.textContent.includes('thread_items')), null, { timeout: 12000 })
    .catch(() => { throw new Error('Threads 沒有回傳內容'); });
  await page.waitForLoadState('domcontentloaded');
  const inline = await page.$$eval('script[type="application/json"]', s => s.map(x => x.textContent).filter(t => t.includes('thread_items') || t.includes('follower_count')));
  const jsons = inline.map(t => JSON.parse(t));
  const items = P.threadsItems(jsons, user, type);
  if (!items.length) throw new Error('Threads 沒有回傳內容');
  return { items, fans: P.threadsFans(jsons, user) };
})));

const accounts = JSON.parse(await readFile(new URL('accounts.json', root), 'utf8'));
let db = { items: [], feeds: {} };
try { db = JSON.parse(await readFile(DATA, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const known = new Map(db.items.map(i => [i.id, i]));

// 3 天內：越新越常更新（最久 6 小時一次）；3~14 天：YT 一天一次、IG 四天一次；14~30 天再放慢成 1/7、1/3；更舊就停
const isDue = (type, slow, slower) => i => {
  const age = now - i.t;
  if (!type.test(i.type) || age > 30 * 864e5) return false;
  const every = age < 3 * 864e5 ? Math.min(6 * 36e5, Math.max(25 * 6e4, age / 6)) : age < 14 * 864e5 ? slow : slower;
  return now - (i.statsAt ?? 0) > every;
};
const images = new Map(); // IG 圖片網址只在這一輪用，不存進資料
const oldest = (a, b) => (a.statsAt ?? 0) - (b.statsAt ?? 0) || b.t - a.t;

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const [yt, meta] = await Promise.all([
    Promise.all(accounts.map(a => (a.youtube ? youtube(a, known) : {}))),
    (async () => { // IG / Threads 依帳號逐一跑，避免太密集被擋
      const out = [];
      for (const a of accounts) {
        const [ig, post, reply] = await Promise.all([a.instagram ? instagram(browser, a.instagram) : null, ...(a.threads ? [threads(browser, a.threads, 'th_post'), threads(browser, a.threads, 'th_reply')] : [])]);
        const tg = a.telegram ? await telegram(a.telegram) : null;
        out.push({ tg, feeds: { ...(ig && { ig }), ...(a.threads && { th_post: post, th_reply: reply }) } });
      }
      return out;
    })(),
  ]);
  accounts.forEach((a, i) => {
    const { fans: subs, ...tabs } = yt[i];
    const { tg, feeds: social } = meta[i];
    const fans = { yt: subs, ig: social.ig?.fans, ...(a.threads && { th: social.th_post.fans ?? social.th_reply.fans }), ...(a.telegram && { tg }) };
    for (const [p, n] of Object.entries(fans)) mergeFans(db, `${a.id}:${p}`, n, now, a[{ yt: 'youtube', ig: 'instagram', th: 'threads', tg: 'telegram' }[p]]);
    console.log(`${a.name} 粉絲：${a.youtube ? `YT ${fans.yt ?? '✗'} ` : ''}${a.instagram ? `IG ${fans.ig ?? '✗'}` : ''}${a.threads ? ` Threads ${fans.th ?? '✗'}` : ''}${a.telegram ? ` Telegram ${fans.tg ?? '✗'}` : ''}`);
    for (const it of social.ig?.items ?? []) { if (it.img) images.set(it.id, it.img); delete it.img; }
    for (const [name, result] of Object.entries({ ...tabs, ...social })) {
      mergeFeed(db, `${a.id}:${name}`, a.id, result, now);
      if (name === 'ig') mergeStory(db, `${a.id}:ig_story`, result, now);
      console.log(`${a.name} ${name}: ${result.error ? '✗ ' + result.error : result.items.length + ' 筆'}`);
    }
  });

  // IG 短影片的觀看數要逐支查。IG 查太快會限流，所以放在最後、慢慢查，一被限流就停，下一輪再補
  // 剛滿 24 小時的排最前面，才記得到「24 小時觀看」
  const first = i => i.type === 'ig_reel' && wants24(i, now), reelDue = isDue(/^ig_reel$/, 4 * 864e5, 12 * 864e5);
  const reels = db.items.filter(i => first(i) || reelDue(i)).sort((a, b) => first(b) - first(a) || oldest(a, b)).slice(0, 8);
  let ok = 0, stop = '';
  for (const i of reels) {
    try {
      await withPage(browser, async page => {
        await open(page, `https://www.instagram.com/reel/${i.id}/embed/`);
        const { img, ...stats } = P.igReel(await page.content(), i.id);
        if (img) images.set(i.id, img);
        for (const [k, v] of Object.entries(stats)) if (v != null) i[k] = v;
        if (stats.views != null) mark24(i, now);
        i.statsAt = now;
        ok++;
      });
    } catch (e) { // 保留上次的數字，下次再試；已鎖或已刪的先跳過，不占名額
      if (e.message === BLOCKED) stop = '（被限流，提早停止）';
      else if (/沒有提供/.test(e.message)) i.statsAt = now;
    }
    if (stop) break;
    await sleep(2000);
  }
  console.log(`IG 短影片互動數：更新 ${ok}/${reels.length}${stop}`);
  // 主頁只看得到最新 6 則，更早的封面要逐則查，一輪補 6 則
  const older = db.items.filter(i => needsThumb(i, now) && !images.has(i.id)).slice(0, stop ? 0 : 6);
  for (const i of older) {
    try {
      await sleep(2000);
      await withPage(browser, async page => {
        await open(page, `https://www.instagram.com/p/${i.id}/embed/`);
        const { img } = P.igReel(await page.content(), i.id);
        if (img) images.set(i.id, img);
      });
    } catch (e) {
      if (e.message === BLOCKED) break;
      if (/沒有提供/.test(e.message)) i.thumb = 0;
    }
  }
  const blank = await browser.newPage();
  console.log(`IG 縮圖：新增 ${await saveThumbs(blank, db.items, images, new URL('site/thumbs/', root), now)}`);
} finally { await browser.close(); }

// 影片讚數／留言數要逐支查
const due = db.items.filter(isDue(/^yt_(video|short|live)$/, 864e5, 7 * 864e5)).sort(oldest).slice(0, 60);
let failed = 0;
await Promise.all(due.map(async i => {
  try {
    const url = `https://www.youtube.com/watch?v=${i.id}&hl=en&gl=US`;
    const page = await get(url, P.ytVideoPage);
    i.likes = page.likes;
    i.comments = page.token ? await commentCount(page.token) : null;
    i.statsAt = now;
  } catch { failed++; } // 保留上次的數字，下次再試
}));
console.log(`影片互動數：更新 ${due.length - failed}，失敗 ${failed}`);

// 頻道頁用英文介面讀取，有翻譯標題的影片會拿到英文版；沒有中文字的再查一次原始標題（每支只查一次）
const translated = db.items.filter(i => /^yt_(video|short|live)$/.test(i.type) && !i.titleOk && !/[\u4e00-\u9fff]/.test(i.title)).slice(0, 300);
let fixed = 0;
await Promise.all(translated.map(i => limit(async () => {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + i.id)}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    if (r.status === 429 || r.status >= 500) return; // 下一輪再查
    if (r.ok) { const { title } = await r.json(); if (title && title !== i.title) { i.title = title; fixed++; } }
    i.titleOk = 1;
  } catch {}
})));
if (translated.length) console.log(`原始標題：查 ${translated.length}，改回 ${fixed}`);

prune(db, now);
const feeds = Object.fromEntries(Object.entries(db.feeds).filter(([k]) => accounts.some(a => k.startsWith(a.id + ':'))));
const fans = Object.fromEntries(Object.entries(db.fans ?? {}).filter(([k]) => accounts.some(a => k.startsWith(a.id + ':'))));
const items = db.items.filter(i => accounts.some(a => a.id === i.a));
await writeFile(DATA, JSON.stringify({ updatedAt: now, accounts, feeds, fans, items }, null, 1) + '\n');
if (Object.values(feeds).every(f => f.error)) { console.error('全部來源都失敗'); process.exitCode = 1; }
