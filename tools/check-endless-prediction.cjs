'use strict';
// 무한 모드 악천후(돌풍·비·지진)에서 클라이언트 예측(game/prediction.js)이 방장 코어와 얼마나 어긋나는지 잰다.
// 사용: node tools/check-endless-prediction.cjs
const assert = require('node:assert/strict');
global.window = global;
const core = require('../core/race.js');
require('../game/prediction.js');

const ID = 'self';
const WINDOW = 8; // 방장 응답을 기다리는 동안 예측하는 최대 틱 수(실제 앱은 12틱까지 쌓는다)

// 검사용 난수(시드 고정)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function fixture(kind) {
  const race = core.createRace(31, [{ id: ID, name: '검증 토끼', color: '#fa9cb8' }], 'endless');
  race.weatherPlan = { kind, dir: 1, warnAt: 0.1, startsAt: 0.4, endsAt: 0.4 + 12 };
  return race;
}

function place(race, pad, dx = 0) {
  const p = race.players[0];
  Object.assign(p, { x: pad.x + dx, y: pad.y + core.RULES.halfHeight, vx: 0, vy: 0, grounded: true, platformId: pad.id });
  race.bodies.get(ID).setTranslation({ x: p.x, y: p.y }, true);
  race.bodies.get(ID).setLinvel({ x: 0, y: 0 }, true);
}

// 한 시나리오: 활성 구간에서 무작위 입력으로 방장 코어와 예측을 나란히 돌려 틱마다 오차를 모은다.
function run(kind, seed, setup, naive = false) {
  const race = fixture(kind), controller = HopPrediction, rand = rng(seed);
  setup(race);
  let worstX = 0, worstY = 0, worstV = 0, samples = 0;
  // 활성 시작(0.4초) 직전까지 입력 없이 진행
  for (let i = 0; i < 14; i++) race.step({});
  for (let round = 0; round < 40 && race.phase === 'racing'; round++) {
    const snap = race.snapshot();
    // 비교용(naive): 악천후 반영을 끄려고 race 모드 맵인 것처럼 넘긴다.
    const map = naive ? { ...race.map, mode: 'race' } : race.map;
    controller.clear();
    controller.receive(snap, 0, map, ID);
    for (let i = 1; i <= WINDOW; i++) {
      const cmd = { move: [-1, 0, 1][Math.floor(rand() * 3)], jump: rand() < 0.12 };
      controller.tick(cmd, snap, map, ID, i);
      race.step({ [ID]: cmd });
      const predicted = controller.frame(snap, map, ID, performance.now()).players[0];
      const actual = race.players[0];
      if (!actual.alive) break;
      worstX = Math.max(worstX, Math.abs(predicted.x - actual.x));
      worstY = Math.max(worstY, Math.abs(predicted.y - actual.y));
      worstV = Math.max(worstV, Math.abs(predicted.vx - actual.vx));
      samples++;
    }
  }
  controller.clear();
  race.dispose();
  return { worstX, worstY, worstV, samples };
}

async function main() {
  global.RAPIER = require('../vendor/rapier.js');
  await RAPIER.init();
  const report = {};
  const scenarios = {
    // 시작 발판 위에서 돌풍을 맞으며 좌우로 움직인다.
    gale: (race) => {},
    // 비: 입력을 떼고 반대로 꺾는 동작에서 미끄러진다.
    rain: (race) => {},
    // 지진: 흔들리는 일반 발판 위에 선다.
    quake: (race) => {
      const pad = race.map.levels[6].find((p) => p.kind === 'cloud' && p.amplitude === 0) || race.map.levels[6][0];
      place(race, pad);
    },
  };
  for (const [kind, setup] of Object.entries(scenarios)) {
    const sum = (results) => results.reduce((a, r) => ({
      x: Math.max(a.x, r.worstX), y: Math.max(a.y, r.worstY), v: Math.max(a.v, r.worstV), n: a.n + r.samples,
    }), { x: 0, y: 0, v: 0, n: 0 });
    const total = sum([101, 202, 303].map((seed) => run(kind, seed, setup)));
    const naive = sum([101, 202, 303].map((seed) => run(kind, seed, setup, true)));
    report[kind] = {
      maxXError: +total.x.toFixed(4), maxYError: +total.y.toFixed(4), maxVxError: +total.v.toFixed(4), samples: total.n,
      weatherOffMaxXError: +naive.x.toFixed(4), weatherOffMaxYError: +naive.y.toFixed(4), weatherOffMaxVxError: +naive.v.toFixed(4),
    };
    // 코어와 같은 식을 쓰므로 8틱 안에서는 거의 일치해야 한다(물리 엔진의 충돌 보정 차이만 허용).
    assert.ok(total.n > 200, kind + ' 표본 부족');
    assert.ok(total.x < 0.35, kind + ' x 오차 ' + total.x);
    assert.ok(total.v < 1.2, kind + ' vx 오차 ' + total.v);
  }
  // "힘내요" 버프 중: 코어와 같은 cheerSpeed를 쓰므로 버프가 없을 때와 같은 수준의 오차여야 한다(solar는 이동 물리에 영향이 없다).
  {
    const run3 = (cheer) => [101, 202, 303].map((seed) =>
      run('solar', seed, (race) => { if (cheer) race.players[0].cheerUntil = 1e9; }));
    const worst = (results) => results.reduce((a, r) => ({ x: Math.max(a.x, r.worstX), y: Math.max(a.y, r.worstY), n: a.n + r.samples }), { x: 0, y: 0, n: 0 });
    const plain = worst(run3(false)), cheered = worst(run3(true));
    report.cheer = { maxXError: +cheered.x.toFixed(4), maxYError: +cheered.y.toFixed(4), samples: cheered.n, withoutCheerMaxYError: +plain.y.toFixed(4) };
    assert.ok(cheered.n > 200, 'cheer 표본 부족');
    assert.ok(cheered.y < 0.05, 'cheer y 오차 ' + cheered.y);
    assert.ok(cheered.x < 0.05, 'cheer x 오차 ' + cheered.x);
  }
  console.log(JSON.stringify(report, null, 2));
  console.log('통과: 무한 모드 악천후 예측 오차 범위');
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
