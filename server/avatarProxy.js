'use strict';
/**
 * Proxy + cache de fotos de perfil. Motivos: (1) evita hotlink/referrer bloqueado pelo CDN,
 * (2) cache no servidor para não baixar a mesma imagem várias vezes, (3) o navegador nunca fala direto com URLs arbitrárias.
 * Anti-SSRF: só https e só domínios de CDN do TikTok.
 */
const ALLOWED = ['tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokv.com', 'tiktokv.us', 'byteimg.com', 'ibyteimg.com', 'muscdn.com', 'tiktok.com', 'ttwstatic.com'];
const MAX_BYTES = 1.5 * 1024 * 1024;
const MAX_ENTRIES = 400;
const TTL = 6 * 3600 * 1000;
const cache = new Map();

function hostOk(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return false;
    return ALLOWED.some((d) => x.hostname === d || x.hostname.endsWith('.' + d));
  } catch (_) { return false; }
}

async function handle(req, res, url) {
  const target = url.searchParams.get('u') || '';
  if (!hostOk(target)) { res.writeHead(400); return res.end('bad url'); }
  let hit = cache.get(target);
  if (hit && Date.now() - hit.t < TTL) { cache.delete(target); cache.set(target, hit); } // LRU
  else {
    try {
      const r = await fetch(target, { signal: AbortSignal.timeout(7000), redirect: 'error', headers: { 'user-agent': 'Mozilla/5.0' } });
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !type.startsWith('image/')) throw new Error('status ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error('grande demais');
      hit = { t: Date.now(), type, buf };
      cache.set(target, hit);
      if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
    } catch (_) { res.writeHead(404); return res.end('nf'); }
  }
  res.writeHead(200, { 'content-type': hit.type, 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
  res.end(hit.buf);
}

module.exports = { handle, hostOk };
