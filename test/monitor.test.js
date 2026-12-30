import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/parse.js';
import { mergeFeed, reach } from '../src/store.js';
import { cell, TYPES, dayOf, dayStart } from '../site/status.js';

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
  mergeFeed(d, 'a:th_post', 'a', { error: 'x' }, noon + H);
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
