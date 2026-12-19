'use strict';
/**
 * actors.js — Gol + rede (com ondulação), Bola (rotação 3D), Jogador (esqueleto articulado, variações
 * visuais por @usuário) e Goleiro (esqueleto próprio, mergulhos com rotação).
 * Convenção de desenho dos personagens: unidades em METROS, y para CIMA; `Rig.begin/end` converte para tela.
 */

// ------------------------------------------------------------------ helpers de desenho
function limb(g, ax, ay, bx, by, w, col) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(ax, -ay); g.lineTo(bx, -by); g.stroke(); }
function circ(g, x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(x, -y, r, 0, TAU); g.fill(); }
function ell(g, x, y, rx, ry, col, rot = 0) { g.fillStyle = col; g.beginPath(); g.ellipse(x, -y, rx, ry, rot, 0, TAU); g.fill(); }
function poly(g, pts, col) { g.fillStyle = col; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, -y) : g.moveTo(x, -y))); g.closePath(); g.fill(); }
/** IK de 2 ossos: devolve a posição do joelho/cotovelo. */
function ik(hx, hy, fx, fy, l1, l2, side) {
  let dx = fx - hx, dy = fy - hy; let d = Math.hypot(dx, dy) || 1e-3; const dm = Math.min(d, l1 + l2 - 0.001);
  const a = (l1 * l1 - l2 * l2 + dm * dm) / (2 * dm); const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d, uy = dy / d; const mx = hx + ux * a, my = hy + uy * a;
  let nx = -uy, ny = ux; if (nx * side < 0) { nx = -nx; ny = -ny; } // dobra para fora
  return [mx + nx * h, my + ny * h];
}
function shade(hex, k) { const n = parseInt(hex.slice(1), 16); const r = clamp(((n >> 16) & 255) * k, 0, 255), gg = clamp(((n >> 8) & 255) * k, 0, 255), b = clamp((n & 255) * k, 0, 255); return `rgb(${r | 0},${gg | 0},${b | 0})`; }

