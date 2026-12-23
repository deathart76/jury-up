'use strict';
// 무한 모드(endless) 방 경기·화면 검사. check-room.cjs와 같은 방식으로 로컬 중개기와 정적 서버를 띄운다.
// 사용: node tools/check-endless-room.cjs [--shots <스크린샷 폴더>] [--only room|shots]
// 시간을 당기기 위해 테스트 전용 훅(코어 createRace 래핑)이 맵 제한시간과 악천후 계획만 바꾼다. 배포물은 이 파일을 로드하지 않는다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { PeerServer } = require('peer');
const root = path.resolve(__dirname, '..');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.wav': 'audio/wav' };
const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
};
const shotDir = argValue('--shots');
const only = argValue('--only');

function localBroker(port) {
  // TURN 자격증명 Worker 대신 가짜 응답을 준다. 외부에는 요청하지 않는다.
  const request = window.fetch.bind(window);
  window.fetch = (url, init) => String(url).includes('.workers.dev/')
    ? Promise.resolve(Response.json({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'test', credential: 'test' }] }))
    : request(url, init);
  const Original = window.Peer;
  window.Peer = class extends Original {
    constructor(id, opts) {
      super(id, { ...opts, host: '127.0.0.1', port, path: '/', secure: false, config: { iceServers: [] } });
    }
  };
}
// 코어 래핑: 생성 호출 기록, 제한시간·악천후 계획·불량 토끼 등장 위치를 window.__fx로 조정한다.
function observeCore() {
  const make = HopCore.createRace, gen = HopCore.generateMap;
  window.calls = [];
  HopCore.generateMap = (...args) => {
    window.calls.push(['map', args[0], args[1]]);
    return (window.mapRef = gen(...args));
  };
  HopCore.createRace = (...args) => {
    window.calls.push(['race', args[0], args[2]]);
    const race = (window.trial = make(...args));
    window.mapRef = race.map;
    const fx = window.__fx;
    if (!fx || args[2] !== 'endless') return race;
    if (fx.limit) race.map.limit = fx.limit;
    if (fx.weather) {
      race.weatherPlan = {
        kind: fx.weather, dir: 1, warnAt: fx.warnAt ?? 2, startsAt: (fx.warnAt ?? 2) + 3,
        endsAt: (fx.warnAt ?? 2) + 3 + (fx.activeFor ?? 12),
      };
    }
    // 유성 파손을 자주 일으킨다(시험 전용): 새 유성은 모두 출발 즉시부터 부술 수 있는 상태로 만든다. 유성우당 2곳 제한은 그대로다.
    if (fx.breaks) {
      const shower = race.meteorShower.bind(race);
      race.meteorShower = (...a) => {
        shower(...a);
        for (const h of race.hazards) if (h.kind === 'meteor' && h.breakAt < 0) h.breakAt = 0;
      };
    }
    // 불량 토끼 마리 수를 채우는 높이로 모든 참가자를 올려 놓는다.
    if (fx.bosses) {
      const level = HopCore.RULES.bossFloors[fx.bosses - 1] + 2;
      HopCore.ensureMap(race.map, 0, 0, level + 70); // 이어 붙이는 맵이라 시험 높이까지 미리 늘려 둔다.
      const row = race.map.levels[level].filter((p) => p.kind !== 'goal');
      race.players.forEach((p, i) => {
        const pad = row[i % row.length];
        Object.assign(p, { x: pad.x, y: pad.y + HopCore.RULES.halfHeight, vx: 0, vy: 0, grounded: true, platformId: pad.id });
        race.bodies.get(p.id).setTranslation({ x: p.x, y: p.y }, true);
        race.bodies.get(p.id).setLinvel({ x: 0, y: 0 }, true);
        if (fx.shield) Object.assign(p, { shieldCharges: 2, shieldUntil: 999 });
      });
    }
    return race;
  };
}
// 네트워크 래핑: 시작 정보와 받은/보낸 상태를 틱별로 기록한다.
function observeWire() {
  const open = HopNet.open;
  window.starts = [];
  window.logged = {};
  const log = (s) => {
    window.lastState = s;
    if (s.weather || s.bosses?.length)
      window.logged[s.tick] = JSON.stringify({ w: s.weather, b: s.bosses.map((b) => [b.id, b.x, b.y, b.action]) });
  };
  HopNet.open = (hooks) => {
    const state = hooks.onState, start = hooks.onStart;
    hooks.onState = (s, ack) => {
      log(s);
      if (window.__drop) return; // 시험 전용: 스냅샷 유실을 흉내 낸다
      return state(s, ack);
    };
    hooks.onStart = (info) => {
      window.starts.push({ seed: info.seed, mode: info.mode });
      return start(info);
    };
    const wire = open(hooks);
    const send = wire.state;
    wire.state = (s) => {
      log(s);
      return send(s);
    };
    const resync = wire.resync;
    window.resyncs = 0;
    wire.resync = (...args) => {
      window.resyncs++;
      return resync(...args);
    };
    return (window.wire = wire);
  };
}

