'use strict';
/**
 * Configuração persistente (data/config.json) + variáveis de ambiente (.env).
 * SEGREDOS (chaves, sessionid, token do admin) vêm SOMENTE de variáveis de ambiente e
 * nunca são gravados em config.json nem enviados ao navegador.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');

// --- mini loader de .env (sem dependência) ---
(function loadEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const ENV = {
  PORT: parseInt(process.env.PORT || '3000', 10),
  HOST: process.env.HOST || '0.0.0.0',
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || '',
  TIKTOK_USERNAME: (process.env.TIKTOK_USERNAME || '').replace(/^@/, ''),
  EULER_API_KEY: process.env.EULER_API_KEY || '',
  TIKTOK_SESSION_ID: process.env.TIKTOK_SESSION_ID || '',
  TIKTOK_TT_TARGET_IDC: process.env.TIKTOK_TT_TARGET_IDC || '',
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || '',
  ALLOW_TEST: process.env.ALLOW_TEST !== '0',
  TRUST_PROXY: process.env.TRUST_PROXY === '1',
};

/** Lista de estilos de cobrança (cada um tem sequência própria no front-end). */
const STYLES = ['normal', 'rose', 'heartme', 'tiktok', 'fingerheart', 'doughnut', 'handheart', 'galaxy', 'minilion', 'lion', 'gg'];
const ANIMATIONS = ['confetti', 'fireworks', 'wave', 'galaxy_sky'];
const ACTIONS = ['none', 'queue', 'special', 'animation', 'custom'];

const DEFAULTS = {
  provider: { type: 'tiktok' },
  game: {
    difficulty: 3, // 1 iniciante .. 5 lenda
    probabilities: { goal: 55, save: 30, post: 7, miss: 8 }, // pesos (não precisam somar 100)
    animSpeed: 1,
    gapMs: 1200,
    maxQueue: 500,
    paused: false,
    idleMessage: 'Envie um presente ou siga para cobrar um pênalti!',
    stationTitle: 'TIKTOK LIVE PENALTY',
  },
  followers: { enabled: true, onePerSession: true },
  queue: { entriesPerGift: 'one', maxEntriesPerEvent: 5 },
  display: { layout: 'auto', queueSize: 5 },
  audio: { master: 0.9, muted: false, maxSimultaneous: 6, volumes: {} },
  gifts: [
    { id: 'rose', label: 'Rose', names: ['Rose', 'Rosa'], giftIds: [], enabled: true, action: 'special', style: 'rose', goalBoost: 1.0 },
    { id: 'heartme', label: 'Heart Me', names: ['Heart Me'], giftIds: [], enabled: true, action: 'special', style: 'heartme', goalBoost: 1.0 },
    { id: 'tiktok', label: 'TikTok', names: ['TikTok'], giftIds: [], enabled: true, action: 'special', style: 'tiktok', goalBoost: 1.0 },
    { id: 'fingerheart', label: 'Finger Heart', names: ['Finger Heart'], giftIds: [], enabled: true, action: 'special', style: 'fingerheart', goalBoost: 1.0 },
    { id: 'doughnut', label: 'Doughnut', names: ['Doughnut', 'Donut'], giftIds: [], enabled: true, action: 'special', style: 'doughnut', goalBoost: 1.0 },
    { id: 'handheart', label: 'Hand Heart', names: ['Hand Heart'], giftIds: [], enabled: true, action: 'special', style: 'handheart', goalBoost: 1.0 },
    { id: 'galaxy', label: 'Galaxy', names: ['Galaxy'], giftIds: [], enabled: true, action: 'special', style: 'galaxy', goalBoost: 1.2 },
    { id: 'minilion', label: 'Mini Lion', names: ['Mini Lion'], giftIds: [], enabled: true, action: 'special', style: 'minilion', goalBoost: 1.1 },
    { id: 'lion', label: 'Lion', names: ['Lion'], giftIds: [], enabled: true, action: 'special', style: 'lion', goalBoost: 1.25 },
    { id: 'gg', label: 'GG', names: ['GG'], giftIds: [], enabled: true, action: 'special', style: 'gg', goalBoost: 1.1 },
  ],
};

function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(over || {})) {
    out[k] = (k in base && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) && typeof over[k] === 'object' && over[k] && !Array.isArray(over[k]))
      ? deepMerge(base[k], over[k]) : over[k];
  }
  return out;
}