// ------------------------------------------------------------------ GOL + REDE
class Goal {
  constructor() { this.hits = []; this.cols = 16; this.rows = 8; this.depth = 2.0; this.t = 0; this.shake = 0; }
  hit(x, y, amp = 1) { this.hits.push({ x, y, amp, age: 0 }); if (this.hits.length > 4) this.hits.shift(); }
  update(dt) { this.t += dt; for (const h of this.hits) h.age += dt; this.hits = this.hits.filter((h) => h.age < 2.4); }
  /** deslocamento da rede num ponto do fundo (ondas circulares que se amortecem) */
  disp(x, y) {
    let d = 0;
    for (const h of this.hits) { const r = Math.hypot(x - h.x, y - h.y); d += h.amp * Math.exp(-r * 0.5) * Math.exp(-h.age * 2.0) * Math.cos(h.age * 20 - r * 2.4); }
    return d;
  }
  /** Rede de fundo + laterais + teto (parte de trás). */
  drawNet(g) {
    const hw = V.goalHalf - 0.1, gh = V.goalH, zb = -this.depth;
    g.save(); g.lineCap = 'butt';
    const net = (a) => `rgba(255,255,255,${a})`;
    // sombra interna
    proj(-hw, 0, zb); const bl = [_p.x, _p.y]; proj(hw, gh * 0.9, zb); const tr = [_p.x, _p.y];
    g.fillStyle = 'rgba(8,16,30,.42)'; g.fillRect(bl[0], tr[1], tr[0] - bl[0], bl[1] - tr[1]);
    // fundo
    g.lineWidth = Math.max(1, _p.s * 0.012); g.strokeStyle = net(0.55);
    const C = this.cols, R = this.rows; const top = gh * 0.9;
    const pts = [];
    for (let j = 0; j <= R; j++) { const row = []; for (let i = 0; i <= C; i++) { const x = -hw + (2 * hw * i) / C, y = (top * j) / R; const d = this.disp(x, y); proj(x + d * 0.05, y + d * 0.08, zb - d * 0.5); row.push([_p.x, _p.y]); } pts.push(row); }
    g.beginPath();
    for (let j = 0; j <= R; j++) { g.moveTo(pts[j][0][0], pts[j][0][1]); for (let i = 1; i <= C; i++) g.lineTo(pts[j][i][0], pts[j][i][1]); }
    for (let i = 0; i <= C; i++) { g.moveTo(pts[0][i][0], pts[0][i][1]); for (let j = 1; j <= R; j++) g.lineTo(pts[j][i][0], pts[j][i][1]); }
    g.stroke();
    // laterais e teto: rede mais esparsa, com leve balanço
    g.strokeStyle = net(0.32); g.lineWidth = Math.max(1, _p.s * 0.008); g.beginPath();
    for (const sd of [-1, 1]) {
      const xf = sd * V.goalHalf, xb = sd * hw;
      for (let k = 0; k <= 6; k++) { const y = (gh * k) / 6, yb = (top * k) / 6; proj(xf, y, 0); g.moveTo(_p.x, _p.y); proj(xb, yb, zb); g.lineTo(_p.x, _p.y); }
      for (let k = 0; k <= 5; k++) { const z = (zb * k) / 5; const y = lerp(gh, top, k / 5); proj(xf + (xb - xf) * (k / 5), 0, z); g.moveTo(_p.x, _p.y); proj(xf + (xb - xf) * (k / 5), y, z); g.lineTo(_p.x, _p.y); }
    }
    for (let k = 0; k <= 8; k++) { const x = -V.goalHalf + (2 * V.goalHalf * k) / 8, xb = -hw + (2 * hw * k) / 8; proj(x, gh, 0); g.moveTo(_p.x, _p.y); proj(xb, top, zb); g.lineTo(_p.x, _p.y); }
    for (let k = 0; k <= 5; k++) { const z = (zb * k) / 5, y = lerp(gh, top, k / 5); proj(-V.goalHalf + 0.16 * k, y, z); g.moveTo(_p.x, _p.y); proj(V.goalHalf - 0.16 * k, y, z); g.lineTo(_p.x, _p.y); }
    g.stroke();
    // barras traseiras
    g.strokeStyle = 'rgba(200,205,220,.7)'; g.lineWidth = Math.max(2, _p.s * 0.05); g.beginPath();
    proj(-hw, top, zb); g.moveTo(_p.x, _p.y); proj(hw, top, zb); g.lineTo(_p.x, _p.y);
    for (const sd of [-1, 1]) { proj(sd * V.goalHalf, gh, 0); g.moveTo(_p.x, _p.y); proj(sd * hw, top, zb); g.lineTo(_p.x, _p.y); proj(sd * hw, top, zb); g.moveTo(_p.x, _p.y); proj(sd * hw, 0, zb); g.lineTo(_p.x, _p.y); }
    g.stroke();
    g.restore();
  }
  /** Estrutura frontal: traves e travessão (brancos, com volume). */
  drawFrame(g) {
    const hw = V.goalHalf, gh = V.goalH;
    const bar = (x1, y1, x2, y2) => {
      proj(x1, y1, 0); const ax = _p.x, ay = _p.y, s = _p.s; proj(x2, y2, 0); const bx = _p.x, by = _p.y;
      const w = s * 0.13;
      g.lineCap = 'round'; g.strokeStyle = '#8f96ab'; g.lineWidth = w; g.beginPath(); g.moveTo(ax + w * 0.1, ay); g.lineTo(bx + w * 0.1, by); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = w * 0.78; g.beginPath(); g.moveTo(ax - w * 0.06, ay); g.lineTo(bx - w * 0.06, by); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = w * 0.22; g.beginPath(); g.moveTo(ax - w * 0.2, ay); g.lineTo(bx - w * 0.2, by); g.stroke();
    };
    bar(-hw, 0, -hw, gh); bar(hw, 0, hw, gh); bar(-hw, gh, hw, gh);
  }
}

