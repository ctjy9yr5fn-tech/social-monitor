import test from 'node:test';
import assert from 'node:assert/strict';
import { toHans } from '../site/zh.js';
import * as P from '../src/parse.js';
import { mergeFeed, mergeStory, mergeFans, reach } from '../src/store.js';
import { cell, growth, liveGain, recent, series, TYPES, dayOf, dayStart } from '../site/status.js';

const H = 36e5, D = 24 * H;
const day = 20800, start = dayStart(day), noon = start + 12 * H;
const type = TYPES.find(t => t.id === 'th_post');
const db = () => ({ items: [], feeds: {} });
const it = (id, t) => ({ id, type: 'th_post', t, url: '', title: '' });
const run = (d, items, now) => mergeFeed(d, 'a:th_post', 'a', { items }, now);

test('台北時間午夜切日', () => {
  assert.equal(dayOf(start), day);
  assert.equal(dayOf(start - 1), day - 1);
});

test('相對時間', () => {
  assert.deepEqual(P.relativeTime('5 hours ago', noon), { t: noon - 5.5 * H, approx: false });
  assert.equal(P.relativeTime('Streamed 2 days ago', noon).approx, true);
  assert.equal(P.relativeTime('Premieres soon', noon), null);
});

test('置頂舊文不影響涵蓋範圍', () => {
  assert.equal(reach([1, 90, 80, 70]), 70);
  assert.equal(reach([]), null);
});

test('有發文、當天未發、整天沒發', () => {
  const d = db();
  run(d, [it('1', start - H), it('0', start - 2 * D)], noon);
  assert.equal(cell(d, 'a', type, day).state, 'wait');
  assert.equal(cell(d, 'a', type, day - 1).state, 'yes');
  run(d, [it('1', start - H), it('0', start - 2 * D)], start + D + H);
  assert.equal(cell(d, 'a', type, day).state, 'no');
});

test('抓取失敗不會顯示成沒更新', () => {
  const d = db();
  mergeFeed(d, 'a:th_post', 'a', { error: 'x' }, noon);
  assert.equal(cell(d, 'a', type, day).state, 'unknown');
  run(d, [it('0', start - 2 * D)], noon);
  mergeFeed(d, 'a:th_post', 'a', { error: 'x' }, noon + 3 * H);
  assert.equal(cell(d, 'a', type, day).state, 'unknown');
});

test('兩次檢查間超出可見筆數時，標示為至少', () => {
  const d = db();
  run(d, [it('0', start - D)], start + H);
  run(d, [it('5', start + 9 * H), it('4', start + 8 * H)], start + 10 * H);
  const c = cell(d, 'a', type, day);
  assert.equal(c.items.length, 2);
  assert.equal(c.partial, true);
});

test('重複抓到同一篇只算一次', () => {
  const d = db();
  run(d, [it('1', start + H)], noon);
  run(d, [it('1', start + H)], noon + H);
  assert.equal(d.items.length, 1);
});

test('Threads 只把回覆別人算成海巡', () => {
  const post = (code, user, reply) => ({ post: { code, taken_at: 1, user: { username: user }, text_post_app_info: { is_reply: !!reply, reply_to_author: reply && { username: reply } } } });
  const j = [{ x: [{ thread_items: [post('o', 'other'), post('r', 'me', 'other')] }, { thread_items: [post('p', 'me'), post('s', 'me', 'me')] }] }];
  assert.deepEqual(P.threadsItems(j, 'me', 'th_reply').map(i => i.id), ['r']);
  assert.deepEqual(P.threadsItems(j, 'me', 'th_post').map(i => i.id), ['p']);
});

test('YouTube 沒有該分頁時不誤抓首頁', () => {
  const data = { tabRenderer: { selected: true, content: {}, endpoint: { commandMetadata: { webCommandMetadata: { url: '/@x/featured' } } } } };
  assert.equal(P.ytTab(data, 'posts'), null);
  assert.throws(() => P.ytTab({}, 'posts'));
});

