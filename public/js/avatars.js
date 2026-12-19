'use strict';
/**
 * avatars.js — cache de fotos de perfil (LRU) + avatar alternativo.
 * A foto é baixada UMA vez via /avatar (proxy com cache no servidor), recortada em círculo 128px
 * e guardada num canvas pronto para desenhar (sem recalcular a máscara a cada frame).
 */
const AV = 128;
const MAX_CACHE = 160;
const cache = new Map(); // chave -> {canvas, photo:boolean, loading:boolean}

function fallbackCanvas(user) {
  const c = document.createElement('canvas'); c.width = c.height = AV;
  const g = c.getContext('2d');
  const h = hash(user.uniqueId || '?');
  const hue = h % 360;
  const grd = g.createLinearGradient(0, 0, AV, AV);
  grd.addColorStop(0, `hsl(${hue},75%,58%)`); grd.addColorStop(1, `hsl(${(hue + 50) % 360},70%,38%)`);
  g.fillStyle = grd; g.beginPath(); g.arc(AV / 2, AV / 2, AV / 2, 0, TAU); g.fill();
  // rostinho simples + inicial
  g.fillStyle = 'rgba(255,255,255,.92)'; g.font = '800 74px system-ui, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((user.nickname || user.uniqueId || '?').trim().charAt(0).toUpperCase(), AV / 2, AV / 2 + 5);
  return c;
}

function circleCrop(img) {
  const c = document.createElement('canvas'); c.width = c.height = AV;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(AV / 2, AV / 2, AV / 2, 0, TAU); g.clip();
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, AV, AV);
  return c;
}

const Avatars = {
  /** Devolve SEMPRE um canvas desenhável (foto, se já carregou; senão avatar alternativo). */
  get(user) {
    const key = user.uniqueId || 'anon';
    let e = cache.get(key);
    if (e) { cache.delete(key); cache.set(key, e); } // LRU
    else {
      e = { canvas: fallbackCanvas(user), photo: false, loading: false };
      cache.set(key, e);
      if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    }
    if (!e.photo && !e.loading && user.avatarUrl && !e.failed) this._load(e, user);
    return e.canvas;
  },
  /** Pré-carrega assim que o participante entra na fila. */
  preload(user) { if (user) this.get(user); },
  _load(e, user) {
    e.loading = true;
    const img = new Image();
    img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.onload = () => { try { e.canvas = circleCrop(img); e.photo = true; } catch (_) { e.failed = true; } e.loading = false; };
    img.onerror = () => { e.failed = true; e.loading = false; };
    img.src = '/avatar?u=' + encodeURIComponent(user.avatarUrl);
  },
  size: () => cache.size,
};
window.Avatars = Avatars;
