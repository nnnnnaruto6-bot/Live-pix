'use strict';
/**
 * director.js — as SEQUÊNCIAS de cobrança. Cada presente tem uma função própria (entrada, gesto, corrida,
 * chute, efeitos, comemoração e áudio específicos). O servidor decide o RESULTADO (plan); aqui só se anima.
 *
 * Escrito com async/await sobre o agendador de tempo de jogo (G.S): pausa e velocidade do painel valem aqui.
 */
const G = window.G = window.G || {};
const sleep = (ms) => G.S.sleep(ms);
const tween = (ms, fn, e) => G.S.tween(ms, fn, e);
const snd = (n, o) => G.audio && G.audio.play(n, o);
const spot = () => ({ x: 0, y: 0.24, z: V.spotZ });
const edgeX = (z) => { const s = V.F / (V.zCam - z); return (V.W / 2) / s + 1.0; };
const SETUP = () => ({ x: -1.15, z: V.spotZ + 2.0 });
const STRIKE = () => ({ x: -0.4, z: V.spotZ + 0.62 });

/** Move o jogador de (x,z) atual até (x2,z2) em ms, com animação. */
async function walk(P, x2, z2, ms, anim = 'walk', e = ease.io) {
  const x1 = P.x, z1 = P.z; P.setAnim(anim);
  await tween(ms, (k) => { P.x = lerp(x1, x2, k); P.z = lerp(z1, z2, k); P.lean = clamp((x2 - x1) * 0.02, -0.1, 0.1); }, e);
  P.lean = 0;
}
function ballAt(x, y, z) { const b = G.ball; b.x = x; b.y = y; b.z = z; }
function resetBall() { const b = G.ball; b.reset(); const s = spot(); ballAt(s.x, s.y, s.z); }
function fxAt(x, y, z) { proj(x, y, z); return [_p.x, _p.y]; }
function playerTop(P, dy = 2.4) { proj(P.x, dy * P.v.scale * P.scale + P.jump, P.z); return [_p.x, _p.y]; }

// ------------------------------------------------------------------ blocos comuns
async function showCard(entry, ms = 2600) { G.hud.showCard(entry, ms / 1000); snd('ui_notification_pop'); }

async function enter(P, { side = -1, anim = 'walk', ms = 1700, spin = false, drop = false, glow = null } = {}) {
  const st = SETUP(); const x0 = side * edgeX(st.z + 0.5), z0 = st.z + 0.8;
  P.x = x0; P.z = z0; P.alpha = 1; P.tagAlpha = 1; snd('player_entrance');
  if (drop) { P.jump = 5; P.x = st.x; P.z = st.z; await tween(ms, (k) => { P.jump = 5 * (1 - ease.outBounce(k)); }, ease.lin); P.jump = 0; return; }
  if (spin) { P.x = st.x; P.z = st.z; await tween(ms, (k) => { P.sx = Math.cos(k * TAU * 3) * (0.2 + 0.8 * k); P.jump = Math.sin(k * Math.PI) * 0.6; P.alpha = Math.min(1, k * 3); }, ease.out); P.sx = 1; P.jump = 0; return; }
  await walk(P, st.x, st.z, ms, anim, ease.out);
  P.setAnim('idle');
}

async function setup(P, ms = 900) {
  P.setAnim('setup'); snd('referee_whistle'); snd('crowd_anticipation', { vol: 0.55 }); G.stadium.cheer(0.15);
  await sleep(ms);
}

async function runUp(P, { anim = 'run', ms = 800, zigzag = 0 } = {}) {
  const st = STRIKE(); const x1 = P.x, z1 = P.z; P.setAnim(anim);
  snd('runup_footsteps', { rate: clamp(0.52 / (ms / 1000), 0.7, 1.5) });
  await tween(ms, (k) => { P.x = lerp(x1, st.x, k) + Math.sin(k * Math.PI * 2) * zigzag * (1 - k); P.z = lerp(z1, st.z, ease.in(k) * 0.4 + k * 0.6); P.lean = Math.sin(k * 6) * 0.03; }, ease.lin);
  P.lean = 0;
}

/**
 * Chute: anima a perna, lança a bola no momento do contato, anima o goleiro e resolve o resultado.
 * opts: { special: bool (usa som de chute especial), trail, glow, speedLines, shake, slowmo, firstTime(ms), sparkle }
 */
async function strike(P, plan, opts = {}) {
  const kickMs = opts.kickMs || 560;
  P.setAnim('kick'); P.kt = 0;
  const kick = tween(kickMs, (k) => { P.kt = k; }, ease.lin);
  await sleep(kickMs * 0.46);
  // ---- contato com a bola
  snd('ball_kick'); if (opts.special) snd('special_shot_power');
  G.fx.shakeCam(opts.shake || 4);
  const fl = flight(plan, opts);
  G.keeperAct(plan);
  await kick; P.setAnim('idle');
  await fl;
}