// ------------------------------------------------------------------ BOLA
const CUBE = [[1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1], [1, 1, -1], [-1, 1, -1], [1, -1, -1], [-1, -1, -1]].map((v) => v.map((n) => n / Math.sqrt(3)));
class Ball {
  constructor() { this.reset(); this.trail = []; }
  reset() { this.x = 0; this.y = 0.22; this.z = V.spotZ; this.R = 0.24; this.rx = 0; this.ry = 0; this.rz = 0; this.vis = true; this.trailOn = false; this.glow = null; this.trail = []; this.held = false; this.inNet = false; }
  update(dt) {
    if (this.trailOn) { this.trail.push({ x: this.x, y: this.y, z: this.z }); if (this.trail.length > 9) this.trail.shift(); } else if (this.trail.length) this.trail.shift();
  }
  shadow(g) {
    if (!this.vis) return;
    proj(this.x, 0, this.z); const k = clamp(1 - this.y * 0.18, 0.3, 1);
    g.fillStyle = `rgba(0,0,0,${0.35 * k})`; g.beginPath(); g.ellipse(_p.x, _p.y, _p.s * this.R * 1.1 * k, _p.s * this.R * 0.4 * k, 0, 0, TAU); g.fill();
  }
  draw(g) {
    if (!this.vis) return;
    this.shadow(g);
    if (this.glow) { // brilho (efeitos especiais)
      proj(this.x, this.y, this.z); const r = _p.s * this.R * 3.2; g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.85;
      const gr = g.createRadialGradient(_p.x, _p.y, 0, _p.x, _p.y, r); gr.addColorStop(0, this.glow); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(_p.x, _p.y, r, 0, TAU); g.fill(); g.restore();
    }
    for (let i = 0; i < this.trail.length; i++) { // rastro de velocidade
      const tp = this.trail[i]; proj(tp.x, tp.y, tp.z); const k = i / this.trail.length;
      g.fillStyle = `rgba(255,255,255,${0.05 + k * 0.22})`; g.beginPath(); g.arc(_p.x, _p.y, _p.s * this.R * (0.4 + k * 0.6), 0, TAU); g.fill();
    }
    proj(this.x, this.y, this.z); const px = _p.x, py = _p.y, r = Math.max(4, _p.s * this.R);
    g.save(); g.translate(px, py);
    const grd = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r); grd.addColorStop(0, '#fff'); grd.addColorStop(1, '#cfd4de');
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    g.fillStyle = '#1b1e2b';
    const cy = Math.cos(this.ry), sy = Math.sin(this.ry), cx = Math.cos(this.rx), sx = Math.sin(this.rx), cz = Math.cos(this.rz), sz = Math.sin(this.rz);
    for (const v of CUBE) {
      let x = v[0] * cy + v[2] * sy, z = -v[0] * sy + v[2] * cy, y = v[1];
      const y2 = y * cx - z * sx; z = y * sx + z * cx; y = y2;
      const x3 = x * cz - y * sz, y3 = x * sz + y * cz;
      if (z < 0.05) continue;
      g.save(); g.translate(x3 * r * 0.78, -y3 * r * 0.78); g.scale(1, 1);
      g.rotate(Math.atan2(-y3, x3)); g.scale(0.55 + z * 0.45, 1); g.beginPath(); g.arc(0, 0, r * 0.27, 0, TAU); g.fill(); g.restore();
    }
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = Math.max(1, r * 0.08); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
    g.restore();
  }
}

// ------------------------------------------------------------------ JOGADOR
const JERSEYS = ['#e4262c', '#1f6bff', '#ffd400', '#12b34a', '#ff7a00', '#8a3cff', '#00b8d9', '#ff4fa3', '#ffffff', '#111827', '#9be000', '#ff3d2e'];
const SKINS = ['#f4c7a1', '#e0a77d', '#c68642', '#8d5524', '#5c3a1e', '#ffdbb4'];
const PATTERNS = ['solid', 'stripes', 'hoops', 'sash', 'halves'];
const HAIRS = ['none', 'spikes', 'bun', 'afro', 'band', 'cap'];

function variantFor(user) {
  const r = rng(hash(user.uniqueId || 'x'));
  const jersey = pick2(r, JERSEYS); let alt = pick2(r, JERSEYS); if (alt === jersey) alt = '#ffffff';
  return {
    jersey, alt, pattern: pick2(r, PATTERNS), shorts: pick2(r, ['#ffffff', '#111827', '#0b2a6b', jersey]), socks: pick2(r, [alt, '#ffffff', '#111827', jersey]),
    boots: pick2(r, ['#111111', '#ffe600', '#00e0ff', '#ff4fa3', '#ffffff']), skin: pick2(r, SKINS), hair: pick2(r, HAIRS), hairCol: pick2(r, ['#2b1a0f', '#6b3e1e', '#0e0e0e', '#d9a441', '#c1272d', '#6b2bd9']),
    num: 1 + ((r() * 98) | 0), scale: 0.94 + r() * 0.14,
  };
}
const pick2 = (r, a) => a[(r() * a.length) | 0];

class Player {
  constructor(user, simulated) {
    this.user = user; this.simulated = !!simulated; this.v = variantFor(user);
    this.x = 0; this.z = 0; this.jump = 0; this.anim = 'idle'; this.t = 0; this.kt = 0; this.spin = 0; this.sx = 1; this.alpha = 1; this.lean = 0; this.vx = 0;
    this.acc = null; this.extra = {}; this.tagAlpha = 1; this.dir = 1; this.scale = 1; this.glow = null;
  }
  setAnim(a) { if (this.anim !== a) { this.anim = a; this.t = 0; } }
  update(dt) { this.t += dt; }

