'use strict';
/**
 * audio.js — motor de áudio (Web Audio API) usado pelo jogo E pelo painel.
 *  - Usa SOMENTE os 18 WAV do pacote fornecido (public/assets/audio).
 *  - Pré-carregamento com tratamento de falha (se um arquivo falhar, o jogo segue sem ele).
 *  - Volume geral + individual, mute, limite de sons simultâneos e PRIORIDADE (som de prioridade maior
 *    pode "roubar" a vaga de um de prioridade menor quando o limite é atingido).
 *  - Respeita a política de autoplay: `unlock()` deve ser chamado após um gesto do usuário (clique).
 */
const SOUND_DEFS = {
  ui_notification_pop: { file: '01_ui_notification_pop.wav', prio: 2, label: 'Notificação (pop)' },
  follower_star_sparkle: { file: '02_follower_star_sparkle.wav', prio: 3, label: 'Seguidor (estrelinhas)' },
  player_entrance: { file: '03_player_entrance.wav', prio: 3, label: 'Entrada do jogador' },
  referee_whistle: { file: '04_referee_whistle.wav', prio: 4, label: 'Apito do árbitro' },
  runup_footsteps: { file: '05_runup_footsteps.wav', prio: 3, label: 'Passos da corrida' },
  ball_kick: { file: '06_ball_kick.wav', prio: 5, label: 'Chute na bola' },
  ball_flight_whoosh: { file: '07_ball_flight_whoosh.wav', prio: 3, label: 'Bola no ar (whoosh)' },
  goal_net_rattle: { file: '08_goal_net_rattle.wav', prio: 4, label: 'Bola na rede' },
  goal_crowd_cheer: { file: '09_goal_crowd_cheer.wav', prio: 4, label: 'Torcida: gol' },
  crowd_anticipation: { file: '10_crowd_anticipation.wav', prio: 1, label: 'Torcida: expectativa' },
  goalkeeper_save: { file: '11_goalkeeper_save.wav', prio: 5, label: 'Defesa do goleiro' },
  miss_reaction: { file: '12_miss_reaction.wav', prio: 4, label: 'Reação: errou/defendeu' },
  galaxy_special_magic: { file: '13_galaxy_special_magic.wav', prio: 4, label: 'Galaxy (mágico)' },
  tiki_taka_passes: { file: '14_tiki_taka_passes.wav', prio: 3, label: 'Tiki-taka (passes)' },
  special_shot_power: { file: '15_special_shot_power.wav', prio: 5, label: 'Chute especial (poder)' },
  player_celebration: { file: '16_player_celebration.wav', prio: 3, label: 'Comemoração' },
  queue_waiting_ping: { file: '17_queue_waiting_ping.wav', prio: 2, label: 'Entrada na fila (ping)' },
  victory_fanfare: { file: '18_victory_fanfare.wav', prio: 4, label: 'Fanfarra de vitória' },
};

class AudioEngine {
  constructor(base = '/assets/audio/') {
    this.base = base;
    this.ctx = null;
    this.buffers = {};
    this.status = {}; // nome -> {state:'pending'|'ok'|'error', dur, error}
    this.active = []; // vozes ativas
    this.last = {};   // anti-spam por som
    this.cfg = { master: 0.9, muted: false, maxSimultaneous: 6, volumes: {} };
    this.unlocked = false;
    this.onChange = null;
    for (const k of Object.keys(SOUND_DEFS)) this.status[k] = { state: 'pending' };
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      // compressor evita distorção quando vários sons tocam juntos
      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.ratio.value = 6;
      this.master.connect(this.comp); this.comp.connect(this.ctx.destination);
      this.unlocked = this.ctx.state === 'running';
      this.ctx.onstatechange = () => { this.unlocked = this.ctx.state === 'running'; this.onChange && this.onChange(); };
    } catch (e) { console.warn('WebAudio indisponível', e); }
  }

  setConfig(c) {
    if (!c) return;
    this.cfg = { ...this.cfg, ...c, volumes: { ...(c.volumes || {}) } };
    if (this.master) this.master.gain.value = this.cfg.muted ? 0 : this.cfg.master;
  }

  /** Pré-carrega todos os arquivos (em paralelo). Falhas não interrompem. */
  async preload() {
    if (!this.ctx) return;
    await Promise.all(Object.entries(SOUND_DEFS).map(async ([name, d]) => {
      try {
        const r = await fetch(this.base + d.file);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const buf = await this.ctx.decodeAudioData(await r.arrayBuffer());
        this.buffers[name] = buf;
        this.status[name] = { state: 'ok', dur: buf.duration };
      } catch (e) { this.status[name] = { state: 'error', error: String(e.message || e) }; console.warn('Áudio falhou:', name, e); }
    }));
    this.onChange && this.onChange();
  }

  /** Chamar dentro de um gesto do usuário (clique) para liberar o áudio. */
  async unlock() {
    if (!this.ctx) return false;
    try { await this.ctx.resume(); } catch (_) {}
    this.unlocked = this.ctx.state === 'running';
    this.onChange && this.onChange();
    return this.unlocked;
  }

  /**
   * Toca um som. opts: {vol, rate, delay(s), force(ignora mute p/ teste)}
   * Retorna a voz ou null (sem buffer, silenciado, bloqueado ou sem vaga).
   */
  play(name, opts = {}) {
    const def = SOUND_DEFS[name], buf = this.buffers[name];
    if (!this.ctx || !def || !buf) return null;
    if (this.ctx.state !== 'running') { this.ctx.resume().catch(() => {}); if (this.ctx.state !== 'running') return null; }
    if (this.cfg.muted && !opts.force) return null;
    const now = this.ctx.currentTime;
    if (this.last[name] && now - this.last[name] < 0.06) return null; // evita "metralhadora" do mesmo som
    // limpa vozes terminadas
    this.active = this.active.filter((v) => v.end > now);
    if (this.active.length >= this.cfg.maxSimultaneous) {
      // procura voz de prioridade menor (ou igual e mais antiga) para ceder lugar
      let victim = null;
      for (const v of this.active) if (v.prio < def.prio || (v.prio === def.prio && !victim)) if (!victim || v.prio < victim.prio) victim = v;
      if (!victim || victim.prio > def.prio) return null;
      this.stopVoice(victim);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate || 1;
    const g = this.ctx.createGain();
    const indiv = this.cfg.volumes[name] != null ? this.cfg.volumes[name] : 1;
    g.gain.value = (opts.vol != null ? opts.vol : 1) * indiv;
    src.connect(g); g.connect(this.master);
    const start = now + (opts.delay || 0);
    src.start(start);
    const voice = { name, prio: def.prio, src, g, end: start + buf.duration / (opts.rate || 1) };
    this.active.push(voice);
    this.last[name] = now;
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (_) {} };
    return voice;
  }

  stopVoice(v, fade = 0.05) {
    try { v.g.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3); v.src.stop(this.ctx.currentTime + fade); } catch (_) {}
    this.active = this.active.filter((x) => x !== v);
  }
  stopAll() { for (const v of [...this.active]) this.stopVoice(v, 0.03); }
}

if (typeof window !== 'undefined') Object.assign(window, { AudioEngine, SOUND_DEFS });
