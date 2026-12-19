'use strict';
/**
 * IA DO PÊNALTI — decide cobrança + goleiro.
 *
 * Como funciona (honesto: NÃO é machine learning; é um modelo de decisão probabilístico):
 *  1. O resultado (gol / defesa / trave / fora) é sorteado com pesos configuráveis no painel, ajustados por
 *     - dificuldade do goleiro (multiplica o peso de defesa),
 *     - bônus do presente (goalBoost),
 *     - anti-sequência: se os últimos resultados forem iguais, o peso daquele resultado é reduzido,
 *     - aleatoriedade criptográfica (crypto.randomInt) → imprevisível.
 *  2. O cobrador "escolhe" o canto compatível com o tipo de chute e com o resultado sorteado.
 *  3. O goleiro "lê" o chute: decide direção, tempo de reação e alcance (reachFrac). Em defesas ele chega à bola;
 *     em gols ele pula para o lado errado, fica parado ou chega tarde. Tudo coerente com a física animada no front-end.
 * O servidor é a autoridade do resultado; o navegador apenas anima o plano recebido.
 */
const crypto = require('crypto');

const rnd = (a = 0, b = 1) => a + (crypto.randomInt(0, 1e9) / 1e9) * (b - a);
const pick = (arr) => arr[crypto.randomInt(0, arr.length)];
const sign = () => (crypto.randomInt(0, 2) ? 1 : -1);
const wpick = (items) => { // items: [[valor, peso]...]
  const tot = items.reduce((s, [, w]) => s + w, 0);
  let r = rnd(0, tot);
  for (const [v, w] of items) { if ((r -= w) <= 0) return v; }
  return items[items.length - 1][0];
};

const DIFF_SAVE_MULT = [0, 0.55, 0.8, 1.0, 1.3, 1.7]; // índice = dificuldade 1..5
const DIFF_NAMES = ['', 'Iniciante', 'Amador', 'Profissional', 'Mundial', 'Lenda'];

const STYLE_KICKS = {
  normal: [['rasteiro', 3], ['colocado', 3], ['alto', 2], ['canto', 2], ['forte', 2], ['cavadinha', 0.5]],
  rose: [['rasteiro', 3], ['colocado', 3], ['alto', 2], ['canto', 2], ['forte', 2], ['cavadinha', 0.5]],
  heartme: [['colocado', 1]],
  tiktok: [['forte', 1]],
  fingerheart: [['colocado', 2], ['efeito', 2], ['alto', 1]],
  doughnut: [['efeito', 3], ['cavadinha', 1]],
  handheart: [['colocado', 2], ['canto', 2]],
  galaxy: [['efeito', 1]],
  minilion: [['forte', 1]],
  lion: [['forte', 2], ['canto', 1]],
  gg: [['colocado', 2], ['rasteiro', 2]],
};

const BASE_MS = { rasteiro: 800, colocado: 720, forte: 470, alto: 720, canto: 700, cavadinha: 1100, efeito: 900 };

/** Sorteia o resultado. */
function rollResult(cfg, goalBoost, history, forced) {
  if (forced && ['goal', 'save', 'post', 'miss'].includes(forced)) return forced;
  const p = cfg.game.probabilities;
  const w = {
    goal: Math.max(0, p.goal) * (goalBoost || 1),
    save: Math.max(0, p.save) * DIFF_SAVE_MULT[cfg.game.difficulty || 3],
    post: Math.max(0, p.post),
    miss: Math.max(0, p.miss),
  };
  // anti-sequência: evita "gol, gol, gol, gol..." ou "defendeu x4" sem ser previsível
  const last = history.slice(-3).map((h) => h.result);
  if (last.length === 3 && last.every((r) => r === last[0])) w[last[0]] *= 0.35;
  const tot = w.goal + w.save + w.post + w.miss;
  if (tot <= 0) return 'goal';
  return wpick(Object.entries(w));
}

