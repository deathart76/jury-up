'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

async function check() {
  const peers = new Map(),
    received = [],
    colors = Array.from({ length: 8 }, (_, i) => ['색 ' + i, '#00000' + i]);
  const next = () => new Promise((resolve) => setImmediate(resolve));
  let serial = 0;
  class Connection extends EventEmitter {
    send(packet) {
      queueMicrotask(() => this.other.emit('data', structuredClone(packet)));
    }
    close() {
      this.open = this.other.open = false;
      this.emit('close');
      this.other.emit('close');
    }
  }
  class Peer extends EventEmitter {
    constructor(id) {
      super();
      this.id = id || 'peer-' + ++serial;
      peers.set(this.id, this);
      queueMicrotask(() => this.emit('open'));
    }
    connect(id) {
      const local = new Connection(),
        remote = new Connection();
      Object.assign(local, { other: remote, peer: id, open: true });
      Object.assign(remote, { other: local, peer: this.id, open: true });
      peers.get(id).emit('connection', remote);
      queueMicrotask(() => local.emit('open'));
      return local;
    }
    destroy() {
      peers.delete(this.id);
    }
  }
  const env = {
    window: {},
    HopUI: { colors },
    Peer,
    crypto: require('node:crypto').webcrypto,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(readFileSync(join(__dirname, '../game/network.js'), 'utf8'), env);
  const all = [];
  async function enter(host, n, code) {
    const entry = {};
    const person = n == null ? null : { name: '참가 ' + n, color: colors[n % 8][1] };
    entry.net = env.window.HopNet.open({
      isHost: host,
      p: person,
      code,
      onRoom: (room, id) => Object.assign(entry, { room, id }),
      onStart: () => {},
      onState: () => {},
      onInput: (id, input) => received.push({ id, input }),
      onError: (e) => (entry.error = e),
      onBack: () => {},
      onNotice: () => {},
      onDepart: () => {},
    });
    all.push(entry.net);
    await next();
    return entry;
  }
  try {
    const host = await enter(true, 0);
    const code = host.room.code,
      watcher = await enter(false, null, code);
    for (let i = 1; i < 8; i++) await enter(false, i, code);
    assert.equal(host.room.players.length, 8);
    assert.equal(watcher.id, null);
    assert.match((await enter(false, 0, code)).error, /8명/);
    host.net.start(12);
    await next();
    assert.ok(host.net.preparing);
    host.net.state({ tick: 0, phase: 'racing' });
    await next();
    assert.equal(watcher.net.latest.tick, 0, '준비 도중에도 첫 화면을 받아야 함');
    for (const net of all) if (net !== watcher.net) net.ready();
    await next();
    assert.ok(host.net.preparing, '첫 장면이 준비되기 전에 출발하면 안 됨');
    watcher.net.ready();
    await next();
    assert.equal(host.net.preparing, false);
    watcher.net.input({ move: 1, jump: true, throw: true });
    await next();
    assert.equal(received.length, 0);
    all[2].input({ move: 1, jump: true, throw: false });
    await next();
    assert.equal(received.length, 1);
    assert.match((await enter(false, null, code)).error, /이미 시작/);
    console.log('통과: 참가자 8명, 관전자 별도, 정원 초과 거부, 관전 입력 차단, 경기 도중 입장 거부');
  } finally {
    for (const network of all) network.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
