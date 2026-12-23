'use strict';
// 테스트 전용 HTTP 서버와 PeerServer는 루프백에만 바인딩한다. 배포물은 이 파일을 로드하지 않는다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { PeerServer } = require('peer');
const root = path.resolve(__dirname, '..');
const types = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
};

// 브라우저에 테스트 전용 함수를 주입한다. 실제 경기 규칙과 판정, UI, 전송 채널은 그대로 사용한다.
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
      window.joinOptions={id,urls:opts.config.iceServers.flatMap(v=>v.urls)};
    }
  };
}
function observeAuthority(mode) {
  const make = HopCore.createRace;
  let rounds = 0;
  HopCore.createRace = (...args) => {
    const race = (window.trial = make(...args));
    if (race.players.length !== 2) return race;
    const [a, b] = race.players;
    function place(p, x, y, platformId) {
      Object.assign(p, { x, y, vx: 0, vy: 0, grounded: platformId !== null, platformId });
      race.bodies.get(p.id).setTranslation({ x, y }, true);
      race.bodies.get(p.id).setLinvel({ x: 0, y: 0 }, true);
    }
    const cloud = (level) =>
      race.map.platforms.find((p) => p.level >= level && Math.abs(p.x) < 2 && p.kind === 'cloud');
    if (mode === 'shield') {
      const runner = b;
      const half = HopCore.RULES.halfHeight;
      for (const beam of race.map.barriers) {
        if (beam.level < 70 || beam.kind !== 'wafer' || beam.collapseAt < race.time + 50) continue;
        const deck = race.map.levels[beam.level].find(p => p.amplitude === 0 && p.w >= 4 && p.collapseAt > race.time + 50);
        if (!deck) continue;
        const center = HopCore.platformX(deck,race.time,race.climax), barX = HopCore.barrierX(beam,race.time);
        const left = Math.max(center - deck.w/2 + .65, barX - beam.w/2 + .45);
        const right = Math.min(center + deck.w/2 - .65, barX + beam.w/2 - .45);
        if (left >= right) continue;
        const y = beam.y + beam.h/2 + half;
        const x = [.5,.3,.7].map(f => left + (right-left)*f).find(position =>
          !race.map.platforms.some(p => p.y > deck.y && p.y <= y-half+.06 &&
            Math.abs(position-HopCore.platformX(p,race.time,race.climax)) < p.w/2+HopCore.RULES.halfWidth+.2));
        if (x === undefined) continue;
        const host = race.players.find(p => p.id === 'host'), hostPad = race.map.levels[beam.level-2][0];
        const hostX = HopCore.platformX(hostPad,race.time,race.climax), hostY = hostPad.y+half;
        place(host,hostX,hostY,hostPad.id);
        place(runner,x,y,null);
        runner.vy = -1;
        race.bodies.get(runner.id).setLinvel({x:0,y:-1},true);
        window.beamFixture = {runner:runner.id, floor:deck.id, level:deck.level, landingY:deck.y+half, startY:y, x, tick:race.tick};
        return race;
      }
      throw Error('철골 아래에 정식 착지 발판이 있는 검증 위치가 없습니다.');
    }
    if (mode === 'exit') {
      const pad = cloud(105),
        y = pad.y + HopCore.RULES.halfHeight;
      place(a, pad.x - 0.52, y, pad.id);
      place(b, pad.x + 0.52, y, pad.id);
      return race;
    }
    if (++rounds === 3) {
      const pad = cloud(54),
        edge = HopCore.platformX(pad, 0, false) + pad.w / 2;
      const y = pad.y + HopCore.RULES.halfHeight;
      place(a, edge - 0.1, y, pad.id);
      place(b, edge - 0.91, y, pad.id);
      window.initialContact = { edge, top: pad.y, pushed: a.id, pusher: b.id };
    } else if (rounds === 2) {
      // 새 레이스에서 한 참가자를 맨 아랫면 아래로 놓는다. 첫 물리 틱이 실제 탈락을 판정한다.
      const pad = cloud(130);
      place(a, 0, -1.1, null);
      place(b, pad.x, pad.y + HopCore.RULES.halfHeight, pad.id);
      const clickWhenReady = () => {
        if (race.phase !== 'racing') return;
        const button = document.querySelector('#throw');
        if (
          race.players[0].alive ||
          window.drawn?.players?.[0]?.alive !== false ||
          button.disabled ||
          button.classList.contains('hidden')
        ) {
          setTimeout(clickWhenReady, 50);
          return;
        }
        button.click();
        window.throwClick = { t: race.time, phase: race.phase };
      };
      setTimeout(clickWhenReady, 80);
    } else {
      window.naturalSpawn = race.players.map((p) => ({ id: p.id, x: p.x, y: p.y, peak: p.peak }));
    }
    return race;
  };
}
function observeWire() {
  const open = HopNet.open;
  const encounterTrack=new URLSearchParams(location.search).has('shieldCourse');
  const remember=s=>{
    if(!encounterTrack || !s.boss || s.phase!=='racing')return;
    const hazards=s.hazards.filter(o=>o.kind==='meteor'||o.kind==='ufoBolt');
    window.encounterFrames??={};
    window.encounterFrames[s.tick]={tick:s.tick,boss:s.boss,hazards,
      candy:s.players.map(p=>({id:p.id,stacks:p.springStacks,jump:p.springJump,until:p.springUntil}))};
  };
  HopNet.open = (hooks) => {
    const state = hooks.onState,
      start = hooks.onStart;
    hooks.onState = (s, ack) => {
      window.receivedTick = s.tick;
      remember(s);
      return state(s, ack);
    };
    hooks.onStart = (info) => {
      window.trialSeed = info.seed;
      return start(info);
    };
    const wire = open(hooks);
    if (new URLSearchParams(location.search).has('shieldCourse') && hooks.isHost) {
      const state=wire.state;
      wire.state=s=>{remember(s);return state(s);};
      const start = wire.start;
      wire.start = () => start(27);
    }
    return (window.wire = wire);
  };
}
function observeView() {
  const make = HopView.create;
  window.HopView = {
    ...HopView,
    create(...args) {
      const view = make(...args),
        draw = view.render;
      view.render = (s, opts) => {
        window.drawn = s;
        if (window.recordLanding) window.recordLanding(s);
        if (window.fall && s.players[0].x > fall.edge && s.players[0].y < fall.top - 0.15) window.fell = true;
        return draw(s, opts);
      };
      return view;
    },
  };
}