/** Cria o plano completo da cobrança. */
function planPenalty({ style = 'normal', goalBoost = 1, forced = null, forcedKick = null }, cfg, history) {
  const result = rollResult(cfg, goalBoost, history, forced);
  const kickType = forcedKick || wpick(STYLE_KICKS[style] || STYLE_KICKS.normal);
  const side = sign();
  let x, y, curve = 0, arc = 0.15;
  const power = { forte: 1, rasteiro: 0.6, colocado: 0.65, alto: 0.7, canto: 0.8, cavadinha: 0.3, efeito: 0.75 }[kickType] * rnd(0.92, 1.0);

  // 1) alvo "natural" do tipo de chute para um gol
  switch (kickType) {
    case 'rasteiro': x = side * rnd(1.2, 3.2); y = rnd(0.2, 0.5); arc = 0; break;
    case 'colocado': x = side * rnd(2.0, 3.3); y = rnd(0.45, 1.2); arc = 0.25; break;
    case 'forte': x = side * rnd(0.8, 3.3); y = rnd(0.5, 1.9); arc = 0.35; break;
    case 'alto': x = side * rnd(0.8, 3.2); y = rnd(1.8, 2.25); arc = 0.9; break;
    case 'canto': x = side * rnd(3.0, 3.45); y = pick([rnd(0.25, 0.7), rnd(1.9, 2.25)]); arc = 0.4; break;
    case 'cavadinha': x = rnd(-0.35, 0.35); y = rnd(1.1, 1.7); arc = 1.9; break;
    case 'efeito': x = side * rnd(1.6, 3.2); y = rnd(0.5, 1.8); curve = -side * rnd(1.0, 1.8); arc = 0.5; break;
    default: x = side * 2; y = 1; break;
  }
  const keeper = { mode: 'dive', dir: 0, reachFrac: 1, reactMs: Math.round(rnd(90, 230)), hard: false, kind: 'simple' };
  let post = null, missKind = null;

  if (result === 'save') {
    if (kickType === 'cavadinha') { // goleiro espera e pega
      x = rnd(-0.5, 0.5); y = rnd(1.0, 1.5); keeper.mode = 'catch'; keeper.dir = 0; keeper.kind = 'simple';
    } else {
      // defesa tem que estar ao alcance (cantos extremos exigem defesa difícil)
      const hardish = Math.abs(x) > 2.0 || y > 1.6 || (y < 0.4 && Math.abs(x) > 1.4);
      x = Math.max(-3.2, Math.min(3.2, x)); y = Math.max(0.25, Math.min(2.1, y));
      keeper.dir = Math.abs(x) < 0.5 ? 0 : Math.sign(x); // bola no meio: goleiro quase não precisa pular
      keeper.mode = Math.abs(x) < 0.5 && y < 1.3 ? 'catch' : 'dive';
      keeper.hard = hardish; keeper.kind = hardish ? 'hard' : 'simple';
      if (hardish && keeper.mode === 'catch') keeper.mode = 'dive';
    }
  } else if (result === 'goal') {
    const how = wpick([['wrong', 5], ['late', 3], ['stay', 1.5]]);
    if (kickType === 'cavadinha') { keeper.mode = 'dive'; keeper.dir = sign(); keeper.reachFrac = 1; keeper.reactMs = 60; x = rnd(-0.3, 0.3); keeper.wrongWay = true; }
    else if (how === 'wrong' && Math.abs(x) > 0.8) { keeper.dir = -Math.sign(x); keeper.wrongWay = true; }
    else if (how === 'stay') { keeper.mode = 'stay'; keeper.dir = 0; keeper.reactMs = 400; if (Math.abs(x) < 1.5) x = Math.sign(x || 1) * rnd(1.8, 3.1); }
    else { // chega tarde: dá "quase"
      if (Math.abs(x) < 2.0) x = Math.sign(x || 1) * rnd(2.3, 3.2);
      keeper.dir = Math.sign(x); keeper.reachFrac = rnd(0.55, 0.78);
    }
  } else if (result === 'post') {
    post = pick(['left', 'right', 'bar']);
    if (post === 'left') { x = -3.66; y = rnd(0.5, 2.0); } else if (post === 'right') { x = 3.66; y = rnd(0.5, 2.0); } else { x = rnd(-2.6, 2.6); y = 2.44; }
    if (kickType === 'cavadinha') { x = rnd(-0.3, 0.3); y = 2.44; post = 'bar'; }
    keeper.dir = Math.sign(x) || sign(); keeper.reachFrac = rnd(0.7, 0.9); if (post === 'bar') keeper.reachFrac = 0.8;
  } else { // miss
    missKind = pick(['wide', 'wide', 'over']);
    if (missKind === 'wide') { x = (Math.sign(x) || side) * rnd(4.2, 6.0); y = rnd(0.4, 2.2); } else { x = rnd(-3.4, 3.4); y = rnd(2.9, 4.2); }
    if (kickType === 'cavadinha') { missKind = 'over'; x = rnd(-0.8, 0.8); y = rnd(3.0, 4.0); }
    keeper.mode = pick(['stay', 'dive']); keeper.dir = Math.sign(x) || sign(); keeper.reachFrac = rnd(0.35, 0.6);
  }
  // efeito: a trajetória é curva mas termina no alvo (curve é um desvio central máximo)
  if (kickType !== 'efeito') curve = rnd(-0.12, 0.12);

  return {
    style, kickType, result,
    power: +power.toFixed(2),
    flightMs: Math.round(BASE_MS[kickType] * rnd(0.92, 1.08)),
    curve: +curve.toFixed(2), arc: +arc.toFixed(2),
    target: { x: +x.toFixed(2), y: +y.toFixed(2) },
    post, missKind,
    keeper,
    saveKind: result === 'save' ? keeper.kind : null,
    difficultyName: DIFF_NAMES[cfg.game.difficulty || 3],
  };
}

module.exports = { planPenalty, DIFF_NAMES };
