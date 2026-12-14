'use strict';

// 우주 묶음(§17) 검사: 토끼가 우주 경계(map.spaceY) 위에 있는 동안만 발사 속도 +1.0m/s·낙하 중력 0.85배, 경계 위 층간 간격 1.2배.
// (a) 발사 속도·정점 (b) 낙하 시간 (c) 경계 아래 맵 불변·간격 확대 (d) 위치 기준 전환·외형 유지 (e) 참가자 예측 (f) 결정성·이어 붙이기 동일성 (g) 시드 200개 경로 증명
// 사용법: node tools/check-space.cjs [결과파일.json]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
globalThis.RAPIER = require('../vendor/rapier.js');
const core = require('../core/race.js');

const { RULES } = core, { halfHeight } = RULES, DT = core.DT;
const SEEDS = 200;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const spaceLevel = map => map.levelYs.findIndex(y => y >= map.spaceY - 1e-6);
const report = {};

// ── 시험용 한 마리 판: 지정한 발판 하나만 남기고(나머지는 멀리 치움) 붕괴·위험물을 끈다 ──
function lab(seed, mode) {
  const race = core.createRace(seed, [{ id: 'a', name: 'a', color: '#fff' }], mode);
  race.nextItem = race.nextHazard = race.nextMeteor = Infinity;
  race.encounters = () => {};
  race.growMap = () => {};
  for (const q of race.map.platforms) q.collapseAt = 1e9;
  for (const b of race.map.barriers) b.collapseAt = 1e9;
  race.tick = Math.round(40 / DT); race.time = race.tick * DT; race.lowest = 0; race.collapseY = -1e9;
  return race;
}
function stand(race, pad, wait = 0) {
  const p = race.players[0], body = race.bodies.get('a');
  for (const q of race.map.platforms) {
    if (q.homeX === undefined) q.homeX = q.x;
    q.x = q === pad ? q.homeX : 1e4; q.amplitude = 0;
  }
  for (const b of race.map.barriers) { b.x = 1e4; b.amplitude = 0; }
  pad.amplitude = 0;
  Object.assign(p, { x: pad.x, y: pad.y + halfHeight, vx: 0, vy: 0, grounded: true, platformId: pad.id, contactTime: 0 });
  body.setTranslation({ x: p.x, y: p.y }, true); body.setLinvel({ x: 0, y: 0 }, true);
  for (let i = 0; i < wait; i++) race.step({});
  return p;
}
// 같은 발판에서 한 번 뛰어 정점 높이·상승 틱·하강 틱을 잰다.
function hop(race, pad, wait, spring) {
  const p = stand(race, pad, 0);
  if (spring) { p.springUntil = 1e9; p.springJump = spring; }
  for (let i = 0; i < wait; i++) race.step({});
  const y0 = p.y; let top = y0, ticks = 1, up = 0;
  race.step({ a: { jump: true } });
  while (!p.grounded && ticks < 400) { if (p.y > top) { top = p.y; up = ticks; } race.step({}); ticks++; }
  assert.ok(p.grounded && p.platformId === pad.id, '같은 발판에 착지');
  return { apex: top - y0, up, down: ticks - up, total: ticks };
}

