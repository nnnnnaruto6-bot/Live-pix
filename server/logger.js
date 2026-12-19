'use strict';
/** Logger simples: console + buffer circular (exibido no painel admin). */
const ring = [];
const MAX = 400;
const listeners = new Set();

function log(level, msg, extra) {
  const e = { t: Date.now(), level, msg: String(msg), extra: extra === undefined ? undefined : safe(extra) };
  ring.push(e);
  if (ring.length > MAX) ring.shift();
  const line = `[${new Date(e.t).toISOString()}] ${level.toUpperCase()} ${e.msg}` + (e.extra ? ' ' + JSON.stringify(e.extra) : '');
  (level === 'error' ? console.error : console.log)(line);
  for (const l of listeners) { try { l(e); } catch (_) {} }
}
function safe(x) { try { return JSON.parse(JSON.stringify(x)); } catch (_) { return String(x); } }

module.exports = {
  info: (m, x) => log('info', m, x),
  warn: (m, x) => log('warn', m, x),
  error: (m, x) => log('error', m, x),
  recent: () => ring.slice(),
  onLog: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