test('IG 已看到全部貼文時視為完整', () => {
  const page = (count, n) => {
    const ctx = { username: 'me', posts_count: count, graphql_media: Array.from({ length: n }, (_, i) => ({ shortcode_media: { shortcode: 's' + i, __typename: 'GraphVideo', taken_at_timestamp: 1 } })) };
    return `"contextJSON":${JSON.stringify(JSON.stringify({ context: ctx }))}`;
  };
  assert.equal(P.igEmbed(page(1, 1), 'me').complete, true);
  assert.equal(P.igEmbed(page(27, 6), 'me').complete, false);
  const d = db();
  mergeFeed(d, 'a:th_post', 'a', { items: [it('1', start + H)] }, noon);
  mergeFeed(d, 'a:th_post', 'a', { items: [it('1', start + H)], complete: true }, noon + H);
  assert.equal(cell(d, 'a', type, day).partial, false);
});

test('直播：結束時間減長度得到開播時間，結束後補上長度', () => {
  const v = (id, badge, style, label) => ({ lockupViewModel: { contentId: id, contentImage: { thumbnailBadgeViewModel: { text: badge, badgeStyle: style } }, metadata: { lockupMetadataViewModel: { title: { content: 't' }, metadata: { x: [{ content: label }] } } } } });
  const [live, done, soon] = [P.ytLives([v('a', 'LIVE', 'X_LIVE', '9 watching')], noon), P.ytLives([v('b', '2:00:00', 'D', 'Streamed 5h ago')], noon), P.ytLives([v('c', 'UPCOMING', 'D', 'Scheduled')], noon)];
  assert.equal(live[0].live, noon);
  assert.equal(done[0].t, noon - 7.5 * H);
  assert.equal(soon.length, 0);
  const d = db();
  mergeFeed(d, 'a:yt_live', 'a', { items: [{ ...live[0], t: noon - H }] }, noon);
  mergeFeed(d, 'a:yt_live', 'a', { items: [{ id: 'a', type: 'yt_live', t: noon - 2 * H, dur: 2 * H }] }, noon + 2 * H);
  assert.equal(d.items[0].t, noon - H);
  assert.equal(d.items[0].dur, 2 * H);
  assert.equal(d.items[0].live, undefined);
  assert.deepEqual(P.ytLiveStart({ dateText: { simpleText: 'Started streaming 53 minutes ago' } }, noon), { t: noon - 53.5 * 6e4, rough: false });
});

const story = TYPES.find(t => t.id === 'ig_story');
function watch(from, to, on) {
  const d = db();
  for (let t = from; t <= to; t += H / 2) mergeStory(d, 'a:ig_story', { story: on(t) }, t);
  return d;
}
test('限動：當天新出現算有發，延續的要到午夜才確定', () => {
  const appear = watch(start - 5 * H, noon, t => t >= start + 3 * H);
  assert.equal(cell(appear, 'a', story, day).state, 'yes');
  const carry = watch(start - 5 * H, noon, () => true);
  assert.equal(cell(carry, 'a', story, day).state, 'maybe');
  const full = watch(start - 5 * H, start + D + H, () => true);
  assert.equal(cell(full, 'a', story, day).state, 'yes');
});
test('限動：昨天的過期後沒有新的，算沒發', () => {
  const d = watch(start - 5 * H, start + D + H, t => t < start + 10 * H);
  assert.equal(cell(d, 'a', story, day).state, 'no');
  assert.equal(cell(d, 'a', story, day - 1).state, 'yes');
  assert.equal(cell(watch(start - H, noon, () => false), 'a', story, day).state, 'wait');
});
test('限動：讀不到不會算成沒發', () => {
  const d = db();
  mergeStory(d, 'a:ig_story', { error: 'x' }, noon);
  assert.equal(cell(d, 'a', story, day).state, 'unknown');
});

test('讚數與留言數', () => {
  assert.equal(P.count('1.2K'), 1200);
  assert.equal(P.count('1,234 Comments'), 1234);
  assert.equal(P.count('Like'), null);
  assert.equal(P.ytCommentCount({ commentsHeaderRenderer: { countText: { runs: [{ text: '7' }, { text: ' Comments' }] } } }), 7);
  const d = db();
  mergeFeed(d, 'a:ig', 'a', { items: [{ ...it('1', noon), likes: 1, comments: 0 }] }, noon);
  mergeFeed(d, 'a:ig', 'a', { items: [{ ...it('1', noon), likes: 5, comments: 2 }] }, noon + H);
  assert.deepEqual([d.items[0].likes, d.items[0].comments], [5, 2]);
});