/** Voo da bola + resolução (gol/defesa/trave/fora). Retorna ao fim da animação de resultado da bola. */
async function flight(plan, opts = {}) {
  const b = G.ball, t = plan.target, T = plan.flightMs;
  const s0 = { x: b.x, y: b.y, z: b.z };
  const zEnd = 0.25;
  snd('ball_flight_whoosh', { rate: clamp(0.65 / (T / 1000), 0.7, 1.6), delay: 0.03 });
  b.trailOn = !!(opts.trail || plan.power > 0.95); if (opts.glow) b.glow = opts.glow;
  if (opts.speedLines) G.fx.speedLines(T / 1000 + 0.2, opts.speedCol || '#fff');
  const slow = opts.slowmo; if (slow) G.slow = slow;
  let lastK = 0; const yStart = s0.y;
  await tween(T, (k) => {
    const kk = plan.kickType === 'rasteiro' ? ease.lin(k) : k;
    b.z = lerp(s0.z, zEnd, kk);
    b.x = lerp(s0.x, t.x, kk) + plan.curve * Math.sin(k * Math.PI);
    const ground = plan.kickType === 'rasteiro';
    b.y = ground ? lerp(yStart, Math.max(0.24, t.y), kk) + Math.abs(Math.sin(k * 11)) * 0.03 * (1 - k) : lerp(yStart, t.y, kk) + plan.arc * 4 * k * (1 - k);
    const dk = k - lastK; lastK = k;
    b.rx -= dk * (T / 90) * (1 + plan.power); b.ry += dk * (plan.curve ? plan.curve * 14 : 3);
    if (opts.sparkle && Math.random() < 0.5) { const [sx, sy] = fxAt(b.x, b.y, b.z); G.fx.emit(sx, sy, { vx: rand(-80, 80), vy: rand(-80, 80), g: 60, life: 0.5, size: rand(5, 11), col: pick(opts.sparkle), type: Math.random() < 0.4 ? 'star' : 'dot', add: true }); }
  }, ease.lin);
  if (slow) G.slow = 1;
  await resolveBall(plan, opts);
}

async function resolveBall(plan, opts) {
  const b = G.ball, t = plan.target, K = G.keeper; const P = G.player;
  if (plan.result === 'goal') {
    G.goal.hit(t.x, t.y, 0.6); snd('goal_net_rattle', { delay: 0.04 });
    // bola entra e bate no fundo da rede
    const x0 = b.x, y0 = b.y, z0 = b.z; const xe = t.x * 0.92, ye = Math.max(0.35, t.y * 0.8);
    await tween(280, (k) => { b.z = lerp(z0, -1.85, ease.out(k)); b.x = lerp(x0, xe, k); b.y = lerp(y0, ye, k); b.rx -= 0.4; }, ease.lin);
    G.goal.hit(xe, ye, 1.6 * (0.6 + plan.power)); G.fx.shakeCam(8); b.trailOn = false; b.glow = null;
    G.onResult('goal', plan);
    const y1 = b.y; const x1 = b.x;
    await tween(520, (k) => { b.y = Math.max(0.24, y1 * (1 - ease.in(k)) + Math.abs(Math.sin(k * 7)) * 0.2 * (1 - k)); b.x = x1 + k * 0.2; b.z = -1.85 + k * 0.1; }, ease.lin);
    b.y = 0.24;
  } else if (plan.result === 'save') {
    snd('goalkeeper_save'); G.fx.shakeCam(6); b.trailOn = false; b.glow = null;
    const [sx, sy] = fxAt(b.x, b.y, b.z); G.fx.burst(sx, sy, 10, { col: '#fff', cols: ['#fff', '#ffd400'], min: 80, max: 360, life: 0.4, s0: 4, s1: 9 }); G.fx.ring(sx, sy, '#fff', 120, 0.35);
    G.onResult('save', plan);
    if (plan.keeper.kind === 'simple' || plan.keeper.mode === 'catch') { // agarra a bola
      const h = K.hand(); await tween(120, (k) => { b.x = lerp(b.x, h.x, k); b.y = lerp(b.y, h.y, k); }, ease.out); K.hold = true;
    } else { // espalma
      const dir = Math.sign(t.x) || 1; const x0 = b.x, y0 = b.y, z0 = b.z;
      await tween(760, (k) => { b.x = x0 + dir * 3.2 * k; b.z = z0 + 5.5 * k; b.y = Math.max(0.24, y0 + 3.0 * k - 5 * k * k * 1.0 + (k > 0.6 ? 0 : 0)); b.rx += 0.4; b.ry += 0.2; }, ease.lin);
    }
  } else if (plan.result === 'post') {
    snd('goalkeeper_save', { rate: 1.7, vol: 0.9 }); snd('ball_kick', { rate: 0.7, vol: 0.7 }); G.fx.shakeCam(10); b.trailOn = false; b.glow = null;
    const [sx, sy] = fxAt(b.x, b.y, b.z); G.fx.burst(sx, sy, 14, { cols: ['#fff', '#ffd400', '#ffb347'], min: 120, max: 460, life: 0.45, s0: 4, s1: 9 }); G.fx.ring(sx, sy, '#fff', 150, 0.4); G.fx.flash('#fff', 0.25);
    G.onResult('post', plan);
    const dir = plan.post === 'left' ? 1 : plan.post === 'right' ? -1 : (Math.random() < 0.5 ? 1 : -1); const x0 = b.x, y0 = b.y, z0 = b.z;
    await tween(900, (k) => { b.x = x0 + dir * (plan.post === 'bar' ? 1.4 : 2.6) * k; b.z = z0 + 7 * k; const bounce = Math.abs(Math.sin(k * Math.PI * 2.5)) * (2.2 * (1 - k)); b.y = Math.max(0.24, (plan.post === 'bar' ? y0 : y0 * (1 - k)) + bounce); b.rx += 0.5; }, ease.lin);
  } else { // fora
    b.trailOn = false; b.glow = null; G.onResult('miss', plan);
    const x0 = b.x, y0 = b.y, z0 = b.z;
    await tween(520, (k) => { b.z = lerp(z0, -6.5, k); b.x = x0 + (t.x - x0) * 0.15 * k * 6 * 0.2 + Math.sign(t.x) * 1.2 * k; b.y = y0 + 1.0 * k + (plan.missKind === 'over' ? 1.5 * k : -y0 * k * 0.3); b.rx -= 0.4; }, ease.lin);
    b.vis = false;
  }
}

