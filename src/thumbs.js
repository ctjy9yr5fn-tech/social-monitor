// IG 圖片網址幾天就失效，而且不能在別的網站顯示，所以縮成小圖存在 site/thumbs
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';

const DAYS = 30;
const allowed = url => { try { const u = new URL(url); return u.protocol === 'https:' && /\.(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname); } catch { return false; } };

// 用瀏覽器裁成 16:9 小圖，不必多裝影像套件
export async function shrink(page, bytes, mime = 'image/jpeg') {
  const url = await page.evaluate(async src => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas'), W = c.width = 256, H = c.height = 144;
    const k = Math.max(W / img.width, H / img.height), w = img.width * k, h = img.height * k;
    // 直式圖片取偏上方，標題和人臉通常在那裡
    c.getContext('2d').drawImage(img, (W - w) / 2, (H - h) * (h > H * 1.5 ? .35 : .5), w, h);
    return c.toDataURL('image/webp', .7);
  }, `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`);
  return Buffer.from(url.split(',')[1], 'base64');
}

export async function saveThumbs(page, items, urls, dir, now) {
  await mkdir(dir, { recursive: true });
  const todo = items.filter(i => /^ig_/.test(i.type) && !i.thumb && now - i.t < DAYS * 864e5 && /^[\w-]+$/.test(i.id) && allowed(urls.get(i.id)));
  let ok = 0;
  for (const i of todo) {
    try {
      const r = await fetch(urls.get(i.id), { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(r.status);
      await writeFile(new URL(`${i.id}.webp`, dir), await shrink(page, await r.arrayBuffer(), r.headers.get('content-type')?.split(';')[0]));
      i.thumb = 1;
      ok++;
    } catch { if (!ok && i === todo[2]) break; } // 一開始就連續失敗，這輪先不試了，下一輪再補
  }
  // 過期或已不在清單的圖檔清掉
  const keep = new Set();
  for (const i of items) if (i.thumb) { if (now - i.t < DAYS * 864e5) keep.add(`${i.id}.webp`); else delete i.thumb; }
  for (const f of await readdir(dir)) if (f.endsWith('.webp') && !keep.has(f)) await unlink(new URL(f, dir));
  return `${ok}/${todo.length}`;
}
