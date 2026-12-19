'use strict';
/**
 * fx.js — partículas (pool fixo, sem alocações por frame), anéis de choque, linhas de velocidade, flash.
 * Limite rígido de partículas simultâneas (MAX) para manter a LIVE leve em PCs comuns.
 */
const MAX_PARTICLES = 380;

class FX {
  constructor() {
    this.pool = new Pool(MAX_PARTICLES, () => ({ x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 0, age: 0, size: 6, col: '#fff', type: 'dot', rot: 0, vr: 0, add: false, drag: 0 }));
    this.rings = []; this.lines = null; this.flashA = 0; this.flashCol = '#fff'; this.shake = 0; this.zoom = 0; this.slow = 1;
    this.sprites = {};
  }
  clear() { this.pool.clear(); this.rings.length = 0; this.lines = null; this.flashA = 0; this.shake = 0; }

  emit(x, y, o) {
    const p = this.pool.spawn(); if (!p) return null;
    p.x = x; p.y = y; p.vx = o.vx || 0; p.vy = o.vy || 0; p.g = o.g || 0; p.life = o.life || 1; p.age = 0; p.size = o.size || 6; p.col = o.col || '#fff'; p.type = o.type || 'dot';
    p.rot = o.rot || 0; p.vr = o.vr || 0; p.add = !!o.add; p.drag = o.drag || 0; return p;
  }
  /** Explosão radial de partículas. */
  burst(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), sp = rand(o.min || 120, o.max || 520);
      this.emit(x, y, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up || 0), g: o.g != null ? o.g : 500, life: rand(o.life || 0.6, (o.life || 0.6) * 1.8), size: rand(o.s0 || 5, o.s1 || 12), col: Array.isArray(o.cols) ? pick(o.cols) : (o.col || '#fff'), type: o.type || 'dot', add: o.add !== false, rot: rand(0, TAU), vr: rand(-6, 6), drag: o.drag != null ? o.drag : 1.2 });
    }
  }
  stars(x, y, n = 14, cols = ['#fff7a8', '#ffd400', '#ffffff', '#ff9ad5']) { this.burst(x, y, n, { cols, type: 'star', min: 80, max: 420, g: 120, life: 0.9, s0: 10, s1: 24 }); this.ring(x, y, '#ffe27a', 160); }
  hearts(x, y, n = 8) { this.burst(x, y, n, { cols: ['#ff2d55', '#ff6b9a', '#ff9ad5'], type: 'heart', min: 60, max: 260, g: -120, up: 160, life: 1.0, s0: 14, s1: 28, add: false }); }
  confetti(n = 90, W = V.W) {
    const cols = ['#ffd400', '#ff2d55', '#2bd957', '#2b6bff', '#ffffff', '#ff7a00', '#b266ff'];
    for (let i = 0; i < n; i++) this.emit(rand(0, W), rand(-200, -20), { vx: rand(-80, 80), vy: rand(120, 360), g: 160, life: rand(2.6, 4.2), size: rand(9, 17), col: pick(cols), type: 'rect', rot: rand(0, TAU), vr: rand(-8, 8), drag: 0.3 });
  }
  fireworks(x, y, col) { const cols = col ? [col, '#fff'] : [['#ff4d6d', '#ffd400'], ['#4dd2ff', '#fff'], ['#7cff4d', '#ffd400']][(Math.random() * 3) | 0]; this.burst(x, y, 34, { cols, min: 160, max: 520, g: 260, life: 1.0, s0: 5, s1: 10, drag: 1.6 }); this.ring(x, y, cols[0], 220); }
  ring(x, y, col, max = 200, life = 0.55) { if (this.rings.length < 12) this.rings.push({ x, y, col, max, life, age: 0 }); }
  speedLines(dur, col = '#ffffff') { this.lines = { age: 0, dur, col, seed: Math.random() * 100 }; }
  flash(col = '#fff', a = 0.6) { this.flashCol = col; this.flashA = a; }
  shakeCam(v) { this.shake = Math.max(this.shake, v); }

  update(dt) {
    this.pool.each((p) => {
      p.age += dt; if (p.age >= p.life) { p.alive = false; return; }
      const dr = 1 - Math.min(0.95, p.drag * dt);
      p.vx *= dr; p.vy = p.vy * dr + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    });
    for (let i = this.rings.length - 1; i >= 0; i--) { this.rings[i].age += dt; if (this.rings[i].age > this.rings[i].life) this.rings.splice(i, 1); }
    if (this.lines) { this.lines.age += dt; if (this.lines.age > this.lines.dur) this.lines = null; }
    this.flashA = Math.max(0, this.flashA - dt * 2.2);
    this.shake = Math.max(0, this.shake - dt * 22);
  }

  draw(g) {
    this.pool.each((p) => {
      const k = p.age / p.life; const a = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      g.globalAlpha = a; g.globalCompositeOperation = p.add ? 'lighter' : 'source-over'; g.fillStyle = p.col;
      if (p.type === 'dot') { g.beginPath(); g.arc(p.x, p.y, p.size * (1 - k * 0.4), 0, TAU); g.fill(); }
      else if (p.type === 'rect') { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.scale(1, Math.abs(Math.sin(p.rot * 1.3)) * 0.8 + 0.2); g.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66); g.restore(); }
      else if (p.type === 'star') { this.star(g, p.x, p.y, p.size * (1 - k * 0.3), p.rot); }
      else if (p.type === 'heart') { g.save(); g.translate(p.x, p.y); g.scale(p.size / 16, p.size / 16); g.beginPath(); g.moveTo(0, 8); g.bezierCurveTo(-18, -4, -8, -16, 0, -7); g.bezierCurveTo(8, -16, 18, -4, 0, 8); g.fill(); g.restore(); }
    });
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    for (const r of this.rings) { const k = r.age / r.life; g.globalAlpha = 1 - k; g.strokeStyle = r.col; g.lineWidth = 10 * (1 - k) + 2; g.beginPath(); g.arc(r.x, r.y, r.max * ease.out(k), 0, TAU); g.stroke(); }
    g.globalAlpha = 1;
    if (this.lines) { // linhas de velocidade irradiando do centro
      const l = this.lines, k = l.age / l.dur, a = Math.sin(Math.min(1, k) * Math.PI);
      g.save(); g.strokeStyle = l.col; g.globalAlpha = 0.5 * a; g.lineWidth = 4; g.beginPath();
      const cx = V.cx, cy = V.hor + 400;
      for (let i = 0; i < 26; i++) { const ang = (i / 26) * TAU + l.seed; const r1 = 220 + ((i * 53) % 120) + k * 200, r2 = r1 + 200 + ((i * 37) % 200); g.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1 * 1.4); g.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2 * 1.4); }
      g.stroke(); g.restore();
    }
    if (this.flashA > 0.01) { g.globalAlpha = this.flashA; g.fillStyle = this.flashCol; g.fillRect(0, 0, V.W, V.H); g.globalAlpha = 1; }
  }
  star(g, x, y, r, rot) { g.save(); g.translate(x, y); g.rotate(rot); g.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.35 : r; const a = (i / 8) * TAU; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); g.fill(); g.restore(); }
}
window.FX = FX;