/** IA do goleiro (animação): lê o plano e executa mergulho/defesa/queda/levantar. */
G.keeperAct = async function (plan) {
  const K = G.keeper, kp = plan.keeper, t = plan.target, T = plan.flightMs;
  K.mood = 'focus'; K.look = Math.sign(t.x) || 0;
  await sleep(kp.reactMs);
  const dur = Math.max(220, T - kp.reactMs);
  const rest = { x: 0, y: 0.95 };
  if (kp.mode === 'stay') { // fica parado (aposta no meio ou desiste)
    K.mode = 'ready'; await sleep(dur + 300);
    if (plan.result === 'goal') { K.mode = 'sad'; K.mood = 'sad'; }
    return;
  }
  let tx = t.x, ty = clamp(t.y, 0.3, 2.3);
  if (plan.result === 'goal' && kp.wrongWay) { tx = kp.dir * rand(2.0, 3.0); ty = rand(0.7, 1.8); } // vai para o lado errado
  let th, ex, ey;
  if (kp.mode === 'catch') { th = clamp(tx * 0.12, -0.3, 0.3); ex = tx * 0.9; ey = 0.95; }
  else {
    th = clamp(Math.atan2(tx, Math.max(0.5, ty - 0.45)), -1.45, 1.45);
    const reach = 1.05 * K.scale; ex = tx - Math.sin(th) * reach; ey = Math.max(0.5, ty - Math.cos(th) * reach);
    const f = kp.reachFrac; if (f < 1) { ex = lerp(rest.x, ex, f); ey = lerp(rest.y, ey, f); th *= f; }
  }
  K.mode = kp.mode === 'catch' ? 'catch' : 'dive';
  await tween(dur, (k) => {
    K.x = lerp(rest.x, ex, k); K.y = lerp(rest.y, ey, k) + (kp.mode === 'dive' ? Math.sin(k * Math.PI) * 0.18 : 0); K.th = th * k; K.reach = K.mode === 'catch' ? 0 : ease.out(Math.min(1, k * 1.4));
  }, ease.out);
  // pós-defesa: cai, reage, levanta
  await sleep(120);
  if (plan.result === 'save') { K.mood = 'happy'; } else { K.mood = 'sad'; }
  if (K.mode === 'dive') { // cai no chão
    const y1 = K.y; K.mode = 'ground';
    await tween(260, (k) => { K.y = lerp(y1, 0.42, ease.in(k)); }, ease.lin);
    G.fx.burst(...fxAt(K.x, 0, K.z), 6, { cols: ['#7bd36b', '#c9f2a6'], g: 300, min: 40, max: 200, life: 0.5, s0: 3, s1: 7, add: false });
  }
  await sleep(plan.result === 'save' ? 500 : 650);
  // levanta
  const x1 = K.x, y1 = K.y, th1 = K.th, r1 = K.reach;
  const happy = plan.result === 'save';
  await tween(500, (k) => { K.x = lerp(x1, K.hold ? x1 : x1 * 0.6, k); K.y = lerp(y1, 0.95, ease.out(k)); K.th = th1 * (1 - ease.out(k)); K.reach = r1 * (1 - k); }, ease.io);
  K.mode = happy ? 'happy' : 'sad';
  if (K.hold) { const h = K.hand(); G.ball.x = h.x; G.ball.y = h.y + 0.1; }
};

// ------------------------------------------------------------------ resultado / comemoração
G.onResult = function (r, plan) {
  const P = G.player, H = G.hud; const name = '@' + P.user.uniqueId;
  G.localResult(r);
  if (r === 'goal') {
    H.showBanner('goal', `${name} marcou!`, 2.6); G.stadium.cheer(1); G.stadium.flashBurst(14);
    snd('goal_crowd_cheer'); G.fx.confetti(70); const [x, y] = fxAt(0, 1.2, 0); G.fx.fireworks(x, y);
    G.fx.flash('#fff', 0.25);
  } else if (r === 'save') {
    H.showBanner('save', plan.saveKind === 'hard' ? 'DEFESA DIFÍCIL!' : 'DEFESA SIMPLES', 2.2); snd('miss_reaction', { delay: 0.15 }); G.stadium.cheer(0.35);
  } else if (r === 'post') {
    H.showBanner('post', `${name} acertou a trave`, 2.2); snd('miss_reaction', { delay: 0.25 }); G.stadium.cheer(0.4);
  } else {
    H.showBanner('miss', plan.missKind === 'over' ? 'Por cima do gol' : 'Chute para fora', 2.2); snd('miss_reaction', { delay: 0.1 }); G.stadium.cheer(0.15);
  }
};