test('Threads 愛心與留言數', () => {
  const j = [{ thread_items: [{ post: { code: 'p', taken_at: 1, like_count: 9, user: { username: 'me' }, text_post_app_info: { is_reply: false, direct_reply_count: 3 } } }] }];
  const [p] = P.threadsItems(j, 'me', 'th_post');
  assert.deepEqual([p.likes, p.comments], [9, 3]);
});

test('粉絲數解析與 7 天增長', () => {
  assert.equal(P.ytSubs({ header: { a: '1.83 thousand subscribers, 611 videos' } }), 1830);
  assert.equal(P.ytSubs({ header: { a: '190 subscribers, 130 videos' } }), 190);
  assert.equal(P.ytSubs({}), null);
  assert.equal(P.threadsFans([{ x: { user: { username: 'me', follower_count: 94 } } }], 'me'), 94);
  const d = {};
  for (let k = 0; k <= 10; k++) mergeFans(d, 'a:ig', 100 + k * 2, start + k * D);
  mergeFans(d, 'a:ig', null, start + 11 * D);
  assert.deepEqual(growth(d.fans['a:ig'], day + 9), { now: 120, diff: 14, days: 7 });
  assert.equal(growth(d.fans['a:ig'], day - 2), null);
  assert.deepEqual(growth(d.fans['a:ig'], day + 9, 30), { now: 120, diff: 20, days: 10 });
  assert.equal(growth(d.fans['a:ig'], day + 1).diff, 4);
  assert.equal(liveGain(d.fans['a:ig'], start + H, start + D), 2);
  assert.equal(liveGain(d.fans['a:ig'], start - H, start + D), null);
});

test('觀看數', () => {
  assert.equal(P.views(['51', '51 views']), 51);
  assert.equal(P.views(['1 thousand views']), 1000);
  assert.equal(P.views(['No views']), 0);
  assert.equal(P.views(['9 watching'], 'watching'), 9);
  assert.equal(P.views(['12 hours ago']), null);
  const v = { shortsLockupViewModel: { onTap: { videoId: 'x' }, accessibilityText: '先看 3 views 再說, 233 views - play Short', overlayMetadata: { primaryText: { content: 't' } } } };
  assert.equal(P.ytShorts(v)[0].views, 233);
});

test('IG 短影片觀看數', () => {
  const html = `"contextJSON":${JSON.stringify(JSON.stringify({ context: { media: { shortcode_media: { shortcode: 'x', video_view_count: 1332, edge_liked_by: { count: 393 }, edge_media_to_comment: { count: 9 } } } } }))}`;
  assert.deepEqual(P.igReel(html, 'x'), { img: null, views: 1332, likes: 393, comments: 9 });
  assert.throws(() => P.igReel(html, 'y'));
});

test('近 14 天清單：不含海巡，標出紀錄不滿 14 天的來源', () => {
  const d = { feeds: { 'a:ig': { coverFrom: start }, 'a:th_post': { coverFrom: 0 }, 'a:yt_post': { coverFrom: 0 }, 'a:yt_video': { coverFrom: 0 }, 'a:yt_live': { coverFrom: 0 } }, items: [
    { a: 'a', type: 'yt_video', t: start }, { a: 'a', type: 'th_reply', t: start }, { a: 'b', type: 'yt_video', t: start },
    { a: 'a', type: 'ig_post', t: start - 13 * D }, { a: 'a', type: 'ig_post', t: start - 13 * D - 1 }] };
  const r = recent(d, 'a', day);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.short, ['IG']);
  assert.equal(recent(d, 'a', day, 7).items.length, 1);
  assert.equal(recent(d, 'a', day, 30).items.length, 3);
});

test('Telegram 訂閱數', () => {
  assert.equal(P.telegramFans('<div class="tgme_page_extra">1 234 subscribers</div>'), 1234);
  assert.equal(P.telegramFans('<div class="tgme_page_extra">12 345 members, 56 online</div>'), 12345);
  assert.equal(P.telegramFans('<div class="tgme_page_extra">@someone</div>'), null);
});
test('簡體分頁：用語轉換', () => {
  assert.equal(toHans('短影片　讚 3　留言 0　限動'), '短视频　赞 3　评论 0　快拍');
  assert.equal(toHans('7 天粉絲增長'), '7 天粉丝增长');
});

