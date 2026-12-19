'use strict';
/**
 * Servidor HTTP + WebSocket do TIKTOK LIVE PENALTY.
 *   /            → jogo (tela pública, vai no LIVE Studio)
 *   /admin       → painel administrativo (pede o ADMIN_TOKEN; não aparece na transmissão)
 *   /ws          → WebSocket do jogo (somente leitura + "cobrança terminou")
 *   /ws/admin    → WebSocket do painel (autenticado)
 *   /avatar?u=   → proxy/cache de fotos de perfil
 *   /api/events  → webhook opcional para provedores externos (Bearer WEBHOOK_SECRET)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const log = require('./logger');
const wsLite = require('./wsLite');
const { ENV, ConfigStore, ROOT } = require('./config');
const { Engine } = require('./engine');
const { TikTokProvider } = require('./providers/tiktok');
const mock = require('./providers/mock');
const avatar = require('./avatarProxy');

const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wav': 'audio/wav', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

// Token do admin: se não houver no .env, gera um aleatório a cada start e imprime no console.
let ADMIN_TOKEN = ENV.ADMIN_TOKEN;
if (!ADMIN_TOKEN) { ADMIN_TOKEN = crypto.randomBytes(9).toString('hex'); log.warn(`ADMIN_TOKEN não definido. Token temporário: ${ADMIN_TOKEN}  (defina ADMIN_TOKEN no .env)`); }
const tokenOk = (t) => { const a = Buffer.from(String(t || '')), b = Buffer.from(ADMIN_TOKEN); return a.length === b.length && crypto.timingSafeEqual(a, b); };

const cfg = new ConfigStore();
const games = new Set();
const admins = new Set();
const engine = new Engine(cfg, { gameClientCount: () => games.size });
const tiktok = new TikTokProvider();
const failures = new Map(); // ip -> {n, t} (anti força-bruta)

// ---------- helpers ----------
const ipOf = (req) => (ENV.TRUST_PROXY && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress);
function sendAll(set, msg) { const s = JSON.stringify(msg); for (const c of set) c.send(s); }
const providerView = () => ({ type: cfg.get().provider.type, ...tiktok.status, hasEulerKey: !!ENV.EULER_API_KEY, webhook: !!ENV.WEBHOOK_SECRET, allowTest: ENV.ALLOW_TEST, gameClients: games.size });
function adminPayload() { return { t: 'admin:state', ...engine.adminState(), provider: providerView(), logs: log.recent().slice(-120), giftsList: cfg.get().gifts }; }
let adminTimer = null;
function pushAdmin() { if (adminTimer || !admins.size) return; adminTimer = setTimeout(() => { adminTimer = null; sendAll(admins, adminPayload()); }, 350); }

engine.on('broadcast-game', (m) => sendAll(games, m));
engine.on('admin-dirty', pushAdmin);
log.onLog(pushAdmin);
tiktok.on('status', pushAdmin);
tiktok.on('event', (ev) => engine.ingest(ev)); // eventos REAIS do TikTok → engine

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');

    if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, queue: engine.queue.length, games: games.size, tiktok: tiktok.status.state })); }
    if (url.pathname === '/avatar') return avatar.handle(req, res, url);
    if (url.pathname === '/api/events' && req.method === 'POST') return webhook(req, res);

    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    if (p === '/admin' || p === '/admin/') p = '/admin/index.html';
    const file = path.normalize(path.join(PUBLIC, p));
    if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('403'); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('404'); }
      const ext = path.extname(file).toLowerCase();
      const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.wav' || ext === '.png' ? 'public, max-age=86400' : 'no-cache' };
      res.writeHead(200, headers);
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) { log.error('HTTP: ' + e.message); try { res.writeHead(500); res.end('erro'); } catch (_) {} }
});

function webhook(req, res) {
  const auth = req.headers.authorization || '';
  if (!ENV.WEBHOOK_SECRET || auth !== 'Bearer ' + ENV.WEBHOOK_SECRET) { res.writeHead(401); return res.end('unauthorized'); }
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 20000) req.destroy(); });
  req.on('end', () => {
    try {
      const j = JSON.parse(body);
      const ev = { id: j.id ? 'wh:' + j.id : undefined, type: j.type, user: j.user, gift: j.gift, ts: Date.now() }; // NÃO é simulado: veio de provedor externo autenticado
      const r = engine.ingest(ev);
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r));
    } catch (_) { res.writeHead(400); res.end('json inválido'); }
  });
}

// ---------- WebSocket ----------
wsLite.attach(server, {
  accept: (req) => /^\/ws(\/admin)?$/.test(req.url.split('?')[0]),
  onConnection(conn, req) {
    const isAdmin = req.url.split('?')[0] === '/ws/admin';
    if (!isAdmin) return gameConn(conn);
    // admin: precisa enviar {t:'auth', token} em até 6 s
    const ip = ipOf(req);
    const f = failures.get(ip);
    if (f && f.n >= 10 && Date.now() - f.t < 600000) { conn.send({ t: 'auth:fail', reason: 'bloqueado temporariamente' }); return conn.close(1008); }
    const timer = setTimeout(() => conn.terminate(), 6000);
    conn.on('message', (txt) => {
      let m; try { m = JSON.parse(txt); } catch (_) { return; }
      if (!conn.meta.auth) {
        if (m.t === 'auth' && tokenOk(m.token)) {
          clearTimeout(timer); conn.meta.auth = true; admins.add(conn); failures.delete(ip);
          conn.send({ t: 'auth:ok' }); conn.send(adminPayload());
        } else {
          const x = failures.get(ip) || { n: 0, t: 0 }; x.n++; x.t = Date.now(); failures.set(ip, x);
          conn.send({ t: 'auth:fail', reason: 'token inválido' }); conn.close(1008);
        }
        return;
      }
      try { adminCommand(conn, m); } catch (e) { log.error('Comando admin: ' + e.message); conn.send({ t: 'toast', msg: 'Erro: ' + e.message }); }
    });
    conn.on('close', () => { clearTimeout(timer); admins.delete(conn); });
  },
});

function gameConn(conn) {
  conn.on('message', (txt) => {
    let m; try { m = JSON.parse(txt); } catch (_) { return; }
    if (m.t === 'hello') {
      if (m.role === 'game') { games.add(conn); }
      conn.send({ t: 'state', ...engine.publicState() });
      engine.resumeFor(conn);
      pushAdmin();
    } else if (m.t === 'penalty:done' && typeof m.id === 'string') engine.finish(m.id);
    else if (m.t === 'client:error') log.warn('Erro no navegador do jogo: ' + String(m.msg).slice(0, 200));
  });
  conn.on('close', () => { games.delete(conn); pushAdmin(); });
}

const GIFT_CHOICES = () => cfg.get().gifts.filter((g) => g.enabled).map((g) => g.names[0]);

function adminCommand(conn, m) {
  const reply = (msg) => conn.send({ t: 'toast', msg });
  switch (m.t) {
    case 'config': { cfg.patch(m.patch || {}); sendAll(games, { t: 'config', config: engine.publicConfig() }); engine.emit('broadcast-game', { t: 'queue', ...engine.queueView() }); pushAdmin(); return reply('Configuração salva.'); }
    case 'pause': engine.setPaused(true); return reply('Jogo pausado (a fila é mantida).');
    case 'resume': engine.setPaused(false); return reply('Jogo retomado.');
    case 'clearQueue': engine.clearQueue(); return reply('Fila limpa.');
    case 'resetStats': engine.resetStats(); return reply('Estatísticas reiniciadas.');
    case 'restart': engine.restartMatch(); return reply('Partida reiniciada.');
    case 'skip': engine.skipCurrent(); return reply('Cobrança atual encerrada.');
    case 'provider:reconnect': if (m.username) { tiktok.setUsername(m.username); } tiktok.reconnectNow(); return reply('Reconectando…');
    case 'provider:stop': tiktok.stop(); return reply('Provedor parado.');
    case 'audio:test': sendAll(games, { t: 'audio:test', name: m.name }); return;
    case 'game:preview': sendAll(games, { t: 'animation', name: m.name || 'confetti' }); return;
    case 'test': {
      if (!ENV.ALLOW_TEST) return reply('Modo de teste desativado (ALLOW_TEST=0).');
      return runTest(m, reply);
    }
    default: return;
  }
}

/** Modo de teste: gera eventos SIMULADOS que passam pelo mesmo pipeline dos reais (dedup, fila, IA, animação, áudio). */
function runTest(m, reply) {
  const o = { force: ['goal', 'save', 'post', 'miss'].includes(m.force) ? m.force : undefined, forceKick: m.kick };
  const gift = (name, extra = {}) => engine.ingest(mock.makeEvent('gift', { giftName: name, ...o, ...extra }));
  switch (m.kind) {
    case 'follow': engine.ingest(mock.makeEvent('follow', o)); return reply('Evento SIMULADO: novo seguidor');
    case 'gift': gift(m.gift || 'Rose', { count: m.count || 1 }); return reply(`Evento SIMULADO: ${m.gift || 'Rose'}`);
    case 'outcome': { // força um resultado específico com um presente Rose
      gift('Rose', { force: m.force }); return reply('Teste de resultado: ' + m.force);
    }
    case 'burst': { // eventos simultâneos: todos devem entrar na fila sem perdas
      const n = Math.min(40, m.n || 12); const pool = GIFT_CHOICES(); let ok = 0;
      for (let i = 0; i < n; i++) { const r = i % 4 === 0 ? engine.ingest(mock.makeEvent('follow')) : engine.ingest(mock.makeEvent('gift', { giftName: pool[i % pool.length] })); if (r.ok) ok++; }
      // duplicata proposital para provar a deduplicação
      const d = mock.makeEvent('gift', { giftName: 'Rose' }); engine.ingest(d); const dup = engine.ingest(d);
      return reply(`${ok}/${n} eventos simultâneos aceitos; duplicata ${dup.ok ? 'ACEITA (erro!)' : 'bloqueada ✔'}`);
    }
    case 'fill': { for (let i = 0; i < 30; i++) engine.ingest(mock.makeEvent('gift', { giftName: 'Rose' })); return reply('Fila cheia: +30 participantes simulados'); }
    case 'reconnect': { // derruba os navegadores do jogo para provar reconexão + retomada
      for (const c of [...games]) c.close(1012); return reply('Reconexão simulada: navegadores derrubados (devem voltar sozinhos).');
    }
    default: return reply('Teste desconhecido');
  }
}

// ---------- start ----------
server.listen(ENV.PORT, ENV.HOST, () => {
  log.info(`Servidor em http://localhost:${ENV.PORT}  (jogo: /   painel: /admin)`);
  if (cfg.get().provider.type === 'tiktok') { tiktok.setUsername(ENV.TIKTOK_USERNAME); if (ENV.TIKTOK_USERNAME) tiktok.start(); else tiktok._set('idle', 'Defina TIKTOK_USERNAME para conectar à LIVE (o modo de teste funciona sem isso).'); }
});

// Recuperação de erros: nunca derrubar a LIVE por exceção não tratada.
process.on('uncaughtException', (e) => log.error('uncaughtException: ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => log.error('unhandledRejection: ' + (e && e.stack || e)));
const bye = () => { engine.close(); tiktok.stop(); setTimeout(() => process.exit(0), 300); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