async function react(P, plan, style = {}) {
  if (plan.result === 'goal') {
    snd('player_celebration', { delay: 0.1 });
    const [x, y] = playerTop(P, 2.2);
    if (style.goal) { await style.goal(P, plan); return; }
    P.setAnim('celebrate'); await sleep(1500); G.fx.stars(x, y, 10);
    P.setAnim(plan.kickType === 'forte' ? 'slide' : 'spin'); if (P.anim === 'spin') P.spin = 1;
    const x0 = P.x; await tween(1300, (k) => { if (P.anim === 'spin') P.sx = Math.cos(k * TAU * 2); P.x = x0 + (P.anim === 'slide' ? Math.sin(k * 1.6) * 0.9 : 0); }, ease.lin); P.sx = 1;
  } else {
    P.setAnim(plan.result === 'save' ? 'shrug' : 'sad'); await sleep(1500);
  }
}

async function leave(P) {
  await tween(500, (k) => { P.alpha = 1 - k; P.tagAlpha = 1 - k; }, ease.lin);
}

// ------------------------------------------------------------------ SEQUÊNCIAS POR PRESENTE
const STYLE_COL = { rose: ['#ffb3c1', '#ff4d6d'], heartme: ['#ffd1e8', '#ff2d95'], tiktok: ['#7df9ff', '#ff2d6f'], fingerheart: ['#ffd1e8', '#ff6b9a'], doughnut: ['#ffe0f0', '#ff7ab6'], handheart: ['#ffd1e8', '#ff2d55'], galaxy: ['#d9b3ff', '#5b3dff'], minilion: ['#ffe29a', '#ff8a00'], lion: ['#fff0a8', '#ff7a00'], gg: ['#baffc9', '#12b34a'] };

const SEQ = {};

SEQ.normal = SEQ.rose = async (P, plan, msg) => {
  await enter(P, { side: Math.random() < 0.5 ? -1 : 1, anim: 'walk', ms: 1600 });
  await sleep(300); await setup(P, 900);
  await runUp(P, { anim: 'run', ms: 800 });
  await strike(P, plan, {});
  await react(P, plan);
};

SEQ.heartme = async (P, plan) => {
  await enter(P, { side: -1, ms: 1500 }); G.fx.hearts(...playerTop(P, 2.6), 6);
  P.setAnim('heart'); snd('queue_waiting_ping', { vol: 0.8 }); // preparação especial: gesto de coração
  for (let i = 0; i < 4; i++) { G.fx.hearts(...playerTop(P, 2.6), 3); await sleep(330); }
  await setup(P, 600);
  await runUp(P, { anim: 'run', ms: 1000, zigzag: 0.25 });
  await strike(P, plan, { glow: 'rgba(255,90,160,.8)', sparkle: ['#ff6b9a', '#ffd1e8'], kickMs: 620 });
  await react(P, plan, { goal: async (P) => { P.setAnim('heart'); const [x, y] = playerTop(P, 2.6); G.fx.hearts(x, y, 14); await sleep(900); G.fx.hearts(x, y, 14); await sleep(1100); } });
};

SEQ.tiktok = async (P, plan) => {
  await enter(P, { side: 1, anim: 'fast', ms: 900 }); G.fx.ring(...playerTop(P, 1), '#25f4ee', 200); G.fx.ring(...playerTop(P, 1), '#fe2c55', 260, 0.7);
  P.setAnim('setup'); await sleep(450); snd('referee_whistle');
  await runUp(P, { anim: 'fast', ms: 560 });
  await strike(P, plan, { special: true, trail: true, glow: 'rgba(37,244,238,.7)', speedLines: true, speedCol: '#25f4ee', shake: 12, kickMs: 480 });
  await react(P, plan);
};

SEQ.fingerheart = async (P, plan) => {
  await enter(P, { side: 1, ms: 1500 });
  P.setAnim('fingerheart'); snd('follower_star_sparkle', { vol: 0.8 }); // gesto temático antes do chute
  for (let i = 0; i < 3; i++) { G.fx.hearts(...playerTop(P, 2.3), 2); G.fx.stars(...playerTop(P, 2.3), 4); await sleep(450); }
  await setup(P, 500);
  await runUp(P, { anim: 'run', ms: 800 });
  await strike(P, plan, { sparkle: ['#ffd1e8', '#fff'] });
  await react(P, plan, { goal: async (P) => { // comemoração própria: dedo-coração + pulinho + chuva de corações
    for (let i = 0; i < 3; i++) { P.setAnim('fingerheart'); G.fx.hearts(...playerTop(P, 2.4), 6); await tween(420, (k) => { P.jump = Math.sin(k * Math.PI) * 0.4; }, ease.lin); }
    P.jump = 0; } });
};

