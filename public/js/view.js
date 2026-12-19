'use strict';
/**
 * view.js — câmera/projeção em perspectiva + ESTÁDIO.
 * Mundo em metros: x = lateral (+direita), y = altura, z = profundidade (gol em z=0, câmera em z = zCam).
 * Layouts: retrato 1080x1920 (prioridade) e paisagem 1920x1080 (16:9).
 * Camadas ESTÁTICAS (céu, arquibancada, gramado, linhas, refletores) são pré-renderizadas UMA vez por layout;
 * por frame só se desenha torcida animada, bandeiras, placas de LED, flashes e brilho.
 */
const V = { W: 1080, H: 1920, portrait: true, F: 2557, hor: 212, cx: 540, camH: 7, zCam: 26, spotZ: 10, goalHalf: 3.66, goalH: 2.44 };
const _p = { x: 0, y: 0, s: 1 };

/** Projeta (x,y,z) do mundo para a tela. Resultado em _p (objeto reutilizado: zero alocação). */
function proj(x, y, z) {
  const d = Math.max(0.6, V.zCam - z);
  const s = V.F / d;
  _p.x = V.cx + x * s; _p.y = V.hor + (V.camH - y) * s; _p.s = s;
  return _p;
}

function setLayout(mode) {
  if (mode === 'landscape') Object.assign(V, { W: 1920, H: 1080, portrait: false, zCam: 27, camH: 5.5, F: 640 * 27 / 7.32, hor: 120, cx: 960 });
  else Object.assign(V, { W: 1080, H: 1920, portrait: true, zCam: 26, camH: 7, F: 720 * 26 / 7.32, hor: 212, cx: 540 });
  // regiões da arquibancada
  proj(0, 1.0, -3.2); V.boardTop = _p.y; proj(0, 0, -3.2); V.boardBot = _p.y; V.boardS = _p.s;
  V.standTop = V.portrait ? 300 : 120;
}

const SPONSORS = [
  ['SUPER CUP', '#ffcf00', '#111'], ['NOVA ENERGY', '#00c2ff', '#fff'], ['GOLAÇO TV', '#ff2d6f', '#fff'], ['FAST PAY', '#7cff4d', '#0a2a00'],
  ['ARENA ZERO', '#ffffff', '#c1121f'], ['TURBO SHOES', '#ff8a00', '#fff'], ['STAR MOBILE', '#7b5cff', '#fff'], ['PRIME BANK', '#12d6a0', '#002b20'],
];

class Stadium {
  constructor() { this.t = 0; this.excite = 0; this.flash = []; this.tint = 0; this.tintColor = '#7b5cff'; this.build(); }

  build() {
    this.buildStatic();
    this.buildCrowd();
    this.buildBoards();
    this.flags = [];
    const fy = V.standTop + (V.boardTop - V.standTop) * 0.12;
    const n = V.portrait ? 5 : 9;
    for (let i = 0; i < n; i++) this.flags.push({ x: V.W * (i + 0.5) / n + rand(-30, 30), y: fy + rand(0, 40), col: pick(['#ffd400', '#2bd957', '#e4262c', '#2b6bff', '#ffffff']), ph: rand(0, 6), h: V.portrait ? 80 : 70 });
  }