test('全新帳號：沒有內容不算讀取失敗', () => {
  const html = `"contextJSON":${JSON.stringify(JSON.stringify({ context: { username: 'me', posts_count: 0, followers_count: 1, graphql_media: [] } }))}`;
  const r = P.igEmbed(html, 'me');
  assert.deepEqual([r.items.length, r.complete, r.fans], [0, true, 1]);
  assert.equal(P.ytSubs({ header: {}, x: { tabRenderer: {} } }), 0);
  assert.equal(P.ytSubs({ header: {}, x: [{ tabRenderer: {} }, { tabRenderer: {} }] }), null);
});

test('曲線：每日加總、前期比較、缺資料不比較', () => {
  const v = TYPES.find(t => t.id === 'yt_video');
  const mk = (d, views, extra = {}) => ({ a: 'a', type: 'yt_video', t: start + d * D + H, views, likes: 1, statsAt: 1, ...extra });
  const d = { feeds: { 'a:yt_video': { coverFrom: 0, gaps: [] } }, items: [mk(0, 10), mk(0, 5), mk(-1, 20), mk(-7, 7)] };
  const s = series(d, 'a', v, 'views', day, 7);
  assert.deepEqual([s.points.at(-1).v, s.points.at(-1).n, s.points[0].v, s.total, s.prev, s.pending], [15, 2, 0, 35, 7, 0]);
  d.items.push(mk(-2, 3, { likes: null, statsAt: undefined }));
  assert.equal(series(d, 'a', v, 'likes', day, 7).pending, 1);
  assert.equal(series(d, 'a', v, 'likes', day, 7).points.at(-3).v, null);
  d.feeds['a:yt_video'].coverFrom = start - 3 * D;
  assert.equal(series(d, 'a', v, 'views', day, 7).prev, null);
  assert.equal(series(d, 'a', v, 'views', day, 7).points[0].v, null);
});
test('補查到更早內容時，涵蓋範圍往前延伸', () => {
  const d = db();
  run(d, [it('2', start)], noon);
  run(d, [it('2', start), it('1', start - 9 * D)], noon + H);
  assert.equal(d.feeds['a:th_post'].coverFrom, start - 9 * D);
});
test('需要注意：斷更、下滑、爆款，資料不夠不示警', async () => {
  const { alerts, median, summary } = await import('../site/insight.js');
  assert.deepEqual([median([]), median([3, 1, 2]), median([1, 2, 3, 100])], [null, 2, 3]);
  const now = start + 12 * H, acc = { id: 'a', name: 'A', youtube: 'x', instagram: 'x' };
  const feeds = Object.fromEntries(['yt_video', 'yt_short', 'yt_live', 'yt_post', 'ig'].map(f => ['a:' + f, { coverFrom: 0, lastOk: now, gaps: [] }]));
  const mk = (ago, views, type = 'yt_short') => ({ a: 'a', type, t: start - ago * D + H, views, likes: 1, comments: 0 });
  const kinds = items => alerts({ feeds, items }, [acc], now).map(x => x.kind);
  const steady = Array.from({ length: 20 }, (_, k) => mk(k + 1, 100));
  assert.deepEqual(kinds(steady), []);
  assert.deepEqual(kinds([]), ['stop']);
  assert.deepEqual(kinds(steady.slice(4)), ['stop']);
  assert.deepEqual(kinds([...steady.slice(4), mk(1, 5, 'ig_post')]), ['stop']); // 有發別的，但短片停了
  assert.deepEqual(kinds(steady.map((i, k) => ({ ...i, views: k < 8 ? 30 : 100 }))), ['drop']);
  assert.deepEqual(kinds([mk(1, 900), ...steady]), ['hit']);
  assert.deepEqual(kinds(steady.map(i => ({ ...i, views: 7 }))), ['low']);
  const stale = { ...feeds, 'a:yt_short': { ...feeds['a:yt_short'], lastOk: now - 2 * D } };
  assert.deepEqual(alerts({ feeds: stale, items: steady.slice(4) }, [acc], now), []);
  const s = summary({ feeds, items: [...steady, mk(3, 5000)] }, acc, day - 1, 7);
  assert.deepEqual([s.days, s.yt_short, s.yt_short_n, s.yt_live, s.yt_fans], [7, 100, 8, null, null]);
});
test('24 小時觀看：滿 24 小時第一次讀到的數字，之後不再改，太晚讀到不記', async () => {
  const { mergeFeed: merge } = await import('../src/store.js');
  const d = { items: [], feeds: {} }, t = 1e12, item = views => ({ items: [{ id: 'v', type: 'yt_video', t, views }] });
  merge(d, 'a:yt_video', 'a', item(10), t + 23 * H);
  assert.equal(d.items[0].v24, undefined);
  merge(d, 'a:yt_video', 'a', { error: '失敗' }, t + 24.2 * H); // 沒讀到就不能拿舊數字頂替
  assert.equal(d.items[0].v24, undefined);
  merge(d, 'a:yt_video', 'a', item(50), t + 24.5 * H);
  merge(d, 'a:yt_video', 'a', item(90), t + 25 * H);
  assert.deepEqual(d.items[0].v24, [50, 24.5]);
  const late = { items: [], feeds: {} };
  merge(late, 'a:yt_video', 'a', item(99), t + 30 * H);
  assert.equal(late.items[0].v24, undefined);
});