SEQ.doughnut = async (P, plan) => {
  await enter(P, { spin: true, ms: 1300 }); P.acc = 'glasses';
  P.setAnim('cool'); const donut = []; // rosquinha girando ao redor
  G.extraDraw = (g) => { const [x, y] = playerTop(P, 1.2); for (let i = 0; i < 3; i++) { const a = G.stadium.t * 3 + i * 2.1; drawDonut(g, x + Math.cos(a) * 130, y + Math.sin(a) * 40 - 20, 30 + Math.sin(a) * 6, ['#ff7ab6', '#8a4b2a', '#ffd400'][i]); } };
  G.fx.burst(...playerTop(P, 1.5), 22, { cols: ['#ff7ab6', '#ffe0f0', '#7df9ff', '#ffd400'], type: 'dot', min: 60, max: 320, g: 260, life: 0.9, add: false, s0: 4, s1: 8 });
  await sleep(1200); await setup(P, 500);
  await runUp(P, { anim: 'skill', ms: 1200, zigzag: 0.7 }); // corrida diferente: slalom
  G.extraDraw = null;
  await strike(P, plan, { glow: 'rgba(255,122,182,.8)', sparkle: ['#ffe0f0', '#ff7ab6', '#ffd400'], kickMs: 700 });
  await react(P, plan, { goal: async (P) => { P.setAnim('spin'); const [x, y] = playerTop(P, 2.2); G.fx.burst(x, y, 30, { cols: ['#ff7ab6', '#ffd400', '#7df9ff'], g: 300, life: 1.2, add: false, s0: 5, s1: 10 }); await tween(1800, (k) => { P.sx = Math.cos(k * TAU * 4); P.jump = Math.abs(Math.sin(k * 8)) * 0.35; }, ease.lin); P.sx = 1; P.jump = 0; } });
  P.acc = null;
};
function drawDonut(g, x, y, r, icing) { g.save(); g.translate(x, y); g.fillStyle = '#d99a52'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.fillStyle = icing; g.beginPath(); g.arc(0, -2, r * 0.88, 0, TAU); g.fill(); g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(0, 0, r * 0.3, 0, TAU); g.fill(); g.restore(); }

SEQ.handheart = async (P, plan) => {
  await enter(P, { drop: true, ms: 1200 }); G.fx.stars(...playerTop(P, 0.5), 10); G.fx.ring(...playerTop(P, 0.2), '#ff6b9a', 220);
  P.setAnim('heart'); snd('queue_waiting_ping', { vol: 0.8 });
  const [hx, hy] = playerTop(P, 2.7);
  G.extraDraw = (g) => { const [x, y] = playerTop(P, 2.8); const s = 80 + Math.sin(G.stadium.t * 7) * 10; heart(g, x, y - s * 0.4, s, 'rgba(255,45,85,.9)'); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 5; };
  for (let i = 0; i < 3; i++) { G.fx.hearts(hx, hy, 5); await sleep(420); }
  G.extraDraw = null;
  await setup(P, 500);
  await runUp(P, { anim: 'run', ms: 900 });
  await strike(P, plan, { sparkle: ['#ff6b9a', '#fff'] });
  await react(P, plan, { goal: async (P) => { P.setAnim('heart'); for (let i = 0; i < 4; i++) { G.fx.hearts(...playerTop(P, 2.6), 8); await sleep(450); } } });
};

SEQ.minilion = async (P, plan) => {
  P.acc = 'minimane';
  await enter(P, { side: 1, drop: true, ms: 800 });
  G.fx.shakeCam(14); G.fx.ring(...fxAt(P.x, 0, P.z), '#ffb347', 260); G.fx.burst(...fxAt(P.x, 0.1, P.z), 18, { cols: ['#c9a36b', '#8a6a3a'], g: 400, min: 80, max: 360, life: 0.7, s0: 5, s1: 11, add: false });
  P.setAnim('roar'); G.hud.showGift('MINI LION!', ...STYLE_COL.minilion, 1.8); snd('special_shot_power', { vol: 0.6, rate: 0.8 });
  await sleep(1100); await setup(P, 400);
  await runUp(P, { anim: 'fast', ms: 800 });
  await strike(P, plan, { special: true, trail: true, glow: 'rgba(255,140,0,.85)', shake: 14, sparkle: ['#ffb347', '#ff7a00', '#ffd400'], kickMs: 520 });
  await react(P, plan, { goal: async (P) => { P.setAnim('roar'); G.fx.burst(...playerTop(P, 1.6), 20, { cols: ['#ffb347', '#ffd400'], g: 200, life: 1, s0: 6, s1: 12 }); await sleep(1000); P.setAnim('flex'); await sleep(1100); } });
  P.acc = null;
};