  pose() {
    const t = this.t;
    const P = { bob: 0, lean: 0, lift: [0, 0], spread: [0, 0], arm: [{ a: 0.2, b: 0.15 }, { a: 0.2, b: 0.15 }], headDy: 0, headTilt: 0, sq: 1, jump: 0, icon: null };
    switch (this.anim) {
      case 'idle': P.bob = Math.sin(t * 2.6) * 0.015; break;
      case 'walk': { const f = t * 8; P.lift[0] = Math.max(0, Math.sin(f)) * 0.14; P.lift[1] = Math.max(0, -Math.sin(f)) * 0.14; P.bob = Math.abs(Math.sin(f)) * 0.035; P.arm[0].a = 0.2 + Math.sin(f) * 0.35; P.arm[1].a = 0.2 - Math.sin(f) * 0.35; break; }
      case 'run': { const f = t * 12; P.lift[0] = Math.max(0, Math.sin(f)) * 0.34; P.lift[1] = Math.max(0, -Math.sin(f)) * 0.34; P.bob = Math.abs(Math.sin(f)) * 0.07; P.lean = 0.05; P.arm[0].a = 0.5 + Math.sin(f) * 0.9; P.arm[1].a = 0.5 - Math.sin(f) * 0.9; P.arm[0].b = P.arm[1].b = 1.1; break; }
      case 'fast': { const f = t * 15; P.lift[0] = Math.max(0, Math.sin(f)) * 0.42; P.lift[1] = Math.max(0, -Math.sin(f)) * 0.42; P.bob = Math.abs(Math.sin(f)) * 0.09; P.lean = 0.09; P.arm[0].a = 0.6 + Math.sin(f) * 1.0; P.arm[1].a = 0.6 - Math.sin(f) * 1.0; P.arm[0].b = P.arm[1].b = 1.2; break; }
      case 'setup': { P.arm[0] = { a: 0.7, b: -1.5 }; P.arm[1] = { a: 0.7, b: -1.5 }; P.bob = Math.sin(t * 3) * 0.012; P.lift[1] = Math.max(0, Math.sin(t * 6)) * 0.05; P.headTilt = Math.sin(t * 1.4) * 0.05; break; }
      case 'kick': { // this.kt: 0..1
        const k = this.kt;
        if (k < 0.4) { const e = ease.out(k / 0.4); P.lift[1] = 0.55 * e; P.spread[1] = 0.12 * e; P.lean = -0.12 * e; P.arm[0] = { a: 1.0 * e + 0.2, b: 0.3 }; P.arm[1] = { a: 0.2, b: 0.2 }; P.bob = -0.04 * e; }
        else if (k < 0.55) { const e = (k - 0.4) / 0.15; P.lift[1] = lerp(0.55, 0.28, e); P.spread[1] = lerp(0.12, -0.12, e); P.lean = lerp(-0.12, 0.14, e); P.arm[0] = { a: 1.1, b: 0.3 }; P.arm[1] = { a: 1.5, b: 0.2 }; P.jump = 0.05 * e; }
        else { const e = (k - 0.55) / 0.45; P.lift[1] = lerp(0.28, 0.0, ease.out(e)); P.spread[1] = lerp(-0.12, 0, e); P.lean = lerp(0.14, 0.02, e); P.arm[0] = { a: lerp(1.1, 0.4, e), b: 0.3 }; P.arm[1] = { a: lerp(1.5, 0.4, e), b: 0.2 }; P.jump = Math.max(0, 0.1 * (1 - e * 2)); }
        break;
      }
      case 'celebrate': { P.jump = Math.abs(Math.sin(t * 7)) * 0.32; P.arm[0] = { a: 2.7 + Math.sin(t * 14) * 0.2, b: 0.3 }; P.arm[1] = { a: 2.7 - Math.sin(t * 14) * 0.2, b: 0.3 }; P.spread[0] = -0.1; P.spread[1] = 0.1; P.headTilt = Math.sin(t * 7) * 0.12; break; }
      case 'slide': { const e = Math.min(1, t / 0.5); P.bob = -0.4 * e; P.lean = -0.18 * e; P.arm[0] = { a: 2.3, b: 0.2 }; P.arm[1] = { a: 2.3, b: 0.2 }; P.spread[0] = -0.2 * e; P.spread[1] = 0.2 * e; P.sq = 1 - 0.18 * e; break; }
      case 'spin': { P.jump = Math.abs(Math.sin(t * 4)) * 0.25; P.arm[0] = { a: 1.7, b: 0.1 }; P.arm[1] = { a: 1.7, b: 0.1 }; break; }
      case 'sad': { P.bob = -0.06; P.headDy = -0.1; P.headTilt = Math.sin(t * 8) * 0.14; P.arm[0] = { a: 2.6, b: 1.4 }; P.arm[1] = { a: 2.6, b: 1.4 }; P.lean = 0.04; break; }
      case 'shrug': { P.arm[0] = { a: 1.3, b: 0.2 }; P.arm[1] = { a: 1.3, b: 0.2 }; P.headTilt = Math.sin(t * 3) * 0.1; P.bob = Math.sin(t * 4) * 0.02; break; }
      case 'heart': { P.arm[0] = { a: 2.0, b: 2.3 }; P.arm[1] = { a: 2.0, b: 2.3 }; P.bob = Math.abs(Math.sin(t * 6)) * 0.04; P.icon = 'heart'; break; }
      case 'fingerheart': { P.arm[1] = { a: 2.5, b: 0.1 }; P.arm[0] = { a: 0.25, b: 0.15 }; P.headTilt = 0.1; P.bob = Math.sin(t * 5) * 0.02; P.icon = 'fingerheart'; break; }
      case 'cool': { P.arm[0] = { a: 0.7, b: -1.5 }; P.arm[1] = { a: 2.5, b: -0.3 }; P.lean = 0.06 * Math.sin(t * 3); P.bob = Math.sin(t * 5) * 0.02; break; }
      case 'roar': { P.lean = -0.1; P.arm[0] = { a: 1.4, b: 0.4 }; P.arm[1] = { a: 1.4, b: 0.4 }; P.bob = Math.abs(Math.sin(t * 9)) * 0.05; P.headDy = 0.04; P.sq = 1.03; break; }
      case 'flex': { P.arm[0] = { a: 1.5, b: 2.2 }; P.arm[1] = { a: 1.5, b: 2.2 }; P.bob = Math.sin(t * 6) * 0.03; P.spread[0] = -0.06; P.spread[1] = 0.06; break; }
      case 'skill': { const f = t * 14; P.lift[0] = Math.max(0, Math.sin(f)) * 0.22; P.lift[1] = Math.max(0, -Math.sin(f)) * 0.22; P.spread[0] = Math.sin(f) * 0.25; P.spread[1] = Math.sin(f) * 0.25; P.lean = Math.sin(f) * 0.1; P.bob = Math.abs(Math.sin(f)) * 0.05; P.arm[0] = { a: 0.9 + Math.sin(f) * 0.4, b: 0.5 }; P.arm[1] = { a: 0.9 - Math.sin(f) * 0.4, b: 0.5 }; break; }
      case 'juggle': { const f = t * 9; P.lift[1] = 0.3 + 0.28 * Math.sin(f); P.spread[1] = 0.05; P.bob = Math.sin(f * 2) * 0.02; P.arm[0] = { a: 0.8, b: 0.4 }; P.arm[1] = { a: 0.8, b: 0.4 }; break; }
      case 'pass': { const e = Math.min(1, t / 0.35); P.lift[1] = Math.sin(e * Math.PI) * 0.35; P.spread[1] = -0.1 * Math.sin(e * Math.PI); P.lean = 0.06 * Math.sin(e * Math.PI); P.arm[0] = { a: 0.9, b: 0.3 }; P.arm[1] = { a: 0.9, b: 0.3 }; break; }
      case 'point': { P.arm[1] = { a: 1.7, b: 0.0 }; P.arm[0] = { a: 0.3, b: 0.2 }; P.bob = Math.sin(t * 5) * 0.02; break; }
    }
    return P;
  }

