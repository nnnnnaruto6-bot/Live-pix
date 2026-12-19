'use strict';
/** main.js — bootstrap do jogo público: layout, loop de render, mensagens do servidor. */
(function () {
  const q = new URLSearchParams(location.search);
  const canvas = document.getElementById('c'); const g = canvas.getContext('2d');
  let layoutPref = q.get('layout') || 'auto'; let layoutNow = null;

  G.S = new Scheduler(); G.slow = 1; G.baseSpeed = 1;
  G.audio = new AudioEngine();
  G.fx = new FX(); G.hud = new HUD(); G.goal = new Goal(); G.ball = new Ball(); G.keeper = new Keeper(); G.player = null; G.helpers = []; G.extraDraw = null;
  G.localResult = (r) => { const s = G.hud.stats; s.shots++; if (r === 'goal') s.goals++; else if (r === 'save') s.saves++; else if (r === 'post') s.posts++; else s.misses++; G.hud.statPulse[r === 'goal' ? 'goals' : r === 'save' ? 'saves' : 'err'] = 0.6; G.hud.statPulse.shots = 0.6; };

  function chooseLayout() {
    let m = layoutPref;
    if (m === 'auto') m = innerHeight >= innerWidth * 0.9 ? 'portrait' : 'landscape';
    if (m !== layoutNow) { layoutNow = m; setLayout(m); canvas.width = V.W; canvas.height = V.H; G.stadium = new Stadium(); G.ball.reset(); }
    // encaixe proporcional (letterbox) mantendo a resolução lógica
    const sc = Math.min(innerWidth / V.W, innerHeight / V.H); canvas.style.width = V.W * sc + 'px'; canvas.style.height = V.H * sc + 'px';
  }
  chooseLayout(); addEventListener('resize', chooseLayout);

  G.audio.preload();
  const unlock = () => G.audio.unlock();
  ['pointerdown', 'keydown', 'touchstart'].forEach((e) => addEventListener(e, unlock, { passive: true }));
  G.audio.unlock();

  // ---------------- rede
  let current = null;
  G.net = new Net('/ws', onMsg, { role: 'game', onStatus: (ok) => { G.hud.connected = ok; if (!ok) { /* mantém a animação atual; o servidor reenvia ao reconectar */ } } });
  function startPenalty(m) {
    if (current) { G.S.abortAll(); }
    current = m; G.baseSpeed = m.speed || 1;
    // sem await no topo para não bloquear: erros são tratados dentro de runPenalty
    G.runPenalty(m).finally(() => { if (current === m) current = null; });
  }
  function onMsg(m) {
    switch (m.t) {
      case 'state': G.hud.setState(m); if (m.config) applyConfig(m.config); break;
      case 'queue': G.hud.queue = { total: m.total, next: m.next }; m.next.forEach((e) => Avatars.preload(e.user)); break;
      case 'queue:join': Avatars.preload(m.entry.user); G.audio.play('queue_waiting_ping'); break;
      case 'notify': Avatars.preload(m.user); G.hud.pushToast(m); break;
      case 'penalty:start': startPenalty(m); break;
      case 'abort': G.S.abortAll(); current = null; resetScene(); break;
      case 'config': applyConfig(m.config); break;
      case 'animation': playAnimation(m.name); break;
      case 'audio:test': G.audio.play(m.name, { force: true }); break;
    }
  }
  G.hud.onToastStart = (t) => { if (t.kind === 'follow') { G.audio.play('follower_star_sparkle'); const x = V.W / 2, y = V.portrait ? 480 : 610; G.fx.stars(x, y, 22); } else G.audio.play('ui_notification_pop'); };
  function applyConfig(c) {
    G.hud.setConfig(c); G.baseSpeed = c.game.animSpeed || 1; G.audio.setConfig(c.audio);
    if (!q.get('layout')) { layoutPref = c.display.layout || 'auto'; chooseLayout(); }
  }
  function resetScene() { G.fx.clear(); G.keeper.rest(); G.ball.reset(); G.player = null; G.helpers = []; G.hud.tag = null; G.hud.idle = true; G.hud.banner = null; G.hud.card = null; G.extraDraw = null; G.stadium.tint = 0; G.stadium.tintHold = false; G.slow = 1; }
  function playAnimation(n) {
    if (n === 'confetti') G.fx.confetti(120);
    else if (n === 'fireworks') for (let i = 0; i < 5; i++) setTimeout(() => G.fx.fireworks(rand(200, V.W - 200), rand(400, 900)), i * 250);
    else if (n === 'wave') { G.stadium.cheer(1); G.stadium.flashBurst(18); G.audio.play('goal_crowd_cheer', { vol: 0.8 }); }
    else if (n === 'galaxy_sky') { G.stadium.tintColor = '#3a1c99'; G.stadium.tint = 1; G.audio.play('galaxy_special_magic'); G.fx.flash('#b39bff', 0.4); }
  }
  // exposto para o painel (preview em iframe) liberar o áudio com o gesto do operador
  window.Game = { audio: G.audio, unlock: () => G.audio.unlock(), G };

  // ---------------- loop
  let last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 60;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.05, (now - last) / 1000); last = now;
    G.S.paused = G.hud.paused; G.S.speed = G.baseSpeed * G.slow;
    G.S.update(dt);
    const sd = G.hud.paused ? 0 : dt * G.baseSpeed;
    G.stadium.update(dt); G.goal.update(sd); G.ball.update(sd); G.keeper.update(sd); G.fx.update(sd); G.hud.update(dt);
    if (G.player) G.player.update(sd); G.helpers.forEach((h) => h.update(sd));
    render();
    if (q.get('debug')) { fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = Math.round(fpsN / fpsAcc); fpsAcc = fpsN = 0; } g.fillStyle = '#0f0'; g.font = '24px monospace'; g.textAlign = 'left'; g.fillText(`fps ${fps} avatars ${Avatars.size()} audio ${G.audio.unlocked ? 'on' : 'bloqueado'}`, 10, V.H - 10); }
  }
  function render() {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, V.W, V.H);
    g.save();
    if (G.fx.shake > 0.1) g.translate(rand(-1, 1) * G.fx.shake, rand(-1, 1) * G.fx.shake);
    G.stadium.drawBack(g); G.stadium.drawTint(g);
    G.goal.drawNet(g);
    const items = [{ z: G.ball.z, d: () => G.ball.draw(g) }, { z: 0, d: () => G.goal.drawFrame(g) }, { z: G.keeper.z, d: () => G.keeper.draw(g) }];
    if (G.player) items.push({ z: G.player.z, d: () => { if (G.player.alpha > 0.01) G.player.draw(g, Avatars.get(G.player.user)); } });
    for (const h of G.helpers) items.push({ z: h.z, d: () => h.alpha > 0.01 && h.draw(g, h.avatarCanvas) });
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.d();
    if (G.extraDraw) G.extraDraw(g);
    G.fx.draw(g);
    g.restore();
    // HUD (sem tremor)
    if (G.player && G.hud.tag) { proj(G.player.x, 0, G.player.z); const top = _p.y - (2.55 * _p.s * G.player.v.scale * G.player.scale) - G.player.jump * _p.s; G.hud.drawTag(g, G.player, _p.x, top - 8); }
    G.hud.draw(g);
  }
  requestAnimationFrame(frame);
  addEventListener('error', (e) => G.net.send({ t: 'client:error', msg: String(e.message) }));
})();