SEQ.lion = async (P, plan) => {
  P.acc = 'mane'; P.glow = 'rgba(255,170,0,.55)';
  G.stadium.tintColor = '#7a3b00'; G.stadium.tint = 0.55; G.stadium.tintHold = true; G.stadium.cheer(0.5);
  await enter(P, { side: -1, drop: true, ms: 900 });   // entrada de grande impacto
  G.fx.shakeCam(22); G.fx.flash('#ffd27a', 0.7); G.fx.ring(...fxAt(P.x, 0, P.z), '#ffd400', 380, 0.8); G.fx.ring(...fxAt(P.x, 0, P.z), '#ff7a00', 260, 0.6);
  G.fx.burst(...fxAt(P.x, 0.1, P.z), 30, { cols: ['#c9a36b', '#ffd400', '#ff7a00'], g: 420, min: 100, max: 520, life: 0.9, s0: 6, s1: 14 });
  G.hud.showGift('LION!', ...STYLE_COL.lion, 2.4); snd('special_shot_power', { vol: 0.8, rate: 0.7 }); snd('victory_fanfare', { vol: 0.5, delay: 0.1 });
  P.setAnim('roar'); await sleep(1500);
  // movimentação técnica: conduz a bola em zigue-zague
  const b = G.ball; const st = STRIKE(); const sp = spot(); P.setAnim('skill');
  b.x = -1.8; b.z = V.spotZ + 3.6; b.y = 0.24; const px0 = P.x, pz0 = P.z;
  P.x = -2.1; P.z = V.spotZ + 4.4; b.x = -1.6;
  await tween(2200, (k) => {
    const zz = lerp(V.spotZ + 4.4, V.spotZ + 1.5, k), xx = Math.sin(k * Math.PI * 3) * 1.6 * (1 - k * 0.5) - 0.5 * k;
    P.x = xx - 0.3; P.z = zz; b.x = xx + 0.2; b.z = zz - 0.55; b.y = 0.24 + Math.abs(Math.sin(k * 25)) * 0.05; b.rx -= 0.25;
    if (Math.random() < 0.35) G.fx.burst(...fxAt(P.x, 0.2, P.z), 1, { cols: ['#ffd400', '#ff7a00'], min: 20, max: 140, g: 80, life: 0.45, s0: 4, s1: 8 });
  }, ease.lin);
  P.setAnim('setup'); snd('crowd_anticipation', { vol: 0.8 });
  await tween(500, (k) => { b.x = lerp(b.x, sp.x, k); b.z = lerp(b.z, sp.z, k); }, ease.out);
  G.fx.ring(...fxAt(sp.x, 0.2, sp.z), '#ffd400', 160, 0.5);
  P.setAnim('roar'); snd('referee_whistle'); await sleep(900); // preparação cinematográfica
  await tween(500, (k) => { P.x = lerp(P.x, -1.4, k); P.z = lerp(P.z, V.spotZ + 3.2, k); }, ease.io); // recua para pegar corrida
  G.slow = 0.7;
  const ghost = setInterval(() => { if (P.anim === 'fast') G.fx.burst(...playerTop(P, 1.2), 2, { cols: ['#ffd400', '#ff7a00'], min: 10, max: 90, g: 0, life: 0.4, s0: 10, s1: 18 }); }, 60);
  await runUp(P, { anim: 'fast', ms: 900 });
  clearInterval(ghost);
  G.slow = 1;
  await strike(P, plan, { special: true, trail: true, glow: 'rgba(255,150,0,.95)', speedLines: true, speedCol: '#ffd27a', shake: 20, slowmo: 0.55, sparkle: ['#ffd400', '#ff7a00', '#fff'], kickMs: 640 });
  G.stadium.tintHold = false;
  await react(P, plan, { goal: async (P) => { P.setAnim('roar'); G.fx.confetti(90); G.fx.shakeCam(14); snd('victory_fanfare'); G.fx.burst(...playerTop(P, 1.6), 30, { cols: ['#ffd400', '#ff7a00', '#fff'], g: 150, life: 1.3, s0: 6, s1: 14 }); await sleep(1300); P.setAnim('flex'); await sleep(1300); P.setAnim('celebrate'); await sleep(1400); } });
  P.acc = null; P.glow = null; G.stadium.tintHold = false;
};

