'use strict';
/**
 * Gerador de eventos SIMULADOS (modo de teste). Todo evento sai marcado com `simulated: true`,
 * e o jogo mostra a etiqueta "TESTE" no participante — nunca é confundido com evento real.
 */
const crypto = require('crypto');

const NAMES = ['ana_gol', 'bruno10', 'carol.fc', 'dudu_craque', 'fe.santos', 'gabi_live', 'hugo7', 'isa_tiktok', 'joao_pe', 'kaka_bola', 'lu.maravilha', 'maria_gol', 'nando_9', 'pri.star', 'rafa_cdn', 'thi_goleiro'];
let n = 0;

function fakeUser(name) {
  const base = name || NAMES[(n++ + crypto.randomInt(0, NAMES.length)) % NAMES.length];
  return { id: 'sim_' + base, uniqueId: base, nickname: base.toUpperCase(), avatarUrl: null };
}

function makeEvent(kind, opts = {}) {
  const user = fakeUser(opts.name);
  const id = 'sim:' + crypto.randomBytes(6).toString('hex');
  if (kind === 'follow') return { id, type: 'follow', user, ts: Date.now(), simulated: true, force: opts.force, forceKick: opts.forceKick };
  return { id, type: 'gift', user, gift: { id: null, name: opts.giftName || 'Rose', count: opts.count || 1 }, ts: Date.now(), simulated: true, force: opts.force, forceKick: opts.forceKick };
}

module.exports = { makeEvent, NAMES };
