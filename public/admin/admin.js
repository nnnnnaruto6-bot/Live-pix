'use strict';
(function () {
  const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let S = null, ws = null, authed = false, firstRender = true, giftsDirty = false, giftsDraft = [];
  const STYLES = { normal: 'Normal', rose: 'Rose', heartme: 'Heart Me', tiktok: 'TikTok', fingerheart: 'Finger Heart', doughnut: 'Doughnut', handheart: 'Hand Heart', galaxy: 'Galaxy', minilion: 'Mini Lion', lion: 'Lion', gg: 'GG (tiki-taka)' };
  const ACTS = { none: 'Sem efeito', queue: 'Entrada na fila normal', special: 'Cobrança especial', animation: 'Animação especial', custom: 'Ação personalizada' };
  const ANIMS = { confetti: 'Confete', fireworks: 'Fogos', wave: 'Torcida', galaxy_sky: 'Céu galáxia' };
  const audio = new AudioEngine(); audio.preload();

  // ---- navegação
  const TABS = [['conexao', 'Conexão'], ['presentes', 'Presentes'], ['seguidores', 'Seguidores'], ['jogo', 'Jogo'], ['audio', 'Áudio'], ['stats', 'Estatísticas'], ['testes', 'Testes']];
  $('#nav').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('');
  function tab(k) { $$('.tab').forEach((e) => e.classList.toggle('on', e.id === 't-' + k)); $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === k)); try { sessionStorage.setItem('tab', k); } catch (_) {} }
  $('#nav').onclick = (e) => { if (e.target.dataset.t) tab(e.target.dataset.t); };
  tab((() => { try { return sessionStorage.getItem('tab'); } catch (_) { return null; } })() || 'conexao');
  $('#linkBox').textContent = location.origin + '/';

  // ---- login / ws
  const saved = (() => { try { return sessionStorage.getItem('tok'); } catch (_) { return null; } })();
  function connect(tok) {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws/admin');
    ws.onopen = () => { $('#hConn').textContent = 'servidor: conectado'; $('#hConn').className = 'pill ok'; ws.send(JSON.stringify({ t: 'auth', token: tok })); };
    ws.onmessage = (e) => { const m = JSON.parse(e.data); onMsg(m, tok); };
    ws.onclose = () => { $('#hConn').textContent = 'servidor: reconectando…'; $('#hConn').className = 'pill bad'; if (authed) setTimeout(() => connect(tok), 2000); };
  }
  function onMsg(m, tok) {
    if (m.t === 'auth:ok') { authed = true; try { sessionStorage.setItem('tok', tok); } catch (_) {} $('#login').style.display = 'none'; }
    else if (m.t === 'auth:fail') { authed = false; $('#lerr').textContent = m.reason; $('#login').style.display = 'flex'; try { sessionStorage.removeItem('tok'); } catch (_) {} }
    else if (m.t === 'admin:state') { S = m; render(); }
    else if (m.t === 'toast') toast(m.msg);
  }
  $('#go').onclick = () => connect($('#tok').value);
  $('#tok').onkeydown = (e) => { if (e.key === 'Enter') $('#go').click(); };
  if (saved) connect(saved);
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }
  const cfgPatch = (patch) => send({ t: 'config', patch });

  // ---- áudio local + preview
  function unlockAll() { audio.unlock(); try { const w = $('#prev').contentWindow; w.Game && w.Game.unlock(); } catch (_) {} }
  $('#bAudioOn').onclick = () => { unlockAll(); toast('Áudio liberado.'); };
  document.addEventListener('pointerdown', unlockAll, { once: true });

  // ---- render
  function render() {
    const c = S.fullConfig;
    $('#hTik').textContent = 'TikTok: ' + S.provider.state; $('#hTik').className = 'pill ' + (S.provider.state === 'connected' ? 'ok' : S.provider.state === 'error' ? 'bad' : 'warn');
    $('#hGame').textContent = 'jogo aberto: ' + S.provider.gameClients; $('#hQ').textContent = 'fila: ' + S.queue.total;
    $('#bPause').textContent = c.game.paused ? '▶ Retomar' : '⏸ Pausar';
    const p = S.provider;
    $('#provInfo').innerHTML = `Estado: <b class="${p.state === 'connected' ? 'ok' : p.state === 'error' ? 'bad' : 'warn'}">${esc(p.state)}</b> — ${esc(p.detail)}<br>Conta: @${esc(p.username || '(não definida)')} · eventos recebidos: ${p.events} · último: ${p.lastEventAt ? new Date(p.lastEventAt).toLocaleTimeString() : '—'}<br>Chave Euler: ${p.hasEulerKey ? 'configurada' : 'não configurada (limite gratuito)'} · Webhook externo: ${p.webhook ? 'ativo' : 'desligado'} · Testes: ${p.allowTest ? 'permitidos' : 'bloqueados'}`;
    if (firstRender || document.activeElement !== $('#tkUser')) if (!$('#tkUser').value) $('#tkUser').value = p.username || '';
    $('#evTable').innerHTML = '<tr><th>Hora</th><th>Tipo</th><th>Usuário</th><th>Presente</th><th>Resultado</th></tr>' + S.events.map((e) => `<tr><td>${new Date(e.t).toLocaleTimeString()}</td><td>${e.type}${e.simulated ? ' <span class="sim">SIMULADO</span>' : ''}</td><td>@${esc(e.user)}</td><td>${esc(e.gift || '')}</td><td class="${e.outcome === 'ok' ? 'ok' : 'warn'}">${esc(e.outcome)}</td></tr>`).join('');
    $('#unkTable').innerHTML = S.unknownGifts.length ? '<tr><th>Nome</th><th>ID</th><th>Qtd</th><th>Mapear para</th></tr>' + S.unknownGifts.map((u, i) => `<tr><td>${esc(u.name || '?')}</td><td>${esc(u.giftId ?? '')}</td><td>${u.count}</td><td><select data-unk="${i}">${S.giftsList.map((g) => `<option value="${g.id}">${esc(g.label)}</option>`).join('')}</select> <button class="b" data-map="${i}">mapear</button></td></tr>`).join('') : '<tr><td class="small">nenhum</td></tr>';
    $('#logs').innerHTML = S.logs.slice().reverse().map((l) => `<div class="${l.level === 'error' ? 'bad' : l.level === 'warn' ? 'warn' : ''}">${new Date(l.t).toLocaleTimeString()} ${l.level} ${esc(l.msg)}</div>`).join('');
    $('#qTable').innerHTML = '<tr><th>#</th><th>Usuário</th><th>Origem</th><th>Estilo</th></tr>' + S.fullQueue.map((e, i) => `<tr><td>${i + 1}</td><td>@${esc(e.user.uniqueId)} ${e.simulated ? '<span class="sim">SIM</span>' : ''}</td><td>${e.source === 'follow' ? 'seguidor' : esc(e.gift)}</td><td>${esc(STYLES[e.style] || e.style)}</td></tr>`).join('') + (S.queue.total > 60 ? `<tr><td colspan=4 class="small">… +${S.queue.total - 60}</td></tr>` : '');
    $('#cur').innerHTML = S.current ? `@${esc(S.current.entry.user.uniqueId)} — ${esc(STYLES[S.current.entry.style])}<br>chute: ${S.current.plan.kickType} · resultado planejado: <b>${S.current.plan.result}</b>` : 'nenhuma';
    const st = S.stats; $('#stats').innerHTML = [['Cobranças', st.shots], ['Gols', st.goals], ['Defesas', st.saves], ['Trave', st.posts], ['Fora', st.misses], ['Participantes', S.participants]].map(([l, v]) => `<div class="pill" style="font-size:14px">${l}: <b>${v}</b></div>`).join('');
    const rn = { goal: 'GOL', save: 'defesa', post: 'trave', miss: 'fora' };
    $('#histTable').innerHTML = '<tr><th>Hora</th><th>Usuário</th><th>Origem</th><th>Chute</th><th>Resultado</th></tr>' + S.historyFull.map((h) => `<tr><td>${new Date(h.t).toLocaleTimeString()}</td><td>@${esc(h.user)} ${h.simulated ? '<span class="sim">SIM</span>' : ''}</td><td>${esc(h.gift || '')}</td><td>${esc(h.kick)}</td><td>${rn[h.result]}</td></tr>`).join('');
    audioStatus();
    if (firstRender) { initForms(); firstRender = false; }
    if (!giftsDirty) { giftsDraft = JSON.parse(JSON.stringify(S.giftsList)); renderGifts(); }
  }

  function initForms() {
    const c = S.fullConfig;
    $('#fEnabled').checked = c.followers.enabled; $('#fOnce').checked = c.followers.onePerSession;
    $('#gDiff').value = c.game.difficulty; $('#pGoal').value = c.game.probabilities.goal; $('#pSave').value = c.game.probabilities.save; $('#pPost').value = c.game.probabilities.post; $('#pMiss').value = c.game.probabilities.miss;
    $('#gSpeed').value = c.game.animSpeed; $('#gGap').value = c.game.gapMs; $('#qMode').value = c.queue.entriesPerGift; $('#qMax').value = c.queue.maxEntriesPerEvent; $('#dLayout').value = c.display.layout; $('#gTitle').value = c.game.stationTitle; $('#gIdle').value = c.game.idleMessage;
    $('#aMaster').value = c.audio.master; $('#aMute').checked = c.audio.muted; $('#aMax').value = c.audio.maxSimultaneous;
    buildAudioTable(); buildGiftTests(); labels();
  }
  const DN = ['', 'Iniciante', 'Amador', 'Profissional', 'Mundial', 'Lenda'];
  function labels() { $('#gDiffL').textContent = DN[$('#gDiff').value]; $('#gSpeedL').textContent = $('#gSpeed').value + '×'; const w = ['pGoal', 'pSave', 'pPost', 'pMiss'].map((i) => +$('#' + i).value || 0); const t = w.reduce((a, b) => a + b, 0) || 1; $('#pPct').textContent = `Proporção base: gol ${(w[0] / t * 100).toFixed(0)}% · defesa ${(w[1] / t * 100).toFixed(0)}% · trave ${(w[2] / t * 100).toFixed(0)}% · fora ${(w[3] / t * 100).toFixed(0)}% (antes de dificuldade/bônus)`; }
  ['gDiff', 'gSpeed', 'pGoal', 'pSave', 'pPost', 'pMiss'].forEach((i) => $('#' + i).addEventListener('input', labels));

  // ---- presentes
  function renderGifts() {
    $('#giftTable').innerHTML = '<tr><th>On</th><th>Nome exibido</th><th>Nomes no TikTok (vírgula)</th><th>IDs</th><th>Ação</th><th>Estilo</th><th>Animação</th><th>+fila</th><th>Bônus gol</th><th></th></tr>' + giftsDraft.map((g, i) => `<tr data-i="${i}">
      <td><input type="checkbox" data-f="enabled" ${g.enabled ? 'checked' : ''}></td>
      <td><input type="text" data-f="label" value="${esc(g.label)}" style="width:110px"></td>
      <td><input type="text" data-f="names" value="${esc(g.names.join(', '))}" style="width:140px"></td>
      <td><input type="text" data-f="giftIds" value="${esc(g.giftIds.join(', '))}" style="width:80px"></td>
      <td><select data-f="action">${Object.entries(ACTS).map(([k, l]) => `<option value="${k}" ${g.action === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><select data-f="style">${Object.entries(STYLES).map(([k, l]) => `<option value="${k}" ${g.style === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><select data-f="animation">${Object.entries(ANIMS).map(([k, l]) => `<option value="${k}" ${g.animation === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><input type="checkbox" data-f="alsoQueue" ${g.alsoQueue ? 'checked' : ''}></td>
      <td><input type="number" data-f="goalBoost" step="0.05" min="0.1" max="5" value="${g.goalBoost}" style="width:64px"></td>
      <td><button class="b" data-gt="${i}">Testar</button> <button class="b d" data-gd="${i}">✕</button></td></tr>`).join('');
  }
  $('#giftTable').addEventListener('input', (e) => {
    const tr = e.target.closest('tr'); if (!tr || !e.target.dataset.f) return; giftsDirty = true; const g = giftsDraft[+tr.dataset.i]; const f = e.target.dataset.f;
    if (e.target.type === 'checkbox') g[f] = e.target.checked; else if (f === 'names') g.names = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); else if (f === 'giftIds') g.giftIds = e.target.value.split(',').map((s) => parseInt(s, 10)).filter(Number.isFinite); else if (f === 'goalBoost') g[f] = +e.target.value; else g[f] = e.target.value;
  });
  $('#giftTable').addEventListener('click', (e) => {
    if (e.target.dataset.gt != null) { const g = giftsDraft[+e.target.dataset.gt]; send({ t: 'test', kind: 'gift', gift: g.names[0] || g.label }); }
    if (e.target.dataset.gd != null) { giftsDraft.splice(+e.target.dataset.gd, 1); giftsDirty = true; renderGifts(); }
  });
  $('#bAddGift').onclick = () => { giftsDraft.push({ id: 'g' + Date.now().toString(36), label: 'Novo', names: [], giftIds: [], enabled: false, action: 'none', style: 'normal', animation: 'confetti', alsoQueue: false, goalBoost: 1 }); giftsDirty = true; renderGifts(); };
  $('#bSaveGifts').onclick = () => { cfgPatch({ gifts: giftsDraft }); giftsDirty = false; };
  $('#unkTable').addEventListener('click', (e) => {
    if (e.target.dataset.map == null) return; const i = +e.target.dataset.map; const u = S.unknownGifts[i]; const sel = document.querySelector(`[data-unk="${i}"]`).value;
    const g = giftsDraft.find((x) => x.id === sel); if (!g) return; if (u.name && !g.names.includes(u.name)) g.names.push(u.name); if (u.giftId != null && !g.giftIds.includes(+u.giftId)) g.giftIds.push(+u.giftId);
    cfgPatch({ gifts: giftsDraft }); giftsDirty = false; toast('Presente mapeado.');
  });
  function buildGiftTests() { $('#giftTests').innerHTML = '<button class="b" data-test=\'{"kind":"follow"}\'>Novo seguidor</button>' + S.giftsList.filter((g) => g.names[0]).map((g) => `<button class="b" data-test='${JSON.stringify({ kind: 'gift', gift: g.names[0] })}'>${esc(g.label)}</button>`).join(''); }

  // ---- áudio
  function buildAudioTable() {
    const vols = S.fullConfig.audio.volumes;
    $('#audTable').innerHTML = '<tr><th>Som</th><th>Arquivo</th><th>Prio</th><th>Volume</th><th></th><th>Status</th></tr>' + Object.entries(SOUND_DEFS).map(([k, d]) => `<tr><td>${esc(d.label)}</td><td class="small">${d.file}</td><td>${d.prio}</td><td><input type="range" min="0" max="1.5" step="0.05" data-v="${k}" value="${vols[k] ?? 1}"></td><td><button class="b" data-ta="${k}">▶ Testar</button> <button class="b" data-tg="${k}" title="tocar no jogo">▶ jogo</button></td><td id="as-${k}" class="small">…</td></tr>`).join('');
  }
  function audioStatus() { $('#audState').textContent = audio.unlocked ? '✔ áudio liberado' : '⚠ áudio bloqueado até o clique'; for (const [k, st] of Object.entries(audio.status)) { const el = document.getElementById('as-' + k); if (el) { el.textContent = st.state === 'ok' ? '✔ ' + st.dur.toFixed(2) + 's' : st.state === 'error' ? '✖ ' + st.error : '…'; el.className = 'small ' + (st.state === 'ok' ? 'ok' : st.state === 'error' ? 'bad' : ''); } } }
  audio.onChange = audioStatus;
  function applyLocalAudio() { audio.setConfig({ master: +$('#aMaster').value, muted: false, maxSimultaneous: +$('#aMax').value, volumes: collectVols() }); }
  const collectVols = () => Object.fromEntries($$('[data-v]').map((e) => [e.dataset.v, +e.value]));
  $('#audTable').addEventListener('click', (e) => { if (e.target.dataset.ta) { unlockAll(); applyLocalAudio(); audio.play(e.target.dataset.ta, { force: true }); } if (e.target.dataset.tg) send({ t: 'audio:test', name: e.target.dataset.tg }); });
  $('#bSaveAudio').onclick = () => cfgPatch({ audio: { master: +$('#aMaster').value, muted: $('#aMute').checked, maxSimultaneous: +$('#aMax').value, volumes: collectVols() } });
  $('#aMute').onchange = () => cfgPatch({ audio: { muted: $('#aMute').checked } });
  $('#bTestAll').onclick = async () => { unlockAll(); applyLocalAudio(); for (const k of Object.keys(SOUND_DEFS)) { audio.play(k, { force: true }); await new Promise((r) => setTimeout(r, Math.max(450, (audio.buffers[k]?.duration || 0.4) * 1000 + 120))); } };

  // ---- ações
  $('#bPause').onclick = $('#bPause2').onclick = () => send({ t: S.fullConfig.game.paused ? 'resume' : 'pause' });
  const conf = (m, o) => { if (confirm(m)) send(o); };
  $('#bSkip').onclick = () => send({ t: 'skip' });
  $('#bClear').onclick = () => conf('Limpar a fila inteira?', { t: 'clearQueue' });
  $('#bResetStats').onclick = () => conf('Reiniciar estatísticas e histórico?', { t: 'resetStats' });
  $('#bRestart').onclick = () => conf('Reiniciar a partida (fila + estatísticas)?', { t: 'restart' });
  $('#bRecon').onclick = () => send({ t: 'provider:reconnect', username: $('#tkUser').value.trim() });
  $('#bStop').onclick = () => send({ t: 'provider:stop' });
  $('#bSaveFol').onclick = () => cfgPatch({ followers: { enabled: $('#fEnabled').checked, onePerSession: $('#fOnce').checked } });
  $('#bSaveGame').onclick = () => cfgPatch({ game: { difficulty: +$('#gDiff').value, probabilities: { goal: +$('#pGoal').value, save: +$('#pSave').value, post: +$('#pPost').value, miss: +$('#pMiss').value }, animSpeed: +$('#gSpeed').value, gapMs: +$('#gGap').value, stationTitle: $('#gTitle').value, idleMessage: $('#gIdle').value }, queue: { entriesPerGift: $('#qMode').value, maxEntriesPerEvent: +$('#qMax').value }, display: { layout: $('#dLayout').value } });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-test]'); if (t) { unlockAll(); send({ t: 'test', ...JSON.parse(t.dataset.test) }); }
    const p = e.target.closest('[data-prev]'); if (p) { unlockAll(); send({ t: 'game:preview', name: p.dataset.prev }); }
  });
})();
