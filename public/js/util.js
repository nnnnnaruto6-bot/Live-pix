'use strict';
/**
 * util.js — matemática, easing, RNG determinístico por usuário e AGENDADOR de animações.
 * O agendador usa "tempo de jogo" (respeita pausa e velocidade configurada no painel), e permite
 * escrever sequências de animação de forma linear com async/await:  await G.sleep(500); await G.tween(...)
 */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

const ease = {
  lin: (t) => t,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  io: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
  outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  outElastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
  outBounce: (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; },
};

/** Hash FNV-1a → inteiro (estável para o mesmo @usuário). */
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/** RNG determinístico (mulberry32). */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const ABORT = { aborted: true };

/** Agendador de tempo de jogo. */
class Scheduler {
  constructor() { this.timers = []; this.tweens = []; this.epoch = 0; this.speed = 1; this.paused = false; this.time = 0; }
  /** Cancela TODAS as sequências em andamento (reset/queda de conexão). */
  abortAll() {
    this.epoch++;
    const all = [...this.timers, ...this.tweens];
    this.timers = []; this.tweens = [];
    for (const x of all) x.reject(ABORT);
  }
  sleep(ms) {
    return new Promise((res, rej) => { this.timers.push({ left: ms / 1000, res, reject: rej }); });
  }
  /** Interpola 0→1 em `ms`, chamando fn(e) onde e = ease(t). Resolve no fim. */
  tween(ms, fn, easing = ease.io) {
    return new Promise((res, rej) => {
      if (ms <= 0) { fn(1); return res(); }
      this.tweens.push({ t: 0, dur: ms / 1000, fn, easing, res, reject: rej });
    });
  }
  update(dtReal) {
    if (this.paused) return;
    const dt = dtReal * this.speed;
    this.time += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; t.left -= dt; if (t.left <= 0) { this.timers.splice(i, 1); t.res(); } }
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const w = this.tweens[i]; w.t += dt;
      const k = Math.min(1, w.t / w.dur);
      try { w.fn(w.easing(k), k); } catch (e) { console.error(e); }
      if (k >= 1) { this.tweens.splice(i, 1); w.res(); }
    }
  }
}

/** Pool de objetos para partículas (evita lixo/GC em transmissões longas). */
class Pool {
  constructor(max, make) { this.items = []; this.max = max; this.make = make; this.live = 0; for (let i = 0; i < max; i++) { const o = make(); o.alive = false; this.items.push(o); } }
  spawn() { for (let i = 0; i < this.max; i++) { const o = this.items[i]; if (!o.alive) { o.alive = true; return o; } } return null; }
  each(fn) { for (let i = 0; i < this.max; i++) { const o = this.items[i]; if (o.alive) fn(o); } }
  clear() { for (const o of this.items) o.alive = false; }
}

if (typeof window !== 'undefined') Object.assign(window, { TAU, clamp, lerp, rand, pick, ease, hash, rng, ABORT, Scheduler, Pool });
