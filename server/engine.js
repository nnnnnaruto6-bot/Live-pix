'use strict';
/**
 * ENGINE: recebe eventos normalizados (seguidor/presente), valida, deduplica, enfileira e
 * conduz UMA cobrança por vez. É a "fonte da verdade" (estatísticas, fila, histórico).
 *
 * Evento normalizado:
 *   { id, type:'follow'|'gift', user:{id,uniqueId,nickname,avatarUrl}, gift?:{id,name,count}, ts, simulated?, force?, forceKick? }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const log = require('./logger');
const { planPenalty } = require('./ai');
const { DATA_DIR } = require('./config');

const MAX_SEEN = 6000;
const MAX_HISTORY = 300;
const PENALTY_TIMEOUT_MS = 100000; // watchdog: se o navegador não responder, encerra a cobrança

class Engine extends EventEmitter {
  /** @param cfg ConfigStore  @param opts {gameClientCount:()=>number} */
  constructor(cfg, opts = {}) {
    super();
    this.cfg = cfg;
    this.gameClientCount = opts.gameClientCount || (() => 1);
    this.stateFile = path.join(DATA_DIR, 'state.json');
    this.queue = [];
    this.current = null;
    this.stats = this._emptyStats();
    this.history = [];
    this.seen = new Map(); // dedup de eventos (id -> ts)
    this.followedSession = new Set();
    this.participants = new Set();
    this.unknownGifts = new Map();
    this.recentEvents = [];
    this.lastParticipant = null;
    this.lastGift = null;
    this.nextAt = 0;
    this.qseq = 1;
    this.sessionStart = Date.now();
    this._load();
    this._tick = setInterval(() => this._schedule(), 250);
  }

  _emptyStats() { return { shots: 0, goals: 0, saves: 0, posts: 0, misses: 0 }; }

  // ---------- persistência ----------
  _load() {
    try {
      const s = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      this.queue = Array.isArray(s.queue) ? s.queue : [];
      if (s.current && s.current.entry) this.queue.unshift(s.current.entry); // cobrança interrompida volta ao início
      this.stats = { ...this._emptyStats(), ...(s.stats || {}) };
      this.history = s.history || [];
      this.lastParticipant = s.lastParticipant || null;
      this.lastGift = s.lastGift || null;
      this.participants = new Set(s.participants || []);
      this.followedSession = new Set(s.followed || []);
      this.qseq = (s.qseq || 1);
      log.info(`Estado restaurado: ${this.queue.length} na fila, ${this.stats.shots} cobranças.`);
    } catch (_) { /* primeira execução */ }
  }
  _save() {
    clearTimeout(this._st);
    this._st = setTimeout(() => {
      const s = {
        queue: this.queue, current: this.current ? { entry: this.current.entry } : null, stats: this.stats,
        history: this.history.slice(-MAX_HISTORY), lastParticipant: this.lastParticipant, lastGift: this.lastGift,
        participants: [...this.participants].slice(-20000), followed: [...this.followedSession].slice(-20000), qseq: this.qseq,
      };
      try { fs.writeFileSync(this.stateFile + '.tmp', JSON.stringify(s)); fs.renameSync(this.stateFile + '.tmp', this.stateFile); } catch (e) { log.warn('Falha ao salvar estado: ' + e.message); }
    }, 400);
  }

  // ---------- entrada de eventos ----------
  _rememberEvent(ev, outcome) {
    this.recentEvents.push({ t: Date.now(), type: ev.type, user: ev.user?.uniqueId, gift: ev.gift?.name, count: ev.gift?.count, simulated: !!ev.simulated, outcome });
    if (this.recentEvents.length > 120) this.recentEvents.shift();
    this.emit('admin-dirty');
  }

  /** Processa um evento. Nunca lança exceção. Retorna {ok, reason}. */
  ingest(ev) {
    try {
      if (!ev || !ev.user || !ev.user.uniqueId) return this._rej(ev, 'evento sem usuário');
      // --- deduplicação ---
      const id = ev.id || crypto.createHash('sha1').update([ev.type, ev.user.uniqueId, ev.gift?.name, ev.gift?.count, Math.floor((ev.ts || Date.now()) / 1500)].join('|')).digest('hex');
      if (this.seen.has(id)) return this._rej(ev, 'duplicado');
      this.seen.set(id, Date.now());
      if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.keys().next().value);

      const cfg = this.cfg.get();
      const user = this._cleanUser(ev.user);

      if (ev.type === 'follow') {
        if (!cfg.followers.enabled) return this._rej(ev, 'seguidores desativados');
        const key = String(user.id || user.uniqueId);
        if (cfg.followers.onePerSession && this.followedSession.has(key) && !ev.simulated) return this._rej(ev, 'seguidor já registrado nesta sessão');
        this.followedSession.add(key);
        this._notify({ kind: 'follow', user, simulated: !!ev.simulated });
        this._enqueue({ user, source: 'follow', style: 'normal', gift: null, simulated: !!ev.simulated, force: ev.force, forceKick: ev.forceKick, goalBoost: 1 });
        this._rememberEvent(ev, 'ok');
        return { ok: true };
      }

      if (ev.type === 'gift' && ev.gift) {
        const g = this._matchGift(ev.gift);
        this.lastGift = { name: g ? g.label : ev.gift.name, user: user.uniqueId, t: Date.now() };
        if (!g) {
          const k = ev.gift.name || ('#' + ev.gift.id);
          const u = this.unknownGifts.get(k) || { name: ev.gift.name, giftId: ev.gift.id, count: 0 };
          u.count++; u.last = Date.now(); this.unknownGifts.set(k, u);
          return this._rej(ev, 'presente não configurado');
        }
        if (!g.enabled || g.action === 'none') return this._rej(ev, `presente "${g.label}" sem efeito`);
        const count = Math.max(1, ev.gift.count || 1);
        if (g.action === 'animation' || g.action === 'custom') this.emit('broadcast-game', { t: 'animation', name: g.animation || 'confetti', user, gift: g.label });
        if (g.action !== 'animation') {
          if (g.action === 'custom' && !g.alsoQueue) { this._rememberEvent(ev, 'ok'); return { ok: true }; }
          const n = cfg.queue.entriesPerGift === 'perUnit' ? Math.min(count, cfg.queue.maxEntriesPerEvent) : 1;
          this._notify({ kind: 'gift', user, gift: g.label, style: g.action === 'queue' ? 'normal' : g.style, count: n, simulated: !!ev.simulated });
          for (let i = 0; i < n; i++) {
            this._enqueue({ user, source: 'gift', style: g.action === 'queue' ? 'normal' : g.style, gift: { id: g.id, label: g.label, count }, simulated: !!ev.simulated, force: ev.force, forceKick: ev.forceKick, goalBoost: g.goalBoost || 1 }, i > 0);
          }
        }
        this._rememberEvent(ev, 'ok');
        return { ok: true };
      }
      return this._rej(ev, 'tipo de evento desconhecido');
    } catch (e) {
      log.error('Erro ao processar evento: ' + e.message);
      return { ok: false, reason: 'erro interno' };
    }
  }

  _rej(ev, reason) {
    if (ev && ev.user) this._rememberEvent(ev, 'ignorado: ' + reason);
    log.info(`Evento ignorado (${reason})`, ev && { type: ev.type, user: ev.user?.uniqueId, gift: ev.gift?.name });
    return { ok: false, reason };
  }

  _cleanUser(u) {
    return {
      id: String(u.id || u.uniqueId).slice(0, 40),
      uniqueId: String(u.uniqueId).replace(/^@/, '').slice(0, 40),
      nickname: String(u.nickname || u.uniqueId).slice(0, 40),
      avatarUrl: typeof u.avatarUrl === 'string' && /^https?:\/\//.test(u.avatarUrl) ? u.avatarUrl.slice(0, 600) : null,
    };
  }

  _matchGift(g) {
    const gifts = this.cfg.get().gifts;
    const name = String(g.name || '').trim().toLowerCase();
    return gifts.find((x) => g.id != null && x.giftIds.includes(+g.id)) || gifts.find((x) => name && x.names.some((n) => n.trim().toLowerCase() === name)) || null;
  }

  _notify(n) { this.emit('broadcast-game', { t: 'notify', ...n, id: 'n' + Date.now() + Math.random().toString(36).slice(2, 5) }); }

  _enqueue(e, silent) {
    const max = this.cfg.get().game.maxQueue;
    if (this.queue.length >= max) { log.warn('Fila cheia — participante não adicionado: ' + e.user.uniqueId); return false; }
    const entry = { qid: this.qseq++, ts: Date.now(), ...e };
    this.queue.push(entry);
    this.participants.add(e.user.uniqueId);
    this.lastParticipant = { user: e.user.uniqueId, nickname: e.user.nickname, t: Date.now() };
    if (!silent) this.emit('broadcast-game', { t: 'queue:join', entry: this.publicEntry(entry) });
    this._pushQueue();
    this._save();
    return true;
  }

  publicEntry(e) {
    return { qid: e.qid, user: e.user, source: e.source, style: e.style, gift: e.gift ? e.gift.label : null, simulated: !!e.simulated };
  }

  // ---------- cobrança ----------
  _schedule() {
    const cfg = this.cfg.get();
    if (this.current) {
      if (Date.now() - this.current.startedAt > PENALTY_TIMEOUT_MS) { log.warn('Watchdog: cobrança sem resposta do navegador — encerrando.'); this._finish(this.current.id, null, true); }
      return;
    }
    if (cfg.game.paused || !this.queue.length || Date.now() < this.nextAt) return;
    if (this.gameClientCount() < 1) return; // ninguém assistindo: espera, mantendo a fila
    this._start();
  }

  _start() {
    const cfg = this.cfg.get();
    const entry = this.queue.shift();
    const plan = planPenalty({ style: entry.style, goalBoost: entry.goalBoost, forced: entry.force, forcedKick: entry.forceKick }, cfg, this.history);
    this.current = { id: 'p' + entry.qid + '_' + Date.now().toString(36), entry, plan, startedAt: Date.now() };
    log.info(`Cobrança: @${entry.user.uniqueId} [${entry.style}] → ${plan.result} (${plan.kickType})`);
    this._pushQueue();
    this._save();
    this.emit('broadcast-game', this._startMsg(false));
    this.emit('admin-dirty');
  }
  _startMsg(resume) {
    const c = this.current;
    return { t: 'penalty:start', id: c.id, resume, entry: this.publicEntry(c.entry), plan: c.plan, speed: this.cfg.get().game.animSpeed };
  }
  /** Reenvia cobrança em andamento a um navegador que (re)conectou. */
  resumeFor(conn) { if (this.current) conn.send(this._startMsg(true)); }

  /** Chamado quando o navegador termina a animação. */
  finish(id) { this._finish(id, null, false); }
  _finish(id, _x, forced) {
    if (!this.current || this.current.id !== id) return; // duplicado/atrasado: ignora
    const { entry, plan } = this.current;
    const s = this.stats;
    s.shots++;
    if (plan.result === 'goal') s.goals++; else if (plan.result === 'save') s.saves++; else if (plan.result === 'post') s.posts++; else s.misses++;
    this.history.push({ t: Date.now(), user: entry.user.uniqueId, nickname: entry.user.nickname, style: entry.style, gift: entry.gift?.label || (entry.source === 'follow' ? 'seguidor' : null), result: plan.result, kick: plan.kickType, simulated: !!entry.simulated });
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.current = null;
    this.nextAt = Date.now() + this.cfg.get().game.gapMs;
    this.emit('broadcast-game', { t: 'state', ...this.publicState() });
    this._pushQueue();
    this.emit('admin-dirty');
    this._save();
    if (forced) this.emit('broadcast-game', { t: 'abort' });
  }

  // ---------- comandos do admin ----------
  clearQueue() { const n = this.queue.length; this.queue = []; this._pushQueue(); this._save(); log.info(`Fila limpa (${n}).`); this.emit('admin-dirty'); }
  resetStats() {
    this.stats = this._emptyStats(); this.history = []; this.participants = new Set(); this.followedSession = new Set(); this.lastGift = null; this.lastParticipant = null;
    this.emit('broadcast-game', { t: 'state', ...this.publicState() }); this._save(); log.info('Estatísticas reiniciadas.'); this.emit('admin-dirty');
  }
  /** Reinicia a partida: zera fila, cobrança atual e estatísticas. */
  restartMatch() {
    this.queue = []; if (this.current) { this.current = null; this.emit('broadcast-game', { t: 'abort' }); }
    this.resetStats(); this._pushQueue();
  }
  skipCurrent() { if (this.current) { this._finish(this.current.id, null, true); } }
  setPaused(p) { this.cfg.patch({ game: { paused: p } }); this.emit('broadcast-game', { t: 'config', config: this.publicConfig() }); this.emit('admin-dirty'); }

  // ---------- estado ----------
  _pushQueue() { this.emit('broadcast-game', { t: 'queue', ...this.queueView() }); }
  queueView() {
    const n = this.cfg.get().display.queueSize;
    return { total: this.queue.length, next: this.queue.slice(0, n).map((e) => this.publicEntry(e)) };
  }
  publicConfig() {
    const c = this.cfg.get();
    return { game: { animSpeed: c.game.animSpeed, idleMessage: c.game.idleMessage, stationTitle: c.game.stationTitle, paused: c.game.paused, difficulty: c.game.difficulty }, display: c.display, audio: c.audio };
  }
  publicState() {
    return {
      stats: this.stats, participants: this.participants.size, lastParticipant: this.lastParticipant, lastGift: this.lastGift,
      history: this.history.slice(-10).map((h) => ({ user: h.user, result: h.result, simulated: h.simulated })),
      queue: this.queueView(), config: this.publicConfig(),
    };
  }
  adminState() {
    return {
      ...this.publicState(),
      fullQueue: this.queue.slice(0, 60).map((e) => this.publicEntry(e)),
      current: this.current ? { entry: this.publicEntry(this.current.entry), plan: this.current.plan } : null,
      fullConfig: this.cfg.get(),
      historyFull: this.history.slice(-100).reverse(),
      events: this.recentEvents.slice(-60).reverse(),
      unknownGifts: [...this.unknownGifts.values()].sort((a, b) => b.last - a.last).slice(0, 30),
      uptime: Date.now() - this.sessionStart,
    };
  }
  close() { clearInterval(this._tick); }
}

module.exports = { Engine };
