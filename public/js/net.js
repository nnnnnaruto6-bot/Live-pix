'use strict';
/** net.js — cliente WebSocket com reconexão automática (backoff) e reenvio de "cobrança concluída". */
class Net {
  constructor(path, onMsg, { role = 'game', onStatus } = {}) {
    this.path = path; this.onMsg = onMsg; this.role = role; this.onStatus = onStatus || (() => {}); this.ws = null; this.tries = 0; this.pendingDone = new Set(); this.open = false; this.connect();
  }
  connect() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    let ws; try { ws = new WebSocket(proto + location.host + this.path); } catch (_) { return this.retry(); }
    this.ws = ws;
    ws.onopen = () => { this.tries = 0; this.open = true; this.onStatus(true); this.onOpen && this.onOpen(); if (this.role) this.send({ t: 'hello', role: this.role }); for (const id of this.pendingDone) this.send({ t: 'penalty:done', id }); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } try { this.onMsg(m); } catch (err) { console.error(err); } };
    ws.onclose = () => { this.open = false; this.onStatus(false); this.retry(); };
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
  }
  retry() { this.tries++; setTimeout(() => this.connect(), Math.min(10000, 500 * 2 ** Math.min(this.tries, 5))); }
  send(o) { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(o)); return true; } return false; }
  sendDone(id) { this.pendingDone.add(id); this.send({ t: 'penalty:done', id }); setTimeout(() => this.pendingDone.delete(id), 60000); }
}
window.Net = Net;
