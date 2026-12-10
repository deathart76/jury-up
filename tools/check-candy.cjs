'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
globalThis.RAPIER = require('../vendor/rapier.js');
const core = require('../core/race.js');
const seed = 27;
const roster = [
  { id: 'pink', name: '사탕 토끼', color: '#fc91ae' },
  { id: 'mint', name: '민트 토끼', color: '#78d4b1' },
];
const round = value => Math.round(value * 10000) / 10000;
function near(a, b, tolerance = 0.002) {
  assert.ok(Math.abs(a - b) < tolerance, `${a}와 ${b}의 차이가 허용 범위를 넘었습니다.`);
}

// 실제 발판과 아이템 판정에 위치만 공급한다.
function place(race, player, pad, x = core.platformX(pad, race.time, race.climax)) {
  const y = pad.y + core.RULES.halfHeight;
  Object.assign(player, {x, y, vx: 0, vy: 0, grounded: true, platformId: pad.id, contactTime: 0});
  const body = race.bodies.get(player.id);
  body.setTranslation({x, y}, true);
  body.setLinvel({x: 0, y: 0}, true);
}
function item(race, pad, kind) {
  race.items.push({id: ++race.serial, kind, pad: pad.id, x: pad.x, y: pad.y + 0.7, until: race.time + 8});
}
function jump(race, p) {
  const startY = p.y, x = p.x;
  let top = startY;
  race.step({[p.id]: {move: 0, jump: true}});
  const firstVy = p.vy;
  for (let tick = 0; tick < 90; tick++) {
    top = Math.max(top, p.y);
    near(p.x, x);
    if (p.vy <= 0) return {startY, apexY: round(top), riseM: round(top - startY), firstTickVy: round(firstVy)};
    race.step();
  }
  throw Error('점프 정점을 찾지 못했습니다.');
}
function practiceJump(test) {
  const r = core.createRace(seed, roster.slice(0,1), 'practice');
  try {
    const p = r.players[0], pad = r.map.platforms[0];
    assert.ok(!r.map.barriers.some(b => b.y < pad.y + 6));
    if (test !== '기본') item(r,pad,'spring');
    r.step();
    const pickup = r.events.find(e => e.type === 'pickup' && e.kind === 'spring' && e.to === p.id);
    const activeUntil = p.springUntil;
    if (test !== '기본') {
      assert.ok(pickup);
      assert.equal(r.items.length,0);
      near(activeUntil - pickup.t,2.1);
      assert.equal(p.springJump,14);
    }
    if (test === '만료') while (r.time < activeUntil) r.step();
    const at = r.time;
    const result = jump(r,p);
    return {...result, inputAt: round(at), pickedAt: pickup ? round(pickup.t) : null, activeUntil: round(activeUntil)};
  } finally { r.dispose(); }
}
function ceiling() {
  const r = core.createRace(seed,roster.slice(0,1),'practice');
  try {
    const p = r.players[0], pad = r.map.levels[6][0], beam = r.map.barrierRows[6][1];
    place(r,p,pad);
    item(r,pad,'spring');
    item(r,pad,'shield');
    r.step();
    assert.equal(r.snapshot().players[0].shieldCharges,2);
    assert.ok(p.springUntil > r.time);
    place(r,p,pad,core.barrierX(beam,r.time));
    const result = jump(r,p);
    const maxY = beam.y - beam.h / 2 - core.RULES.halfHeight;
    near(result.apexY,maxY);
    return {level:pad.level, centerYUnderBeam:round(maxY), observedApexY:result.apexY, remainingShield:p.shieldCharges};
  } finally { r.dispose(); }
}
function stackedJump(pickups) {
  const r = core.createRace(seed,roster.slice(0,1),'practice');
  try {
    r.nextItem = Infinity;
    const p = r.players[0], pad = r.map.platforms[0];
    let previousUntil = 0;
    for (let i=0;i<pickups;i++) {
      for (let n=0;n<10;n++) r.step();
      item(r,pad,'spring');
      r.step();
      assert.equal(p.springStacks,Math.min(i+1,4));
      assert.ok(p.springUntil>previousUntil);
      previousUntil=p.springUntil;
    }
    const {springJump:launch,springStacks:stacks} = p;
    const {riseM} = jump(r,p);
    while (r.time<p.springUntil) r.step();
    assert.equal(p.springStacks,0);
    place(r,p,pad);
    item(r,pad,'spring'); r.step();
    assert.equal(p.springStacks,1);
    assert.equal(p.springJump,14);
    return {pickups,stacks,launch,riseM};
  } finally { r.dispose(); }
}
function raceBenefits() {
  const r = core.createRace(seed,roster,'race');
  try {
    const [front, back] = r.players;
    const floor = r.map.levels.find(row => row[0].y > 12)[0], start = r.map.platforms[0];
    place(r,front,floor);
    place(r,back,start);
    item(r,floor,'spring'); item(r,start,'spring'); item(r,start,'shield');
    r.step();
    const s = r.snapshot(), [leader,trailer] = s.players;
    const gap = leader.y - trailer.y;
    assert.deepEqual(s.events.filter(e=>e.type==='pickup').map(e=>[e.to,e.kind]),
      [[front.id,'spring'],[back.id,'spring'],[back.id,'shield']]);
    near(leader.springJump,14); near(leader.springUntil - s.time,2.1);
    near(trailer.springJump,14 + gap * .37); near(trailer.springUntil - s.time,2.1 + gap * .23);
    assert.ok(trailer.springJump > leader.springJump && trailer.springUntil > leader.springUntil);
    assert.equal(trailer.shieldCharges,2); near(trailer.shieldUntil - s.time,5);
    r.step(Object.fromEntries(r.players.map(p => [p.id,{move:0,jump:true}])));
    for (const [player,launch] of [[front,leader.springJump],[back,trailer.springJump]])
      near(player.vy,launch-core.RULES.gravity*core.DT);
    return {heightGapM:round(gap), leader:{launchMps:round(leader.springJump),durationS:round(leader.springUntil-s.time)},
      trailer:{launchMps:round(trailer.springJump),durationS:round(trailer.springUntil-s.time),
        shieldCharges:trailer.shieldCharges,shieldDurationS:round(trailer.shieldUntil-s.time)}};
  } finally { r.dispose(); }
}
async function physics() {
  await RAPIER.init();
  const basic = practiceJump('기본'), candy = practiceJump('도약'), expired = practiceJump('만료');
  assert.ok(candy.riseM > basic.riseM);
  assert.equal(expired.riseM,basic.riseM);
  near(candy.firstTickVy,14-core.RULES.gravity*core.DT);
  near(basic.firstTickVy,core.RULES.jump-core.RULES.gravity*core.DT);
  const stacks = [1,2,3,4,5].map(stackedJump);
  assert.ok(stacks.slice(1,4).every((entry,i)=>entry.riseM>stacks[i].riseM));
  assert.equal(stacks[3].riseM,stacks[4].riseM);
  return {seed,mode:'practice',basic,candy,expired,addedHeightM: round(candy.riseM-basic.riseM),
    stacks,race:raceBenefits(), ceiling:ceiling()};
}

