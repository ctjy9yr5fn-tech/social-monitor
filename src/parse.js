// 純解析函式：輸入網頁內容，輸出統一格式 { id, type, t, approx?, url, title }
const UNIT = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 };

const SHORT = { sec: 'second', min: 'minute', hr: 'hour', h: 'hour', d: 'day', w: 'week', mo: 'month', y: 'year' };

export function* find(o, key) {
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    if (k === key) yield v;
    yield* find(v, key);
  }
}

// "5 hours ago" 是無條件捨去的，真正時間落在 5~6 小時前，取中間值
export function relativeTime(text, now) {
  const m = /(\d+)\s*(second|minute|hour|day|week|month|year|sec|min|mo|hr|[hdwy])s?\s+ago/i.exec(text || '');
  if (!m) return null;
  const unit = UNIT[m[2].toLowerCase()] ?? UNIT[SHORT[m[2].toLowerCase()]];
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

// 「1.5 thousand views」「No views」「9 watching」；滿 1000 是概數
export function views(texts, unit = 'views?') {
  for (const s of texts) {
    if (typeof s !== 'string') continue;
    const m = new RegExp(`([\\d.,]+)\\s*(thousand|million|K|M)?\\s+${unit}\\b`, 'i').exec(s);
    if (m) return Math.round(Number(m[1].replace(/,/g, '')) * ({ t: 1e3, k: 1e3, m: 1e6 }[m[2]?.[0].toLowerCase()] || 1));
    if (unit === 'views?' && /\bno views\b/i.test(s)) return 0;
  }
  return null;
}
const metaText = meta => [...find(meta?.metadata, 'accessibilityLabel'), ...find(meta?.metadata, 'content')];

export function ytVideos(content, now) {
  const out = [];
  for (const v of find(content, 'lockupViewModel')) {
    const meta = v.metadata?.lockupMetadataViewModel;
    const label = [...find(meta?.metadata, 'accessibilityLabel'), ...find(meta?.metadata, 'content')]
      .find(s => relativeTime(s, now));
    if (!label) continue; // 尚未首播的預告沒有「多久以前」
    out.push({ id: v.contentId, type: 'yt_video', ...relativeTime(label, now), url: `https://www.youtube.com/watch?v=${v.contentId}`, title: clean(meta.title?.content), views: views(metaText(meta)) });
  }
  return out;
}

// 直播清單：「Streamed 5h ago」是結束時間，減掉影片長度就是開播時間
export function ytLives(content, now) {
  const out = [];
  for (const v of find(content, 'lockupViewModel')) {
    const meta = v.metadata?.lockupMetadataViewModel;
    const base = { id: v.contentId, type: 'yt_live', url: `https://www.youtube.com/watch?v=${v.contentId}`, title: clean(meta?.title?.content) };
    const badges = [...find(v.contentImage, 'thumbnailBadgeViewModel')];
    if (badges.some(b => /_LIVE$/.test(b.badgeStyle))) { out.push({ ...base, live: now, watching: views(metaText(meta), 'watching') }); continue; }
    const label = [...find(meta?.metadata, 'accessibilityLabel'), ...find(meta?.metadata, 'content')].find(s => relativeTime(s, now));
    const clock = badges.map(b => b.text).find(t => /^\d+(:\d\d)+$/.test(t || ''));
    if (!label) continue; // 預告
    const { t: end, approx } = relativeTime(label, now);
    const dur = clock ? clock.split(':').reduce((a, n) => a * 60 + Number(n), 0) * 1000 : 0;
    out.push({ ...base, views: views(metaText(meta)), t: end - dur, dur, approx, rough: !/min|sec/i.test(label) });
  }
  return out;
}

// 直播中的影片頁：「Started streaming 53 minutes ago」
export function ytLiveStart(data, now) {
  for (const d of find(data, 'dateText')) {
    const r = relativeTime(d.simpleText, now);
    if (r) return { t: r.t, rough: !/min|sec/i.test(d.simpleText) };
  }
  return null;
}

// "1.2K" / "1,234" / "5 Comments" → 數字；看不懂就回 null，不當成 0
export function count(text) {
  const m = /^\s*([\d,.]+)\s*([KMB])?/i.exec(String(text ?? ''));
  if (!m) return null;
  return Math.round(Number(m[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2]?.toUpperCase()] || 1));
}

