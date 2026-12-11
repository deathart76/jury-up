'use strict';

// 유성이 발판 일부를 부수는 규칙 검사(스펙 §14 최종).
// 사용법: node tools/check-breaks.cjs [시드수=200] [결과파일.json]
const assert = require('node:assert/strict');
const fs = require('node:fs');
globalThis.RAPIER = require('../vendor/rapier.js');
const core = require('../core/race.js');
const bots = require('../core/bots.js');

const { spawnSync } = require('node:child_process');
const { RULES, DT } = core;
const { halfHeight } = RULES;
const roster = [{ id: 'trial', name: '시험 토끼', color: '#ffa6c5' }];
const total = pad => core.solidSegments(pad).reduce((sum, [a, b]) => sum + b - a, 0);
const report = {};

// 구멍 하나 규칙: ①~④와 ⑤(제외 대상)를 난수 x로 많이 두드려 본다.
function checkRules(seeds) {
  let tried = 0, broken = 0, edgeChips = 0, holes = 0, solePads = 0, skipped = { start: 0, goal: 0, wide: 0 };
  for (const mode of ['race', 'endless']) for (let seed = 1; seed <= seeds; seed++) {
    const map = core.generateMap(seed, mode);
    let n = 0;
    for (const row of map.levels) for (const pad of row) {
      const r = (n++ * 2654435761 + seed * 97) >>> 0;
      for (let k = 0; k < 6; k++) {
        const u = ((((r >>> k) * 40503 + k * 7919) % 1000) / 1000 - .5) * pad.w;
        const copy = { ...pad, holes: null };
        const first = core.breakPad(copy, u, row.length === 1);
        tried++;
        if (pad.kind === 'start') { assert.equal(first, null, '출발 발판은 부수지 않는다'); skipped.start++; continue; }
        if (pad.kind === 'goal') { assert.equal(first, null, 'GOAL 갑판은 부수지 않는다'); skipped.goal++; continue; }
        if (pad.w >= RULES.breakSkipWidth) { assert.equal(first, null, '넓은 구조 발판(갑판·마감·준비)은 부수지 않는다'); skipped.wide++; continue; }
        if (!first) continue;
        broken++;
        copy.holes = first;
        const check = list => {
          assert.ok(list.length <= RULES.breakPerPad, '③ 발판당 최대 2곳');
          const left = total({ w: pad.w, holes: list });
          assert.ok(left >= pad.w * RULES.breakKeep - 1e-6 && left >= RULES.breakMinTotal - 1e-6, '① 남는 폭 60%·2.3m 이상');
          for (const [a, b] of core.solidSegments({ w: pad.w, holes: list })) assert.ok(b - a >= RULES.breakMinPiece - 1e-6, '② 남는 조각 1.2m 이상 '+JSON.stringify({w:pad.w,list,a,b}));
          for (const [a, b] of list) assert.ok(a >= -pad.w / 2 - 1e-9 && b <= pad.w / 2 + 1e-9 && a < b);
        };
        check(first);
        const interior = first.some(([a, b]) => a > -pad.w / 2 + 1e-6 && b < pad.w / 2 - 1e-6);
        if (row.length === 1) { solePads++; assert.ok(!interior, '④ 유일한 발판은 구멍 없이 가장자리 깎기만'); }
        if (interior) holes++; else edgeChips++;
        const second = core.breakPad(copy, -u, row.length === 1);
        if (second) { check(second); assert.ok(first.length <= RULES.breakPerPad - 0 && second.length <= RULES.breakPerPad); }
        const third = core.breakPad({ ...pad, holes: second || first }, u * .5, row.length === 1);
        if ((second || first).length >= RULES.breakPerPad) assert.equal(third, null, '③ 이미 2곳이면 더 부수지 않는다');
      }
    }
  }
  assert.ok(broken > 1000 && edgeChips > 100 && holes > 100, '충분한 표본');
  return { tried, broken, edgeChips, holes, solePads, skipped };
}

