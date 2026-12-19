'use strict';
/**
 * wsLite — servidor WebSocket (RFC 6455) mínimo, SEM dependências externas.
 * Suporta texto, ping/pong, fechamento, fragmentação e payloads até 64 bits (limitados a MAX_PAYLOAD).
 * Foi escrito assim para o projeto rodar com `node server/index.js` mesmo sem `npm install`.
 */
const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 1024 * 1024;

class WSConn extends EventEmitter {
  constructor(socket, req) {
    super();
    this.socket = socket;
    this.req = req;
    this.alive = true;
    this.buf = Buffer.alloc(0);
    this.frag = [];
    this.meta = {}; // dados livres (papel, autenticação...)
    socket.setNoDelay(true);
    socket.on('data', (d) => this._onData(d));
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }
  _closed() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
  send(obj) {
    if (this.closed) return false;
    const data = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj));
    this._frame(0x1, data);
    return true;
  }
  _frame(op, data) {
    if (this.closed || this.socket.destroyed) return;
    const len = data.length;
    let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    try { this.socket.write(Buffer.concat([head, data])); } catch (_) { /* socket morto */ }
  }
  ping() { this._frame(0x9, Buffer.alloc(0)); }
  close(code = 1000) {
    const b = Buffer.alloc(2); b.writeUInt16BE(code);
    this._frame(0x8, b);
    try { this.socket.end(); } catch (_) {}
  }
  terminate() { try { this.socket.destroy(); } catch (_) {} this._closed(); }
  _onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1];
      const fin = !!(b0 & 0x80), op = b0 & 0x0f, masked = !!(b1 & 0x80);
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; len = Number(this.buf.readBigUInt64BE(2)); off = 10; }
      if (len > MAX_PAYLOAD) return this.terminate();
      const need = off + (masked ? 4 : 0) + len;
      if (this.buf.length < need) return;
      let payload = this.buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const mask = this.buf.subarray(off, off + 4);
        const out = Buffer.alloc(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      } else payload = Buffer.from(payload);
      this.buf = this.buf.subarray(need);
      this._handle(fin, op, payload);
    }
  }
  _handle(fin, op, payload) {
    if (op === 0x8) { this.close(); return; }
    if (op === 0x9) { this._frame(0xA, payload); return; }
    if (op === 0xA) { this.alive = true; return; }
    if (op === 0x1 || op === 0x0) {
      this.frag.push(payload);
      if (fin) {
        const text = Buffer.concat(this.frag).toString('utf8');
        this.frag = [];
        this.emit('message', text);
      }
    }
  }
}

/** Liga o handler de "upgrade" a um http.Server. `accept(req)` devolve false para recusar. */
function attach(server, { accept, onConnection }) {
  const conns = new Set();
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return; }
    if (accept && !accept(req)) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return; }
    const acceptKey = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${acceptKey}`, '', ''].join('\r\n'));
    const c = new WSConn(socket, req);
    conns.add(c);
    c.on('close', () => conns.delete(c));
    onConnection(c, req);
  });
  // Heartbeat: derruba conexões mortas (ex.: queda de rede) para não acumular memória.
  const t = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) { c.terminate(); continue; }
      c.alive = false; c.ping();
    }
  }, 20000);
  t.unref();
  return conns;
}

module.exports = { attach, WSConn };