SEQ.galaxy = async (P, plan) => {
  const S = G.stadium; const b = G.ball; const sp = spot();
  // 1) transição visual temática
  S.tintColor = '#3a1c99'; S.tintHold = true; S.tint = 0; snd('galaxy_special_magic');
  G.hud.showGift('GALAXY!', ...STYLE_COL.galaxy, 2.8); G.fx.flash('#b39bff', 0.55); G.fx.speedLines(1.2, '#b39bff');
  await tween(1400, (k) => { S.tint = k; }, ease.io); S.cheer(0.3);
  // 2) entrada cinematográfica: o jogador desce das estrelas
  P.glow = 'rgba(150,100,255,.65)'; P.acc = null;
  const st = SETUP(); P.x = st.x; P.z = st.z + 1.2; P.alpha = 0; P.tagAlpha = 0; snd('player_entrance');
  await tween(1600, (k) => { P.alpha = Math.min(1, k * 2); P.tagAlpha = k > 0.6 ? (k - 0.6) / 0.4 : 0; P.jump = 4.5 * (1 - ease.outCubic(k)); }, ease.lin);
  P.jump = 0; G.fx.ring(...fxAt(P.x, 0, P.z), '#b39bff', 300, 0.8); G.fx.stars(...playerTop(P, 1), 24, ['#fff', '#b39bff', '#7df9ff', '#ff9ad5']); G.fx.flash('#fff', 0.35); G.fx.shakeCam(8);
  // 3) energia ao redor
  const aura = setInterval(() => { const a = rand(0, TAU); const [x, y] = playerTop(P, 1.1); G.fx.emit(x + Math.cos(a) * 130, y + Math.sin(a) * 130, { vx: -Math.cos(a) * 160, vy: -Math.sin(a) * 160, life: 0.8, size: rand(5, 11), col: pick(['#b39bff', '#7df9ff', '#ff9ad5', '#fff']), type: Math.random() < 0.4 ? 'star' : 'dot', add: true }); }, 45);
  P.setAnim('idle'); await sleep(1200);
  // 4–7) conduz a bola: mudanças de direção, habilidades
  b.x = P.x + 0.5; b.z = P.z - 0.55; b.y = 0.24; b.vis = true; b.glow = 'rgba(150,100,255,.8)'; P.setAnim('skill'); snd('tiki_taka_passes', { vol: 0.85 });
  const path = [[-1.9, V.spotZ + 4.2], [1.7, V.spotZ + 3.6], [-1.2, V.spotZ + 3.0], [1.1, V.spotZ + 2.5], [-0.3, V.spotZ + 2.0]];
  for (const [tx, tz] of path) {
    const x1 = P.x, z1 = P.z;
    await tween(620, (k) => { P.x = lerp(x1, tx, k); P.z = lerp(z1, tz, k); b.x = P.x + 0.45 * Math.sign(tx - x1) * (0.5 + 0.5 * Math.sin(k * 9)); b.z = P.z - 0.55; b.y = 0.24 + Math.abs(Math.sin(k * 14)) * 0.07; b.rx -= 0.3; }, ease.io);
    G.fx.burst(...fxAt(b.x, 0.3, b.z), 7, { cols: ['#b39bff', '#7df9ff', '#fff'], min: 40, max: 260, g: 120, life: 0.5, s0: 4, s1: 9 });
  }
  // 8) embaixadinhas
  P.setAnim('juggle'); P.x = P.x; const jx = P.x + 0.35, jz = P.z - 0.45;
  for (let i = 0; i < 5; i++) { snd('ball_kick', { vol: 0.45, rate: 1.3 + i * 0.08 }); await tween(430, (k) => { b.x = jx; b.z = jz; b.y = 0.5 + Math.sin(k * Math.PI) * (0.9 + i * 0.12); b.ry += 0.15; b.rx += 0.2; }, ease.lin); G.fx.stars(...fxAt(b.x, b.y, b.z), 4); }
  // 9) avança para a marca
  P.setAnim('skill');
  const xa = P.x, za = P.z; const sx0 = b.x, sz0 = b.z;
  await tween(700, (k) => { P.x = lerp(xa, -1.0, k); P.z = lerp(za, V.spotZ + 1.9, k); b.x = lerp(sx0, sp.x, k); b.z = lerp(sz0, sp.z, k); b.y = lerp(0.5, 0.24, k) + Math.sin(k * Math.PI) * 0.6; b.rx -= 0.3; }, ease.io);
  b.y = 0.24; P.setAnim('setup'); snd('referee_whistle'); await sleep(700);
  clearInterval(aura);
  // 10–11) chute cinematográfico, câmera lenta, bola com efeito especial
  G.slow = 0.55; await runUp(P, { anim: 'run', ms: 700 }); G.slow = 1;
  await strike(P, plan, { special: true, trail: true, glow: 'rgba(150,100,255,1)', speedLines: true, speedCol: '#b39bff', shake: 14, slowmo: 0.5, sparkle: ['#fff', '#b39bff', '#7df9ff', '#ff9ad5', '#ffe27a'], kickMs: 700 });
  // 13–14) resultado exclusivo + comemoração especial
  if (plan.result === 'goal') {
    G.hud.showGift('GOL GALÁCTICO!', '#fff', '#b39bff', 2.6); snd('victory_fanfare');
    for (let i = 0; i < 4; i++) { const [x, y] = fxAt(rand(-2.5, 2.5), rand(1, 3), 0); G.fx.fireworks(x, y, pick(['#b39bff', '#7df9ff', '#ff9ad5'])); await sleep(180); }
    P.setAnim('celebrate'); G.fx.stars(...playerTop(P, 2), 30, ['#fff', '#b39bff', '#7df9ff']); await sleep(1200);
    P.setAnim('spin'); await tween(1800, (k) => { P.sx = Math.cos(k * TAU * 3); P.jump = Math.abs(Math.sin(k * 6)) * 0.45; if (Math.random() < 0.4) G.fx.stars(...playerTop(P, 1.5), 2); }, ease.lin); P.sx = 1; P.jump = 0;
    P.setAnim('slide'); await sleep(800);
  } else { P.setAnim(plan.result === 'save' ? 'shrug' : 'sad'); await sleep(1600); }
  b.glow = null; P.glow = null;
  await tween(1200, (k) => { S.tint = 1 - k; }, ease.io); S.tint = 0; S.tintHold = false;
};