// 접지·착지·낙하: 실제 물리 틱으로 구멍 위/옆을 시험한다.
function checkPhysics() {
  const race = core.createRace(5, roster, 'race');
  try {
    race.nextItem = race.nextHazard = race.nextMeteor = Infinity;
    const pad = race.map.platforms.find(p => p.kind === 'cloud' && p.w >= 4.5 && p.w < 7 && !p.amplitude && race.map.levels[p.level].length > 1);
    const mover = race.map.platforms.find(p => p.amplitude > 0 && p.w >= 4.5 && p.w < 7);
    assert.ok(pad && mover);
    const p = race.players[0], body = race.bodies.get(p.id);
    const stand = (target, rel) => {
      race.tick = 10; race.time = 10 * DT; race.lowest = 0;
      const x = race.padX(target, race.time) + rel;
      Object.assign(p, { x, y: target.y + halfHeight, vx: 0, vy: 0, grounded: true, platformId: target.id, contactTime: 0 });
      body.setTranslation({ x, y: p.y }, true); body.setLinvel({ x: 0, y: 0 }, true);
    };
    pad.holes = [[-.5, .5]];
    stand(pad, 0);
    for (let i = 0; i < 4; i++) race.step({});
    assert.equal(p.grounded, false, '구멍 위에 서 있던 토끼는 떨어진다');
    assert.ok(p.y < pad.y + halfHeight - 0.02);
    // 구멍 위로 떨어지는 토끼는 착지하지 못하고, 구멍 옆(가장자리 쪽)에는 착지한다.
    const drop = (target, rel) => {
      race.tick = 10; race.time = 10 * DT;
      const x = race.padX(target, race.time) + rel, y = target.y + halfHeight + .5;
      Object.assign(p, { x, y, vx: 0, vy: -3, grounded: false, platformId: null });
      body.setTranslation({ x, y }, true); body.setLinvel({ x: 0, y: -3 }, true);
      for (let i = 0; i < 12 && !p.grounded; i++) race.step({});
      return p.platformId === target.id;
    };
    assert.equal(drop(pad, 0), false, '구멍 위에는 착지할 수 없다');
    assert.equal(drop(pad, 0.3), false, '구멍 안쪽 가장자리도 착지 불가');
    assert.equal(drop(pad, 1.0), true, '구멍 옆은 착지 가능');
    assert.equal(drop(pad, -1.0), true, '구멍 반대 옆도 착지 가능');
    // 가장자리 깎기: 깎인 쪽 허용폭(발 여유)도 함께 사라진다.
    pad.holes = [[-pad.w / 2, -pad.w / 2 + 1]];
    assert.equal(core.padSupports(pad, -pad.w / 2 - .1), false);
    assert.equal(core.padSupports(pad, -pad.w / 2 + .9), false);
    assert.equal(core.padSupports(pad, -pad.w / 2 + 1.05), true);
    assert.equal(core.padSupports(pad, pad.w / 2 + .1), true, '온전한 쪽 끝의 허용폭은 그대로');
    // 움직이는 발판: 구멍이 발판과 함께 움직인다.
    mover.holes = [[-.5, .5]];
    for (const t of [1, 2.2, 3.7, 5.1]) {
      const x = core.platformX(mover, t, false, null);
      assert.equal(core.padSupports(mover, x - x), false);
      assert.equal(core.padSupports(mover, 1.0), true);
    }
    // 같은 발판 위에 서 있는 토끼를 태운 채 움직이는 발판이 간 뒤에도 구멍 판정 위치가 발판 기준이다.
    stand(mover, 1.2);
    for (let i = 0; i < 60; i++) race.step({});
    assert.equal(p.platformId, mover.id, '움직이는 발판의 구멍 옆에 서 있으면 계속 받쳐진다');
    assert.ok(Math.abs(p.x - race.padX(mover, race.time) - 1.2) < .25);
    mover.holes = null; pad.holes = null;
    return { ok: true };
  } finally { race.dispose(); }
}

// 실제 경기(봇 8명) 전체에서 총량 제한·결정성·로그 규칙을 확인한다.
function playGame(seed, mode) {
  const rosterOf = Array.from({ length: 8 }, (_, i) => ({ id: 'bot-' + i, name: '봇' + i, color: '#ffa6c5' }));
  const race = core.createRace(seed, rosterOf, mode);
  try {
    const controller = bots.createController(seed, rosterOf, race.map);
    const steps = Math.ceil(race.map.limit / DT) + 2;
    for (let i = 0; i < steps && race.phase === 'racing'; i++) race.step(controller.inputs(race));
    return { breaks: race.breaks.map(b => ({ ...b, h: b.h.map(v => [...v]) })), map: race.map, snapshot: race.snapshot(), race };
  } finally { /* 호출 쪽에서 dispose */ }
}

