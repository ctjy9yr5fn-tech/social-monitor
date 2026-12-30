// 純解析函式：輸入網頁內容，輸出統一格式 { id, type, t, approx?, url, title }
const UNIT = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 };

export function* find(o, key) {
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    if (k === key) yield v;
    yield* find(v, key);
  }
}

// "5 hours ago" 是無條件捨去的，真正時間落在 5~6 小時前，取中間值
export function relativeTime(text, now) {
  const m = /(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i.exec(text || '');
  if (!m) return null;
  const unit = UNIT[m[2].toLowerCase()];
  return { t: Math.round(now - (Number(m[1]) + 0.5) * unit), approx: unit >= UNIT.day };
}

export function ytData(html) {
  const m = /ytInitialData = (\{.*?\});<\/script>/s.exec(html);
  if (!m) throw new Error('YouTube 頁面格式無法辨識');
  return JSON.parse(m[1]);
}

// 頻道沒有某個分頁時，YouTube 會改回傳首頁；不檢查就會把首頁推薦誤認成新內容
export function ytTab(data, slug) {
  const tabs = [...find(data, 'tabRenderer')];
  if (!tabs.length) throw new Error('YouTube 找不到頻道分頁');
  const tab = tabs.find(t => t.endpoint?.commandMetadata?.webCommandMetadata?.url?.endsWith('/' + slug));
  if (!tab) return null;
  if (!tab.selected || !tab.content) throw new Error(`YouTube ${slug} 分頁沒有載入`);
  return tab.content;
}

const clean = s => (s || '').replace(/\s+/g, ' ').trim().slice(0, 90);

export function ytVideos(content, now) {
  const out = [];
  for (const v of find(content, 'lockupViewModel')) {
    const meta = v.metadata?.lockupMetadataViewModel;
    const label = [...find(meta?.metadata, 'accessibilityLabel'), ...find(meta?.metadata, 'content')]
      .find(s => relativeTime(s, now));
    if (!label) continue; // 尚未首播的預告沒有「多久以前」
    out.push({ id: v.contentId, type: 'yt_video', ...relativeTime(label, now), url: `https://www.youtube.com/watch?v=${v.contentId}`, title: clean(meta.title?.content) });
  }
  return out;
}

// Shorts 清單沒有時間，時間要另外查
export function ytShorts(content) {
  return [...find(content, 'shortsLockupViewModel')].map(v => {
    const id = [...find(v.onTap, 'videoId')][0];
    return { id, type: 'yt_short', url: `https://www.youtube.com/shorts/${id}`, title: clean(v.overlayMetadata?.primaryText?.content) };
  }).filter(v => v.id);
}

// 一天內的 Shorts 給「幾小時前」，更早的只給美西日期（換成台北時間約是當天 16:00 到隔天 16:00）
export function ytShortTime(data, now) {
  for (const f of find(data, 'uploadTimeFactoidRenderer')) {
    const r = relativeTime(f.factoid?.factoidRenderer?.accessibilityText, now);
    if (r) return r;
  }
  for (const d of find(data, 'publishDate')) {
    const t = Date.parse(`${d.simpleText} 20:00 UTC`);
    if (t) return { t: Math.min(t, now - UNIT.day), approx: true };
  }
  return null;
}

export function ytPosts(content, now) {
  const out = [];
  for (const p of find(content, 'backstagePostRenderer')) {
    const time = relativeTime(p.publishedTimeText?.runs?.[0]?.text, now);
    if (!time) continue;
    out.push({ id: p.postId, type: 'yt_post', ...time, url: `https://www.youtube.com/post/${p.postId}`, title: clean(p.contentText?.runs?.map(r => r.text).join('')) });
  }
  return out;
}

export function ytRss(xml) {
  const times = new Map();
  for (const m of xml.matchAll(/<yt:videoId>([^<]+)<\/yt:videoId>.*?<published>([^<]+)<\/published>/gs)) times.set(m[1], Date.parse(m[2]));
  return times;
}

export function igEmbed(html, username) {
  const m = /"contextJSON":("(?:[^"\\]|\\.)*")/.exec(html);
  if (!m) throw new Error('Instagram 沒有提供公開預覽');
  const ctx = JSON.parse(JSON.parse(m[1])).context;
  if (ctx?.username !== username || !Array.isArray(ctx.graphql_media)) throw new Error('Instagram 預覽內容不完整');
  const items = ctx.graphql_media.map(g => g.shortcode_media).filter(p => p?.taken_at_timestamp).map(p => ({
    id: p.shortcode,
    type: p.__typename === 'GraphVideo' ? 'ig_reel' : 'ig_post',
    t: p.taken_at_timestamp * 1000,
    url: `https://www.instagram.com/p/${p.shortcode}/`,
    title: clean(p.edge_media_to_caption?.edges?.[0]?.node?.text),
  }));
  // 帳號總貼文數不超過看得到的數量，代表已經看到全部
  return { items, complete: ctx.posts_count > 0 && ctx.posts_count <= items.length };
}

export function threadsItems(jsons, username, type) {
  const out = new Map();
  for (const j of jsons) for (const items of find(j, 'thread_items')) {
    for (const { post } of items) {
      if (post?.user?.username !== username || !post.taken_at) continue;
      const info = post.text_post_app_info || {};
      const target = info.reply_to_author?.username;
      // 發文 = 自己開的串；海巡 = 回覆「別人」（自己接自己的串不算）
      if (type === 'th_post' ? info.is_reply : !info.is_reply || !target || target === username) continue;
      out.set(post.code, {
        id: post.code, type, t: post.taken_at * 1000,
        url: `https://www.threads.com/@${username}/post/${post.code}`,
        title: clean((type === 'th_reply' ? `回覆 @${target}：` : '') + (post.caption?.text || '（無文字）')),
      });
    }
  }
  return [...out.values()];
}