test('沒有 YouTube 的人：不算 YT 項目，仍能判斷 IG 斷更', async () => {
  const { alerts, summary } = await import('../site/insight.js'), { has } = await import('../site/status.js');
  const acc = { id: 'a', name: 'A', instagram: 'a', threads: 'a' }, now = start + 12 * H;
  assert.deepEqual(TYPES.filter(t => has(acc, t)).map(t => t.group).filter((g, i, l) => l.indexOf(g) === i), ['Instagram', 'Threads']);
  const d = { feeds: { 'a:ig': { coverFrom: 0, lastOk: now, gaps: [] } }, items: [{ a: 'a', type: 'ig_post', t: start - 5 * D }] };
  assert.deepEqual(alerts(d, [acc], now).map(x => x.text), ['IG 已經 4 天沒有新內容']);
  assert.equal(summary(d, acc, day - 1, 7).days, null);
});

test('短暫讀取失敗沿用上次結果，超過 2 小時才算無法判斷', () => {
  const v = TYPES.find(t => t.id === 'ig_post'), s = TYPES.find(t => t.id === 'ig_story'), ok = start + 10 * H;
  const at = h => ({ items: [], feeds: { 'a:ig': { coverFrom: 0, gaps: [], lastOk: ok, lastTry: ok + h * H, error: '限流' }, 'a:ig_story': { spans: [[start - D, ok, false]], lastOk: ok, lastTry: ok + h * H, error: '限流' } } });
  assert.deepEqual([cell(at(.5), 'a', v, day).state, cell(at(.5), 'a', s, day).state], ['wait', 'wait']);
  assert.deepEqual([cell(at(3), 'a', v, day).state, cell(at(3), 'a', s, day).state], ['unknown', 'unknown']);
});

test('只有 YouTube 的人：不需要 IG 資料也能判斷斷更', async () => {
  const { alerts } = await import('../site/insight.js');
  const acc = { id: 'a', name: 'A', youtube: 'x' }, now = start + 12 * H;
  const feeds = Object.fromEntries(['yt_video', 'yt_short', 'yt_live', 'yt_post'].map(f => ['a:' + f, { coverFrom: 0, lastOk: now, gaps: [] }]));
  assert.deepEqual(alerts({ feeds, items: [{ a: 'a', type: 'yt_video', t: start - 5 * D }] }, [acc], now).map(x => x.text), ['YT 已經 4 天沒有新內容']);
});

test('換帳號時粉絲數從頭記錄', () => {
  const d = {};
  mergeFans(d, 'a:ig', 5147, 1, 'old');
  mergeFans(d, 'a:ig', 3, 2, 'new');
  mergeFans(d, 'a:ig', 5, 3, 'new');
  assert.deepEqual(d.fans['a:ig'].pts, [[2, 3], [3, 5]]);
});