// 같은 프로세스에서 판을 거듭하면 봇 쪽 전역 상태 때문에 결과가 달라지므로(파손과 무관한 기존 성질) 결정성은 새 프로세스로 비교한다.
function childBreaks(seed, mode) {
  const run = spawnSync(process.execPath, [__filename, '--game', String(seed), mode], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim().split('\n').at(-1);
}

function checkGames(count) {
  const stats = { games: 0, breaks: 0, maxPerShower: 0, maxPerMeteor: 0, gamesWithBreaks: 0 };
  for (const mode of ['race', 'practice', 'endless']) for (let seed = 1; seed <= count; seed++) {
    const a = playGame(seed, mode);
    const b = a;
    try {
      if (seed <= 4) assert.equal(childBreaks(seed, mode), childBreaks(seed, mode), '같은 시드는 같은 파손');
      const showers = {}, meteors = {};
      for (const br of a.breaks) {
        showers[br.s] = (showers[br.s] || 0) + 1;
        meteors[br.m] = (meteors[br.m] || 0) + 1;
        const pad = a.map.platforms[br.p];
        assert.ok(pad.kind !== 'start' && pad.kind !== 'goal' && pad.w < RULES.breakSkipWidth);
        assert.ok(br.h.length <= RULES.breakPerPad);
      }
      for (const pad of a.map.platforms) if (pad.holes) {
        const left = total(pad);
        assert.ok(left >= pad.w * RULES.breakKeep - 1e-6 && left >= RULES.breakMinTotal - 1e-6);
      }
      stats.maxPerShower = Math.max(stats.maxPerShower, ...Object.values(showers), 0);
      stats.maxPerMeteor = Math.max(stats.maxPerMeteor, ...Object.values(meteors), 0);
      assert.ok(stats.maxPerShower <= RULES.breakPerShower, '유성우 한 번에 최대 2곳');
      assert.ok(stats.maxPerMeteor <= 1, '유성 하나당 최대 1곳');
      stats.games++; stats.breaks += a.breaks.length; if (a.breaks.length) stats.gamesWithBreaks++;
    } finally { a.race.dispose(); }
  }
  return stats;
}

// 동기화: 스냅샷의 최근 파손만 받아도 누적되고, 빠뜨리면 개수 불일치로 감지해 전체 목록으로 복구한다.
function checkSync() {
  const out = { cases: 0, recovered: 0 };
  for (const mode of ['race', 'endless']) for (let seed = 1; seed <= 12; seed++) {
    const rosterOf = Array.from({ length: 8 }, (_, i) => ({ id: 'bot-' + i, name: '봇' + i, color: '#ffa6c5' }));
    const race = core.createRace(seed, rosterOf, mode);
    try {
      const controller = bots.createController(seed, rosterOf, race.map);
      const guest = core.generateMap(seed, mode), lossy = core.generateMap(seed, mode);
      const steps = Math.ceil(race.map.limit / DT) + 2;
      for (let i = 0; i < steps && race.phase === 'racing'; i++) {
        race.step(controller.inputs(race));
        if (i % 2) continue; // 방장은 2틱마다 스냅샷을 보낸다
        const s = race.snapshot();
        if (mode === 'endless') { core.ensureMap(guest, 0, 0, race.map.levels.length - 1); core.ensureMap(lossy, 0, 0, race.map.levels.length - 1); }
        assert.ok(core.applyBreaks(guest, s.breaks, s.breakCount), '모든 스냅샷을 받으면 항상 일치');
        // 유실 화면: 4초 동안(최근 3초 창보다 길게) 스냅샷을 못 받는다.
        const gap = Math.floor(s.time / 4) % 2 === 1;
        if (!gap) core.applyBreaks(lossy, s.breaks, s.breakCount);
      }
      const last = race.snapshot();
      if (mode === 'endless') core.ensureMap(lossy, 0, 0, race.map.levels.length - 1);
      const ok = core.applyBreaks(lossy, last.breaks, last.breakCount);
      out.cases++;
      if (!ok) {
        out.recovered++;
        assert.ok(core.applyBreaks(lossy, race.breaks, last.breakCount), '전체 목록을 받으면 복구된다');
      }
      for (const map of [guest, lossy]) {
        assert.equal(map.breakCount, race.breaks.length);
        for (const pad of race.map.platforms) assert.equal(JSON.stringify(map.platforms[pad.id].holes || null), JSON.stringify(pad.holes || null), '세 화면 구멍 목록 일치');
      }
    } finally { race.dispose(); }
  }
  assert.ok(out.recovered > 0, '유실 복구 경로가 실제로 쓰여야 시험이 의미 있다');
  return out;
}

// 구간 이어 붙이기(무한 모드)와 파손 목록: 발판 id는 늘어나기만 하고 기존 id의 구멍은 그대로다.
function checkExtend() {
  const map = core.generateMap(7, 'endless');
  const pad = map.platforms.find(p => p.kind === 'cloud' && p.w >= 4 && p.w < 7 && map.levels[p.level].length > 1);
  pad.holes = [[-.5, .5]];
  const ids = map.platforms.map(p => p.id);
  core.ensureMap(map, 0, 0, 700);
  assert.deepEqual(map.platforms.slice(0, ids.length).map(p => p.id), ids, '이어 붙여도 기존 발판 id는 그대로');
  assert.equal(JSON.stringify(map.platforms[pad.id].holes), JSON.stringify([[-.5, .5]]));
  map.platforms.forEach((p, i) => assert.equal(p.id, i));
  return { levels: map.levels.length };
}

// 경로 보존: 파손 뒤 맵(구멍으로 나뉜 조각을 각각 발판으로 본 맵)에서도 경로 증명(validateMap)이 통과하는가.
// 규칙(breakPad)만으로는 드물게 증명이 깨지므로(ruleOnly*) 실제 경기가 쓰는 tryBreak(규칙+경로 증명)의 결과를 본다(guarded*).
function eligible(pad) { return pad.kind !== 'start' && pad.kind !== 'goal' && pad.w < RULES.breakSkipWidth; }
function checkPaths(seeds) {
  const out = {};
  for (const [mode, floors] of [['race', 0], ['endless', 600]]) {
    const r = { seeds, floors: floors || undefined, ruleOnlySingle: 0, ruleOnlySingleFailures: 0, ruleOnlySample: [], guardedSingle: 0, guardedSingleRejected: 0, guardedSingleFailures: 0,
      worstCasePads: 0, worstCaseRejected: 0, worstCaseFailures: 0 };
    for (let seed = 1; seed <= seeds; seed++) {
      const map = core.generateMap(seed, mode);
      if (floors) core.ensureMap(map, 0, 0, floors);
      assert.ok(core.validateMap(map), '파손 전 맵은 경로가 있다');
      const pads = [];
      for (const row of map.levels) for (const pad of row) if (eligible(pad)) pads.push([pad, row]);
      // (1) 한 곳씩: 표본 발판에 가장자리·중앙·반대 가장자리 파손을 각각 적용
      for (let n = seed % 23; n < pads.length; n += 23) {
        const [pad, row] = pads[n];
        for (const f of [-.45, 0, .45]) {
          const h = core.breakPad({ ...pad, holes: null }, pad.w * f, row.length === 1);
          if (!h) continue;
          r.ruleOnlySingle++;
          pad.holes = h;
          if (!core.validateMap(core.mapWithBreaks(map))) {
            r.ruleOnlySingleFailures++;
            if (r.ruleOnlySample.length < 4) r.ruleOnlySample.push({ seed, level: pad.level, w: +pad.w.toFixed(2), f, holes: h, amplitude: +pad.amplitude.toFixed(2) });
          }
          pad.holes = null;
          r.guardedSingle++;
          const g = core.tryBreak(map, pad, pad.w * f, row.length === 1);
          if (!g) { r.guardedSingleRejected++; continue; }
          pad.holes = g;
          if (!core.validateMap(core.mapWithBreaks(map))) r.guardedSingleFailures++;
          pad.holes = null;
        }
      }
      if (seed > 12) continue; // 최악 시험은 비용이 커서 앞 12개 시드만 한다
      // (2) 최악: 규칙이 허용하는 모든 발판을 두 곳씩, 경로 증명을 통과하는 한 계속 부순다(실제 경기에서는 일어나지 않는 상한 시험)
      for (const [pad, row] of pads) {
        for (const f of [-.4, .35]) {
          const h = core.tryBreak(map, pad, pad.w * f, row.length === 1);
          if (h) pad.holes = h; else r.worstCaseRejected++;
        }
        if (pad.holes) r.worstCasePads++;
      }
      if (!core.validateMap(core.mapWithBreaks(map))) r.worstCaseFailures++;
      for (const [pad] of pads) pad.holes = null;
    }
    out[mode] = r;
  }
  return out;
}

(async () => {
  await RAPIER.init();
  if (process.argv[2] === '--game') { // 결정성 비교용 자식 프로세스
    const g = playGame(Number(process.argv[3]), process.argv[4]);
    console.log(JSON.stringify(g.breaks)); g.race.dispose();
    return;
  }
  const seeds = Number(process.argv[2] || 200), output = process.argv[3];
  report.rules = checkRules(Math.min(seeds, 100));
  report.physics = checkPhysics();
  report.games = checkGames(10);
  report.sync = checkSync();
  report.extend = checkExtend();
  report.paths = checkPaths(seeds);
  const text = JSON.stringify(report, null, 2) + '\n';
  if (output) fs.writeFileSync(output, text);
  console.log(text);
  const fails = Object.values(report.paths).reduce((n, v) => n + v.guardedSingleFailures + v.worstCaseFailures, 0);
  if (fails) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
