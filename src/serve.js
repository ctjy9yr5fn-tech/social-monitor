import http from 'node:http';
import { readFile } from 'node:fs/promises';
const files = { '/': ['index.html', 'text/html'], '/data.json': ['data.json', 'application/json'], '/curves.js': ['curves.js', 'text/javascript'], '/insight.js': ['insight.js', 'text/javascript'], '/compare.js': ['compare.js', 'text/javascript'], '/person.js': ['person.js', 'text/javascript'], '/zh.js': ['zh.js', 'text/javascript'], '/status.js': ['status.js', 'text/javascript'] };
http.createServer(async (q, s) => {
  const path = q.url.split('?')[0], f = files[path] ?? (/^\/thumbs\/[\w-]+\.webp$/.test(path) ? [path.slice(1), 'image/webp'] : null);
  if (!f) return s.writeHead(404).end();
  try {
    const body = await readFile(new URL('../site/' + f[0], import.meta.url));
    s.writeHead(200, { 'content-type': f[1] + '; charset=utf-8', 'cache-control': 'no-store' }).end(body);
  } catch { s.writeHead(404).end(); }
}).listen(8080, '127.0.0.1', () => console.log('http://localhost:8080'));