class ConfigStore {
  constructor() {
    this.file = path.join(DATA_DIR, 'config.json');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) {}
    this.data = deepMerge(JSON.parse(JSON.stringify(DEFAULTS)), saved);
    if (saved.gifts) this.data.gifts = saved.gifts; // lista de presentes é substituída por inteiro
    this._t = null;
  }
  get() { return this.data; }
  /** Aplica um patch validado. */
  patch(p) {
    const d = this.data;
    if (p.game) {
      const g = p.game;
      if (g.difficulty != null) d.game.difficulty = clamp(Math.round(+g.difficulty), 1, 5);
      if (g.probabilities) for (const k of ['goal', 'save', 'post', 'miss']) if (g.probabilities[k] != null) d.game.probabilities[k] = clamp(+g.probabilities[k], 0, 1000);
      if (g.animSpeed != null) d.game.animSpeed = clamp(+g.animSpeed, 0.5, 2);
      if (g.gapMs != null) d.game.gapMs = clamp(+g.gapMs, 0, 15000);
      if (g.maxQueue != null) d.game.maxQueue = clamp(Math.round(+g.maxQueue), 5, 5000);
      if (g.paused != null) d.game.paused = !!g.paused;
      if (typeof g.idleMessage === 'string') d.game.idleMessage = g.idleMessage.slice(0, 90);
      if (typeof g.stationTitle === 'string') d.game.stationTitle = g.stationTitle.slice(0, 40);
    }
    if (p.followers) { if (p.followers.enabled != null) d.followers.enabled = !!p.followers.enabled; if (p.followers.onePerSession != null) d.followers.onePerSession = !!p.followers.onePerSession; }
    if (p.queue) {
      if (['one', 'perUnit'].includes(p.queue.entriesPerGift)) d.queue.entriesPerGift = p.queue.entriesPerGift;
      if (p.queue.maxEntriesPerEvent != null) d.queue.maxEntriesPerEvent = clamp(Math.round(+p.queue.maxEntriesPerEvent), 1, 20);
    }
    if (p.display) {
      if (['auto', 'portrait', 'landscape'].includes(p.display.layout)) d.display.layout = p.display.layout;
      if (p.display.queueSize != null) d.display.queueSize = clamp(Math.round(+p.display.queueSize), 1, 8);
    }
    if (p.audio) {
      const a = p.audio;
      if (a.master != null) d.audio.master = clamp(+a.master, 0, 1);
      if (a.muted != null) d.audio.muted = !!a.muted;
      if (a.maxSimultaneous != null) d.audio.maxSimultaneous = clamp(Math.round(+a.maxSimultaneous), 1, 16);
      if (a.volumes) for (const [k, v] of Object.entries(a.volumes)) d.audio.volumes[String(k).slice(0, 40)] = clamp(+v, 0, 1.5);
    }
    if (Array.isArray(p.gifts)) d.gifts = p.gifts.slice(0, 200).map(sanitizeGift);
    this.save();
    return d;
  }
  save() {
    clearTimeout(this._t);
    this._t = setTimeout(() => {
      try { fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 2)); fs.renameSync(this.file + '.tmp', this.file); } catch (_) {}
    }, 300);
  }
}

function sanitizeGift(g) {
  return {
    id: String(g.id || 'g' + Math.random().toString(36).slice(2, 7)).replace(/[^a-z0-9_-]/gi, '').slice(0, 32),
    label: String(g.label || g.names?.[0] || 'Presente').slice(0, 40),
    names: (Array.isArray(g.names) ? g.names : []).map((s) => String(s).slice(0, 40)).slice(0, 10),
    giftIds: (Array.isArray(g.giftIds) ? g.giftIds : []).map((n) => parseInt(n, 10)).filter(Number.isFinite).slice(0, 20),
    enabled: !!g.enabled,
    action: ACTIONS.includes(g.action) ? g.action : 'none',
    style: STYLES.includes(g.style) ? g.style : 'normal',
    animation: ANIMATIONS.includes(g.animation) ? g.animation : 'confetti',
    alsoQueue: !!g.alsoQueue,
    goalBoost: clamp(+g.goalBoost || 1, 0.1, 5),
  };
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

module.exports = { ENV, ConfigStore, STYLES, ANIMATIONS, ACTIONS, DATA_DIR, ROOT, clamp };
