'use strict';
/**
 * Provedor REAL de eventos do TikTok LIVE.
 *
 * Usa a biblioteca NÃO OFICIAL `tiktok-live-connector` (https://github.com/zerodytrash/TikTok-Live-Connector).
 * - Ela NÃO é uma API oficial do TikTok: faz engenharia reversa do protocolo "Webcast". O TikTok pode mudar isso sem aviso.
 * - A conexão exige um servidor de assinatura (Euler Stream). Há limite gratuito da comunidade; uma chave
 *   (EULER_API_KEY) aumenta os limites. A chave fica só no servidor (.env) — nunca vai ao navegador.
 * - Se a dependência não estiver instalada ou a conexão falhar, o status fica como "erro" no painel; NADA é simulado aqui.
 *
 * Emite: 'event' (evento normalizado), 'status' (mudança de status).
 */
const { EventEmitter } = require('events');
const log = require('../logger');
const { ENV } = require('../config');

const STREAK_FLUSH_MS = 6000;

class TikTokProvider extends EventEmitter {
  constructor() {
    super();
    this.status = { state: 'idle', detail: 'Não iniciado', username: ENV.TIKTOK_USERNAME, since: Date.now(), events: 0, lastEventAt: null, attempts: 0, lib: null };
    this.conn = null;
    this.timer = null;
    this.stopped = true;
    this.streaks = new Map();
  }

  _set(state, detail) {
    this.status = { ...this.status, state, detail, since: Date.now() };
    log.info(`TikTok: ${state} — ${detail}`);
    this.emit('status', this.status);
  }

  setUsername(u) { this.status.username = String(u || '').replace(/^@/, ''); }

  start() {
    this.stopped = false;
    this._connect();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this._teardown();
    this._set('idle', 'Parado pelo operador');
  }
  /** Reconexão manual (botão do painel). */
  reconnectNow() {
    this.stopped = false; this.status.attempts = 0;
    clearTimeout(this.timer); this._teardown(); this._connect();
  }

  _teardown() {
    if (this.conn) { try { this.conn.removeAllListeners(); this.conn.disconnect(); } catch (_) {} this.conn = null; }
    for (const s of this.streaks.values()) clearTimeout(s.timer);
    this.streaks.clear();
  }

  async _connect() {
    const username = this.status.username;
    if (!username) return this._set('error', 'Defina TIKTOK_USERNAME (@ da conta que fará a LIVE) no .env ou no painel.');
    let lib;
    try { lib = require('tiktok-live-connector'); this.status.lib = 'tiktok-live-connector'; }
    catch (_) { return this._set('error', 'Dependência ausente: rode "npm install" (tiktok-live-connector).'); }

    const Conn = lib.TikTokLiveConnection || lib.WebcastPushConnection;
    if (!Conn) return this._set('error', 'Versão incompatível de tiktok-live-connector.');
    this._teardown();
    this.status.attempts++;
    this._set('connecting', `Conectando a @${username} (tentativa ${this.status.attempts})…`);
    try {
      const opts = {};
      if (ENV.EULER_API_KEY) opts.signApiKey = ENV.EULER_API_KEY;
      const conn = new Conn(username, opts);
      this.conn = conn;
      conn.on('gift', (d) => this._onGift(d));
      conn.on('follow', (d) => this._onFollow(d));
      conn.on('disconnected', () => { if (this.conn === conn) { this._set('disconnected', 'Desconectado'); this._retry(); } });
      conn.on('streamEnd', () => { if (this.conn === conn) { this._set('disconnected', 'A LIVE foi encerrada'); this._retry(30000); } });
      conn.on('error', (e) => log.warn('TikTok erro: ' + (e && (e.message || e.info) || e)));
      await conn.connect();
      this.status.attempts = 0;
      this._set('connected', `Conectado à LIVE de @${username}`);
    } catch (e) {
      const msg = (e && (e.message || e.info)) || String(e);
      const offline = /offline|not live|UserOffline/i.test(msg + (e && e.name));
      this._set('error', offline ? `@${username} não está em LIVE agora. Tentando de novo…` : 'Falha: ' + msg);
      this._retry(offline ? 30000 : undefined);
    }
  }

  _retry(ms) {
    if (this.stopped) return;
    clearTimeout(this.timer);
    const wait = ms || Math.min(60000, 5000 * 2 ** Math.min(this.status.attempts, 4));
    this.timer = setTimeout(() => this._connect(), wait);
  }

  _user(d) {
    const u = d.user || d;
    const av = u.profilePictureUrl || u.avatarThumb?.urlList?.[0] || u.avatarMedium?.urlList?.[0] || d.profilePictureUrl || u.avatarThumb?.url_list?.[0] || null;
    return { id: String(u.userId || u.id || d.userId || u.uniqueId || d.uniqueId || ''), uniqueId: u.uniqueId || d.uniqueId || '', nickname: u.nickname || d.nickname || u.uniqueId || d.uniqueId || '', avatarUrl: av };
  }

  _emit(ev) { this.status.events++; this.status.lastEventAt = Date.now(); this.emit('event', ev); }

  _onFollow(d) {
    try {
      const user = this._user(d);
      this._emit({ id: 'f:' + (d.msgId || d.common?.msgId || user.id + ':' + Date.now()), type: 'follow', user, ts: Date.now() });
    } catch (e) { log.warn('follow inválido: ' + e.message); }
  }

  _onGift(d) {
    try {
      const user = this._user(d);
      const det = d.giftDetails || d.extendedGiftInfo || {};
      const name = det.giftName || det.name || d.giftName || '';
      const type = det.giftType ?? d.giftType;
      const giftId = d.giftId ?? det.id;
      const count = d.repeatCount || 1;
      const msgId = String(d.msgId || d.common?.msgId || '');
      if (type === 1) { // presente "em sequência": só vale no fim (ou após inatividade)
        const key = user.id + ':' + giftId;
        const prev = this.streaks.get(key);
        if (prev) clearTimeout(prev.timer);
        if (!d.repeatEnd) {
          const timer = setTimeout(() => { this.streaks.delete(key); this._emitGift(user, giftId, name, count, 'sf:' + key + ':' + msgId); }, STREAK_FLUSH_MS);
          this.streaks.set(key, { timer });
          return;
        }
        this.streaks.delete(key);
      }
      this._emitGift(user, giftId, name, count, 'g:' + (msgId || `${user.id}:${giftId}:${count}:${Math.floor(Date.now() / 3000)}`));
    } catch (e) { log.warn('gift inválido: ' + e.message); }
  }
  _emitGift(user, giftId, name, count, id) {
    this._emit({ id, type: 'gift', user, gift: { id: giftId, name, count }, ts: Date.now() });
  }
}

module.exports = { TikTokProvider };