  /** Desenha (g já está no espaço da tela). */
  draw(g, avatar) {
    proj(this.x, 0, this.z); const px = _p.x, py = _p.y, u = _p.s * this.v.scale * this.scale;
    if (px < -400 || px > V.W + 400) return;
    const P = this.pose(), v = this.v;
    const jump = (this.jump + P.jump);
    // sombra
    g.fillStyle = `rgba(0,0,0,${0.32 * this.alpha})`; const sk = clamp(1 - jump * 0.6, 0.5, 1);
    g.beginPath(); g.ellipse(px, py, u * 0.5 * sk, u * 0.14 * sk, 0, 0, TAU); g.fill();
    g.save(); g.globalAlpha = this.alpha;
    g.translate(px, py - jump * u - P.bob * u);
    g.rotate((P.lean + this.lean) * this.dir); g.scale(u * this.sx, u * P.sq);
    if (this.glow) { g.save(); g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(0, -1.1, 0.2, 0, -1.1, 1.6); gr.addColorStop(0, this.glow); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, -1.1, 1.6, 0, TAU); g.fill(); g.restore(); }
    const HY = 0.95;
    // ---- pernas
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1; const hx = side * 0.13;
      const fx = side * (0.15 + P.spread[i] * side * 0 ) + P.spread[i], fy = Math.max(0.03, P.lift[i]) + 0.0;
      const [kx, ky] = ik(hx, HY, fx, fy, 0.5, 0.5, side);
      limb(g, hx, HY, kx, ky, 0.2, v.skin);
      limb(g, kx, ky, fx, fy + 0.04, 0.17, v.skin);
      // meia (parte baixa da canela)
      const sxk = lerp(fx, kx, 0.62), syk = lerp(fy + 0.04, ky, 0.62);
      limb(g, fx, fy + 0.04, sxk, syk, 0.19, v.socks);
      limb(g, hx, HY, lerp(hx, kx, 0.5), lerp(HY, ky, 0.5), 0.27, v.shorts); // short desce pela coxa
      // chuteira
      ell(g, fx + side * 0.02, fy - 0.0, 0.14, 0.075, v.boots);
      ell(g, fx + side * 0.02, fy - 0.045, 0.14, 0.03, '#00000055');
    }
    // ---- braço de trás (lado esquerdo desenhado antes do tronco)
    this.arm(g, -1, P.arm[0], v);
    // ---- tronco
    const top = 1.46, bot = 0.9;
    g.save(); g.beginPath(); g.moveTo(-0.3, -top + 0.06); g.quadraticCurveTo(-0.3, -top, -0.2, -top); g.lineTo(0.2, -top); g.quadraticCurveTo(0.3, -top, 0.3, -top + 0.06); g.lineTo(0.24, -bot); g.lineTo(-0.24, -bot); g.closePath(); g.clip();
    g.fillStyle = v.jersey; g.fillRect(-0.4, -top - 0.1, 0.8, 0.75);
    g.fillStyle = v.alt;
    if (v.pattern === 'stripes') for (let k = -2; k <= 2; k += 2) g.fillRect(k * 0.1 - 0.05, -top - 0.1, 0.1, 0.75);
    else if (v.pattern === 'hoops') for (let k = 0; k < 3; k++) g.fillRect(-0.4, -top + 0.12 + k * 0.2, 0.8, 0.09);
    else if (v.pattern === 'sash') { g.beginPath(); g.moveTo(-0.3, -top); g.lineTo(-0.1, -top); g.lineTo(0.3, -bot); g.lineTo(0.1, -bot); g.closePath(); g.fill(); }
    else if (v.pattern === 'halves') g.fillRect(0, -top - 0.1, 0.4, 0.75);
    g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(-0.4, -bot - 0.05, 0.8, 0.06); // barra
    g.restore();
    // número nas costas
    g.save(); g.translate(0, -1.2); g.scale(0.01, 0.01); g.font = '900 34px system-ui, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = (v.jersey === '#ffffff' || v.jersey === '#ffd400' || v.jersey === '#9be000') ? '#111' : '#fff'; g.fillText(String(v.num), 0, 2); g.restore();
    // gola/pescoço
    ell(g, 0, 1.47, 0.1, 0.05, v.skin);
    // ---- braço da frente
    this.arm(g, 1, P.arm[1], v);
    // ---- cabeça (foto do TikTok)
    const hy = 1.84 + P.headDy; const hr = 0.4;
    g.save(); g.translate(0, -hy); g.rotate(P.headTilt);
    if (this.acc === 'mane' || this.acc === 'minimane') { // juba de leão atrás da foto
      const big = this.acc === 'mane', R = hr + (big ? 0.4 : 0.22); g.fillStyle = big ? '#b8651b' : '#ff9a3c';
      for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU + Math.sin(this.t * 4 + i) * 0.05; g.beginPath(); g.moveTo(Math.cos(a - 0.2) * hr * 0.9, Math.sin(a - 0.2) * hr * 0.9); g.lineTo(Math.cos(a) * R, Math.sin(a) * R); g.lineTo(Math.cos(a + 0.2) * hr * 0.9, Math.sin(a + 0.2) * hr * 0.9); g.fill(); }
      g.fillStyle = big ? '#e08a2c' : '#ffc27a'; g.beginPath(); g.arc(0, 0, hr + 0.12, 0, TAU); g.fill();
      g.fillStyle = big ? '#b8651b' : '#ff9a3c'; for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * (hr * 0.7), -hr * 0.85, 0.13, 0, TAU); g.fill(); }
    }
    this.hair(g, v, hr);
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(0.03, 0.04, hr + 0.045, 0, TAU); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, hr + 0.045, 0, TAU); g.fill();
    g.strokeStyle = v.jersey; g.lineWidth = 0.05; g.beginPath(); g.arc(0, 0, hr + 0.03, 0, TAU); g.stroke();
    g.save(); g.beginPath(); g.arc(0, 0, hr, 0, TAU); g.clip(); g.drawImage(avatar, -hr, -hr, hr * 2, hr * 2); g.restore();
    if (v.hair === 'band') { g.save(); g.beginPath(); g.arc(0, 0, hr, 0, TAU); g.clip(); g.fillStyle = v.alt; g.fillRect(-hr, -hr * 0.55, hr * 2, 0.09); g.restore(); }
    if (this.acc === 'glasses') { g.fillStyle = '#0a0a12'; g.beginPath(); g.roundRect(-0.3, -0.06, 0.26, 0.15, 0.05); g.roundRect(0.04, -0.06, 0.26, 0.15, 0.05); g.fill(); g.fillRect(-0.05, -0.02, 0.1, 0.03); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(-0.26, -0.03, 0.08, 0.03); g.fillRect(0.08, -0.03, 0.08, 0.03); }
    g.restore();
    // ícones de gesto (coração etc.)
    if (P.icon === 'heart') this.heartIcon(g, 0, 2.45 + Math.sin(t0(this)) * 0.05, 0.34 + Math.abs(Math.sin(this.t * 6)) * 0.05);
    if (P.icon === 'fingerheart') this.heartIcon(g, 0.62, 2.28 + Math.sin(this.t * 4) * 0.04, 0.2);
    g.restore();
  }

  arm(g, side, A, v) {
    const sx = side * 0.29, sy = 1.38, L1 = 0.32, L2 = 0.36;
    const ex = sx + side * Math.sin(A.a) * L1, ey = sy - Math.cos(A.a) * L1;
    const a2 = A.a + A.b; const hx = ex + side * Math.sin(a2) * L2, hy = ey - Math.cos(a2) * L2;
    limb(g, ex, ey, hx, hy, 0.15, v.skin);
    limb(g, sx, sy, ex, ey, 0.2, v.skin);
    limb(g, sx, sy, lerp(sx, ex, 0.55), lerp(sy, ey, 0.55), 0.24, v.jersey); // manga
    circ(g, hx, hy, 0.085, v.skin);
  }
  hair(g, v, hr) {
    g.fillStyle = v.hairCol;
    if (v.hair === 'spikes') { for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * 0.16 - 0.08, -hr * 0.85); g.lineTo(i * 0.16, -hr - 0.2 + Math.abs(i) * 0.04); g.lineTo(i * 0.16 + 0.08, -hr * 0.85); g.fill(); } }
    else if (v.hair === 'bun') { g.beginPath(); g.arc(0, -hr - 0.1, 0.14, 0, TAU); g.fill(); g.beginPath(); g.arc(0, -hr * 0.2, hr + 0.04, Math.PI * 1.15, Math.PI * 1.85); g.lineTo(0, 0); g.fill(); }
    else if (v.hair === 'afro') { g.beginPath(); g.arc(0, -0.04, hr + 0.17, 0, TAU); g.fill(); }
    else if (v.hair === 'cap') { g.fillStyle = v.alt; g.beginPath(); g.arc(0, -0.02, hr + 0.06, Math.PI * 1.05, Math.PI * 1.95); g.closePath(); g.fill(); g.fillRect(-hr - 0.1, -0.03, (hr + 0.1) * 2, 0.05); }
  }
  heartIcon(g, x, y, s) {
    g.save(); g.translate(x, -y); g.scale(s, s); g.fillStyle = '#ff2d55'; g.strokeStyle = '#fff'; g.lineWidth = 0.14;
    g.beginPath(); g.moveTo(0, 0.9); g.bezierCurveTo(-1.6, -0.2, -0.7, -1.3, 0, -0.5); g.bezierCurveTo(0.7, -1.3, 1.6, -0.2, 0, 0.9); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
}
const t0 = (p) => p.t * 5;

