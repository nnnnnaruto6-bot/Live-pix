'use strict';
/**
 * hud.js — interface PÚBLICA desenhada no canvas: placar digital, tag do jogador, fila (próximos 5),
 * notificações (seguidor/presente), banners de resultado e mensagem de "fila vazia".
 * Nenhum controle administrativo aparece aqui. Fontes grandes para leitura em celular.
 */
const FONT = 'system-ui, "Segoe UI", Roboto, Arial, sans-serif';

function txt(g, s, x, y, size, col = '#fff', o = {}) {
  g.font = `${o.weight || 800} ${size}px ${FONT}`; g.textAlign = o.align || 'center'; g.textBaseline = o.base || 'middle'; g.lineJoin = 'round';
  if (o.stroke !== 0) { g.strokeStyle = o.strokeCol || 'rgba(0,0,0,.85)'; g.lineWidth = o.stroke || Math.max(4, size * 0.14); g.strokeText(s, x, y); }
  g.fillStyle = col; g.fillText(s, x, y);
}
function fit(g, s, maxW, size, weight = 800) { g.font = `${weight} ${size}px ${FONT}`; while (size > 14 && g.measureText(s).width > maxW) { size -= 2; g.font = `${weight} ${size}px ${FONT}`; } return size; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function heart(g, x, y, s, col) { g.save(); g.translate(x, y); g.scale(s / 16, s / 16); g.fillStyle = col; g.beginPath(); g.moveTo(0, 8); g.bezierCurveTo(-18, -4, -8, -16, 0, -7); g.bezierCurveTo(8, -16, 18, -4, 0, 8); g.fill(); g.restore(); }

const RESULT_STYLE = {
  goal: { text: 'GOL!', c1: '#fff36b', c2: '#ff9d00', glow: '#ffd400' },
  save: { text: 'DEFENDEU!', c1: '#9be8ff', c2: '#1a8cff', glow: '#4dc3ff' },
  post: { text: 'NA TRAVE!', c1: '#ffd0d0', c2: '#ff3d3d', glow: '#ff6b6b' },
  miss: { text: 'PRA FORA!', c1: '#e7e7f5', c2: '#8a8fb5', glow: '#b7bcf0' },
};

class HUD {
  constructor() {
    this.stats = { shots: 0, goals: 0, saves: 0, posts: 0, misses: 0 }; this.participants = 0; this.history = []; this.last = null; this.lastGift = null;
    this.queue = { total: 0, next: [] }; this.toasts = []; this.toast = null; this.banner = null; this.card = null; this.idle = true; this.idleMsg = 'Envie um presente ou siga para cobrar um pênalti!'; this.title = 'TIKTOK LIVE PENALTY';
    this.t = 0; this.paused = false; this.statPulse = {}; this.tag = null; this.connected = true; this.giftBanner = null;
    this.stars = [];
  }
  setState(s) {
    const old = this.stats; this.stats = s.stats;
    for (const k of Object.keys(s.stats)) if (old[k] !== s.stats[k]) this.statPulse[k] = 0.6;
    this.participants = s.participants; this.history = s.history || []; this.lastGift = s.lastGift; this.last = s.lastParticipant;
    if (s.queue) this.queue = s.queue;
    if (s.config) this.setConfig(s.config);
  }
  setConfig(c) { if (!c) return; this.idleMsg = c.game.idleMessage; this.title = c.game.stationTitle; this.paused = c.game.paused; this.queueSize = c.display.queueSize; }
  update(dt) {
    this.t += dt;
    for (const k in this.statPulse) { this.statPulse[k] -= dt; if (this.statPulse[k] <= 0) delete this.statPulse[k]; }
    // notificações: uma por vez; acelera quando há fila de avisos
    if (!this.toast && this.toasts.length) { this.toast = { ...this.toasts.shift(), age: 0 }; this.toast.dur = this.toasts.length > 3 ? 1.1 : (this.toast.kind === 'follow' ? 2.4 : 1.9); this.onToastStart && this.onToastStart(this.toast); }
    if (this.toast) { this.toast.age += dt; if (this.toast.age > this.toast.dur) this.toast = null; }
    if (this.banner) { this.banner.age += dt; if (this.banner.age > this.banner.dur) this.banner = null; }
    if (this.card) { this.card.age += dt; if (this.card.age > this.card.dur) this.card = null; }
    if (this.giftBanner) { this.giftBanner.age += dt; if (this.giftBanner.age > this.giftBanner.dur) this.giftBanner = null; }
  }
  pushToast(t) { if (this.toasts.length < 25) this.toasts.push(t); }
  showBanner(kind, sub, dur = 2.4) { this.banner = { kind, sub, age: 0, dur }; }
  showCard(entry, dur = 2.6) { this.card = { entry, age: 0, dur }; }
  showGift(text, c1, c2, dur = 2.2) { this.giftBanner = { text, c1, c2, age: 0, dur }; }

  // ------------------------------------------------------------------ desenho
  draw(g, ctx) {
    this.drawScoreboard(g);
    this.drawQueue(g);
    if (this.giftBanner) this.drawGiftBanner(g);
    if (this.card) this.drawCard(g);
    if (this.toast) this.drawToast(g);
    if (this.idle && !this.card) this.drawIdle(g);
    if (this.banner) this.drawBanner(g);
    if (this.paused) { g.fillStyle = 'rgba(0,0,0,.45)'; rr(g, V.W / 2 - 260, V.H * 0.5 - 70, 520, 140, 28); g.fill(); txt(g, 'PAUSADO', V.W / 2, V.H * 0.5, 84, '#ffd400'); }
    if (!this.connected) { g.fillStyle = 'rgba(0,0,0,.6)'; rr(g, V.W / 2 - 260, V.H - 60, 520, 44, 22); g.fill(); txt(g, 'reconectando…', V.W / 2, V.H - 38, 26, '#ffcf6b', { stroke: 0 }); }
  }

  drawScoreboard(g) {
    const P = V.portrait, W = V.W;
    const pw = P ? W - 48 : 1100, px = (W - pw) / 2, py = P ? 22 : 14, ph = P ? 128 : 92;
    // painel
    const grd = g.createLinearGradient(0, py, 0, py + ph); grd.addColorStop(0, 'rgba(10,14,40,.94)'); grd.addColorStop(1, 'rgba(4,6,22,.94)');
    g.fillStyle = grd; rr(g, px, py, pw, ph, 22); g.fill(); g.strokeStyle = 'rgba(120,180,255,.55)'; g.lineWidth = 3; g.stroke();
    const cells = [['COBRANÇAS', this.stats.shots, '#ffffff', 'shots'], ['GOLS', this.stats.goals, '#5dff8a', 'goals'], ['DEFESAS', this.stats.saves, '#59c8ff', 'saves'], ['ERROS', this.stats.posts + this.stats.misses, '#ff7b7b', 'err'], ['JOGADORES', this.participants, '#ffd400', 'p']];
    const cw = pw / cells.length;
    cells.forEach(([lab, val, col, key], i) => {
      const cx = px + cw * (i + 0.5);
      const pulse = key === 'err' ? (this.statPulse.posts || this.statPulse.misses || 0) : (this.statPulse[key] || 0);
      const sc = 1 + Math.max(0, pulse) * 0.5;
      g.save(); g.translate(cx, py + ph * (P ? 0.46 : 0.46)); g.scale(sc, sc);
      g.shadowColor = col; g.shadowBlur = pulse > 0 ? 24 : 8;
      txt(g, String(val), 0, 0, P ? 64 : 48, col, { weight: 900, stroke: 0, base: 'middle' });
      g.restore(); g.shadowBlur = 0;
      txt(g, lab, cx, py + ph - (P ? 24 : 18), P ? 20 : 16, 'rgba(210,225,255,.85)', { weight: 800, stroke: 0 });
      if (i) { g.fillStyle = 'rgba(120,180,255,.25)'; g.fillRect(px + cw * i - 1, py + 18, 2, ph - 36); }
    });
    // faixa: título + último + histórico
    const y2 = py + ph + (P ? 12 : 10);
    g.fillStyle = 'rgba(10,14,40,.78)'; rr(g, px, y2, pw, P ? 58 : 44, 16); g.fill();
    const lastTxt = this.lastGift ? `ÚLTIMO PRESENTE: ${this.lastGift.name} · @${this.lastGift.user}` : (this.last ? `ÚLTIMO: @${this.last.user}` : this.title);
    const sz = fit(g, lastTxt, pw * 0.62, P ? 28 : 22, 800);
    txt(g, lastTxt, px + 20, y2 + (P ? 29 : 22), sz, '#fff', { align: 'left', stroke: 0 });
    // histórico (bolinhas): ● gol  ● defesa  ● erro
    const hs = this.history.slice(-8); const colr = { goal: '#5dff8a', save: '#59c8ff', post: '#ff9b4d', miss: '#ff6b6b' };
    hs.forEach((h, i) => { const x = px + pw - 24 - (hs.length - 1 - i) * (P ? 34 : 28); g.fillStyle = colr[h.result] || '#888'; g.beginPath(); g.arc(x, y2 + (P ? 29 : 22), P ? 12 : 10, 0, TAU); g.fill(); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; g.stroke(); });
    if (!hs.length && (this.lastGift || this.last)) txt(g, this.title, px + pw - 20, y2 + (P ? 29 : 22), P ? 24 : 20, '#ffd400', { align: 'right', stroke: 0 });
  }

  drawQueue(g) {
    const P = V.portrait, q = this.queue, n = Math.min(q.next.length, this.queueSize || 5);
    if (!n && !this.idle) return;
    if (!n) return;
    const av = (u) => Avatars.get(u);
    if (P) {
      const y0 = V.H - 196, w = V.W - 48, x0 = 24;
      g.fillStyle = 'rgba(8,10,34,.82)'; rr(g, x0, y0, w, 172, 26); g.fill(); g.strokeStyle = 'rgba(120,180,255,.5)'; g.lineWidth = 3; g.stroke();
      txt(g, 'PRÓXIMOS NA FILA', x0 + 26, y0 + 26, 26, '#9fd0ff', { align: 'left', stroke: 0 });
      if (q.total > n) txt(g, `+${q.total - n} aguardando`, x0 + w - 26, y0 + 26, 24, '#ffd400', { align: 'right', stroke: 0 });
      const cw = (w - 40) / 5;
      for (let i = 0; i < n; i++) {
        const e = q.next[i]; const cx = x0 + 20 + cw * (i + 0.5), cy = y0 + 92; const r = 40;
        const bob = i === 0 ? Math.sin(this.t * 5) * 3 : 0;
        g.save(); g.shadowColor = i === 0 ? '#ffd400' : 'transparent'; g.shadowBlur = 16; g.drawImage(av(e.user), cx - r, cy - r + bob, r * 2, r * 2); g.restore();
        g.strokeStyle = i === 0 ? '#ffd400' : 'rgba(255,255,255,.85)'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy + bob, r, 0, TAU); g.stroke();
        if (e.gift || e.source === 'follow') this.badge(g, cx + r * 0.7, cy - r * 0.7 + bob, e);
        const nm = '@' + e.user.uniqueId; const s2 = fit(g, nm, cw - 8, 22, 800); txt(g, nm, cx, y0 + 152, s2, '#fff', { stroke: 4 });
      }
    } else {
      const x0 = V.W - 360, y0 = 150, w = 330;
      g.fillStyle = 'rgba(8,10,34,.82)'; rr(g, x0, y0, w, 70 + n * 84, 22); g.fill(); g.strokeStyle = 'rgba(120,180,255,.5)'; g.lineWidth = 3; g.stroke();
      txt(g, 'PRÓXIMOS', x0 + 20, y0 + 30, 26, '#9fd0ff', { align: 'left', stroke: 0 }); if (q.total > n) txt(g, `+${q.total - n}`, x0 + w - 20, y0 + 30, 26, '#ffd400', { align: 'right', stroke: 0 });
      for (let i = 0; i < n; i++) { const e = q.next[i]; const cy = y0 + 92 + i * 84, cx = x0 + 52, r = 31; g.drawImage(av(e.user), cx - r, cy - r, r * 2, r * 2); g.strokeStyle = i ? '#fff' : '#ffd400'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); const nm = '@' + e.user.uniqueId; const s2 = fit(g, nm, w - 130, 26, 800); txt(g, nm, cx + 48, cy, s2, '#fff', { align: 'left' }); if (e.gift || e.source === 'follow') this.badge(g, x0 + w - 36, cy, e); }
    }
  }
  badge(g, x, y, e) { // selo: coração = seguidor, presente = estrela
    g.fillStyle = e.source === 'follow' ? '#ff2d55' : '#7b5cff'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 14, 0, TAU); g.fill(); g.stroke();
    if (e.source === 'follow') heart(g, x, y + 0.5, 15, '#fff'); else { g.fillStyle = '#fff'; g.fillRect(x - 7, y - 2, 14, 9); g.fillRect(x - 8, y - 6, 16, 5); g.fillStyle = '#7b5cff'; g.fillRect(x - 1, y - 6, 2, 13); }
  }

  drawCard(g) {
    const c = this.card, e = c.entry, P = V.portrait; const k = c.age / c.dur;
    const inK = ease.outBack(Math.min(1, c.age / 0.4)), outK = k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1;
    const w = P ? 800 : 700, h = 120, x = (V.W - w) / 2, y = (P ? 292 : 190) - (1 - inK) * 160;
    g.save(); g.globalAlpha = outK;
    g.fillStyle = 'rgba(10,14,40,.9)'; rr(g, x, y, w, h, 28); g.fill(); g.strokeStyle = '#ffd400'; g.lineWidth = 4; g.stroke();
    g.drawImage(Avatars.get(e.user), x + 18, y + 14, 92, 92); g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(x + 64, y + 60, 46, 0, TAU); g.stroke();
    const nm = '@' + e.user.uniqueId; const s1 = fit(g, nm, w - 150, 44, 900); txt(g, nm, x + 128, y + 42, s1, '#fff', { align: 'left' });
    const sub = e.simulated ? 'TESTE (evento simulado) · ' : ''; const what = e.source === 'follow' ? 'novo seguidor' : (e.gift ? `presente ${e.gift}` : 'participante');
    txt(g, sub + what.toUpperCase(), x + 128, y + 88, 24, e.simulated ? '#ff8a8a' : '#9fd0ff', { align: 'left', stroke: 0 });
    g.restore();
  }

  drawToast(g) {
    const t = this.toast, P = V.portrait; const k = t.age / t.dur;
    const inK = ease.outBack(Math.min(1, t.age / 0.35)), outK = k > 0.82 ? 1 - (k - 0.82) / 0.18 : 1;
    const w = P ? 760 : 640, h = 104, x = P ? (V.W - w) / 2 : 40, y = (P ? 430 : 560) - (1 - inK) * 120 + (P ? 0 : 0);
    g.save(); g.globalAlpha = outK;
    const isF = t.kind === 'follow';
    const grd = g.createLinearGradient(x, 0, x + w, 0); grd.addColorStop(0, isF ? '#ff2d6f' : '#6a3dff'); grd.addColorStop(1, isF ? '#ff8a3d' : '#2b9dff');
    g.fillStyle = grd; rr(g, x, y, w, h, 52); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke();
    const r = 38; g.drawImage(Avatars.get(t.user), x + 16, y + 14, r * 2, r * 2); g.strokeStyle = '#fff'; g.beginPath(); g.arc(x + 16 + r, y + 14 + r, r, 0, TAU); g.stroke();
    const nm = '@' + t.user.uniqueId; const s1 = fit(g, nm, w - 130, 36, 900); txt(g, nm, x + 108, y + 36, s1, '#fff', { align: 'left' });
    txt(g, (t.simulated ? '[TESTE] ' : '') + (isF ? 'SEGUIU! ENTROU NA FILA' : `ENVIOU ${String(t.gift).toUpperCase()}`), x + 108, y + 74, 24, '#fff', { align: 'left', stroke: 0 });
    // estrelinhas girando em volta do selo
    if (isF) for (let i = 0; i < 6; i++) { const a = this.t * 3 + (i / 6) * TAU; const sx = x + w - 52 + Math.cos(a) * 30, sy = y + h / 2 + Math.sin(a) * 30; g.fillStyle = '#fff7a8'; this.star(g, sx, sy, 8 + (i % 2) * 4, a); }
    heart(g, x + w - 52, y + h / 2, isF ? 34 : 0, '#fff');
    g.restore();
  }
  star(g, x, y, r, rot) { g.save(); g.translate(x, y); g.rotate(rot); g.beginPath(); for (let i = 0; i < 8; i++) { const rr_ = i % 2 ? r * 0.35 : r; const a = (i / 8) * TAU; g.lineTo(Math.cos(a) * rr_, Math.sin(a) * rr_); } g.closePath(); g.fill(); g.restore(); }

  drawGiftBanner(g) {
    const b = this.giftBanner, k = b.age / b.dur; const inK = ease.outElastic(Math.min(1, b.age / 0.6)); const a = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1;
    g.save(); g.globalAlpha = a; g.translate(V.W / 2, V.portrait ? 640 : 300); g.rotate(-0.05); g.scale(inK, inK);
    const gr = g.createLinearGradient(0, -60, 0, 60); gr.addColorStop(0, b.c1); gr.addColorStop(1, b.c2);
    g.font = `900 ${V.portrait ? 112 : 96}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = '#120a2a'; g.lineWidth = 22; g.strokeText(b.text, 0, 0);
    g.fillStyle = gr; g.fillText(b.text, 0, 0); g.restore();
  }

  drawIdle(g) {
    const P = V.portrait; const y = P ? V.H - (this.queue.next.length ? 250 : 150) : V.H - 100; const pulse = 1 + Math.sin(this.t * 3) * 0.03;
    g.save(); g.translate(V.W / 2, y); g.scale(pulse, pulse);
    const w = P ? 940 : 1100; g.fillStyle = 'rgba(8,10,34,.75)'; rr(g, -w / 2, -56, w, 112, 30); g.fill(); g.strokeStyle = '#ffd400'; g.lineWidth = 4; g.stroke();
    const sz = fit(g, this.idleMsg, w - 60, P ? 40 : 38, 900); txt(g, this.idleMsg, 0, -6, sz, '#fff');
    txt(g, 'Presentes ou novos seguidores entram na fila automaticamente', 0, 34, P ? 22 : 22, '#9fd0ff', { stroke: 0, weight: 700 });
    g.restore();
  }

  drawBanner(g) {
    const b = this.banner, st = RESULT_STYLE[b.kind]; if (!st) return;
    const k = b.age / b.dur; const inK = ease.outBack(Math.min(1, b.age / 0.35)); const a = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1;
    const cx = V.W / 2, cy = V.portrait ? 690 : 330;
    g.save(); g.globalAlpha = a;
    if (b.kind === 'goal') { // raios
      g.save(); g.translate(cx, cy); g.rotate(this.t * 0.6); g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,214,0,.16)';
      for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.beginPath(); g.moveTo(0, 0); g.lineTo(520, -60); g.lineTo(520, 60); g.closePath(); g.fill(); } g.restore();
    }
    g.translate(cx, cy); g.scale(inK * (1 + Math.sin(this.t * 10) * 0.012), inK); g.rotate(b.kind === 'goal' ? -0.04 : 0);
    const size = b.kind === 'goal' ? (V.portrait ? 250 : 220) : (V.portrait ? 150 : 130);
    g.font = `900 ${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.shadowColor = st.glow; g.shadowBlur = 50; g.strokeStyle = '#1a0a3d'; g.lineWidth = size * 0.17; g.strokeText(st.text, 0, 0); g.shadowBlur = 0;
    const gr = g.createLinearGradient(0, -size / 2, 0, size / 2); gr.addColorStop(0, st.c1); gr.addColorStop(1, st.c2); g.fillStyle = gr; g.fillText(st.text, 0, 0);
    g.restore(); g.save(); g.globalAlpha = a;
    if (b.sub) { const sy = cy + (b.kind === 'goal' ? 150 : 100); g.fillStyle = 'rgba(8,10,34,.85)'; const sz = fit(g, b.sub, 900, 44, 900); g.font = `900 ${sz}px ${FONT}`; const tw = g.measureText(b.sub).width + 60; rr(g, cx - tw / 2, sy - 36, tw, 72, 36); g.fill(); g.strokeStyle = st.glow; g.lineWidth = 3; g.stroke(); txt(g, b.sub, cx, sy + 2, sz, '#fff', { stroke: 0 }); }
    g.restore();
  }

  /** Tag acima do jogador (foto + @usuário). */
  drawTag(g, player, x, y) {
    if (!player || player.tagAlpha <= 0.01) return;
    const P = V.portrait; const nm = '@' + player.user.uniqueId; const size = P ? 40 : 34;
    g.save(); g.globalAlpha = player.tagAlpha; g.font = `900 ${size}px ${FONT}`;
    const tw = Math.min(g.measureText(nm).width, P ? 520 : 440); const h = size + 26, w = tw + 44 + (player.simulated ? 110 : 0);
    const bx = clamp(x - w / 2, 16, V.W - w - 16), by = y - h;
    g.fillStyle = 'rgba(8,10,34,.88)'; rr(g, bx, by, w, h, h / 2); g.fill(); g.strokeStyle = '#ffd400'; g.lineWidth = 4; g.stroke();
    const s2 = fit(g, nm, tw, size, 900); txt(g, nm, bx + 22, by + h / 2 + 1, s2, '#fff', { align: 'left' });
    if (player.simulated) { g.fillStyle = '#ff3d3d'; rr(g, bx + w - 104, by + 10, 90, h - 20, 12); g.fill(); txt(g, 'TESTE', bx + w - 59, by + h / 2 + 1, 24, '#fff', { stroke: 0 }); }
    g.fillStyle = '#ffd400'; g.beginPath(); g.moveTo(clamp(x, bx + 24, bx + w - 24) - 12, by + h - 1); g.lineTo(clamp(x, bx + 24, bx + w - 24) + 12, by + h - 1); g.lineTo(clamp(x, bx + 24, bx + w - 24), by + h + 14); g.fill();
    g.restore();
  }
}
Object.assign(window, { HUD, txt, fit, rr, heart });