async function main() {
  await RAPIER.init();
  const sample = core.generateMap(5, 'race');
  const low = sample.levels[Math.floor(sample.levels.length * 0.3)][0];
  const high = sample.levels[spaceLevel(sample) + 3][0];
  assert.ok(low.y < sample.spaceY && high.y >= sample.spaceY);

  // ── (a)(b) 경계 아래 점프는 우주 묶음 이전과 같고(고정값은 변경 전 코어에서 잰 값), 경계 위 점프는 +1.0m/s ──
  // 변경 전 값: 기본(대기 0틱) 정점 2.3689m·상승 13·전체 27틱, 충전(16틱 대기) 9.6m·27·54, 도약 사탕(속도 14) 4.0045m·17·35.
  const BEFORE = { basic: { apex: 2.3689, up: 13, total: 27 }, charge: { apex: 9.6, up: 27, total: 54 }, candy: { apex: 4.0045, up: 17, total: 35 } };
  const cases = [['basic', 0, 0], ['charge', 16, 0], ['candy', 0, 14]];
  const jumpReport = {};
  for (const [name, wait, spring] of cases) {
    const rl = lab(5, 'race'), rh = lab(5, 'race');
    const below = hop(rl, rl.map.platforms[low.id], wait, spring), space = hop(rh, rh.map.platforms[high.id], wait, spring);
    assert.ok(Math.abs(below.apex - BEFORE[name].apex) < 1e-3, `${name}: 경계 아래 정점이 변경 전과 같다 ${below.apex}`);
    assert.equal(below.up, BEFORE[name].up, `${name}: 경계 아래 상승 틱`);
    assert.equal(below.total, BEFORE[name].total, `${name}: 경계 아래 전체 틱`);
    // 발사 속도 +1.0 → 정점 증가의 이론값(틱 적분 보정 포함: 유효 속도 = v - g·dt/6, 정점 = 유효²/2g)
    const v0 = { basic: 10.8, charge: null, candy: 14 }[name];
    if (v0) {
      const eff = v => (v - RULES.gravity * DT / 6) ** 2 / (2 * RULES.gravity);
      const gain = eff(v0 + RULES.spaceJumpBonus) - eff(v0);
      assert.ok(Math.abs((space.apex - below.apex) - gain) < 0.03, `${name}: 우주 정점 증가 ${(space.apex - below.apex).toFixed(4)} ≈ ${gain.toFixed(4)}`);
    } else assert.ok(space.apex > below.apex + 0.4, `${name}: 충전 점프도 우주에서 더 높다`);
    // 상승 시간: 중력이 같으므로 정점이 높아진 만큼만(속도 +1.0m/s → 약 1.0/24초 = 1.25틱) 늘고, 하강은 중력이 줄어 더 오래 걸린다.
    const upDelta = space.up - below.up;
    assert.ok(Math.abs(upDelta - RULES.spaceJumpBonus / RULES.gravity / DT) <= 1 + 1e-9, `${name}: 상승 시간 차 ${upDelta}틱은 속도 증가분(±1틱)`);
    // (b) 낙하 시간: 정점 높이 h를 내려오는 시간 = sqrt(2h/(0.85g)) (경계 위), 아래는 sqrt(2h/g). ±1틱.
    const fall = (h, scale) => Math.sqrt(2 * h / (RULES.gravity * scale)) / DT;
    assert.ok(Math.abs(space.down - fall(space.apex, RULES.spaceFallGravity)) <= 1.6, `${name}: 우주 낙하 ${space.down}틱 ≈ ${fall(space.apex, RULES.spaceFallGravity).toFixed(2)}`);
    assert.ok(Math.abs(below.down - fall(below.apex, 1)) <= 1.6, `${name}: 경계 아래 낙하 ${below.down}틱 ≈ ${fall(below.apex, 1).toFixed(2)}`);
    jumpReport[name] = { below, space, fallTheorySpace: Number(fall(space.apex, RULES.spaceFallGravity).toFixed(2)), fallTheoryBelow: Number(fall(below.apex, 1).toFixed(2)) };
  }
  report.jumps = jumpReport;

  // 발사 속도 조합 순서: 기본(+우주) → 충전 → 사탕 → 힘내요. 공개 함수가 코어와 같은 값을 준다.
  const o = { spring: false, springJump: 14, time: 40, contactTime: 0.6, mode: 'race', space: false, cheer: false };
  const plainV = core.launchSpeed(o), spaceV = core.launchSpeed({ ...o, space: true });
  assert.ok(Math.abs(spaceV - plainV - RULES.spaceJumpBonus) < 1e-9, '충전 위에 +1.0');
  const cheerV = core.launchSpeed({ ...o, space: true, cheer: true });
  assert.ok(Math.abs(cheerV - core.cheerSpeed(spaceV, true)) < 1e-9, '힘내요는 우주 가산 뒤에 마지막으로 적용');
  assert.ok(Math.abs(core.launchSpeed({ ...o, spring: true, space: true }) - core.launchSpeed({ ...o, spring: true }) - RULES.spaceJumpBonus) < 1e-9, '사탕에도 +1.0');

  // ── (c) 경계 아래 맵 불변(변경 전 코어에서 구한 해시) + 경계 위 간격 1.2배 ──
  // 변경 전 코어(커밋 7247229)로 시드 1~200의 경계 층까지 발판·철골을 같은 방식으로 해시한 값.
  const BELOW_HASH = { race: '0864b48bb8deba82ea36a36c3ec6849912cb459dc594a7a12a2e593b93833fd8', practice: 'aa9842358cf36aec8e6ac6f39f80299b04ec0ad1921733e47ce6f58714ddf66d', endless: '9c7e2aeec0eb3e812baafb2926cb64b858edd111dab5d426ec35d81174fe9a84' };
  const rises = { below: [], above: [], boundary: [] };
  const hashes = {};
  for (const [mode, floors] of [['race', 0], ['practice', 0], ['endless', 600]]) {
    const sigs = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const map = core.generateMap(seed, mode, { floors });
      const L0 = spaceLevel(map);
      assert.ok(L0 > 0, '우주 경계 층이 있다');
      // 경계 층(L0)까지: 발판·철골(경계 층 위 발판에 매달린 왕복문은 제외)
      sigs.push([seed, L0, map.levels.slice(0, L0 + 1).map(r => r.map(p => [p.level, p.x, p.w, p.y, p.kind, p.role, p.amplitude, p.phase, p.collapseAt, p.holes || null])),
        map.barriers.filter(b => b.level < L0).map(b => [b.level, b.kind, b.x, b.y, b.w, b.h, b.amplitude, b.phase, b.collapseAt, b.routeX]), map.levelYs.slice(0, L0 + 1)]);
      const ys = map.levelYs;
      for (let l = 1; l < ys.length; l++) {
        const rise = ys[l] - ys[l - 1];
        if (ys[l - 1] >= map.spaceY - 1e-6) {
          rises.above.push(rise);
          assert.ok(rise >= RULES.spaceRiseScale * 0.9 - 0.002, `${mode} ${seed}층${l}: 경계 위 간격은 확대 전 최소 0.9의 1.2배 이상 (${rise})`);
          if (l > 1 && ys[l - 2] >= map.spaceY - 1e-6) assert.ok(rise + (ys[l - 1] - ys[l - 2]) >= 2.52 - 0.003, '연속 두 간격 합 ≥ 2.52(기존 규칙 유지)');
        } else if (l === L0) {
          rises.boundary.push(rise);
          assert.ok(rise <= 2.2, `${mode} ${seed}: 경계 층까지 오르는 간격은 확대되지 않음 (${rise})`);
          assert.ok(rise + 0.12 < 2.3689, `${mode} ${seed}: 경계를 처음 넘는 층간은 일반 점프로 도달 가능 (${rise})`);
        } else rises.below.push(rise);
      }
    }
    hashes[mode] = sha(sigs);
  }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const ratio = mean(rises.above) / mean(rises.below);
  assert.ok(ratio > 1.15 && ratio < 1.25, `경계 위/아래 평균 간격 비 ${ratio.toFixed(3)} ≈ 1.2`);
  const maxAbove = Math.max(...rises.above);
  const spaceBasicPeak = ((RULES.jump + RULES.spaceJumpBonus - RULES.gravity * DT / 6) ** 2) / (2 * RULES.gravity);
  assert.ok(maxAbove + 0.12 < spaceBasicPeak, `최대 간격 ${maxAbove.toFixed(3)}m가 우주 기본 점프 정점 ${spaceBasicPeak.toFixed(3)}m 안(여유 ${(spaceBasicPeak - maxAbove).toFixed(3)}m)`);
  for (const mode of Object.keys(BELOW_HASH)) assert.equal(hashes[mode], BELOW_HASH[mode], `${mode}: 경계 아래 맵 해시가 변경 전과 같다`);
  report.belowBoundaryHash = hashes;
  report.rises = { meanBelow: Number(mean(rises.below).toFixed(4)), meanAbove: Number(mean(rises.above).toFixed(4)), ratio: Number(ratio.toFixed(4)),
    maxAbove: Number(maxAbove.toFixed(3)), maxBoundaryRise: Number(Math.max(...rises.boundary).toFixed(3)), spaceBasicPeak: Number(spaceBasicPeak.toFixed(3)) };

  // ── (d) 위치 기준 전환: 경계 위에서만 적용, 내려오면 일반, 다시 올라가면 적용, 낙하 중 경계 통과는 틱 단위, 외형(peak)은 유지 ──
  {
    const race = lab(5, 'race'), map = race.map, L0 = spaceLevel(map);
    const spacePad = map.platforms[map.levels[L0 + 3][0].id], lowPad = map.platforms[map.levels[Math.floor(map.levels.length * .3)][0].id];
    const p = race.players[0];
    p.peak = 0;
    const first = hop(race, lowPad, 0), a = hop(race, spacePad, 0), c = hop(race, lowPad, 0), d = hop(race, spacePad, 0);
    assert.equal(first.total, BEFORE.basic.total); assert.equal(c.total, BEFORE.basic.total, '경계 아래로 내려오면 일반 점프 시간');
    assert.ok(Math.abs(c.apex - first.apex) < 1e-6, '경계 아래로 내려오면 정점도 일반 값');
    assert.ok(Math.abs(a.apex - d.apex) < 1e-6 && a.apex > first.apex + 0.4, '다시 올라가면 다시 적용');
    assert.ok(p.peak >= map.spaceY, '외형 기준(최고 높이)은 경계 아래로 내려와도 유지');
    // 낙하 중 경계를 지나는 틱: 시작 높이가 경계 이상인 틱은 중력 0.85배, 미만인 틱은 1배
    race.step({});
    const y = map.spaceY + 0.5, body = race.bodies.get('a');
    stand(race, spacePad); // 한 발판만 남겨 낙하가 다른 발판에 막히지 않게 둔다
    for (const q of map.platforms) q.x = 1e4;
    Object.assign(p, { x: 0, y: y + halfHeight, vx: 0, vy: -3, grounded: false, platformId: null });
    body.setTranslation({ x: 0, y: p.y }, true); body.setLinvel({ x: 0, y: -3 }, true);
    const seen = [];
    for (let i = 0; i < 12; i++) {
      const feet = p.y - halfHeight, vy0 = p.vy;
      race.step({});
      seen.push({ feet, dv: (p.vy - vy0) / DT });
    }
    const above = seen.filter(s => s.feet >= map.spaceY), below = seen.filter(s => s.feet < map.spaceY);
    assert.ok(above.length >= 2 && below.length >= 2, '낙하가 경계를 통과했다');
    for (const s of above) assert.ok(Math.abs(s.dv + RULES.gravity * RULES.spaceFallGravity) < 0.05, `경계 위 틱 중력 ${s.dv}`);
    for (const s of below) assert.ok(Math.abs(s.dv + RULES.gravity) < 0.05, `경계 아래 틱 중력 ${s.dv}`);
    report.crossing = { ticksAbove: above.length, ticksBelow: below.length, gAbove: Number(above[0].dv.toFixed(3)), gBelow: Number(below[0].dv.toFixed(3)) };
    // 재경기(새 판)에서는 외형 기준이 초기화된다.
    const fresh = lab(5, 'race');
    assert.equal(fresh.players[0].peak, 0, '새 판의 최고 높이는 0');
    fresh.dispose(); race.dispose();
  }

  // ── (e) 참가자 예측: 코어와 같은 식(경계 위 이륙 +1.0, 하강 중력 0.85배, 갑판 착지 복원). 코어와 예측의 차이를 잰다 ──
  {
    globalThis.window = globalThis;
    require('../game/prediction.js');
    const P = globalThis.HopPrediction;
    let worst = 0; const scenarios = [];
    for (const [label, where, wait] of [['경계 아래 기본', 'low', 0], ['우주 기본', 'high', 0], ['우주 충전', 'high', 16]]) {
      const race = lab(5, 'race'), map = race.map, L0 = spaceLevel(map);
      const pad = map.platforms[(where === 'low' ? map.levels[Math.floor(map.levels.length * .3)] : map.levels[L0 + 3])[0].id];
      const p = stand(race, pad, 0);
      const id = 'a'; let seq = 0, maxErr = 0;
      const cmds = [];
      for (let i = 0; i < wait; i++) cmds.push({});
      cmds.push({ jump: true });
      for (let i = 0; i < 70; i++) cmds.push({});
      for (let start = 0; start < cmds.length; start += 10) {
        const snap = race.snapshot();
        P.clear(); P.receive(snap, 1e9, map, id); P.receive(snap, 1e9, map, id);
        const window = cmds.slice(start, start + 10);
        for (const c of window) { P.tick(c, snap, map, id, ++seq); race.step({ a: c }); }
        const shown = P.frame(snap, map, id, performance.now()).players[0];
        maxErr = Math.max(maxErr, Math.abs(shown.y - p.y), Math.abs(shown.vy - p.vy) * DT);
      }
      worst = Math.max(worst, maxErr);
      scenarios.push({ label, maxErr: Number(maxErr.toFixed(5)) });
      race.dispose();
    }
    assert.ok(worst < 0.02, `예측 오차 ${worst}`);
    report.prediction = { worstMeters: Number(worst.toFixed(5)), scenarios };
  }

  // ── (f) 결정성·일괄 vs 이어 붙이기 동일성 ──
  {
    const mapSig = m => sha([m.levelYs, m.levels.map(r => r.map(p => [p.x, p.w, p.y, p.kind, p.phase, p.collapseAt])), m.barriers.map(b => [b.level, b.x, b.y, b.phase])]);
    for (const seed of [3, 24, 131, 145, 166]) {
      const a = core.generateMap(seed, 'endless', { floors: 700 }), b = core.generateMap(seed, 'endless', { floors: 700 });
      assert.equal(mapSig(a), mapSig(b), `무한 ${seed}: 같은 시드 2회 동일`);
      const c = core.generateMap(seed, 'endless', { floors: 0 });
      for (let peak = 0; peak < a.goalY; peak += 40) core.ensureMap(c, peak, 60, 0);
      while (c.levels.length < a.levels.length) core.extendMap(c);
      const n = a.levels.length;
      assert.equal(sha([a.levelYs.slice(0, n), a.levels.map(r => r.map(p => [p.x, p.w, p.phase]))]), sha([c.levelYs.slice(0, n), c.levels.slice(0, n).map(r => r.map(p => [p.x, p.w, p.phase]))]), `무한 ${seed}: 이어 붙이기 = 일괄`);
      for (const mode of ['race', 'practice']) assert.equal(mapSig(core.generateMap(seed, mode)), mapSig(core.generateMap(seed, mode)), `${mode} ${seed} 결정성`);
    }
  }

  // ── (g) 시드 200개 경로 증명 ──
  const checked = { race: 0, practice: 0, endless: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const [mode, floors] of [['race', 0], ['practice', 0], ['endless', 600]]) {
      assert.equal(core.validateMap(core.generateMap(seed, mode, { floors })), true, `${mode} ${seed} validateMap`);
      checked[mode]++;
    }
  }
  report.validated = checked;

  console.log(JSON.stringify(report, null, 2));
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n');
  console.log('check-space 통과');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