// 방장의 참가자 내보내기 검증. 기기 토큰은 브라우저 컨텍스트(localStorage)마다 다르므로 컨텍스트로 기기를 구분한다.
// 사용: node tools/check-room.cjs --kick [스크린샷 폴더]
async function checkKick({ browser, context, page, click, errors, url }) {
  const shotDir = process.argv.slice(3).find((v) => !v.startsWith('--'));
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const contexts = [];
  async function device(label) {
    const ctx = await browser.newContext({ viewport: { width: 450, height: 520 }, deviceScaleFactor: 0.75 });
    await ctx.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    contexts.push(ctx);
    return ctx;
  }
  async function openPage(ctx, label) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(28000);
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(label + ' ' + m.text());
    });
    p.on('pageerror', (e) => errors.push(label + ' ' + (e.stack || e.message)));
    await p.goto(url);
    return p;
  }
  async function enter(p, { name, color, watching, code }) {
    if (name) await p.fill('#nickname', name);
    if (color) await click(p, 'button[aria-label="' + color + '"]');
    await click(p, watching ? '#spectate' : '#join');
    await p.fill('#code', code);
    await click(p, '#codeForm button');
  }
  const names = ['구름별', '달토끼', '가나다라마바사아자차카타', '봄토끼'];
  const host = await page('방장');
  await host.fill('#nickname', names[0]);
  await click(host, '#create');
  await host.waitForSelector('#room:not(.hidden)');
  const code = await host.textContent('#roomCode');
  const ctxA = await device('A'),
    ctxB = await device('B');
  const A = await openPage(ctxA, '참가A'),
    B = await openPage(ctxB, '참가B');
  await enter(A, { name: names[1], color: '민트', code });
  await A.waitForSelector('#room:not(.hidden)');
  await enter(B, { name: names[2], color: '소다', code });
  await B.waitForSelector('#room:not(.hidden)');
  await host.waitForFunction(() => document.querySelectorAll('#roster li').length === 3);
  // (d) 내보내기 버튼은 방장 화면에만 있고 방장 자신의 줄에는 없다.
  assert.equal(await A.locator('.kick').count(), 0, '참가자 화면에는 내보내기 버튼 DOM이 없다');
  assert.equal(await B.locator('.kick').count(), 0);
  assert.equal(await host.locator('#roster .kick').count(), 2);
  assert.equal(await host.locator('#roster li:first-child .kick').count(), 0, '방장 줄에는 버튼이 없다');
  const token = await A.evaluate(() => localStorage.getItem('cotton-device'));
  assert.match(token, /^[0-9a-f]{32}$/);
  console.log('(d) 참가자 화면 버튼 없음, 방장 화면에만 버튼 통과');
  // 390px·1280px 방장 대기실 명단 겹침 검사와 스크린샷
  const fits = {};
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    await host.setViewportSize({ width: w, height: h });
    await host.waitForTimeout(200);
    fits[w] = await host.evaluate(() => ({
      scrollOverflow: document.documentElement.scrollWidth > innerWidth,
      rows: [...document.querySelectorAll('#roster li')].map((li) => {
        const row = li.getBoundingClientRect(), name = li.querySelector('.dot').nextSibling;
        const range = document.createRange();
        range.selectNodeContents(name);
        const text = range.getBoundingClientRect(), b = li.querySelector('.kick')?.getBoundingClientRect();
        return { overlap: !!b && text.right > b.left + 0.5, inside: !b || b.right <= row.right + 0.5, wraps: li.scrollHeight > 56 };
      }),
    }));
    assert.equal(fits[w].scrollOverflow, false, w + 'px 가로 스크롤');
    for (const r of fits[w].rows) assert.ok(!r.overlap && r.inside && !r.wraps, w + 'px 명단 줄 겹침 ' + JSON.stringify(r));
    if (shotDir) await host.screenshot({ path: path.join(shotDir, 'lobby-' + w + '.png'), fullPage: true });
  }
  await host.setViewportSize({ width: 450, height: 520 });
  // (a) 대기실 강퇴
  await click(host, '#roster button[aria-label="' + names[1] + ' 내보내기"]');
  assert.equal(await host.textContent('#kickAsk'), names[1] + ' 님을 내보낼까요?');
  await click(host, '#kickNo');
  assert.equal(await host.locator('#roster li').count(), 3, '취소하면 그대로다');
  await click(host, '#roster button[aria-label="' + names[1] + ' 내보내기"]');
  await click(host, '#kickYes');
  await A.waitForSelector('#dialogError');
  assert.match(await A.textContent('#dialogError'), /^방장이 방에서 내보냈어요\./);
  await host.waitForFunction(() => document.querySelectorAll('#roster li').length === 2);
  await B.waitForFunction(() => document.querySelectorAll('#roster li').length === 2);
  for (const p of [host, B]) assert.ok(!(await p.locator('#roster').innerText()).includes(names[1]));
  console.log('(a) 대기실 강퇴: 대상 안내, 방장·참가자 명단 갱신 통과');
  // (b) 같은 기기는 참가·관전 모두 거절, 다른 기기는 입장
  await click(A, '#dismiss');
  await enter(A, { code });
  await A.waitForSelector('#dialogError');
  assert.match(await A.textContent('#dialogError'), /^이 방에서 내보내진 기기예요\./);
  await click(A, '#dismiss');
  await enter(A, { watching: true, code });
  await A.waitForFunction(() => /^이 방에서 내보내진 기기예요\./.test(document.querySelector('#dialogError')?.textContent));
  const ctxC = await device('C');
  const C = await openPage(ctxC, '참가C');
  await enter(C, { name: names[3], color: '레몬', code });
  await C.waitForSelector('#room:not(.hidden)');
  await host.waitForFunction(() => document.querySelectorAll('#roster li').length === 3);
  console.log('(b) 같은 기기 재입장 거절, 다른 기기 입장 통과');
  // (c) 경기 중 강퇴: 기존 이탈 처리(onDepart → race.out)를 그대로 타는지 B의 창 닫기와 비교
  await click(host, '#start');
  await host.waitForFunction(() => window.trial?.tick > 5, null, { polling: 100, timeout: 120000 });
  await click(host, '#rank button[aria-label="' + names[3] + ' 내보내기"]');
  assert.equal(await host.textContent('#kickAsk'), names[3] + ' 님을 내보낼까요?');
  await click(host, '#kickYes');
  await C.waitForFunction(() => /^방장이 방에서 내보냈어요\./.test(document.querySelector('#dialogError')?.textContent));
  await host.waitForFunction((n) => window.trial.players.find((p) => p.name === n)?.alive === false, names[3]);
  const before = await host.evaluate(() => window.trial.tick);
  await host.waitForFunction((t) => window.trial.tick > t + 5 && window.trial.phase === 'racing', before);
  if (shotDir) {
    await host.setViewportSize({ width: 390, height: 844 });
    await host.waitForTimeout(300);
    await host.screenshot({ path: path.join(shotDir, 'race-390.png') });
    await host.setViewportSize({ width: 450, height: 520 });
  }
  await B.close();
  await host.waitForFunction((n) => window.trial.players.find((p) => p.name === n)?.alive === false, names[2]);
  const shape = await host.evaluate((list) =>
    list.map((n) => {
      const p = window.trial.players.find((v) => v.name === n);
      return { alive: p.alive, out: window.trial.events.some((e) => e.type === 'out' && e.to === p.id) };
    }), [names[2], names[3]]);
  assert.deepEqual(shape[0], shape[1], '강퇴와 창 닫기가 같은 이탈 상태가 된다');
  console.log('(c) 경기 중 강퇴: 경기 계속, 기존 이탈 처리와 동일 상태', JSON.stringify(shape[1]));
  // 종료 후·경기 중 재입장도 같은 문구로 거절된다(이미 시작된 방 문구보다 우선).
  await click(C, '#dismiss');
  await enter(C, { name: names[3], code });
  await C.waitForFunction(() => /^이 방에서 내보내진 기기예요\./.test(document.querySelector('#dialogError')?.textContent));
  for (const p of [host, A, C]) assert.ok(!(await p.evaluate(() => document.body.innerText)).includes(token), '토큰이 화면에 보이면 안 된다');
  assert.equal(errors.filter((e) => e.includes(token)).length, 0);
  console.log('경기 중 재입장 거절 통과, 토큰 비노출 확인');
  for (const ctx of contexts) await ctx.close();
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log('통과: 방장 내보내기');
}
// 입장 코드 가리기: 세 화면에서 실제 숫자가 어디에도 없고, 복사는 실제 코드를 넣으며, 꺼진 방은 기존과 같다.
// 사용: node tools/check-room.cjs <결과 JSON> --hide-code [스크린샷 폴더]
async function checkHideCode({ browser, errors, url }) {
  const shotDir = process.argv.slice(3).find((v) => !v.startsWith('--'));
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const origin = new URL(url).origin;
  const contexts = [];
  async function open(label, viewport = { width: 450, height: 520 }) {
    const ctx = await browser.newContext({ viewport });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await ctx.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.setDefaultTimeout(28000);
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(label + ' ' + m.text());
    });
    p.on('pageerror', (e) => errors.push(label + ' ' + (e.stack || e.message)));
    await p.goto(url);
    return p;
  }
  const click = (p, selector) => p.locator(selector).evaluate((b) => b.click());
  async function enter(p, name, watching, code, color) {
    if (name) await p.fill('#nickname', name);
    if (color) await click(p, 'button[aria-label="' + color + '"]');
    await click(p, watching ? '#spectate' : '#join');
    await p.fill('#code', code);
    await click(p, '#codeForm button');
    await p.waitForSelector('#room:not(.hidden)');
  }
  // 코드가 DOM 텍스트, 제목, 속성(title·aria-*·placeholder·value·data-*·alt)에 있는지 찾는다.
  const leaks = (p, code) =>
    p.evaluate((c) => {
      const found = [];
      if (document.title.includes(c)) found.push('document.title');
      if (document.body.innerText.includes(c)) found.push('innerText');
      if (document.body.textContent.includes(c)) found.push('textContent');
      for (const e of document.querySelectorAll('*'))
        for (const a of e.attributes)
          if (/^(title|aria-.*|placeholder|value|alt|data-.*)$/.test(a.name) && a.value.includes(c))
            found.push(e.tagName + '[' + a.name + ']');
      return found;
    }, code);
  const clip = (p) => p.evaluate(() => navigator.clipboard.readText());
  async function copyOf(p) {
    await p.evaluate(() => navigator.clipboard.writeText(''));
    await click(p, '#copy');
    await p.waitForFunction(() => /복사했어요/.test(document.querySelector('#roomNotice').textContent));
    return clip(p);
  }

  // (d) 선택 상태 기억: 기본 꺼짐, 켠 뒤 새로고침해도 유지, localStorage 키 확인
  const host = await open('방장');
  assert.equal(await host.isChecked('#hideCode'), false, '기본값은 꺼짐');
  await host.check('#hideCode');
  assert.equal(await host.evaluate(() => localStorage.getItem('cotton-hide-code')), '1');
  await host.reload();
  assert.equal(await host.isChecked('#hideCode'), true, '새로고침 뒤에도 선택이 유지된다');
  if (shotDir) {
    await host.screenshot({ path: path.join(shotDir, 'lobby-450.png') });
    await host.setViewportSize({ width: 390, height: 844 });
    await host.screenshot({ path: path.join(shotDir, 'lobby-390.png') });
    await host.setViewportSize({ width: 1280, height: 800 });
    await host.screenshot({ path: path.join(shotDir, 'lobby-1280.png') });
    await host.setViewportSize({ width: 450, height: 520 });
  }
  console.log('(d) 옵션 기본 꺼짐, 켠 뒤 새로고침해도 유지');

  // (a)(b) 켠 방: 세 화면 모두 숫자 없음, 복사는 실제 코드
  await host.fill('#nickname', '구름별');
  await click(host, '#create');
  await host.waitForSelector('#room:not(.hidden)');
  const code = await copyOf(host);
  assert.match(code, /^\d{4}$/, '방장 복사값은 실제 4자리');
  const A = await open('참가'), B = await open('관전');
  await enter(A, '달토끼', false, code, '민트');
  await enter(B, '', true, code);
  for (const [label, p] of [['방장', host], ['참가', A], ['관전', B]]) {
    await p.waitForFunction(() => document.querySelector('#capacity')?.textContent.startsWith('2'));
    assert.equal(await p.textContent('#roomCode'), '••••', label + ' 화면은 ••••');
    assert.equal(await p.getAttribute('#roomCode', 'aria-label'), '가려진 접속 코드');
    assert.equal(await p.isVisible('#codeHint'), true, label + ' 안내 표시');
    assert.deepEqual(await leaks(p, code), [], label + ' 화면에 실제 코드가 없어야 한다');
  }
  assert.equal(await copyOf(A), code, '참가자 복사값은 실제 코드');
  assert.equal(await copyOf(B), code, '관전자 복사값도 실제 코드');
  assert.equal(await copyOf(host), code);
  console.log('(a)(b) 켠 방: 방장·참가·관전 DOM에 코드 없음, 복사 3곳 모두 실제 코드', '(코드 ' + code.slice(0, 1) + '***)');
  if (shotDir) {
    await host.screenshot({ path: path.join(shotDir, 'host-room.png') });
    await A.screenshot({ path: path.join(shotDir, 'guest-room.png') });
    await host.setViewportSize({ width: 390, height: 844 });
    await host.screenshot({ path: path.join(shotDir, 'host-room-390.png') });
    await host.setViewportSize({ width: 450, height: 520 });
  }
  // (e) 경기 중 화면에도 코드가 없다(경기·결과 화면에는 원래 코드를 표시하지 않는다)
  await click(host, '#start');
  await host.waitForFunction(() => window.trial?.tick > 5, null, { polling: 100, timeout: 120000 });
  for (const [label, p] of [['방장', host], ['참가', A], ['관전', B]])
    assert.deepEqual(await leaks(p, code), [], label + ' 경기 화면에 실제 코드가 없어야 한다');
  console.log('(e) 경기 중 세 화면에 코드 없음');

  // (c) 끈 방은 기존과 같다
  const host2 = await open('방장2');
  await host2.fill('#nickname', '구름별');
  await click(host2, '#create');
  await host2.waitForSelector('#room:not(.hidden)');
  const code2 = await host2.textContent('#roomCode');
  assert.match(code2, /^\d{4}$/, '끈 방은 숫자를 그대로 표시');
  assert.equal(await host2.getAttribute('#roomCode', 'aria-label'), null);
  assert.equal(await host2.isVisible('#codeHint'), false);
  const A2 = await open('참가2');
  await enter(A2, '달토끼', false, code2, '민트');
  assert.equal(await A2.textContent('#roomCode'), code2);
  assert.equal(await copyOf(A2), code2);
  console.log('(c) 끈 방: 방장·참가자 화면에 숫자 그대로, 안내 없음');

  for (const ctx of contexts) await ctx.close();
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log('통과: 입장 코드 가리기');
}
async function run() {
  const basePath = '/jury-up/';
  const signal = await new Promise((resolve) =>
    PeerServer({ host: '127.0.0.1', port: 0, path: '/' }, resolve),
  );
  const port = signal.address().port;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith(basePath)) return res.writeHead(404).end();
    const asset = '/' + (url.pathname.slice(basePath.length) || 'index.html');
    const file = path.resolve(root, '.' + asset);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
    let data = fs.readFileSync(file);
    // 외부 중개·STUN만 로컬 대역으로 대체한다. 연결 협상과 데이터 전송은 실제 WebRTC를 쓴다.
    const inject = {
      '/vendor/peerjs.min.js': localBroker,
      '/core/race.js': observeAuthority,
      '/game/network.js': observeWire,
      '/game/view.js': observeView,
    }[asset];
    if (inject)
      data +=
        '\n;(' +
        inject.toString() +
        ')(' +
        JSON.stringify(inject === observeAuthority ? (exitOnly ? 'exit' : shieldCourse ? 'shield' : 'normal') : port) +
        ');';
    res.end(data);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + basePath;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || process.env.CHROME_PATH || undefined,
    headless: true,
    args: [
      '--enable-unsafe-swiftshader',
      '--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  });
  const errors = [];
  const session = new Date().toISOString();
  const shieldCourse = process.argv.includes('--shield-course');
  const reusePush = process.argv.includes('--reuse-push'),
    exitOnly = process.argv.includes('--exit-only'),
    kickOnly = process.argv.includes('--kick'),
    hideOnly = process.argv.includes('--hide-code');
  const report =
    process.argv[2] && fs.existsSync(process.argv[2])
      ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
      : {};
  report.complete = false;
  if (reusePush)
    assert.ok(
      report.push?.rttAddedMs === 150 && report.push?.threeViewsShowFall,
      '재사용할 실제 밀침 검증 결과가 필요합니다',
    );
  const persist = () => {
    if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n');
  };
  try {
    const context = await browser.newContext({
      viewport: { width: 450, height: 520 },
      deviceScaleFactor: 0.75,
    });
    let idRequests=0;
    context.on('request',req=>{if(new URL(req.url()).pathname.endsWith('/id'))idRequests++;});
    await context.addInitScript((addDelay) => {
      // 입력·상태 메시지의 도착을 편도 75ms씩 늦춘다. 가입과 종료도 같은 채널을 사용한다.
      window.rtcDiagnostics = [];
      window.trace = [];
      window.io = { sent: 0, received: 0 };
      window.addEventListener('DOMContentLoaded', () => {
        window.joinStages=[];
        new MutationObserver(changes=>{
          for(const change of changes)if(change.target.id==='connectProgress'){
            if(change.oldValue)window.joinStages.push(change.oldValue);
            window.joinStages.push(change.target.dataset.stage);
          }
        }).observe(document.body,{attributes:true,subtree:true,attributeFilter:['data-stage'],attributeOldValue:true});
        const button = document.querySelector('#throw');
        const scan = () => {
          if (!button.classList.contains('hidden') && button.disabled && /초/.test(button.textContent)) {
            window.cooldownDisplay = { text: button.textContent.trim(), disabled: button.disabled };
          }
        };
        new MutationObserver(scan).observe(button, {
          attributes: true,
          childList: true,
          characterData: true,
          subtree: true,
        });
      });
      const Socket = window.WebSocket;
      window.WebSocket = class extends Socket {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', (e) => {
            try {
              trace.push(['중개 수신', JSON.parse(e.data).type]);
            } catch {}
          });
        }
        send(v) {
          try {
            trace.push(['중개 송신', JSON.parse(v).type]);
          } catch {}
          return super.send(v);
        }
      };
      const Candidate = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends Candidate {
        constructor(...args) {
          super(...args);
          window.rtcDiagnostics.push(this);
          this.addEventListener('signalingstatechange', () => trace.push(['서술', this.signalingState]));
          this.addEventListener('iceconnectionstatechange', () =>
            trace.push(['경로', this.iceConnectionState]),
          );
          this.addEventListener('connectionstatechange', () => trace.push(['연결', this.connectionState]));
          this.addEventListener('icecandidate', (e) => {
            if (e.candidate)
              trace.push([
                '후보',
                e.candidate.type,
                e.candidate.protocol,
                /\.local$/.test(e.candidate.address)
                  ? 'mDNS'
                  : e.candidate.address === '127.0.0.1'
                    ? 'loopback'
                    : '기타 주소',
              ]);
          });
          this.addEventListener('datachannel', (e) => {
            trace.push(['채널', e.channel.label]);
            e.channel.addEventListener('message', () => io.received++);
          });
        }
      };
      const send = RTCDataChannel.prototype.send;
      RTCDataChannel.prototype.send = function (data) {
        if (!addDelay) return send.call(this, data);
        if (trace.length < 25) trace.push(['송신', typeof data]);
        setTimeout(() => {
          if (this.readyState === 'open') {
            io.sent++;
            send.call(this, data);
          }
        }, 75);
      };
    }, !exitOnly && !kickOnly && !hideOnly);
    await context.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    async function page(label) {
      const p = await context.newPage();
      p.setDefaultTimeout(28000);
      const issue = (message) => {
        errors.push(label + ' ' + message);
        console.error(label, message);
      };
      p.on('console', (m) => {
        if (m.type() === 'error') issue(m.text());
      });
      p.on('pageerror', (e) => issue(e.stack || e.message));
      await p.goto(shieldCourse ? url + '?shieldCourse' : url);
      return p;
    }
    async function click(p, selector) {
      await p.locator(selector).evaluate((b) => b.click());
    }
    if (hideOnly) {
      await checkHideCode({ browser, errors, url });
      return;
    }
    if (kickOnly) {
      await checkKick({ browser, context, page, click, errors, url });
      return;
    }
    const host = await page('방장'),
      guest = await page('참가'),
      watch = await page('관전');
    const tabs = [host, guest, watch];
    async function join(p, watching, code) {
      await click(p, watching ? '#spectate' : '#join');
      await p.fill('#code', code);
      await click(p, '#codeForm button');
    }
    await host.fill('#nickname', '구름별');
    await click(host, '#create');
    await host.waitForSelector('#room:not(.hidden)');
    const code = await host.textContent('#roomCode');
    assert.match(code, /^\d{4}$/);
    await guest.fill('#nickname', '달토끼');
    await join(guest, false, code);
    await guest.waitForSelector('#dialogError');
    if (!(await guest.textContent('#dialogError')).includes('색상')) {
      console.log(
        '연결 진단',
        await Promise.all(
          [host, guest].map((p) =>
            p.evaluate(async () =>
              Promise.all(
                rtcDiagnostics.map(async (pc) => ({
                  state: pc.connectionState,
                  ice: pc.iceConnectionState,
                  stats: [...(await pc.getStats()).values()]
                    .filter((s) => s.type === 'candidate-pair' || s.type.includes('candidate'))
                    .map((s) => [s.type, s.candidateType || s.state]),
                })),
              ),
            ),
          ),
        ),
      );
      console.log(
        '전이',
        JSON.stringify(await Promise.all([host, guest].map((p) => p.evaluate(() => trace.slice(0, 40))))),
      );
      console.log('콘솔', errors);
    }
    assert.match(await guest.textContent('#dialogError'), /색상/);
    await click(guest, '#dismiss');
    await click(guest, 'button[aria-label="민트"]');
    await join(guest, false, code);
    await guest.waitForSelector('#room:not(.hidden)');
    await join(watch, true, code);
    await watch.waitForSelector('#room:not(.hidden)');
    assert.equal(await host.locator('#roster li').count(), 2);
    const configurations=await Promise.all(tabs.map(p=>p.evaluate(()=>({options:window.joinOptions,stages:[...new Set(window.joinStages)]}))));
    for(const {options} of configurations){
      assert.deepEqual(options.urls,['stun:stun.cloudflare.com:3478','turn:turn.cloudflare.com:3478?transport=udp'],'Worker가 준 ICE 서버를 쓴다');
    }
    for(const participant of configurations.slice(1)){
      assert.match(participant.options.id,/^cotton-hop-guest-/);
      for(const stage of ['broker','transport','admission','room'])assert.ok(participant.stages.includes(stage),'진행 안내 '+stage);
    }
    assert.equal(idRequests,0,'게스트 ID를 발급하는 별도 HTTP 요청이 없다');
    report.room = { codeLength: code.length, players: 2, spectators: 1, duplicateColorRejected: true,
      connectionStages:configurations[2].stages,idAllocationRequests:idRequests,configuredIceUrls:configurations[0].options.urls };
    persist();
    console.log('3탭 입장과 색상 중복 거부 통과');
    if (shieldCourse) {
      await Promise.all(tabs.map(p => p.evaluate(() => {
        window.landings = [];
        window.recordLanding = s => {
          const p = s.players.find(v => v.id !== 'host'), prev = window.landings.at(-1);
          if (p && (!prev || prev.platformId !== p.platformId || prev.grounded !== p.grounded ||
              Math.abs(prev.y - p.y) > .02 || s.time > prev.at + 1)) {
            window.landings.push({tick:s.tick,at:s.time,grounded:p.grounded,platformId:p.platformId,x:p.x,y:p.y});
            if (window.landings.length > 300) window.landings.shift();
          }
        };
      })));
      await click(host, '#start');
      const descent = await (await host.waitForFunction(() => window.beamFixture,null,{timeout:100000})).jsonValue();
      await Promise.all(tabs.map(p => p.waitForFunction(() => window.drawn?.tick > 0,null,{timeout:100000})));
      const landed = await Promise.all(tabs.map(async (p, i) => {
        try {
          const hit = await p.waitForFunction(check => window.landings.find(v => v.tick > check.tick &&
            v.grounded && v.platformId === check.floor && Math.abs(v.y-check.landingY)<.04),
            descent,{timeout:35000,polling:125});
          const start = await p.evaluate(check => window.landings.find(v => v.tick===check.tick &&
            !v.grounded && Math.abs(v.y-check.startY)<.04),descent);
          assert.ok(start,'철골 위 출발 프레임을 모든 화면에서 관찰해야 합니다');
          return {role:['방장','참가','관전'][i],start,landing:await hit.jsonValue()};
        } catch (err) {
          const tracks = await p.evaluate(() => ({
            drawn:window.landings.slice(0,25),
            state:window.wire.latest?.players.find(v=>v.id!=='host'),
            notice:document.querySelector('#netStatus')?.textContent,
          }));
          console.error('철골 아래 착지 위치 진단',JSON.stringify({descent,tracks}));
          throw err;
        }
      }));
      assert.ok(descent.startY-descent.landingY > .5);
      const target = await host.evaluate(() => {
        const r = window.trial, victim = r.players.find(p => p.id !== 'host');
        const pad = r.map.platforms.find(p => p.w >= 17 && !p.amplitude && p.level > 70 && p.collapseAt > r.time + 30);
        for (const p of r.players) {
          const ledge = p === victim ? pad : r.map.levels[pad.level-2][0];
          const x = HopCore.platformX(ledge,r.time,r.climax), y = ledge.y + HopCore.RULES.halfHeight;
          Object.assign(p,{x,y,vx:0,vy:0,grounded:true,platformId:ledge.id});
          r.bodies.get(p.id).setTranslation({x,y},true);
          r.bodies.get(p.id).setLinvel({x:0,y:0},true);
        }
        // 같은 프레임의 서로 다른 세 돌풍에 대해 실제 획득·차단·밀침을 순서대로 판정한다.
        r.items.push({id:++r.serial,kind:'shield',pad:pad.id,x:pad.x,y:victim.y,until:r.time+5});
        for (let i=0;i<3;i++) r.hazards.push({id:++r.serial,kind:'gust',pad:pad.id,x:pad.x,y:victim.y,
          born:r.time-1,until:r.time+3,dir:1,hit:new Set()});
        // 각 화면의 대기 속도와 무관하게 참가자가 세 번째 돌풍으로 실제 이동한 다음 결승 장면을 준비한다.
        const startTick = r.tick, startX = victim.x;
        const step = r.step;
        r.step = function(...args) {
          if(!window.encounterSetup && r.tick-startTick>=15 && victim.x>startX+.5 &&
              r.events.some(e=>e.t>startTick*HopCore.DT && e.type==='hazard' && e.kind==='gust' && e.to===victim.id)){
            const ledge=r.map.platforms.find(p=>p.y>r.bossY && p.w>=17 && p.kind!=='goal');
            window.encounterSetup={pushDistance:victim.x-startX,level:ledge.level};
            for(const p of r.players){
              const x=ledge.x+(p===victim?0:-3),y=ledge.y+HopCore.RULES.halfHeight;
              Object.assign(p,{x,y,vx:0,vy:0,grounded:true,platformId:ledge.id,windUntil:0,windSpeed:0});
              r.bodies.get(p.id).setTranslation({x,y},true);
              r.bodies.get(p.id).setLinvel({x:0,y:0},true);
            }
            for(let i=0;i<2;i++)r.items.push({id:++r.serial,kind:'spring',pad:ledge.id,x:ledge.x,y:victim.y,until:r.time+5});
          }
          if(window.readyForGoal && !window.goalSetup){
            const goal=r.map.levels.at(-1)[0], x=goal.x, y=goal.y-HopCore.RULES.halfHeight-.1;
            window.goalSetup={pushDistance:window.encounterSetup.pushDistance,atTick:r.tick,goalPad:goal.id,roseAboveDeck:false};
            Object.assign(victim,{x,y,vx:0,vy:13,grounded:false,platformId:null,windUntil:0,windSpeed:0});
            r.bodies.get(victim.id).setTranslation({x,y},true);
            r.bodies.get(victim.id).setLinvel({x:0,y:13},true);
          }
          const result=step.apply(r,args),setup=window.goalSetup;
          if(setup){
            if(victim.vy>0 && victim.y-HopCore.RULES.halfHeight>r.map.goalY && r.phase==='racing')setup.roseAboveDeck=true;
            if(r.phase==='finished'){setup.landingTick=r.tick;r.step=step;}
          }
          return result;
        };
        return victim.id;
      });
      const copies = await Promise.all(tabs.map(async p => {
        await p.waitForFunction(id => window.drawn?.events.some(e => e.type === 'shieldBlock' && e.to === id),target,{timeout:60000});
        return p.evaluate(id => {
          const map = HopCore.generateMap(trialSeed), victim = drawn.players.find(p=>p.id===id);
          return {limit:map.limit,floors:map.levels.length-1,barriers:map.barriers.length,seed:map.seed,
            shieldCharges:victim.shieldCharges,blocks:drawn.events.filter(e=>e.to===id&&e.type==='shieldBlock').map(e=>e.remaining),
            pushed:drawn.events.some(e=>e.to===id&&e.type==='hazard'&&e.kind==='gust')};
        },target);
      }));
      assert.deepEqual(copies[0],copies[1]);
      assert.deepEqual(copies[0],copies[2]);
      assert.equal(copies[0].limit,300);
      assert.ok(copies[0].barriers>0 && copies[0].pushed);
      assert.equal(copies[0].shieldCharges,0);
      assert.deepEqual(copies[0].blocks,[1,0]);
      await Promise.all(tabs.map(page=>page.waitForFunction(id=>{
        const frames=Object.values(window.encounterFrames||{});
        return frames.some(s=>s.candy.some(p=>p.id===id && p.stacks>=2)) &&
          frames.some(s=>s.boss.action==='aim') && ['meteor','ufoBolt'].every(kind=>
            ['warning','flying'].every(phase=>frames.some(s=>s.hazards.some(o=>o.kind===kind && o.phase===phase))));
      },target,{timeout:120000,polling:120})));
      const history=await Promise.all(tabs.map(page=>page.evaluate(()=>window.encounterFrames)));
      const common=Object.values(history[0]).filter(s=>history.every(frames=>frames[s.tick]));
      const encounterSnapshots={};
      function checkSnapshot(key,predicate){
        const s=common.find(predicate);
        assert.ok(s,'세 탭이 모두 수신한 '+key+' 스냅샷');
        for(const frames of history.slice(1))assert.deepEqual(frames[s.tick],s,'같은 틱의 보스·궤적·사탕 상태 일치');
        encounterSnapshots[key]=s.tick;
      }
      checkSnapshot('stackedCandy',s=>s.candy.some(p=>p.id===target && p.stacks>=2));
      checkSnapshot('ufoAim',s=>s.boss.action==='aim');
      for(const kind of ['meteor','ufoBolt'])for(const phase of ['warning','flying'])
        checkSnapshot(kind+'_'+phase,s=>s.hazards.some(o=>o.kind===kind && o.phase===phase));
      const encounter=await host.evaluate(()=>{window.readyForGoal=true;return window.encounterSetup;});
      console.log('같은 틱의 사탕 중첩·UFO 조준·유성과 광선 예고 및 발사 스냅샷 일치');
      const goalFixture=await finish();
      const goalSetup = await host.evaluate(() => window.goalSetup);
      assert.ok(goalSetup.pushDistance > .5 && goalSetup.roseAboveDeck && goalSetup.landingTick>goalSetup.atTick+1);
      const decks=await Promise.all(tabs.map(page=>page.evaluate(id=>{
        const winner=drawn.players.find(p=>p.id===id);
        return {grounded:winner.grounded,pad:winner.platformId};
      },target)));
      for(const deck of decks)assert.deepEqual(deck,{grounded:true,pad:goalSetup.goalPad});
      goalSetup.matchingLandings=decks.length;
      assert.equal(goalFixture.winner,target);
      assert.equal(goalFixture.reason,'goal');
      assert.deepEqual(errors,[]);
      Object.assign(report,{complete:true,basePath,rttAddedMs:150,courseAndShield:copies[0],
        beamDescent:{startY:descent.startY,landingY:descent.landingY,platformId:descent.floor,level:descent.level,
          matchingViews:landed.length,landed},encounter:{...encounter,ticks:encounterSnapshots,matchingViews:3},goalSetup,goalFixture,matchingViews:3,consoleErrors:errors});
      persist();
      console.log('새 코스, 방울 두 번 차단 뒤 세 번째 밀침, GOAL 우승자와 순위가 세 화면에서 일치했습니다.');
      return;
    }
    // 참가자 브라우저에서 실제 키 이벤트만 보낸다. 재경기에는 시작 배치도 변경하지 않는다.
    async function pilot(page, hostPlayer, nextRound) {
      await page.evaluate(
        ({ hostPlayer, nextRound }) => {
          const oldSeed = window.trialSeed;
          let controller = null,
            id = null,
            keys = {},
            started = false,
            seen = -1;
          clearInterval(window.pilot);
          window.pilot = setInterval(() => {
            const s = hostPlayer ? window.trial : window.wire?.latest;
            if (!s || (nextRound && window.trialSeed === oldSeed)) return;
            if (s.phase === 'finished') {
              if (started) clearInterval(window.pilot);
              return;
            }
            if (s.tick === seen) return;
            seen = s.tick;
            if (!controller) {
              const runner = s.players.find((p) => (hostPlayer ? p.id === 'host' : p.id !== 'host'));
              if (!runner) return;
              id = runner.id;
              controller = HopBots.createController(
                trialSeed,
                [{ ...runner, skill: 0 }],
                HopCore.generateMap(trialSeed),
              );
            }
            started = true;
            const v = controller.inputs(s)[id];
            for (const [code, on] of [
              ['ArrowRight', v.move === 1],
              ['ArrowLeft', v.move === -1],
              ['Space', v.jump],
            ]) {
              if (!!keys[code] !== !!on)
                window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }));
              keys[code] = !!on;
            }
          }, 16);
        },
        { hostPlayer, nextRound },
      );
    }
    async function finish() {
      await Promise.all(
        tabs.map((p) =>
          p.waitForFunction(() => window.drawn?.phase === 'finished', null, {
            polling: 150,
            timeout: 450000,
          }),
        ),
      );
      const copies = await Promise.all(
        tabs.map((p) =>
          p.evaluate(() => ({
            winner: drawn.winner,
            ranks: drawn.ranks,
            names: [...document.querySelectorAll('#rank .name')].map((o) => o.textContent),
            reason: drawn.reason,
            time: drawn.time,
          })),
        ),
      );
      assert.deepEqual(copies[0], copies[1]);
      assert.deepEqual(copies[0], copies[2]);
      assert.ok(copies[0].winner);
      return copies[0];
    }

    async function nextRound() {
      const previous = await host.evaluate(() => window.trialSeed);
      await host.waitForSelector('#again:not(.hidden)', { timeout: 60000 });
      await click(host, '#again');
      await Promise.all(
        tabs.map((p) =>
          p.waitForFunction(
            (seed) => window.trialSeed !== seed && window.drawn?.phase === 'racing' && drawn.tick > 0,
            previous,
            { polling: 150, timeout: 150000 },
          ),
        ),
      );
    }

    async function checkDeparture() {
      const phase = await host.evaluate(() => window.trial?.phase);
      const at = Date.now();
      await host.close();
      function notice() {
        const dialog = document.querySelector('#dialog');
        const message = dialog?.open && document.querySelector('#dialogError')?.textContent;
        if (message && message.includes('방장')) return message;
        const banner = document.querySelector('#notice');
        return banner?.getClientRects().length && banner.textContent.includes('방장')
          ? banner.textContent
          : null;
      }
      try {
        await Promise.all(
          [guest, watch].map((p) => p.waitForFunction(notice, null, { polling: 200, timeout: 125000 })),
        );
      } catch (e) {
        console.log(
          '방장 종료 후 화면',
          JSON.stringify(
            await Promise.all(
              [guest, watch].map((p) =>
                p.evaluate(() => ({
                  notice: document.querySelector('#notice')?.textContent,
                  dialog: document.querySelector('#dialog')?.innerText,
                  open: document.querySelector('#dialog')?.open,
                  phase: window.drawn?.phase,
                  tick: window.drawn?.tick,
                  rtc: rtcDiagnostics.map((pc) => pc.connectionState),
                })),
              ),
            ),
          ),
        );
        throw e;
      }
      report.hostExit = await Promise.all([guest, watch].map((p) => p.evaluate(notice)));
      report.hostExitCheck = {
        run: session,
        phaseWhenClosed: phase,
        rttAddedMs: exitOnly ? 0 : 150,
        observedWithinSeconds: (Date.now() - at) / 1000,
      };
      report.consoleErrors = errors;
      persist();
      assert.equal(errors.length, 0);
      assert.ok(report.throw?.cooldownButton);
      assert.ok(report.naturalRound?.final?.winner && report.push?.threeViewsShowFall && report.rematch);
      report.complete = true;
      persist();
      console.log(JSON.stringify(report, null, 2));
    }
    if (exitOnly) {
      await click(host, '#start');
      await Promise.all(
        tabs.map((p) =>
          p.waitForFunction(() => window.drawn?.tick > 0, null, { polling: 150, timeout: 180000 }),
        ),
      );
      await checkDeparture();
      return;
    }
    // 일반 키 입력만 사용하는 기본 출발 경기부터 실행한다. 접촉 재현 배치는 이후 회차만 적용한다.
    await Promise.all([pilot(host, true, true), pilot(guest, false, true)]);
    await click(host, '#start');
    console.log('기본 출발선 두 참가자의 자동 키 입력 시작');
    const naturalFinal = await finish(),
      spawn = await host.evaluate(() => window.naturalSpawn);
    assert.equal(spawn?.length, 2);
    for (const p of spawn) assert.ok(p.y < 1 && p.peak === 0);
    assert.equal(await watch.locator('#touch').isVisible(), false);
    const course = await host.evaluate(() => ({
      seed: window.trial.map.seed,
      floors: window.trial.map.levels.length - 1,
      limit: window.trial.map.limit,
    }));
    report.naturalRound = { run: session, ...course, untouchedSpawns: spawn, final: naturalFinal };
    report.basePath = basePath;
    report.final = naturalFinal;
    persist();
    console.log('기본 출발선 경기 종료·세 화면 우승자 및 순위 일치', naturalFinal.reason, naturalFinal.time);
    await nextRound();
    report.rematch = true;
    persist();
    await Promise.all(tabs.map((p) => p.waitForFunction(() => drawn.players[0].alive === false)));
    try {
      await Promise.all(
        tabs.map((p) =>
          p.waitForFunction(() => drawn.events.some((e) => e.type === 'stun'), null, {
            polling: 125,
            timeout: 60000,
          }),
        ),
      );
    } catch (e) {
      console.log(
        '훼방 진단',
        JSON.stringify(
          await Promise.all(
            tabs.map((p) =>
              p.evaluate(() => ({
                t: drawn.time,
                phase: drawn.phase,
                players: drawn.players.map((p) => ({
                  x: p.x,
                  y: p.y,
                  alive: p.alive,
                  stun: p.stunUntil,
                  throwAt: p.throwAt,
                  shield: p.shieldUntil,
                })),
                shots: drawn.shots,
                events: drawn.events.slice(-10),
                attempt: window.throwClick,
                button: document.querySelector('#throw').outerHTML,
              })),
            ),
          ),
        ),
      );
      throw e;
    }
    const details = await Promise.all(
      tabs.map((p) =>
        p.evaluate(() => {
          const s = drawn,
            ev = s.events.find((e) => e.type === 'stun');
          return {
            from: ev.from,
            to: ev.to,
            t: ev.t,
            stunUntil: s.players[1].stunUntil,
            cooldownUntil: s.players[0].throwAt,
            label: document.querySelector('#feed').textContent.includes('구름별 → 달토끼'),
            out: s.players[0].alive === false,
          };
        }),
      ),
    );
    assert.deepEqual(details[0], details[1]);
    assert.deepEqual(details[0], details[2]);
    assert.ok(details[0].label);
    const cooldown = await host.evaluate(() => window.cooldownDisplay);
    report.throw = {
      sameEventAndTimers: true,
      namePairShown: true,
      cooldownButton: !!cooldown,
      display: cooldown,
      ...details[0],
    };
    persist();
    console.log('탈락, 던지기, 기절, 쿨타임 및 사건 전파 통과');

    report.throw.run = session;
    persist();
    if (!reusePush) {
      // 첫 판에서 출발선부터 결말까지 검증했다. 훼방 재현 뒤에는 생존자가 결승을 통과해 다음 접촉 장면을 연다.
      await host.evaluate(() => {
        const race = window.trial, survivor = race.players.find(p => p.alive);
        if (!survivor || race.phase === 'finished') return;
        const goal = race.map.levels.at(-1)[0], x = goal.x, y = goal.y - HopCore.RULES.halfHeight - .1;
        Object.assign(survivor, { x, y, vx: 0, vy: 13, grounded: false, platformId: null });
        const body = race.bodies.get(survivor.id);
        body.setTranslation({x, y}, true);
        body.setLinvel({x: 0, y: 13}, true);
      });
      await finish();
      await nextRound();
      const setup = await host.evaluate(() => window.initialContact);
      await guest.waitForFunction((top) => drawn.players[0].y > top, setup.top);
      console.log('밀침 시작 위치 동기화');
      await Promise.all(
        tabs.map((p) =>
          p.evaluate((s) => {
            window.fall = s;
            window.fell = false;
          }, setup),
        ),
      );
      await guest.keyboard.down('ArrowRight');
      try {
        await Promise.all(
          tabs.map((p) => p.waitForFunction(() => window.fell, null, { polling: 100, timeout: 22000 })),
        );
      } catch (err) {
        console.log(
          '낙하 장면',
          setup,
          JSON.stringify(
            await Promise.all(
              tabs.map((p) =>
                p.evaluate(() => ({
                  t: drawn?.time,
                  players: drawn?.players.map((p) => [p.x, p.y, p.vx, p.alive]),
                  fell: window.fell,
                  focus: document.activeElement?.id,
                })),
              ),
            ),
          ),
          errors,
        );
        throw err;
      }
      await guest.keyboard.up('ArrowRight');
      report.push = { rttAddedMs: 150, threeViewsShowFall: true };
      persist();
      console.log('편도 75ms 지연에서 밀쳐 낙하 일치');

      report.push.run = session;
      persist();
    }
    await checkDeparture();
  } finally {
    await browser.close();
    server.close();
    signal.close();
  }
}
run().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