// ------------------------------------------------------------------ GOLEIRO
class Keeper {
  constructor() {
    this.x = 0; this.y = 0.95; this.z = 0.5; this.th = 0; this.mode = 'ready'; this.t = 0; this.reach = 0; this.hold = false; this.sad = 0; this.celebrate = 0;
    this.kit = { jersey: '#c6ff2e', sleeve: '#1a1a24', shorts: '#1a1a24', socks: '#1a1a24', glove: '#ff7a00', skin: '#e0a77d', hair: '#2b1a0f' };
    this.mood = 'neutral'; // neutral | happy | sad | focus
    this.scale = 1.25;
  }
  update(dt) { this.t += dt; }
  rest() { this.x = 0; this.y = 0.95; this.th = 0; this.reach = 0; this.mode = 'ready'; this.hold = false; this.mood = 'neutral'; this.t = 0; }
  /** Posição da mão em coordenadas do mundo (para encaixar a bola). */
  hand() { const r = lerp(0.45, 1.05, this.reach) * this.scale; return { x: this.x + Math.sin(this.th) * r, y: this.y + Math.cos(this.th) * r }; }
  draw(g) {
    proj(this.x, 0, this.z); const gs = _p.s * this.scale; const k = this.kit;
    // sombra no chão
    const lowY = Math.max(0.35, this.y); proj(this.x, 0, this.z); const gx = _p.x, gy = _p.y;
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(gx, gy, gs * (0.5 + Math.abs(Math.sin(this.th)) * 0.7), gs * 0.14, 0, 0, TAU); g.fill();
    // centro do corpo na tela
    proj(this.x, this.y, this.z); const cx = _p.x, cy = _p.y; const u = _p.s * this.scale;
    g.save(); g.translate(cx, cy); g.rotate(this.th); g.scale(u, u);
    const lean = this.mode === 'ready' ? Math.sin(this.t * 3) * 0.04 : 0;
    const diving = this.mode === 'dive' || this.mode === 'ground';
    const crouch = this.mode === 'ready' ? 0.06 + Math.abs(Math.sin(this.t * 3)) * 0.03 : 0;
    // pernas
    const spread = diving ? 0.12 : (this.mode === 'ready' ? 0.3 : 0.18);
    for (const s of [-1, 1]) {
      const kx = s * (spread + (diving ? 0.02 : 0.12)), ky = -0.62 + crouch; const fx = s * (spread + (diving ? 0.1 : 0.04)), fy = diving ? -1.12 : -0.95 + crouch;
      limb(g, s * 0.13, -0.3, kx, ky, 0.22, k.shorts);
      limb(g, kx, ky, fx, fy, 0.2, k.socks);
      limb(g, kx, ky, lerp(kx, fx, 0.4), lerp(ky, fy, 0.4), 0.17, k.skin);
      ell(g, fx + s * 0.03, fy - 0.05, 0.14, 0.075, '#222', 0);
    }
    // braços: reach 0 = prontos (mãos na altura do quadril), reach 1 = esticados para cima
    const armPose = this.mode === 'catch' ? 'chest' : this.mode === 'sad' ? 'head' : this.mode === 'happy' ? 'cheer' : null;
    const R = this.reach;
    for (const s of [-1, 1]) {
      const shx = s * 0.3, shy = 0.34; let hx, hy;
      if (armPose === 'chest') { hx = s * 0.12; hy = 0.55; }
      else if (armPose === 'head') { hx = s * 0.2; hy = 0.85; }
      else if (armPose === 'cheer') { hx = s * (0.55 + Math.sin(this.t * 12) * 0.08); hy = 1.15; }
      else { const ready = this.mode === 'ready'; hx = lerp(s * (ready ? 0.62 : 0.5), s * 0.17, R); hy = lerp(ready ? 0.12 : 0.35, 1.02 + 0.0, R); }
      const [ex, ey] = ik(shx, shy, hx, hy, 0.4, 0.42, s);
      limb(g, ex, ey, hx, hy, 0.2, k.skin);
      limb(g, shx, shy, ex, ey, 0.24, k.sleeve);
      circ(g, hx, hy, 0.15, k.glove); circ(g, hx, hy + 0.0, 0.09, '#ffd2a0');
    }
    // tronco
    g.save(); g.translate(0, 0); g.rotate(lean);
    poly(g, [[-0.3, 0.46], [0.3, 0.46], [0.25, -0.3], [-0.25, -0.3]], k.jersey);
    poly(g, [[-0.3, 0.46], [-0.18, 0.46], [-0.1, -0.3], [-0.25, -0.3]], 'rgba(0,0,0,.12)');
    g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(-0.25, 0.1, 0.5, 0.08); // faixa
    g.save(); g.translate(0, -0.1); g.scale(0.01, 0.01); g.font = '900 32px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#1a1a24'; g.fillText('1', 0, 2); g.restore();
    // cabeça com rosto
    const hy2 = 0.86 + (this.mode === 'sad' ? -0.05 : 0);
    g.fillStyle = k.hair; g.beginPath(); g.arc(0, -hy2 + 0.02, 0.37, Math.PI, TAU); g.fill();
    circ(g, 0, hy2, 0.34, k.skin);
    g.fillStyle = k.hair; g.beginPath(); g.arc(0, -hy2 - 0.04, 0.35, Math.PI * 1.02, Math.PI * 1.98); g.closePath(); g.fill();
    const m = this.mood;
    circ(g, -0.12, hy2 + 0.02, 0.07, '#fff'); circ(g, 0.12, hy2 + 0.02, 0.07, '#fff');
    const lookx = this.look || 0; circ(g, -0.12 + lookx * 0.02, hy2 + 0.02, 0.035, '#111'); circ(g, 0.12 + lookx * 0.02, hy2 + 0.02, 0.035, '#111');
    g.strokeStyle = '#2a1a10'; g.lineWidth = 0.035; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-0.2, -(hy2 + 0.14 + (m === 'sad' ? 0.04 : 0))); g.lineTo(-0.05, -(hy2 + 0.11 + (m === 'focus' ? -0.03 : 0))); g.moveTo(0.2, -(hy2 + 0.14 + (m === 'sad' ? 0.04 : 0))); g.lineTo(0.05, -(hy2 + 0.11 + (m === 'focus' ? -0.03 : 0))); g.stroke();
    g.beginPath();
    if (m === 'happy') { g.arc(0, -(hy2 - 0.12), 0.1, 0.1, Math.PI - 0.1); } else if (m === 'sad') { g.arc(0, -(hy2 - 0.2), 0.09, Math.PI + 0.3, TAU - 0.3); } else { g.moveTo(-0.07, -(hy2 - 0.15)); g.lineTo(0.07, -(hy2 - 0.15)); }
    g.stroke();
    g.restore();
    g.restore();
  }
}

Object.assign(window, { Goal, Ball, Player, Keeper, variantFor, shade, limb, circ });