  /** Camadas fixas: céu, arquibancada, gramado, linhas, refletores. */
  buildStatic() {
    const { W, H } = V;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    // céu noturno
    let grd = g.createLinearGradient(0, 0, 0, V.boardTop);
    grd.addColorStop(0, '#070a24'); grd.addColorStop(0.6, '#15154a'); grd.addColorStop(1, '#2a1b5c');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    const r = rng(7);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.6})`; g.fillRect(r() * W, r() * V.standTop * 0.9, 2, 2); }

    // arquibancada (concreto + degraus)
    const sTop = V.standTop, sBot = V.boardTop;
    grd = g.createLinearGradient(0, sTop, 0, sBot); grd.addColorStop(0, '#1b1d3a'); grd.addColorStop(1, '#2d2f55');
    g.fillStyle = grd; g.fillRect(0, sTop, W, sBot - sTop);
    // teto/cobertura
    g.fillStyle = '#0c0d22'; g.fillRect(0, sTop - 26, W, 30);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(0, sTop + 4, W, 3);
    // corredores verticais
    g.fillStyle = 'rgba(0,0,0,.28)';
    for (let x = 0; x < W; x += V.portrait ? 270 : 320) g.fillRect(x, sTop, 8, sBot - sTop);
    // faixa central: telão com nome
    const bw = V.portrait ? 520 : 640, bh = V.portrait ? 62 : 56, bx = (W - bw) / 2, by = sTop - 70;
    g.fillStyle = '#0a0b1c'; g.fillRect(bx - 6, by - 6, bw + 12, bh + 12);
    grd = g.createLinearGradient(bx, 0, bx + bw, 0); grd.addColorStop(0, '#0b3d91'); grd.addColorStop(0.5, '#1a74ff'); grd.addColorStop(1, '#0b3d91');
    g.fillStyle = grd; g.fillRect(bx, by, bw, bh);
    g.fillStyle = '#fff'; g.font = `900 ${bh * 0.6}px system-ui, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ARENA PENALTY STADIUM', W / 2, by + bh / 2 + 2);

    // ---- gramado ----
    const pitchTop = V.boardBot;
    g.save(); g.beginPath(); g.rect(0, pitchTop, W, H - pitchTop); g.clip();
    g.fillStyle = '#1f7a31'; g.fillRect(0, pitchTop, W, H - pitchTop);
    const zFar = -3.2, zNear = V.zCam - 1.2;
    for (let z = zFar, i = 0; z < zNear; z += 2, i++) {
      const z2 = Math.min(z + 2, zNear);
      const col = i % 2 ? '#2a9a3d' : '#23863a';
      this.quadW(g, -60, z, 60, z2, col);
    }
    // textura de grama (tracinhos em perspectiva)
    g.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const x = (r() - 0.5) * 30, z = zFar + r() * (zNear - zFar);
      proj(x, 0, z); if (_p.y > H + 4 || _p.x < -5 || _p.x > W + 5) continue;
      const len = Math.max(2, _p.s * 0.06);
      g.strokeStyle = r() > 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,40,0,.12)'; g.lineWidth = Math.max(1, _p.s * 0.012);
      g.beginPath(); g.moveTo(_p.x, _p.y); g.lineTo(_p.x + (r() - 0.5) * len * 0.5, _p.y - len); g.stroke();
    }
    // linhas do campo (dimensões estilizadas para caberem no enquadramento)
    const LW = 0.14, WHITE = 'rgba(255,255,255,.92)';
    const sx = 5.2, bx2 = 11.5, bd = 15.5, sd = 5.5, spot = V.spotZ;
    this.lineW(g, [[-60, 0], [60, 0]], LW, WHITE);                  // linha de fundo
    this.lineW(g, [[-sx, 0], [-sx, sd], [sx, sd], [sx, 0]], LW, WHITE); // pequena área
    this.lineW(g, [[-bx2, 0], [-bx2, bd], [bx2, bd], [bx2, 0]], LW, WHITE); // grande área
    const arc = []; for (let a = -1.0; a <= 1.0; a += 0.05) arc.push([Math.sin(a) * 9.15 * 0.8, spot + Math.cos(a) * 9.15 * 0.8]);
    this.lineW(g, arc.filter((p) => p[1] > bd), LW, WHITE);        // meia-lua
    // marca do pênalti
    proj(0, 0, spot); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(_p.x, _p.y, _p.s * 0.2, _p.s * 0.09, 0, 0, TAU); g.fill();
    g.restore();

    // placas publicitárias: base escura (o texto LED é animado)
    g.fillStyle = '#05060f'; g.fillRect(0, V.boardTop - 6, W, V.boardBot - V.boardTop + 8);

    // luz de estádio: cones aditivos sobre o gramado + vinheta
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const side of [-1, 1]) {
      const lx = W / 2 + side * (W * 0.46), ly = sTop - 40;
      const cone = g.createLinearGradient(lx, ly, W / 2, H * 0.6);
      cone.addColorStop(0, 'rgba(255,248,210,.28)'); cone.addColorStop(1, 'rgba(255,248,210,0)');
      g.fillStyle = cone; g.beginPath(); g.moveTo(lx - 20, ly); g.lineTo(lx + 20, ly); g.lineTo(W / 2 + side * -W * 0.3, H * 0.75); g.lineTo(W / 2 + side * W * 0.45, H * 0.75); g.closePath(); g.fill();
    }
    g.restore();
    // vinheta
    grd = g.createRadialGradient(W / 2, H * 0.55, H * 0.25, W / 2, H * 0.55, H * 0.85);
    grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);

    // torres de refletor (estrutura)
    for (const side of [-1, 1]) {
      const lx = W / 2 + side * (W * 0.46), ly = sTop - 70;
      g.fillStyle = '#12131f'; g.fillRect(lx - 44, ly - 44, 88, 64);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { g.fillStyle = '#fff6c9'; g.beginPath(); g.arc(lx - 26 + i * 26, ly - 28 + j * 28, 9, 0, TAU); g.fill(); }
    }
    this.static = c;
    // sprite de brilho reutilizável
    const gl = document.createElement('canvas'); gl.width = gl.height = 128; const gg = gl.getContext('2d');
    const rg = gg.createRadialGradient(64, 64, 0, 64, 64, 64); rg.addColorStop(0, 'rgba(255,250,215,.9)'); rg.addColorStop(1, 'rgba(255,250,215,0)');
    gg.fillStyle = rg; gg.fillRect(0, 0, 128, 128); this.glow = gl;
  }

  quadW(g, x1, z1, x2, z2, col) {
    const a = proj(x1, 0, z1), ax = a.x, ay = a.y; const b = proj(x2, 0, z1), bx = b.x, by = b.y;
    const c = proj(x2, 0, z2), cx = c.x, cy = c.y; const d = proj(x1, 0, z2);
    g.fillStyle = col; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.lineTo(d.x, d.y); g.closePath(); g.fill();
  }
  /** Linha larga no chão: polígono com espessura real em metros (perspectiva correta). */
  lineW(g, pts, w, col) {
    g.fillStyle = col;
    for (let i = 0; i < pts.length - 1; i++) {
      let [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      if (z1 > V.zCam - 1.2 && z2 > V.zCam - 1.2) continue;
      z1 = Math.min(z1, V.zCam - 1.2); z2 = Math.min(z2, V.zCam - 1.2);
      const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz) || 1; const nx = -dz / L * w / 2, nz = dx / L * w / 2;
      const a = proj(x1 + nx, 0, z1 + nz), ax = a.x, ay = a.y; const b = proj(x2 + nx, 0, z2 + nz), bx = b.x, by = b.y;
      const c = proj(x2 - nx, 0, z2 - nz), cx = c.x, cy = c.y; const d = proj(x1 - nx, 0, z1 - nz);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(cx, cy); g.lineTo(d.x, d.y); g.closePath(); g.fill();
    }
  }

  /** Pré-renderiza as fileiras de torcedores em 2 poses (parado / braços para cima). */
  buildCrowd() {
    const { W } = V;
    const top = V.standTop + 18, bot = V.boardTop - 4;
    const rows = V.portrait ? 11 : 7;
    this.rows = [];
    const r = rng(11);
    const shirts = ['#ffd400', '#1f9d3a', '#e4262c', '#2b6bff', '#ffffff', '#ff7a00', '#8a3cff', '#111827'];
    const skins = ['#f4c7a1', '#e0a77d', '#c68642', '#8d5524', '#5c3a1e', '#ffdbb4'];
    for (let i = 0; i < rows; i++) {
      const k = i / (rows - 1 || 1);
      const y = lerp(top, bot, k);
      const sz = lerp(V.portrait ? 26 : 24, V.portrait ? 44 : 38, k);   // fileiras de baixo (perto) = maiores
      const h = Math.ceil(sz * 2.4);
      const frames = [0, 1].map((f) => {
        const c = document.createElement('canvas'); c.width = W; c.height = h; const g = c.getContext('2d');
        const rr = rng(100 + i); // mesma disposição nos 2 frames
        for (let x = -sz * 0.3; x < W + sz; x += sz * (0.82 + rr() * 0.12)) {
          const shirt = shirts[(rr() * shirts.length) | 0], skin = skins[(rr() * skins.length) | 0];
          const up = f === 1 && rr() > 0.45; const flag = rr() > 0.9;
          const by = h - 3;
          // corpo
          g.fillStyle = shirt; g.beginPath(); g.roundRect(x - sz * 0.38, by - sz * 0.9, sz * 0.76, sz * 0.9, sz * 0.25); g.fill();
          // braços
          g.fillStyle = skin;
          if (up) { g.fillRect(x - sz * 0.5, by - sz * 1.5, sz * 0.16, sz * 0.75); g.fillRect(x + sz * 0.34, by - sz * 1.5, sz * 0.16, sz * 0.75); }
          if (flag && f === 1) { g.fillStyle = '#6b4a2a'; g.fillRect(x + sz * 0.38, by - sz * 2.0, 3, sz * 1.2); g.fillStyle = shirt; g.fillRect(x + sz * 0.38 + 3, by - sz * 2.0, sz * 0.7, sz * 0.4); g.fillStyle = skin; }
          // cabeça
          g.fillStyle = skin; g.beginPath(); g.arc(x, by - sz * 1.15, sz * 0.3, 0, TAU); g.fill();
          g.fillStyle = ['#2b1a0f', '#6b3e1e', '#0e0e0e', '#d9a441'][(rr() * 4) | 0]; g.beginPath(); g.arc(x, by - sz * 1.25, sz * 0.3, Math.PI, TAU); g.fill();
        }
        return c;
      });
      this.rows.push({ y, h, frames, ph: r() * 6, amp: lerp(2, 5, k) });
    }
  }

  /** Placas de LED: faixa de patrocinadores (fictícios) que rola. */
  buildBoards() {
    const bh = Math.max(24, V.boardBot - V.boardTop);
    const cw = bh * 5.2; const c = document.createElement('canvas'); c.width = cw * SPONSORS.length; c.height = bh; const g = c.getContext('2d');
    SPONSORS.forEach(([t, bg, fg], i) => {
      g.fillStyle = bg; g.fillRect(i * cw, 0, cw - 4, bh);
      g.fillStyle = fg; g.font = `900 ${bh * 0.52}px system-ui, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, i * cw + cw / 2, bh / 2 + 2);
      g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(i * cw, 0, cw - 4, bh * 0.35);
    });
    this.boardStrip = c; this.boardH = bh;
  }

  /** Reação do ambiente (gol = torcida pula; defesa = suspiro). */
  cheer(v = 1) { this.excite = Math.max(this.excite, v); }
  flashBurst(n = 10) { for (let i = 0; i < n; i++) this.flash.push({ x: rand(0, V.W), y: rand(V.standTop, V.boardTop), life: rand(0.1, 0.35), age: -rand(0, 0.6) }); }

  update(dt) {
    this.t += dt;
    this.excite = Math.max(0, this.excite - dt * 0.22);
    for (let i = this.flash.length - 1; i >= 0; i--) { this.flash[i].age += dt; if (this.flash[i].age > this.flash[i].life) this.flash.splice(i, 1); }
    // ambiente: flashes de câmera ocasionais (torcida "viva" mesmo sem jogo)
    if (Math.random() < dt * 1.2 && this.flash.length < 14) this.flash.push({ x: rand(0, V.W), y: rand(V.standTop, V.boardTop), life: 0.16, age: 0 });
    if (this.tint > 0 && !this.tintHold) this.tint = Math.max(0, this.tint - dt * 0.4);
  }

  /** Fundo completo (tudo que fica ATRÁS dos atores). */
  drawBack(g) {
    const t = this.t;
    g.drawImage(this.static, 0, 0);
    // torcida
    const rate = 1.2 + this.excite * 5;
    for (const row of this.rows) {
      const frame = Math.sin(t * rate * 2 + row.ph) > (this.excite > 0.05 ? -0.2 : 0.55) ? 1 : 0;
      const off = Math.sin(t * rate * 2.2 + row.ph) * row.amp * (0.3 + this.excite * 1.7);
      g.drawImage(row.frames[frame], 0, row.y - row.h + off);
    }
    // bandeiras
    for (const f of this.flags) {
      g.strokeStyle = '#d9d9e8'; g.lineWidth = 4; g.beginPath(); g.moveTo(f.x, f.y + f.h); g.lineTo(f.x, f.y - 4); g.stroke();
      g.fillStyle = f.col; g.beginPath(); g.moveTo(f.x, f.y);
      const N = 8, w = f.h * 0.9, hh = f.h * 0.42;
      for (let i = 0; i <= N; i++) g.lineTo(f.x + (i / N) * w, f.y + Math.sin(t * 5 + f.ph + i * 0.7) * 7 * (i / N));
      for (let i = N; i >= 0; i--) g.lineTo(f.x + (i / N) * w, f.y + hh + Math.sin(t * 5 + f.ph + i * 0.7) * 7 * (i / N));
      g.closePath(); g.fill();
    }
    // placas de LED rolando
    g.save(); g.beginPath(); g.rect(0, V.boardTop, V.W, this.boardH); g.clip();
    const sw = this.boardStrip.width, off = (t * 70) % sw;
    for (let x = -off; x < V.W; x += sw) g.drawImage(this.boardStrip, x, V.boardTop);
    g.restore();
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, V.boardBot, V.W, 6);
    // flashes de câmera
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const f of this.flash) { if (f.age < 0) continue; const a = 1 - f.age / f.life; g.globalAlpha = a; g.drawImage(this.glow, f.x - 22, f.y - 22, 44, 44); }
    // brilho dos refletores (pulsa levemente)
    g.globalAlpha = 0.65 + Math.sin(t * 1.7) * 0.08;
    for (const side of [-1, 1]) g.drawImage(this.glow, V.W / 2 + side * V.W * 0.46 - 130, V.standTop - 190, 260, 260);
    g.restore();
  }

  /** Overlay temático (Galaxy etc.) por cima do cenário, antes dos atores. */
  drawTint(g) {
    if (this.tint <= 0.01) return;
    g.save(); g.globalAlpha = Math.min(0.55, this.tint * 0.55); g.fillStyle = this.tintColor; g.fillRect(0, 0, V.W, V.H);
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = this.tint * 0.5;
    const r = rng(5);
    for (let i = 0; i < 40; i++) { const x = r() * V.W, y = r() * V.H * 0.75, tw = 0.5 + 0.5 * Math.sin(this.t * (2 + r() * 3) + i); g.fillStyle = '#fff'; g.fillRect(x, y, 3 * tw + 1, 3 * tw + 1); }
    g.restore();
  }
}

Object.assign(window, { V, proj, _p, setLayout, Stadium });