// 정적 배포 파일을 그대로 열어 실제 HUD와 카메라를 관찰한다.
function observeGame(photograph) {
  if (photograph) {
    const frame = requestAnimationFrame.bind(window);
    // 캡처에 한해 실제로 표시된 한 프레임을 보존한다. 캡처가 끝나면 정상 시계로 되돌아간다.
    window.requestAnimationFrame = callback => frame(time => {
      if (window.candyPhotoPending && callback.name === 'animate') window.resumeCandyFrame = () => frame(callback);
      else callback(time);
    });
  }
  for (const [name, method, property] of [
    ['HopCore','createRace','candyRace'], ['HopView','create','candyView'],
  ]) {
    Object.defineProperty(window,name,{configurable:true,set(api){
      const create = api[method];
      const observed = (...args) => {
        if (method === 'createRace' && args[2] === 'practice') args[0] = 27;
        return (window[property] = create(...args));
      };
      Object.defineProperty(window,name,{configurable:true,writable:true,value:{...api,[method]:observed}});
    }});
  }
}
async function inspectScreen(page,spectator) {
  const settings = await page.evaluate(isSpectator => {
    const r = window.candyRace, view = window.candyView;
    const p = r.players.find(v => v.id === (isSpectator ? view.focusId : 'local'));
    // 이번 검사는 고정 위치에 놓은 두 사탕의 획득과 만료만 추적한다.
    r.items.length=0;
    r.nextItem=Infinity;
    const status = document.querySelector('#springStatus'), shield = document.querySelector('#danger');
    const camera = document.querySelector('#cameraTag'), scene = document.querySelector('#scene');
    const visible = el => {
      const rect = el.getBoundingClientRect();
      return !!(rect.width && rect.height && rect.right>0 && rect.left<innerWidth && rect.bottom>0 &&
        rect.top<innerHeight && getComputedStyle(el).visibility!=='hidden');
    };
    const pad = isSpectator ? r.map.levels[18][0] : r.map.platforms[0];
    const center = HopCore.platformX(pad,r.time,r.climax);
    const x = isSpectator ? center : center + 2.2, y = pad.y + HopCore.RULES.halfHeight;
    Object.assign(p,{x,y,vx:0,vy:0,grounded:true,platformId:pad.id});
    r.bodies.get(p.id).setTranslation({x,y},true);
    r.bodies.get(p.id).setLinvel({x:0,y:0},true);
    const sample = () => ({at:r.time,label:status.textContent,visible:visible(status),shield:shield.textContent,
      fill:Number(status.style.getPropertyValue('--remaining')),
      camera:camera.textContent,charges:p.shieldCharges,shieldUntil:p.shieldUntil,boostUntil:p.springUntil});
    const result = window.candyScreen = {target:p.name, before:sample(), during:null, expired:null, labels:[],fills:[]};
    const since = r.time;
    const observe = () => {
      const pickup = r.events.find(e=>e.type==='pickup' && e.to===p.id && e.kind==='spring' && e.t>since);
      const worldLabel = [...scene.querySelectorAll('span')].find(v=>v.textContent==='도약 사탕 ↑' && visible(v));
      if (worldLabel && !result.worldLabel && !pickup) result.worldLabel = worldLabel.textContent;
      if (!pickup) return;
      result.pickedAt = pickup.t;
      const active = sample();
      if (p.springUntil > r.time && active.visible && active.label.includes('도약 사탕 ×2') &&
          (isSpectator ? active.camera.includes(p.name) && active.label.includes(p.name) : active.shield.includes('보호 방울'))) {
        if (!result.during) result.during = active;
        if (result.labels.at(-1)!==active.label) {
          result.labels.push(active.label);
          result.fills.push(active.fill);
        }
        if (window.takeCandyPhoto && result.labels.length >= 2 && !result.photo) {
          result.photo = '촬영 중';
          window.candyPhotoPending = true;
          setTimeout(async () => {
            try { await window.takeCandyPhoto(isSpectator); result.photo = '촬영 완료'; }
            finally { window.candyPhotoPending = false; window.resumeCandyFrame?.(); }
          },40);
        }
      }
      if (result.during && r.time >= p.springUntil && !active.visible && !active.label &&
          (!isSpectator || active.camera.includes(p.name))) result.expired ||= active;
    };
    new MutationObserver(observe).observe(document.querySelector('#game'),{
      attributes:true,childList:true,subtree:true,characterData:true,
    });
    for (const kind of ['spring','spring','shield']) r.items.push({id:++r.serial,kind,pad:pad.id,x:center,y:pad.y+.7,until:r.time+15});
    return {name:p.name,local:!isSpectator};
  },spectator);
  if (!spectator) {
    await page.waitForFunction(()=>window.candyScreen.worldLabel);
    await page.keyboard.down('ArrowLeft');
  }
  try {
    await page.waitForFunction(()=>window.candyScreen.during,undefined,{polling:60,timeout:20000});
  } finally {
    if (!spectator) await page.keyboard.up('ArrowLeft');
  }
  await page.waitForFunction(()=>window.candyScreen.expired,undefined,{polling:60,timeout:18000});
  const s = await page.evaluate(()=>window.candyScreen);
  assert.equal(s.before.visible,false);
  assert.equal(s.during.charges,2);
  assert.ok(s.during.at >= s.pickedAt && s.during.at < s.during.boostUntil);
  assert.ok(s.expired.at >= s.during.boostUntil && !s.expired.visible);
  assert.ok(s.labels.length >= 2,'잔여 시간의 감소가 실제 HUD에서 관찰되어야 합니다.');
  assert.ok(s.fills[0]<=1 && s.fills.at(-1)<s.fills[0] && s.fills.at(-1)>0);
  assert.match(s.during.label,/도약 사탕 ×2 · 남은 \d+\.\d초$/);
  for (const text of s.labels) assert.ok(Number(text.match(/([\d.]+)초$/)[1]) <= 2.1);
  if (spectator) assert.ok(s.during.label.startsWith(settings.name+' · '));
  else {
    assert.equal(s.worldLabel,'도약 사탕 ↑');
    assert.match(s.during.shield,/보호 방울 2\/2/);
    if (s.expired.charges>0 && s.expired.at<s.expired.shieldUntil) assert.match(s.expired.shield,/보호 방울 2\/2/);
    else assert.doesNotMatch(s.expired.shield,/보호 방울/);
  }
  return s;
}
async function browserCheck() {
  const {chromium} = require('playwright');
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,
    args:['--enable-unsafe-swiftshader']});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});
    await context.addInitScript(observeGame,!!process.env.CAPTURE_DIR);
    const page = await context.newPage(), errors = [];
    if (process.env.CAPTURE_DIR) {
      fs.mkdirSync(process.env.CAPTURE_DIR,{recursive:true});
      const cdp = await context.newCDPSession(page);
      await page.exposeFunction('takeCandyPhoto',async spectating => {
        const {data} = await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});
        fs.writeFileSync(path.join(process.env.CAPTURE_DIR,spectating?'candy-watch.png':'candy-practice.png'),
          Buffer.from(data,'base64'));
      });
    }
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {if (msg.type()==='error') errors.push(msg.text());});
    const url = pathToFileURL(path.resolve(__dirname,'../index.html'));
    await page.goto(url.href);
    await page.locator('#practice').click();
    await page.waitForFunction(()=>window.candyRace?.tick>1 && window.candyView?.focusId);
    const practice = await inspectScreen(page,false);
    url.searchParams.set('mode','demo');
    url.searchParams.set('seed',String(seed));
    await page.goto(url.href);
    await page.waitForFunction(()=>window.candyRace?.tick>1 && window.candyView?.focusId,undefined,{timeout:60000})
      .catch(async error=>{
        const notice=await page.locator('#notice').textContent();
        throw Error('관전 시작 실패 · '+notice+' · '+errors.join(', '),{cause:error});
      });
    const spectator = await inspectScreen(page,true);
    assert.deepEqual(errors,[]);
    return {version:await browser.version(),spectatorMode:'8봇 자동 관전',width:390,practice,spectator,consoleErrors:errors};
  } finally { await browser.close(); }
}

async function main() {
  const report = {physics:await physics()};
  if (!process.argv.includes('--physics-only')) report.browser = await browserCheck();
  const body = JSON.stringify(report,null,2) + '\n';
  const output = process.argv.slice(2).find(value => !value.startsWith('--'));
  if (output) fs.writeFileSync(output,body);
  console.log(body);
}
main().catch(err => {console.error(err);process.exitCode=1;});