SEQ.gg = async (P, plan) => {
  // TIKI-TAKA: jogada coletiva com auxiliares. O participante entra na troca de passes e finaliza de primeira.
  const mk = (n) => { const h = new Player({ uniqueId: 'aux' + n, nickname: 'AUX' }, false); h.tagAlpha = 0; h.isHelper = true; h.v.jersey = P.v.jersey; h.v.alt = P.v.alt; h.v.pattern = P.v.pattern; h.v.shorts = P.v.shorts; h.v.socks = P.v.socks; h.v.hair = 'none'; h.v.num = 7 + n * 3; h.avatarCanvas = Avatars.get({ uniqueId: 'aux' + n, nickname: String.fromCharCode(65 + n) }); return h; };
  const H1 = mk(1), H2 = mk(2), H3 = mk(3); G.helpers = [H1, H2, H3];
  const b = G.ball, sp = spot(); const z0 = V.spotZ;
  G.hud.showGift('TIKI-TAKA!', ...STYLE_COL.gg, 2.2);
  const pos = { H1: [-2.6, z0 + 3.2], H2: [2.4, z0 + 2.6], H3: [-0.6, z0 + 5.0], P: [-0.9, z0 + 2.2] };
  // entradas
  snd('player_entrance');
  H1.x = -edgeX(z0 + 3) ; H1.z = pos.H1[1]; H2.x = edgeX(z0 + 3); H2.z = pos.H2[1]; H3.x = -3.6; H3.z = pos.H3[1] + 1; P.x = edgeX(z0 + 2); P.z = pos.P[1]; P.tagAlpha = 1; P.alpha = 1;
  b.x = pos.H1[0] + 0.5; b.z = pos.H1[1] - 0.5; b.y = 0.24;
  await Promise.all([walk(H1, ...pos.H1, 1200, 'walk', ease.out), walk(H2, ...pos.H2, 1200, 'walk', ease.out), walk(H3, ...pos.H3, 1200, 'walk', ease.out), walk(P, ...pos.P, 1300, 'walk', ease.out)]);
  [H1, H2, H3, P].forEach((p) => p.setAnim('idle'));
  // sequência de passes (a bola circula)
  snd('tiki_taka_passes'); snd('crowd_anticipation', { vol: 0.5 });
  const touch = (p) => ({ x: p.x + 0.35, z: p.z - 0.55 });
  async function pass(from, to, ms = 380, offset = null) {
    from.setAnim('pass'); await sleep(ms * 0.35);
    const a = touch(from); const c = offset || touch(to); const x0 = b.x, z0b = b.z;
    await tween(ms * 0.65, (k) => { b.x = lerp(x0, c.x, k); b.z = lerp(z0b, c.z, k); b.y = 0.24 + Math.sin(k * Math.PI) * 0.05; b.rx -= 0.35; }, ease.lin);
    from.setAnim('idle'); G.fx.burst(...fxAt(b.x, 0.3, b.z), 4, { cols: ['#baffc9', '#fff'], min: 30, max: 150, g: 100, life: 0.4, s0: 3, s1: 7 });
  }
  const shift = (p, dx, dz, ms = 500) => walk(p, p.x + dx, p.z + dz, ms, 'walk', ease.io);
  await pass(H1, P, 420);
  await Promise.all([pass(P, H2, 400), shift(H3, 1.2, -0.6, 500), shift(H1, 1.2, 0.2, 500)]);
  await Promise.all([pass(H2, H3, 400), shift(P, -0.5, 0.4, 500), shift(H1, 0.6, -0.8, 500)]);
  await Promise.all([pass(H3, H1, 380), shift(H2, -1.0, -0.4, 500), shift(P, 0.5, -0.4, 500)]);
  await pass(H1, P, 360);
  await Promise.all([pass(P, H2, 340), shift(H1, 0.3, -0.4, 400), shift(H3, 0.8, -0.8, 400)]);
  // passe em profundidade para o finalizador
  const st = STRIKE(); H2.setAnim('pass'); await sleep(140);
  const bx0 = b.x, bz0 = b.z;
  P.setAnim('run'); const px0 = P.x, pz0 = P.z;
  const ms = 520;
  await tween(ms, (k) => { b.x = lerp(bx0, sp.x - 0.1, k); b.z = lerp(bz0, sp.z + 0.1, k); b.y = 0.24 + Math.sin(k * Math.PI) * 0.04; b.rx -= 0.4; P.x = lerp(px0, st.x - 0.1, k); P.z = lerp(pz0, st.z + 0.15, k); }, ease.lin);
  H2.setAnim('idle');
  // finalização de primeira (sem pausa para preparar)
  await strike(P, plan, { kickMs: 380 });
  // comemoração coletiva
  const happy = plan.result === 'goal';
  const act = (p) => p.setAnim(happy ? 'celebrate' : (plan.result === 'save' ? 'shrug' : 'sad'));
  [P, H1, H2, H3].forEach(act); if (happy) snd('victory_fanfare', { vol: 0.8 });
  await sleep(2000);
  await Promise.all([H1, H2, H3].map((h) => tween(600, (k) => { h.alpha = 1 - k; }, ease.lin)));
  G.helpers = [];
};

// ------------------------------------------------------------------ orquestrador
G.runPenalty = async function (msg) {
  const { entry, plan } = msg;
  const P = new Player(entry.user, entry.simulated); G.player = P; G.helpers = [];
  resetBall(); G.keeper.rest(); G.hud.idle = false; G.hud.tag = P; Avatars.preload(entry.user);
  P.x = -10; P.z = V.spotZ + 4; P.alpha = 0;
  const st = plan.style && SEQ[plan.style] ? plan.style : 'normal';
  G.audio && G.audio.stopAll();
  try {
    showCard(entry, st === 'galaxy' ? 4200 : 2800);
    if (st !== 'galaxy' && st !== 'lion' && st !== 'minilion') G.hud.showGift(labelOf(st, entry), ...(STYLE_COL[st] || STYLE_COL.rose), 1.6);
    await SEQ[st](P, plan, msg);
    await sleep(500);
    await leave(P);
  } catch (e) {
    if (e !== ABORT) { console.error('Erro na sequência', e); G.net && G.net.send({ t: 'client:error', msg: String(e && e.stack || e).slice(0, 300) }); }
    else return; // abortado externamente: não confirma
  } finally {
    G.extraDraw = null; G.slow = 1; if (G.stadium) { G.stadium.tintHold = false; }
  }
  // limpeza para o próximo
  G.keeper.rest(); resetBall(); G.hud.tag = null; G.player = null; G.helpers = []; G.fx.speedLines(0);
  G.hud.idle = true;
  G.net.sendDone(msg.id);
};
function labelOf(style, entry) { if (entry.source === 'follow') return 'SEGUIDOR!'; return { rose: 'ROSE', heartme: 'HEART ME', fingerheart: 'FINGER HEART', doughnut: 'DOUGHNUT', handheart: 'HAND HEART', tiktok: 'TIKTOK', gg: 'GG' }[style] || ''; }