// 頻道頁首：「1.83 thousand subscribers」。滿 1000 後 YouTube 只給三位有效數字
export function ytSubs(data) {
  const m = /([\d.,]+)\s*(thousand|million|K|M)?\s+subscribers?\b/i.exec(JSON.stringify(data?.header ?? ''));
  // 全新頻道（只有首頁分頁）0 訂閱時不顯示訂閱數；其他情況是頻道主隱藏了
  if (!m) return data?.header && [...find(data, 'tabRenderer')].length === 1 ? 0 : null;
  return Math.round(Number(m[1].replace(/,/g, '')) * ({ t: 1e3, k: 1e3, m: 1e6 }[m[2]?.[0].toLowerCase()] || 1));
}
export function threadsFans(jsons, username) {
  const walk = o => {
    if (!o || typeof o !== 'object') return null;
    if (o.username === username && Number.isInteger(o.follower_count)) return o.follower_count;
    for (const v of Object.values(o)) { const n = walk(v); if (n != null) return n; }
    return null;
  };
  return walk(jsons);
}

// t.me 公開頁：「1 234 subscribers」或群組的「1 234 members, 56 online」
export function telegramFans(html) {
  const m = /tgme_page_extra">\s*([\d\s\u00a0,.]+?)\s*(?:subscribers?|members?)\b/i.exec(html);
  return m ? Number(m[1].replace(/\D/g, '')) : null;
}

// 影片頁：讚數直接有；留言數要用 token 再查一次
export function ytVideoPage(data) {
  const button = [...find(data, 'likeButtonViewModel')].flatMap(b => [...find(b, 'title')]).find(t => typeof t === 'string');
  const section = [...find(data, 'itemSectionRenderer')].find(s => s.sectionIdentifier === 'comment-item-section');
  return { likes: count(button), token: section ? [...find(section, 'token')][0] : undefined };
}
export function ytCommentCount(json) {
  const text = [...find(json, 'commentsHeaderRenderer')][0]?.countText;
  return text ? count(text.simpleText ?? text.runs?.map(r => r.text).join('')) : null;
}

// Shorts 清單沒有時間，時間要另外查
export function ytShorts(content) {
  return [...find(content, 'shortsLockupViewModel')].map(v => {
    const id = [...find(v.onTap, 'videoId')][0];
    return { id, type: 'yt_short', url: `https://www.youtube.com/shorts/${id}`, title: clean(v.overlayMetadata?.primaryText?.content), views: views([v.accessibilityText?.match(/[^,]*$/)?.[0], v.accessibilityText]) };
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

function postStats(p) {
  const button = [...find(p.actionButtons, 'replyButton')][0]?.buttonRenderer;
  // 沒人留言時按鈕上沒有數字；沒有按鈕代表關閉留言
  const text = button?.text?.simpleText ?? button?.text?.runs?.map(r => r.text).join('');
  return { likes: p.voteCount ? count(p.voteCount.simpleText) : 0, comments: button ? (text ? count(text) : 0) : null };
}

export function ytPosts(content, now) {
  const out = [];
  for (const p of find(content, 'backstagePostRenderer')) {
    const time = relativeTime(p.publishedTimeText?.runs?.[0]?.text, now);
    if (!time) continue;
    out.push({ id: p.postId, type: 'yt_post', ...time, url: `https://www.youtube.com/post/${p.postId}`, title: clean(p.contentText?.runs?.map(r => r.text).join('')), ...postStats(p) });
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
    likes: p.like_and_view_counts_disabled ? null : p.edge_liked_by?.count ?? null,
    comments: p.edge_media_to_comment?.count ?? null,
    img: p.display_resources?.[0]?.src ?? p.display_url ?? null,
  }));
  // 帳號總貼文數不超過看得到的數量，代表已經看到全部
  return { items, fans: ctx.followers_count ?? null, story: typeof ctx.has_public_story === 'boolean' ? ctx.has_public_story : null, complete: Number.isInteger(ctx.posts_count) && ctx.posts_count <= items.length };
}

// 單支短影片的公開嵌入頁才有觀看數
export function igReel(html, code) {
  const m = /"contextJSON":("(?:[^"\\]|\\.)*")/.exec(html);
  const media = m && [...find(JSON.parse(JSON.parse(m[1])), 'shortcode_media')].find(p => p?.shortcode === code);
  if (!media) throw new Error('Instagram 沒有提供短影片資料');
  const hidden = media.like_and_view_counts_disabled;
  return {
    img: media.display_resources?.[0]?.src ?? media.display_url ?? null,
    views: hidden ? null : media.video_view_count ?? null,
    likes: hidden ? null : media.edge_liked_by?.count ?? null,
    comments: (media.edge_media_to_comment ?? media.edge_media_to_parent_comment)?.count ?? null,
  };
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
        likes: post.like_and_view_counts_disabled ? null : post.like_count ?? null,
        comments: info.direct_reply_count ?? null,
      });
    }
  }
  return [...out.values()];
}
