'use strict';

// 경로 증명(validateMap)이 "가능하다"고 한 층 간 이동을 실제 Rapier 물리 스텝으로 재현해 같은 발판·같은 틱에 착지하는지 본다.
// 사용법: node tools/check-transitions.cjs [시드수=200] [무한모드 층수=600] [결과파일.json]
// 시험 시각을 옮겨 가며 재현하므로 아이템·위험물·유성우·악천후·불량 토끼는 모두 끈다.
const fs = require('node:fs');
globalThis.RAPIER = require('../vendor/rapier.js');
const core = require('../core/race.js');

const { halfHeight } = core.RULES, DT = core.DT;
const roster = [{ id: 'trial', name: '연습 토끼', color: '#ffa6c5' }];

function quiet(race) {
  race.nextItem = race.nextHazard = race.nextMeteor = Infinity;
  if (race.weatherPlan) race.weatherPlan.warnAt = Infinity;
  race.encounters = () => {};
  race.growMap = () => {};
}

// 한 판의 경로 간선을 모두 재현한다. 실패한 간선을 모아 돌려준다.
function replay(seed, mode, floors) {
  const race = core.createRace(seed, roster, mode);
  try {
    if (floors) { core.ensureMap(race.map, 0, 0, floors); race.lastLevel = race.map.levels.length - 1; }
    quiet(race);
    const route = [];
    if (!core.validateMap(race.map, route)) return { edges: 0, resets: 0, higher: 0, exactOk: 0, failures: [{ seed, mode, why: '경로 없음' }] };
    const p = race.players[0], body = race.bodies.get(p.id);
    const failures = [];
    let edges = 0, resets = 0, higher = 0;
    const place = (pad, x, tick) => {
      race.tick = tick; race.time = tick * DT; race.lowest = 0;
      Object.assign(p, { x, y: pad.y + halfHeight, vx: 0, vy: 0, grounded: true, platformId: pad.id, contactTime: 0 });
      body.setTranslation({ x, y: p.y }, true); body.setLinvel({ x: 0, y: 0 }, true);
    };
    const walkAndJump = (x, ticks, exact) => {
      for (let tick = 1; tick <= ticks; tick++) {
        const dx = x - p.x, dir = Math.sign(dx), brake = p.vx * p.vx / (2 * core.RULES.acceleration) + .075;
        let move = Math.abs(dx) < .06 ? 0 : dir;
        if (dir === Math.sign(p.vx) && Math.abs(dx) < brake) move = -dir;
        if (exact) move = 0;
        race.step({ trial: { move, jump: tick === ticks } });
      }
    };
    // 공중에서도 착지 목표 x를 향해 가감속한다(경로 증명이 가정한 최대 가속 이동).
    const land = x => {
      let n = 1;
      while (n < 120 && !p.grounded) {
        const dx = x - p.x, dir = Math.sign(dx), brake = p.vx * p.vx / (2 * core.RULES.acceleration) + .075;
        let move = Math.abs(dx) < .06 ? 0 : dir;
        if (dir === Math.sign(p.vx) && Math.abs(dx) < brake) move = -dir;
        race.step({ trial: { move, jump: false } }); n++;
      }
      return n;
    };
    // exact=true면 걷기 없이 이륙 지점에 선 채로 같은 접지 시간만 기다렸다 뛴다(이동 제어기의 오차를 걷어낸 재시험).
    // 결과: 'ok'(목표 발판), 'higher'(목표 이상의 층), 'fail'.
    const attempt = (e, exact) => {
      const pad = race.map.platforms[e.from], target = race.map.platforms[e.to];
      const grade = () => p.platformId === e.to ? 'ok' : (race.map.platforms[p.platformId]?.level >= target.level ? 'higher' : 'fail');
      const start = (x, tick, walkX, ticks) => { place(pad, exact ? walkX : x, tick); walkAndJump(walkX, ticks, exact); };
      if (e.reset) {
        start(e.startX, e.reset.launchTick - e.reset.walkingTicks, e.reset.x, e.reset.walkingTicks);
        land(e.reset.x);
        const mid = grade();
        if (mid !== 'fail') return mid; // 머리 부딪힘 없이 이미 목표 이상에 닿았다
        if (p.platformId !== e.from) return 'fail';
        walkAndJump(e.takeoff, e.contactTicks, exact);
      } else start(e.startX, e.launchTick - e.contactTicks, e.takeoff, e.contactTicks);
      land(e.land);
      return grade();
    };
    let exactOk = 0;
    for (const e of route) {
      edges++; if (e.reset) resets++;
      let r = attempt(e, false);
      if (r === 'fail') { r = attempt(e, true); if (r !== 'fail') exactOk++; else failures.push({ seed, mode, from: e.from, to: e.to, level: race.map.platforms[e.from].level, reset: !!e.reset, got: p.platformId, expectTicks: e.flightTicks }); }
      if (r === 'higher') higher++;
    }
    return { edges, resets, higher, exactOk, failures };
  } finally { race.dispose(); }
}

(async () => {
  await RAPIER.init();
  const seeds = Number(process.argv[2] || 200), floors = Number(process.argv[3] || 600), out = process.argv[4];
  const summary = [];
  for (const [mode, f] of [['race', 0], ['practice', 0], ['endless', floors]]) {
    let edges = 0, resets = 0, higher = 0, exactOk = 0; const failures = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const r = replay(seed, mode, f);
      edges += r.edges; resets += r.resets; higher += r.higher; exactOk += r.exactOk; failures.push(...r.failures);
    }
    summary.push({ mode, seeds, floors: f || undefined, edges, resets, higherLanding: higher, walkErrorOnly: exactOk, failures: failures.length, sample: failures.slice(0, 8) });
  }
  const text = JSON.stringify(summary, null, 2);
  if (out) fs.writeFileSync(out, text + '\n');
  console.log(text);
  if (summary.some(s => s.failures)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
