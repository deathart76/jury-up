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
  const Original = window.Peer;
  window.Peer = class extends Original {
    constructor(id, opts) {
      super(id, { ...opts, host: '127.0.0.1', port, path: '/', secure: false, config: { iceServers: [] } });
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
  HopNet.open = (hooks) => {
    const state = hooks.onState,
      start = hooks.onStart;
    hooks.onState = (s, ack) => {
      window.receivedTick = s.tick;
      return state(s, ack);
    };
    hooks.onStart = (info) => {
      window.trialSeed = info.seed;
      return start(info);
    };
    return (window.wire = open(hooks));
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
        if (window.fall && s.players[0].x > fall.edge && s.players[0].y < fall.top - 0.15) window.fell = true;
        return draw(s, opts);
      };
      return view;
    },
  };
}

async function run() {
  const signal = await new Promise((resolve) =>
    PeerServer({ host: '127.0.0.1', port: 0, path: '/' }, resolve),
  );
  const port = signal.address().port;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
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
    }[url.pathname];
    if (inject)
      data +=
        '\n;(' +
        inject.toString() +
        ')(' +
        JSON.stringify(inject === observeAuthority && exitOnly ? 'exit' : port) +
        ');';
    res.end(data);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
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
    exitOnly = process.argv.includes('--exit-only');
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
    await context.addInitScript((addDelay) => {
      // 입력·상태 메시지의 도착을 편도 75ms씩 늦춘다. 가입과 종료도 같은 채널을 사용한다.
      window.rtcDiagnostics = [];
      window.trace = [];
      window.io = { sent: 0, received: 0 };
      window.addEventListener('DOMContentLoaded', () => {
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
    }, !exitOnly);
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
      await p.goto(url);
      return p;
    }
    async function click(p, selector) {
      await p.locator(selector).evaluate((b) => b.click());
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
    report.room = { codeLength: code.length, players: 2, spectators: 1, duplicateColorRejected: true };
    persist();
    console.log('3탭 입장과 색상 중복 거부 통과');
    if (shieldCourse) {
      await click(host, '#start');
      await Promise.all(tabs.map(p => p.waitForFunction(() => window.drawn?.tick > 0, null, {timeout: 100000})));
      const target = await host.evaluate(() => {
        const r = window.trial, victim = r.players.find(p => p.id !== 'host');
        const pad = r.map.platforms.find(p => p.w >= 17 && p.level > 70 && p.collapseAt > r.time + 30);
        for (const p of r.players) {
          const x = pad.x + (p === victim ? 0 : -6), y = pad.y + HopCore.RULES.halfHeight;
          Object.assign(p,{x,y,vx:0,vy:0,grounded:true,platformId:pad.id});
          r.bodies.get(p.id).setTranslation({x,y},true);
          r.bodies.get(p.id).setLinvel({x:0,y:0},true);
        }
        // 같은 프레임의 서로 다른 세 돌풍에 대해 실제 획득·차단·밀침을 순서대로 판정한다.
        r.items.push({id:++r.serial,kind:'shield',pad:pad.id,x:pad.x,y:victim.y,until:r.time+5});
        for (let i=0;i<3;i++) r.hazards.push({id:++r.serial,kind:'gust',pad:pad.id,x:pad.x,y:victim.y,
          born:r.time-1,until:r.time+3,dir:1,hit:new Set()});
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
      // 결승 바로 아래에서 한 번의 정상 상승으로 GOAL 영역을 통과시키고 세 화면의 최종 상태를 비교한다.
      await host.evaluate(id => {
        const r=window.trial, p=r.players.find(v=>v.id===id), goal=r.map.levels.at(-1)[0];
        const x=goal.x, y=goal.y-HopCore.RULES.halfHeight-.1;
        Object.assign(p,{x,y,vx:0,vy:13,grounded:false,platformId:null});
        r.bodies.get(id).setTranslation({x,y},true);
        r.bodies.get(id).setLinvel({x:0,y:13},true);
      },target);
      const goalFixture=await finish();
      assert.equal(goalFixture.winner,target);
      assert.equal(goalFixture.reason,'goal');
      assert.deepEqual(errors,[]);
      Object.assign(report,{complete:true,rttAddedMs:150,courseAndShield:copies[0],goalFixture,matchingViews:3,consoleErrors:errors});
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
            timeout: 310000,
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
    report.naturalRound = { run: session, untouchedSpawns: spawn, final: naturalFinal };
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
      await pilot(guest, false, false);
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