async function main() {
  const basePath = '/jury-up/';
  const signal = await new Promise((resolve) => PeerServer({ host: '127.0.0.1', port: 0, path: '/' }, resolve));
  const port = signal.address().port;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith(basePath)) return res.writeHead(404).end();
    const asset = '/' + (url.pathname.slice(basePath.length) || 'index.html');
    const file = path.resolve(root, '.' + asset);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
    let data = fs.readFileSync(file);
    const inject = { '/vendor/peerjs.min.js': [localBroker, port], '/core/race.js': [observeCore], '/game/network.js': [observeWire] }[asset];
    if (inject) data += '\n;(' + inject[0].toString() + ')(' + JSON.stringify(inject[1] ?? null) + ');';
    res.end(data);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + basePath;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || process.env.CHROME_PATH || undefined,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  const errors = [];
  const contexts = [];
  async function newContext(viewport, fx) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
    await ctx.addInitScript((value) => {
      window.__fx = value;
    }, fx || null);
    await ctx.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
    contexts.push(ctx);
    return ctx;
  }
  async function openPage(ctx, label) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(30000);
    p.on('console', (m) => m.type() === 'error' && errors.push(label + ' ' + m.text()));
    p.on('pageerror', (e) => errors.push(label + ' ' + (e.stack || e.message)));
    await p.goto(url);
    return p;
  }
  const click = (p, selector) => p.locator(selector).evaluate((b) => b.click());
  const visible = (p, selector) => p.evaluate((s) => !document.querySelector(s).classList.contains('hidden'), selector);
  const text = (p, selector) => p.evaluate((s) => document.querySelector(s).textContent, selector);
  async function join(p, watching, code) {
    await click(p, watching ? '#spectate' : '#join');
    await p.fill('#code', code);
    await click(p, '#codeForm button');
    await p.waitForSelector('#room:not(.hidden)');
  }
  async function until(p, fn, arg, timeout = 40000) {
    await p.waitForFunction(fn, arg, { timeout, polling: 100 });
  }
  const shot = async (p, name) => {
    if (shotDir) await p.screenshot({ path: path.join(shotDir, name + '.png') });
  };
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

  async function checkRoom() {
    // 기기별 localStorage가 따로여야 하므로 탭마다 컨텍스트를 나눈다.
    const fx = { limit: 36, weather: 'gale', warnAt: 3, bosses: 2 };
    const ctx = await newContext({ width: 1280, height: 800 }, fx);
    const host = await openPage(ctx, '방장');
    const guest = await openPage(await newContext({ width: 1280, height: 800 }, fx), '참가');
    const watch = await openPage(await newContext({ width: 1280, height: 800 }, fx), '관전');
    const tabs = [host, guest, watch];
    await host.fill('#nickname', '구름별');
    await click(host, '#create');
    await host.waitForSelector('#room:not(.hidden)');
    const code = await host.textContent('#roomCode');
    await guest.fill('#nickname', '달토끼');
    await click(guest, 'button[aria-label="민트"]');
    await join(guest, false, code);
    await join(watch, true, code);
    assert.equal(await host.locator('#roster li').count(), 2);

    // (a) 방장이 모드를 고르면 참가자·관전자 대기실에 즉시 표시된다.
    const lobbyState = (p) => p.evaluate(() => ({
      race: document.querySelector('#modeRace').getAttribute('aria-pressed'),
      endless: document.querySelector('#modeEndless').getAttribute('aria-pressed'),
      disabled: document.querySelector('#modeEndless').disabled,
      desc: document.querySelector('#modeDesc').textContent,
      start: document.querySelector('#startText').textContent,
    }));
    for (const p of tabs) assert.equal((await lobbyState(p)).race, 'true', '기본 모드는 레이스');
    assert.equal((await lobbyState(host)).disabled, false, '방장은 모드를 바꿀 수 있다');
    assert.equal((await lobbyState(guest)).disabled, true, '참가자는 모드를 바꿀 수 없다');
    assert.equal((await lobbyState(watch)).disabled, true, '관전자는 모드를 바꿀 수 없다');
    await shot(host, 'room-lobby-host-race-1280');
    await click(host, '#modeEndless');
    for (const p of tabs) {
      await until(p, () => document.querySelector('#modeEndless').getAttribute('aria-pressed') === 'true');
      const s = await lobbyState(p);
      assert.equal(s.race, 'false');
      assert.match(s.desc, /GOAL 없이/);
    }
    assert.equal((await lobbyState(host)).start, '무한 모드 시작');
    await shot(host, 'room-lobby-host-endless-1280');
    await shot(guest, 'room-lobby-guest-endless-1280');
    // 참가자가 직접 눌러도 바뀌지 않는다.
    await guest.evaluate(() => document.querySelector('#modeRace').click());
    await host.waitForTimeout(300);
    assert.equal((await lobbyState(host)).endless, 'true');
    // 모드를 다시 레이스로 바꿨다가 돌리면 모두 따라간다.
    await click(host, '#modeRace');
    for (const p of tabs) await until(p, () => document.querySelector('#modeRace').getAttribute('aria-pressed') === 'true');
    await click(host, '#modeEndless');
    for (const p of tabs) await until(p, () => document.querySelector('#modeEndless').getAttribute('aria-pressed') === 'true');
    console.log('(a) 모드 선택 표시 통과');

    // (c) 시드 함수 성질
    const seedChecks = await host.evaluate(() => {
      const a = [{ name: '구름별', color: '#fa9cb8' }, { name: '달토끼', color: '#87d7b7' }];
      const f = HopUI.roomSeed;
      return {
        same: f('0042', 1, a) === f('0042', 1, a),
        round: f('0042', 1, a) !== f('0042', 2, a),
        code: f('0042', 1, a) !== f('0043', 1, a),
        member: f('0042', 1, a) !== f('0042', 1, [...a, { name: '봄토끼', color: '#c99c8d' }]),
        color: f('0042', 1, a) !== f('0042', 1, [{ ...a[0], color: '#ffba94' }, a[1]]),
        order: f('0042', 1, a) === f('0042', 1, [a[1], a[0]]),
        extraFields: f('0042', 1, a) === f('0042', 1, a.map((p) => ({ ...p, id: 'x' + p.name }))),
        range: Number.isInteger(f('0042', 1, a)) && f('0042', 1, a) >= 0 && f('0042', 1, a) <= 0xffffffff,
        // FNV-1a 32비트 알려진 값: 빈 입력이 아니라 "a"의 해시(0xe40c292c)와 대조하려고 한 글자 입력을 만든다.
        known: f('a', 1, []) === (() => { let h = 0x811c9dc5; for (const b of new TextEncoder().encode('a|1|')) h = Math.imul(h ^ b, 0x01000193) >>> 0; return h; })(),
      };
    });
    for (const [k, v] of Object.entries(seedChecks)) assert.equal(v, true, '시드 성질 ' + k);
    console.log('(c) 시드 함수 성질 통과');

    // (b) 시작: 세 화면이 같은 mode·seed
    await click(host, '#start');
    for (const p of tabs) await p.waitForSelector('#game:not(.hidden)');
    for (const p of tabs) await until(p, () => window.starts?.length === 1 && !!window.lastState);
    const starts = await Promise.all(tabs.map((p) => p.evaluate(() => window.starts[0])));
    assert.deepEqual(starts[1], starts[0]);
    assert.deepEqual(starts[2], starts[0]);
    assert.equal(starts[0].mode, 'endless');
    const expected1 = await host.evaluate((c) => HopUI.roomSeed(c, 1, [
      { name: '구름별', color: document.documentElement.style.getPropertyValue('--color') },
      { name: '달토끼', color: '#87d7b7' }]), code);
    assert.equal(starts[0].seed, expected1, '시드는 코드·회차1·참가자로 정해진다(관전자 무관)');
    const callsOf = await Promise.all(tabs.map((p) => p.evaluate(() => window.calls)));
    assert.deepEqual(callsOf[0], [['race', starts[0].seed, 'endless']], '방장은 같은 mode로 createRace');
    assert.deepEqual(callsOf[1], [['map', starts[0].seed, 'endless']]);
    assert.deepEqual(callsOf[2], [['map', starts[0].seed, 'endless']]);
    for (const p of tabs) assert.equal(await text(p, '#modeName').then((t) => /무한/.test(t)), true, '경기 화면 모드 표시');
    console.log('(b) 세 화면 같은 mode·seed 통과', JSON.stringify(starts[0]));

    // (d) 악천후 배너: 예고(warning) → 진행(active)
    const bannerSeen = {};
    for (const [label, p] of [['방장', host], ['참가', guest], ['관전', watch]]) {
      await until(p, () => !document.querySelector('#weatherBanner').classList.contains('hidden') && document.querySelector('#weatherBanner').dataset.phase === 'warning', null, 20000);
      bannerSeen[label] = { warning: await text(p, '#weatherBanner').then((t) => t.trim()) };
      assert.match(bannerSeen[label].warning, /곧 돌풍/);
      if (label === '참가') await shot(p, 'room-weather-warning-gale-1280');
    }
    for (const [label, p] of [['방장', host], ['참가', guest], ['관전', watch]]) {
      await until(p, () => document.querySelector('#weatherBanner').dataset.phase === 'active' && !document.querySelector('#weatherBanner').classList.contains('hidden'), null, 20000);
      bannerSeen[label].active = await text(p, '#weatherBanner').then((t) => t.trim());
      assert.match(bannerSeen[label].active, /^돌풍/);
      assert.equal(await p.evaluate(() => document.querySelector('.weather-fx').dataset.kind), 'gale');
    }
    await shot(guest, 'room-weather-active-gale-1280');
    console.log('(d) 배너 통과', JSON.stringify(bannerSeen));

    // (h) 확장: 불량 토끼 2마리 높이(252층)까지 올려 놓았으니 세 화면 모두 맵이 늘어났고, 겹치는 층의 발판 목록(해시)이 같다.
    {
      const digest = (p, common) => p.evaluate((n) => {
        const m = window.mapRef;
        const rows = m.levels.slice(0, n === null ? undefined : n + 1).map((r) => r.map((q) => [q.id, q.x, q.w, q.y, q.kind, q.amplitude, q.collapseAt].join(',')).join(';'));
        let h = 0x811c9dc5;
        for (const ch of rows.join('|') + '#' + m.barriers.filter((b) => n === null || b.level <= n).map((b) => [b.id, b.x, b.y, b.w].join(',')).join(';')) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
        return { floors: m.levels.length - 1, hash: h };
      }, common);
      const first = await Promise.all(tabs.map((p) => digest(p, null)));
      const common = Math.min(...first.map((d) => d.floors));
      assert.ok(common > 252, '세 화면 모두 맵이 확장됐다 ' + JSON.stringify(first));
      const hashes = await Promise.all(tabs.map((p) => digest(p, common)));
      assert.equal(hashes[1].hash, hashes[0].hash, '참가자 발판 목록이 방장과 같다');
      assert.equal(hashes[2].hash, hashes[0].hash, '관전자 발판 목록이 방장과 같다');
      // 방장의 스냅샷 mapFloors와 참가자 맵 길이: 참가자가 더 짧으면 안 된다.
      const wireFloors = await host.evaluate(() => window.lastState.mapFloors);
      assert.ok(first[1].floors >= Math.min(wireFloors, first[0].floors) - 0, '참가자 맵이 방장 스냅샷보다 짧지 않다');
      console.log('(h) 확장 후 세 화면 발판 해시 일치', JSON.stringify({ floors: first.map((d) => d.floors), common, hash: hashes[0].hash.toString(16) }));
    }

    // (e) 종료: 세 화면의 높이 순위표 일치, 신기록 저장
    for (const p of tabs) await p.waitForSelector('#result:not(.hidden)', { timeout: 60000 });
    // (b) 같은 틱의 weather·bosses가 세 화면에서 일치한다.
    const logs = await Promise.all(tabs.map((p) => p.evaluate(() => window.logged)));
    const common = Object.keys(logs[0]).filter((k) => k in logs[1] && k in logs[2]);
    assert.ok(common.length > 20, '공통 틱 ' + common.length);
    for (const k of common) {
      assert.equal(logs[1][k], logs[0][k], '참가 화면 틱 ' + k);
      assert.equal(logs[2][k], logs[0][k], '관전 화면 틱 ' + k);
    }
    assert.ok(common.some((k) => JSON.parse(logs[0][k]).w), '악천후가 기록돼 있어야 함');
    assert.ok(common.some((k) => JSON.parse(logs[0][k]).b.length === 2), '불량 토끼 2마리가 기록돼 있어야 함');
    console.log('(b2) 같은 틱 weather·bosses 일치, 공통 틱', common.length);
    const boards = await Promise.all(tabs.map((p) => p.evaluate(() => ({
      rows: [...document.querySelectorAll('#endlessBoard li')].map((li) => li.textContent.replace('● ', '')),
      champion: document.querySelector('#champion').textContent,
      caption: document.querySelector('#finishCaption').textContent,
      reason: document.querySelector('#finishReason').textContent,
      record: !document.querySelector('#newRecord').classList.contains('hidden'),
      ribbon: !document.querySelector('#winnerRibbon').classList.contains('hidden'),
      stored: localStorage.getItem('cotton-endless-best'),
    }))));
    assert.equal(boards[0].rows.length, 2);
    assert.deepEqual(boards[1].rows, boards[0].rows);
    assert.deepEqual(boards[2].rows, boards[0].rows);
    assert.equal(boards[1].champion, boards[0].champion);
    assert.match(boards[0].caption, /^최고 높이 1위 · \d+\.\d+m · \d+층$/);
    assert.equal(boards[0].ribbon, false);
    assert.equal(boards[0].record && boards[1].record, true, '참가자는 신기록 표시');
    assert.equal(boards[2].record, false, '관전자는 신기록 표시 없음');
    assert.equal(boards[2].stored, null, '관전자는 기록을 저장하지 않는다');
    const saved = JSON.parse(boards[0].stored);
    assert.ok(saved.height > 0 && saved.floor >= 120 && saved.at > 0, '방장 기록 ' + boards[0].stored);
    assert.ok(JSON.parse(boards[1].stored).height > 0);
    await shot(host, 'room-result-host-1280');
    await shot(watch, 'room-result-spectator-1280');
    console.log('(e) 종료 순위표·기록 통과', JSON.stringify({ reason: boards[0].reason, rows: boards[0].rows, saved }));

    // (f) 재경기: endless 유지, 회차 2, 다른 시드
    for (const p of [host]) await p.waitForSelector('#again:not(.hidden)', { timeout: 10000 });
    await click(host, '#again');
    for (const p of tabs) await until(p, () => window.starts?.length === 2);
    const second = await Promise.all(tabs.map((p) => p.evaluate(() => window.starts[1])));
    assert.deepEqual(second[1], second[0]);
    assert.deepEqual(second[2], second[0]);
    assert.equal(second[0].mode, 'endless');
    assert.notEqual(second[0].seed, starts[0].seed);
    const expected2 = await host.evaluate((c) => HopUI.roomSeed(c, 2, [
      { name: '구름별', color: document.documentElement.style.getPropertyValue('--color') },
      { name: '달토끼', color: '#87d7b7' }]), code);
    assert.equal(second[0].seed, expected2, '회차 2 시드');
    console.log('(f) 재경기 통과', JSON.stringify(second[0]));
    // 종료 후 대기실로 돌아가면 방장은 모드가 유지되고 로비에 최고 기록이 보인다.
    for (const p of tabs) await p.waitForSelector('#result:not(.hidden)', { timeout: 60000 });
    await click(host, '#finishExit');
    for (const p of tabs) await p.waitForSelector('#room:not(.hidden)');
    for (const p of tabs) assert.equal((await lobbyState(p)).endless, 'true', '대기실 복귀 후에도 모드 유지');
    await click(host, '#leave');
    await host.waitForSelector('#home:not(.hidden)');
    assert.equal(await visible(host, '#endlessBest'), true);
    assert.match(await text(host, '#endlessBest'), /^내 최고 \d+\.\dm · \d+층$/);
    await shot(host, 'lobby-best-1280');
    // 관전자는 기록이 없으므로 로비에서 숨긴다.
    await click(watch, '#leave');
    await watch.waitForSelector('#home:not(.hidden)');
    assert.equal(await visible(watch, '#endlessBest'), false);
    console.log('(e2) 로비 최고 기록 표시/숨김 통과');
    await ctx.close();
  }

  // 유성 파손 동기화: 세 화면의 파손 목록이 같고, 참가자가 스냅샷을 몇 초 놓쳐도 전체 목록 재요청으로 복구된다.
  async function checkBreaks() {
    const fx = { limit: 90, bosses: 1, breaks: true, weather: 'rain', warnAt: 500 };
    const host = await openPage(await newContext({ width: 1280, height: 800 }, fx), '방장');
    const guest = await openPage(await newContext({ width: 1280, height: 800 }, fx), '참가');
    const watch = await openPage(await newContext({ width: 1280, height: 800 }, fx), '관전');
    const tabs = [host, guest, watch];
    await host.fill('#nickname', '구름별');
    await click(host, '#create');
    await host.waitForSelector('#room:not(.hidden)');
    const code = await host.textContent('#roomCode');
    await guest.fill('#nickname', '달토끼');
    await click(guest, 'button[aria-label="민트"]');
    await join(guest, false, code);
    await join(watch, true, code);
    await click(host, '#modeEndless');
    await click(host, '#start');
    for (const p of tabs) await p.waitForSelector('#game:not(.hidden)');
    const count = (p) => p.evaluate(() => window.mapRef?.breakCount || 0);
    await until(host, () => (window.mapRef?.breakCount || 0) >= 1, null, 40000);
    // 참가자 화면이 스냅샷을 못 받는 동안 방장이 새로 부수고, 그 파손이 최근 3초 창을 벗어난 뒤에 받기를 재개한다.
    await guest.evaluate(() => { window.__drop = true; window.resyncs = 0; });
    await host.waitForTimeout(400);
    const before = await count(guest);
    await until(host, (n) => (window.mapRef?.breakCount || 0) > n, before, 40000);
    await host.waitForTimeout(3600);
    const hostDuring = await count(host);
    assert.ok(hostDuring > before, '유실 구간에 방장은 더 부쉈다 ' + JSON.stringify({ before, hostDuring }));
    assert.equal(await count(guest), before, '유실 중인 참가자 화면은 그대로다');
    await guest.evaluate(() => { window.__drop = false; });
    await until(guest, () => window.resyncs >= 1 && window.mapRef.breakCount >= (window.lastState?.breakCount || 0) - 1, null, 15000);
    const resyncs = await guest.evaluate(() => window.resyncs);
    assert.ok(resyncs >= 1, '개수 불일치로 전체 목록을 다시 요청했다');
    for (const p of tabs) await p.waitForSelector('#result:not(.hidden)', { timeout: 150000 });
    // 종료 시점의 마지막 스냅샷까지 받은 뒤 세 화면의 구멍 목록이 방장과 같다.
    const digest = (p) => p.evaluate(() => {
      const m = window.mapRef;
      return { count: m.breakCount || 0, holes: m.platforms.filter((q) => q.holes?.length).map((q) => q.id + ':' + JSON.stringify(q.holes)).join('|') };
    });
    const [h, g, w] = await Promise.all(tabs.map(digest));
    assert.ok(h.count >= 3, '방장 파손 ' + h.count);
    assert.equal(g.count, h.count, '참가자 파손 개수 일치');
    assert.equal(w.count, h.count, '관전자 파손 개수 일치');
    assert.equal(g.holes, h.holes, '참가자 구멍 목록 일치');
    assert.equal(w.holes, h.holes, '관전자 구멍 목록 일치');
    console.log('(i) 파손 목록 세 화면 일치·유실 복구 통과', JSON.stringify({ breaks: h.count, resyncs, lostWindowBreaks: hostDuring - before }));
    for (const p of tabs) await p.context().close();
  }

  // 모드 선택과 무한 도전 버튼, 로비 레이아웃(390px에서 줄바꿈 없이 들어가는지)
  async function checkLobbyShots() {
    for (const [name, viewport] of [['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 800 }]]) {
      const ctx = await newContext(viewport, null);
      const p = await openPage(ctx, '로비' + name);
      await shot(p, 'lobby-nobest-' + name);
      assert.equal(await visible(p, '#endlessBest'), false, '기록 없으면 숨김');
      await p.evaluate(() => localStorage.setItem('cotton-endless-best', JSON.stringify({ height: 312.4, floor: 198, at: 1 })));
      await p.reload();
      await shot(p, 'lobby-best-' + name);
      assert.equal(await text(p, '#endlessBest'), '내 최고 312.4m · 198층');
      const overflow = await p.evaluate(() => {
        const links = document.querySelector('.play-links');
        const rows = new Set([...links.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top)));
        return { docWidth: document.documentElement.scrollWidth, innerWidth, rows: rows.size, right: links.getBoundingClientRect().right };
      });
      assert.ok(overflow.docWidth <= overflow.innerWidth, name + ' 가로 넘침 ' + JSON.stringify(overflow));
      console.log('로비', name, JSON.stringify(overflow));
      await ctx.close();
    }
  }

  // 혼자 하기 무한 도전: 악천후 4종·불량 토끼 2~3마리·결과 화면 스크린샷
  async function checkSoloShots() {
    for (const [name, viewport] of [['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 800 }]]) {
      for (const kind of ['gale', 'rain', 'solar', 'quake']) {
        const ctx = await newContext(viewport, { weather: kind, warnAt: 2, bosses: kind === 'solar' ? 1 : 0, shield: kind === 'solar', limit: 40 });
        const p = await openPage(ctx, '무한' + kind + name);
        await click(p, '#endless');
        await p.waitForSelector('#game:not(.hidden)');
        await until(p, () => document.querySelector('#weatherBanner').dataset.phase === 'warning', null, 15000);
        if (kind === 'gale') await shot(p, 'weather-warning-gale-' + name);
        await until(p, () => document.querySelector('#weatherBanner').dataset.phase === 'active', null, 15000);
        if (kind === 'solar') await shot(p, 'weather-solar-burst-' + name);
        await p.waitForTimeout(900);
        await shot(p, 'weather-' + kind + '-' + name);
        const hud = await p.evaluate(() => ({
          banner: document.querySelector('#weatherBanner').textContent.trim().replace(/\s+/g, ' '),
          alt: document.querySelector('#altitude').textContent,
          fx: document.querySelector('.weather-fx').dataset.kind,
          scroll: document.documentElement.scrollWidth <= innerWidth,
        }));
        assert.ok(hud.scroll, '가로 넘침');
        assert.equal(hud.fx, kind);
        console.log('악천후', kind, name, JSON.stringify(hud));
        await ctx.close();
      }
      for (const count of [2, 3]) {
        const ctx = await newContext(viewport, { bosses: count, limit: 30, weather: 'rain', warnAt: 60 });
        const p = await openPage(ctx, '보스' + count + name);
        await click(p, '#endless');
        await p.waitForSelector('#game:not(.hidden)');
        await until(p, (n) => window.lastState?.bosses?.length >= n || (window.trial?.bosses.length >= n), count, 20000);
        await p.waitForTimeout(2500);
        const n = await p.evaluate(() => window.trial.bosses.map((b) => b.id));
        console.log('불량 토끼', count, name, JSON.stringify(n));
        assert.equal(n.length, count);
        await shot(p, 'bosses-' + count + '-' + name);
        if (count === 3) {
          // 결과 화면(혼자 하기)
          await p.waitForSelector('#result:not(.hidden)', { timeout: 60000 });
          await p.waitForTimeout(600);
          await shot(p, 'result-solo-' + name);
        }
        await ctx.close();
      }
    }
  }

  // 방 결과 화면(8명 순위표) 레이아웃: 390px에서 확인
  async function checkResultMobile() {
    const ctx = await newContext({ width: 390, height: 844 }, { limit: 12, bosses: 1 });
    const host = await openPage(ctx, '모바일방장');
    const guests = [];
    await host.fill('#nickname', '구름별');
    await click(host, '#create');
    await host.waitForSelector('#room:not(.hidden)');
    const code = await host.textContent('#roomCode');
    const colors = ['딸기', '복숭아', '레몬', '민트', '소다', '블루베리', '라일락'];
    const names = ['달토끼', '봄토끼', '가나다라마바사아', '별사탕', '솜사탕구름', '초코', '민트초코'];
    for (let i = 0; i < 3; i++) {
      const g = await openPage(ctx, '모바일참가' + i);
      await g.fill('#nickname', names[i]);
      await click(g, 'button[aria-label="' + colors[i + 1] + '"]');
      await join(g, false, code);
      guests.push(g);
    }
    await click(host, '#modeEndless');
    await click(host, '#start');
    await host.waitForSelector('#result:not(.hidden)', { timeout: 60000 });
    await host.waitForTimeout(500);
    await shot(host, 'result-room-390');
    const r = await host.evaluate(() => {
      const box = document.querySelector('#result > div').getBoundingClientRect(), view = document.querySelector('.viewport').getBoundingClientRect();
      return { boxH: box.height, viewH: view.height, buttons: [...document.querySelectorAll('#result button')].map((b) => b.getBoundingClientRect().bottom <= view.bottom + 1) };
    });
    console.log('모바일 결과', JSON.stringify(r));
    await ctx.close();
  }

  try {
    if (!only || only === 'room') await checkRoom();
    if (!only || only === 'room') await checkBreaks();
    if (!only || only === 'shots') {
      await checkLobbyShots();
      await checkSoloShots();
      await checkResultMobile();
    }
    assert.equal(errors.length, 0, '콘솔 오류 ' + errors.join('\n'));
    console.log('통과: 무한 모드 방·화면 검사 (콘솔 오류 0)');
  } finally {
    await browser.close();
    server.close();
    signal.close();
  }
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
