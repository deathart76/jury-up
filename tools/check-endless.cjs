'use strict';

// 무한 모드(endless) 규칙 검사: 코스 생성, 종료 조건, 유성·불량 토끼 증가, 악천후 4종, 결정성, JSON 직렬화.
// 사용법: node tools/check-endless.cjs [결과파일.json]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const core = require('../core/race.js');
const bots = require('../core/bots.js');
globalThis.RAPIER = require('../vendor/rapier.js');

const { DT, RULES } = core;
const rounded = (v, n = 3) => Number(v.toFixed(n));
const idle = {};
const roster = n => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: '시험 토끼 ' + i, color: '#f6a4b8' }));

function hold(r, p, x, y, pad) {
  Object.assign(p, { x, y, vx: 0, vy: 0, grounded: true, platformId: pad ? pad.id : p.platformId });
  const body = r.bodies.get(p.id);
  body.setTranslation({ x, y }, true);
  body.setLinvel({ x: 0, y: 0 }, true);
}

// 선두를 level층 발판 위에 고정하는 시험장. 아이템·지상 위험물·악천후는 꺼 둔다.
function arena(seed, count, level, { weather = false } = {}) {
  const r = core.createRace(seed, roster(count), 'endless');
  core.ensureMap(r.map, 0, 0, level + 70); // 이어 붙이는 맵이라 시험 높이까지 미리 늘려 둔다.
  r.nextItem = r.nextHazard = r.nextMeteor = Infinity;
  if (!weather) r.weatherPlan.warnAt = Infinity;
  const pad = r.map.levels[level][0];
  return { r, pad };
}

function placeAt(r, p, level, dx = 0) {
  core.ensureMap(r.map, 0, 0, level + 70);
  const pad = r.map.levels[level][0];
  // 발판 위 0.3m에 띄워 층 판정이 부동소수점 경계에 걸리지 않게 한다.
  hold(r, p, dx, pad.y + core.RULES.halfHeight + 0.3, pad);
}

function findWide(map, from, to) {
  const pad = map.platforms.find(p => p.level >= from && p.level <= to && p.w >= 17 && p.kind === 'wafer');
  assert.ok(pad, '넓은 발판을 찾지 못했습니다.');
  return pad;
}

function percentile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round(q * (sorted.length - 1))];
}

// (a) 처음 200층 맵 생성 · 검증 · 시간 (1,500층 사전 생성은 없어지고 구간을 이어 붙인다)
function checkCourse() {
  const times = [];
  for (let seed = 1; seed <= 20; seed++) {
    const t0 = performance.now();
    const map = core.generateMap(seed, 'endless');
    times.push(performance.now() - t0);
    assert.equal(map.mode, 'endless');
    assert.equal(map.limit, 300);
    assert.equal(map.levels.length, 201, '처음 200층 + 지면');
    assert.equal(core.validateMap(map), true, `시드 ${seed}: 경로 검사`);
    assert.ok(!map.platforms.some(p => p.kind === 'goal'), 'GOAL 발판이 없어야 합니다.');
    assert.ok(map.spaceY > 300 && map.spaceY < 450, '우주 구역 경계는 대전 코스의 65% 높이');
  }
  const broken = core.generateMap(2, 'endless');
  broken.levels[150] = [];
  assert.equal(core.validateMap(broken), false);
  // 같은 시드는 같은 맵
  assert.equal(JSON.stringify(core.generateMap(5, 'endless').levelYs), JSON.stringify(core.generateMap(5, 'endless').levelYs));
  // 대전·연습 맵 길이는 그대로
  assert.equal(core.generateMap(5, 'race').levels.length, 341); // 대전 340층 + 지면(이전 344층)
  assert.equal(core.generateMap(5, 'practice').levels.length, 111);
  return { seeds: 20, levels: 201, generateMs: { min: rounded(Math.min(...times), 1), median: rounded(percentile(times, .5), 1), max: rounded(Math.max(...times), 1) },
    overThreshold300ms: times.filter(t => t > 300).length };
}

function sha(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }

// 봇 8명이 300초 전부 진행하는 판. 순위·종료·결정성·직렬화를 함께 본다.
function botGame(seed, onSnapshot) {
  const players = bots.roster();
  const r = core.createRace(seed, players, 'endless');
  const log = { hashes: [], weatherKinds: new Set(), maxBosses: 0, climaxAt: null, firstWeatherAt: null, ticks: 0 };
  try {
    const ctl = bots.createController(seed, players, r.map);
    const max = Math.ceil(r.map.limit / DT) + 2;
    for (let tick = 0; tick < max && r.phase === 'racing'; tick++) {
      r.step(ctl.inputs(r));
      log.ticks++;
      const live = r.players.filter(p => p.alive);
      if (r.phase === 'racing') {
        assert.ok(!r.events.some(e => e.type === 'win'), '종료 전에 win 이벤트가 있으면 안 됩니다.');
        if (r.tick % 15 === 0) {
          const order = [...r.players].sort((a, b) => b.peak - a.peak || a.peakAt - b.peakAt || r.players.indexOf(a) - r.players.indexOf(b)).map(p => p.id);
          assert.deepEqual(r.ranks, order, '순위는 최고 높이(peak) 순이어야 합니다.');
        }
      }
      if (r.weather) { log.weatherKinds.add(r.weather.kind); log.firstWeatherAt ??= r.time; }
      log.maxBosses = Math.max(log.maxBosses, r.bosses.length);
      if (r.climax && log.climaxAt === null) { log.climaxAt = r.time; log.liveAtClimax = live.length; }
      if (r.tick % 15 === 0) {
        const s = r.snapshot();
        log.hashes.push(sha(s));
        if (onSnapshot) onSnapshot(s);
      }
    }
    log.final = r.snapshot();
    log.reason = r.reason;
    log.winner = r.winner;
    log.time = r.time;
    log.weatherKinds = [...log.weatherKinds].sort();
    return log;
  } finally { r.dispose(); }
}

// (b) 종료 조건, (e) 결정성, (f) JSON round-trip
function checkEndAndDeterminism() {
  let roundTrips = 0, withBoss = 0, withWeather = 0;
  const log = botGame(7, s => {
    assert.equal(JSON.stringify(JSON.parse(JSON.stringify(s))), JSON.stringify(s), '스냅샷은 JSON 왕복 뒤에도 같아야 합니다.');
    roundTrips++;
    if (s.bosses.length) {
      withBoss++;
      assert.deepEqual(s.boss, s.bosses[0]);
    } else assert.equal(s.boss, null);
    if (s.weather) withWeather++;
    assert.equal(s.mode, 'endless');
  });
  assert.notEqual(log.reason, 'goal', 'endless는 goal로 끝나면 안 됩니다.');
  assert.ok(log.reason === 'timeout' || log.reason === 'eliminated');
  if (log.reason === 'timeout') assert.ok(log.time >= 300 - 1e-6, '300초 전에는 timeout이 날 수 없습니다.');
  const top = [...log.final.players].sort((a, b) => b.peak - a.peak || a.peakAt - b.peakAt)[0];
  assert.equal(log.winner, top.id, '승자는 최고 높이 1위입니다.');
  assert.equal(log.final.ranks[0], log.winner);
  assert.ok(log.maxBosses >= 1 && log.weatherKinds.length >= 2, '봇 한 판에서 보스·악천후가 실제로 나와야 합니다.');
  assert.ok(withBoss > 0 && withWeather > 0);
  // 클라이맥스: 층 기준이 아니라 마지막 30초(또는 생존자 2명 이하)
  assert.ok(log.climaxAt >= 270 - DT || log.liveAtClimax <= 2, '클라이맥스는 마지막 30초 또는 생존자 2명 이하에서만');
  // 같은 시드는 같은 스냅샷 해시를 내야 한다. Rapier는 한 프로세스 안에서 월드를 여러 개 연달아 돌리면
  // 8인 판의 접촉 처리 결과가 달라질 수 있어(대전 모드도 같음), 판마다 새 프로세스에서 실행해 비교한다.
  const hashesOf = seed => {
    const run = spawnSync(process.execPath, [__filename, '--bot-hashes', String(seed)], { encoding: 'utf8', maxBuffer: 1 << 26 });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout.split('\n').filter(Boolean).at(-1));
  };
  const first = hashesOf(7), second = hashesOf(7);
  assert.ok(first.length > 300); // 시드 7은 유성 파손 도입 뒤 전원 탈락이 174초로 앞당겨져(해시 348개) 기준을 500에서 300으로 낮췄다
  assert.deepEqual(second, first, '같은 시드는 같은 스냅샷 해시를 내야 합니다(별도 프로세스 두 번).');
  assert.notDeepEqual(hashesOf(8), first, '다른 시드는 달라야 합니다.');

  // 전원 탈락: 가만히 있으면 eliminated로 끝나고 goal이 아니다.
  const r = core.createRace(3, roster(3), 'endless');
  try {
    for (let i = 0; i < 10 * 30 * 40 && r.phase === 'racing'; i++) r.step(idle);
    assert.equal(r.phase, 'finished');
    assert.equal(r.reason, 'eliminated');
    assert.ok(r.time < 300);
  } finally { r.dispose(); }

  // 최상층에 올려놓아도 goal이 없고, 3명 이상이면 층 기준 클라이맥스도 없다.
  const { r: top3 } = arena(4, 3, 1495);
  try {
    for (let i = 0; i < 90; i++) { top3.players.forEach((p, k) => placeAt(top3, p, 1500, k * 2.5 - 2.5)); top3.step(idle); }
    assert.equal(top3.phase, 'racing');
    assert.equal(top3.climax, false);
    assert.ok(!top3.events.some(e => e.type === 'win' || e.type === 'climax'));
  } finally { top3.dispose(); }
  // 마지막 30초 클라이맥스
  const { r: late } = arena(4, 3, 100);
  try {
    const stay = () => { late.players.forEach((p, k) => placeAt(late, p, 300, k * 2.5 - 2.5)); late.step(idle); };
    late.tick = 269 * 30 - 2;
    stay(); stay();
    assert.equal(late.climax, false);
    late.tick = 270 * 30 - 2;
    stay(); stay();
    assert.equal(late.climax, true);
  } finally { late.dispose(); }
  return { botGame: { reason: log.reason, time: rounded(log.time), weatherKinds: log.weatherKinds, maxBosses: log.maxBosses, climaxAt: rounded(log.climaxAt) },
    snapshotsRoundTripped: roundTrips, deterministicHashes: first.length };
}

// (c) 유성·불량 토끼 증가
function checkEscalation() {
  const meteorCases = [];
  for (const floor of [99, 100, 219, 220, 439, 440, 1000, 1400]) {
    const { r } = arena(11, 1, floor);
    try {
      r.nextMeteor = 0;
      const p = r.players[0];
      let volley = null;
      for (let i = 0; i < 200 && !volley; i++) {
        placeAt(r, p, floor);
        r.step(idle);
        const meteors = r.hazards.filter(h => h.kind === 'meteor');
        if (meteors.length) volley = meteors;
        r.nextBolt = Infinity;
      }
      if (floor < RULES.meteorFloor) { assert.equal(volley, null, `${floor}층에서는 유성이 없어야 합니다.`); continue; }
      assert.ok(volley, `${floor}층 유성`);
      const count = Math.min(RULES.showerCountMax, RULES.showerCount + Math.floor(floor / RULES.showerCountDiv));
      assert.equal(count, Math.min(8, 6 + Math.floor(floor / 150)), '줄 수 식은 min(8, 6 + floor(F/150))');
      const lanes = [...new Set(volley.map(m => m.lane))].map(lane => volley.filter(m => m.lane === lane).length);
      assert.equal(lanes.length, count, `${floor}층 유성우 줄 수`);
      assert.ok(lanes.every(n => n >= 1 && n <= RULES.showerTrainMax), '한 줄에 1~3개');
      assert.equal(new Set(volley.map(m => m.born)).size, 1);
      assert.ok(Math.abs(Math.min(...volley.map(m => m.activeAt - m.born)) - RULES.showerWarn) < 1e-9, '첫 유성은 0.7초 예고');
      const base = Math.max(2.4, 8.0 - floor / 70), wait = r.nextMeteor - volley[0].born;
      assert.ok(wait >= base - 1e-9 && wait <= base + 2 + 1e-9, `${floor}층 발생 간격 ${wait}`);
      meteorCases.push({ floor, count, baseInterval: rounded(base), observedWait: rounded(wait) });
    } finally { r.dispose(); }
  }
  // 유성우는 특정 토끼의 x를 겨누지 않는다: 플레이어 위치를 바꿔도 같은 시드면 같은 경로이고, 시작 x는 코스 폭에 걸쳐 퍼진다.
  const showerOf = (x0) => {
    const { r } = arena(12, 3, 600);
    try {
      r.nextMeteor = 0;
      for (let i = 0; i < 100; i++) {
        r.players.forEach((p, k) => placeAt(r, p, 600 - k * 2, x0 + k * 2));
        r.step(idle);
        r.brains.forEach(b => { b.nextBolt = Infinity; });
        const meteors = r.hazards.filter(h => h.kind === 'meteor');
        if (meteors.length) return meteors.map(({ lane, startX, startY, targetX, targetY, activeAt }) => [lane, startX, startY, targetX, targetY, activeAt]);
      }
    } finally { r.dispose(); }
    return null;
  };
  const left = showerOf(-6), right = showerOf(4);
  assert.ok(left && new Set(left.map(m => m[0])).size === Math.min(8, 6 + Math.floor(600 / 150)), '600층 유성우 줄 수');
  assert.deepEqual(left, right, '유성우 경로는 플레이어 x와 무관해야 합니다.');

  const bossCases = [];
  const expected = [[119, 0], [120, 1], [249, 1], [250, 2], [379, 2], [380, 3], [1400, 3]];
  for (const [floor, count] of expected) {
    const { r } = arena(13, 1, floor);
    try {
      const p = r.players[0];
      let seen = 0;
      for (let i = 0; i < 400; i++) {
        placeAt(r, p, floor);
        r.step(idle);
        r.brains.forEach(b => { b.nextBolt = Infinity; });
        seen = Math.max(seen, r.bosses.length);
        assert.ok(r.bosses.length <= 3, '불량 토끼는 최대 3마리');
        if (i === 0) assert.equal(r.floorOf(p), floor, '배치 층 확인');
      }
      assert.equal(r.bosses.length, count, `${floor}층 불량 토끼 수`);
      assert.deepEqual(r.bosses.map(b => b.id), ['red-rabbit', 'red-rabbit-2', 'red-rabbit-3'].slice(0, count));
      const snap = r.snapshot();
      assert.equal(snap.bosses.length, count);
      assert.deepEqual(snap.boss, count ? snap.bosses[0] : null);
      assert.equal(JSON.stringify(JSON.parse(JSON.stringify(snap))), JSON.stringify(snap));
      bossCases.push({ floor, bosses: r.bosses.length });
    } finally { r.dispose(); }
  }

  // 공격 간격: 기존(4.8~6.6초) × max(0.55, 1 - F/900)
  const gapCases = [];
  for (const floor of [200, 300, 650]) {
    const { r } = arena(14, 1, floor);
    try {
      const p = r.players[0];
      let first = null;
      for (let i = 0; i < 600 && !first; i++) {
        placeAt(r, p, floor);
        r.step(idle);
        if (i === 60) r.nextBolt = 0; // 순찰 상태에서 곧바로 공격 차례를 받는다.
        if (r.boss && r.boss.targetId) first = { gap: r.gap };
      }
      const scale = Math.max(0.55, 1 - floor / 900);
      assert.ok(first, `${floor}층 공격 시작`);
      assert.ok(first.gap >= 4.8 * scale - 1e-9 && first.gap <= 6.6 * scale + 1e-9, `${floor}층 공격 간격 ${first.gap}`);
      gapCases.push({ floor, gap: rounded(first.gap), range: [rounded(4.8 * scale), rounded(6.6 * scale)] });
    } finally { r.dispose(); }
  }

  // 대상 분산: 1번은 순위 구간 가중으로 고른 한 명(공격 중에는 유지), 2번은 선두·1번의 대상을 뺀 가장 높은 토끼를 겨눈다.
  const { r: aim } = arena(15, 2, 400);
  let distinctPairs = 0;
  try {
    const [a, b] = aim.players;
    for (let i = 0; i < 400; i++) {
      placeAt(aim, a, 400);
      placeAt(aim, b, 395, 3);
      aim.step(idle);
      if (i === 60) aim.brains.forEach(br => { br.nextBolt = 0; });
      const [b0, b1] = aim.bosses;
      if (b0 && b1 && b0.targetId && b1.targetId) {
        assert.notEqual(b0.targetId, b1.targetId, '두 마리가 같은 대상을 겨누면 안 됩니다.');
        assert.deepEqual([b0.targetId, b1.targetId].sort(), ['p0', 'p1']);
        distinctPairs++;
      }
    }
    assert.ok(distinctPairs > 0, '두 마리가 동시에 공격 상태가 된 순간이 있어야 합니다.');
  } finally { aim.dispose(); }

  // 보스별 스턴 독립: 한 마리를 밟아도 다른 마리와 그 마리의 예고 탄환은 그대로.
  const { r: st } = arena(16, 3, 700);
  let independent;
  try {
    const [front, low, stomper] = st.players;
    const settle = () => {
      placeAt(st, front, 700);
      placeAt(st, low, 600, -4);
    };
    for (let i = 0; i < 90; i++) { settle(); hold(st, stomper, 5, (core.ensureMap(st.map, 0, 0, 670), st.map.levels[600][0].y) + 0.45, null); st.step(idle); st.brains.forEach(b => { b.nextBolt = Infinity; }); }
    assert.equal(st.bosses.length, 3);
    const [b0, b1, b2] = st.bosses;
    st.aimProjectile('ufoBolt', b0.x, b0.y - .3, 0, 600, b0.id);
    st.aimProjectile('ufoBolt', b1.x, b1.y - .3, 0, 600, b1.id);
    const before2 = b2.stunUntil, before0 = b0.stunUntil;
    settle();
    hold(st, stomper, b1.x, b1.y + 0.45, null);
    st.step(idle);
    assert.equal(b1.action, 'stunned', '밟힌 토끼는 스턴');
    assert.notEqual(b0.action, 'stunned');
    assert.notEqual(b2.action, 'stunned');
    assert.equal(b0.stunUntil, before0);
    assert.equal(b2.stunUntil, before2);
    const warnings = st.hazards.filter(h => h.kind === 'ufoBolt' && h.phase === 'warning').map(h => h.owner);
    assert.deepEqual(warnings, [b0.id], '스턴된 토끼의 예고 탄환만 취소된다.');
    assert.ok(st.events.some(e => e.type === 'bossStun' && e.to === 'red-rabbit-2'));
    const stunAt1 = b1.stunUntil;
    // 이어서 3번째도 밟는다. 2번째 스턴 시각은 그대로여야 한다.
    for (let i = 0; i < 6; i++) { settle(); hold(st, stomper, 5, (core.ensureMap(st.map, 0, 0, 670), st.map.levels[600][0].y) + 0.45, null); st.step(idle); }
    settle();
    hold(st, stomper, b2.x, b2.y + 0.45, null);
    st.step(idle);
    assert.equal(b2.action, 'stunned');
    assert.equal(b1.stunUntil, stunAt1);
    assert.ok(b2.stunUntil !== stunAt1);
    independent = true;
  } finally { st.dispose(); }
  return { meteors: meteorCases, bosses: bossCases, attackGap: gapCases, distinctTargetTicks: distinctPairs, stunIndependent: independent };
}

// 악천후 한 가지를 정해진 시각에 강제로 발생시키는 시험장
function weatherArena(seed, kind, warnAt, level = 90, count = 1) {
  const { r } = arena(seed, count, level);
  r.weatherPlan = { kind, dir: 1, warnAt, startsAt: warnAt + 3, endsAt: warnAt + 3 + (kind === 'solar' ? 8 : 12) };
  r.tick = Math.floor(warnAt / DT) - 2;
  // 시작 발판은 이미 무너졌을 시각이므로 첫 틱 전에 모두 시험 발판 위로 옮긴다.
  const wide = findWide(r.map, 80, 100);
  r.players.forEach((p, k) => hold(r, p, k * 4 - 2, wide.y + RULES.halfHeight, wide));
  r.step(idle);
  return r;
}

function runUntil(r, time, input = idle) {
  while (r.time < time - 1e-9) r.step(typeof input === 'function' ? input(r) : input);
}

// (d) 악천후
function checkWeather() {
  const out = {};
  // 일정: 20개 시드, 첫 45초·예고 3초·지속 12/8초·맑음 간격·같은 종류 연속 금지
  const kinds = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const r = core.createRace(seed, roster(2), 'endless');
    try {
      const cycles = [];
      let last = null;
      for (let t = 0; t <= 320; t += DT) {
        r.time = t;
        const before = r.weather && r.weather.phase;
        r.updateWeather();
        const w = r.weather;
        if (w && !before) cycles.push({ kind: w.kind, warnAt: t, startsAt: w.startsAt, endsAt: w.endsAt });
        if (!w && last) last.endedAt = t;
        last = w ? cycles[cycles.length - 1] : null;
      }
      assert.ok(cycles.length >= 8, '300초 안에 충분한 악천후가 나와야 합니다.');
      assert.ok(Math.abs(cycles[0].warnAt - 45) <= DT, `첫 악천후 ${cycles[0].warnAt}`);
      cycles.forEach((c, i) => {
        kinds.add(c.kind);
        assert.ok(Math.abs(c.startsAt - c.warnAt - 3) <= DT + 1e-9, '예고 3초');
        assert.ok(Math.abs(c.endsAt - c.startsAt - (c.kind === 'solar' ? 8 : 12)) < 1e-9, '지속 시간');
        if (i === 0) return;
        const p = cycles[i - 1];
        assert.notEqual(p.kind, c.kind, '같은 종류 연속 금지');
        const gap = c.warnAt - p.endsAt, want = Math.max(6, 16 - p.endsAt / 30);
        assert.ok(Math.abs(gap - want) <= DT + 1e-9, `맑음 간격 ${gap} vs ${want}`);
        assert.ok(c.warnAt >= p.endsAt, '동시에 하나만');
      });
    } finally { r.dispose(); }
  }
  assert.equal(kinds.size, 4, '4종 모두 나와야 합니다.');
  out.schedule = { seeds: 20, firstAt: 45, kinds: [...kinds].sort() };

  // 단계 진행·이벤트·스냅샷: 선두를 450층에 고정해 300초를 끝까지 돌린다.
  const { r: full } = arena(21, 2, 450, { weather: true });
  const events = [];
  try {
    let lastId = 0;
    full.nextMeteor = Infinity;
    for (let i = 0; i < 300 * 30 - 1; i++) {
      full.players.forEach((p, k) => placeAt(full, p, 450 - k, k * 4));
      full.nextMeteor = Infinity;
      full.brains.forEach(b => { b.nextBolt = Infinity; });
      full.step(idle);
      for (const e of full.events) if (e.id > lastId && e.type === 'weather') events.push({ t: e.t, kind: e.kind, phase: e.phase });
      lastId = full.serial;
      const s = full.snapshot();
      if (s.weather) {
        assert.ok(['warning', 'active'].includes(s.weather.phase));
        assert.equal('dir' in s.weather, s.weather.kind === 'gale', 'dir은 돌풍에만');
      }
    }
    const warn = events.filter(e => e.phase === 'warning');
    assert.ok(Math.abs(warn[0].t - 45) <= DT + 1e-9, '첫 예고는 45초');
    assert.deepEqual(events.slice(0, 3).map(e => e.phase), ['warning', 'active', 'clear']);
    const acts = events.filter(e => e.phase === 'active');
    for (const a of acts) {
      const w = warn.find(x => x.kind === a.kind && Math.abs(a.t - x.t - 3) <= DT + 1e-9);
      assert.ok(w, '예고 3초 뒤에 활성');
    }
    out.events = events.length;
  } finally { full.dispose(); }

  // 돌풍: 지상 3·공중 9 가속, 4초마다 반전, 끝나면 사라진다.
  {
    const r = weatherArena(31, 'gale', 50);
    try {
      const pad = findWide(r.map, 80, 100);
      const p = r.players[0];
      hold(r, p, -6, pad.y + RULES.halfHeight, pad);
      runUntil(r, 50 + 3 + 1.0 + DT / 2, () => { hold(r, p, -6, pad.y + RULES.halfHeight, pad); return idle; });
      assert.equal(r.weather.phase, 'active');
      assert.equal(r.weather.dir, 1);
      const groundV = p.galeV;
      assert.ok(groundV > 2.9 && groundV < 3.4, `지상 1초 뒤 속도 성분 ${groundV}`);
      // 1.0초 시점부터 홀드를 풀면 오른쪽으로 밀려야 한다.
      const x0 = p.x;
      hold(r, p, -6, pad.y + RULES.halfHeight, pad);
      for (let i = 0; i < 20; i++) r.step(idle);
      assert.ok(p.x > -6 + 0.5, `지상에서 돌풍 방향으로 밀림 ${p.x}`);
      assert.ok(p.vx > 3, `속도 ${p.vx}`);
      out.galeGround = { galeVAfter1s: rounded(groundV), pushedMeters: rounded(p.x - x0) };
    } finally { r.dispose(); }
    const q = weatherArena(32, 'gale', 50);
    try {
      const p = q.players[0];
      const pad = findWide(q.map, 80, 100);
      const float = () => {
        Object.assign(p, { x: -11, y: pad.y + 8, vx: 0, vy: 0, grounded: false, platformId: null }); // 발판 바깥 허공
        q.bodies.get(p.id).setTranslation({ x: -11, y: pad.y + 8 }, true);
        q.bodies.get(p.id).setLinvel({ x: 0, y: 0 }, true);
      };
      while (q.activeWeather() !== 'gale') { float(); q.step(idle); assert.ok(q.time < 60); }
      // 활성이 된 틱에 이미 한 번 가속했다. 이후 9틱을 공중에서 더 지켜본다.
      assert.ok(Math.abs(p.galeV - 0.3) < 1e-9, `첫 틱 공중 가속 ${p.galeV}`);
      for (let i = 0; i < 9; i++) q.step(idle);
      assert.ok(!p.grounded);
      assert.ok(Math.abs(p.galeV - 3.0) < 1e-6, `공중 10틱 가속 ${p.galeV}`);
      assert.ok(p.vx > 2.5, `공중에서 밀림 ${p.vx}`);
      out.galeAir = { galeVAfter10Ticks: rounded(p.galeV), vx: rounded(p.vx) };
    } finally { q.dispose(); }
    // 방향 반전과 소멸: 홀드로 위치를 고정하고 속도 성분만 본다.
    const f = weatherArena(33, 'gale', 50);
    try {
      const p = f.players[0], pad = findWide(f.map, 80, 100);
      const sample = {};
      const step = () => { hold(f, p, 0, pad.y + RULES.halfHeight, pad); f.step(idle); };
      for (const [label, at] of [['t1', 53 + 1], ['t3', 53 + 3.9], ['t5', 53 + 5], ['t7', 53 + 7.9], ['t9', 53 + 9], ['end', 65 + 0.6]]) {
        while (f.time < at - 1e-9) step();
        sample[label] = { dir: f.weather ? f.weather.dir : null, galeV: rounded(p.galeV) };
      }
      assert.equal(sample.t1.dir, 1);
      assert.equal(sample.t3.dir, 1);
      assert.equal(sample.t5.dir, -1, '4초 뒤 방향 반전');
      assert.equal(sample.t7.dir, -1);
      assert.equal(sample.t9.dir, 1, '8초 뒤 다시 반전');
      assert.ok(sample.t3.galeV > 4 && sample.t5.galeV < sample.t3.galeV && sample.t7.galeV < 0, '반전 뒤 속도 성분이 반대로 간다');
      assert.equal(sample.end.dir, null);
      assert.equal(sample.end.galeV, 0, '돌풍이 끝나면 속도 성분이 사라진다');
      out.galeFlip = sample;
    } finally { f.dispose(); }
  }

  // 비: 제동 거리 증가, 방향 전환 느림, 최고 속도 그대로
  {
    const trial = (rain) => {
      const r = rain ? weatherArena(41, 'rain', 50) : arena(41, 1, 90).r;
      try {
        const pad = findWide(r.map, 80, 100), p = r.players[0];
        if (rain) runUntil(r, 53 + DT / 2, () => { hold(r, p, -7.5, pad.y + RULES.halfHeight, pad); return idle; });
        else r.tick = 53 * 30;
        assert.equal(r.activeWeather(), rain ? 'rain' : null);
        hold(r, p, -7.5, pad.y + RULES.halfHeight, pad);
        let topSpeed = 0;
        for (let i = 0; i < 14; i++) { r.step({ p0: { move: 1 } }); topSpeed = Math.max(topSpeed, Math.abs(p.vx)); }
        const releaseX = p.x;
        let ticks = 0;
        for (; ticks < 120 && Math.abs(p.vx) > 0.02; ticks++) r.step(idle);
        const stopDistance = p.x - releaseX;
        // 방향 전환: 오른쪽 최고속에서 왼쪽 입력 후 속도 0 도달까지의 틱
        hold(r, p, -7.5, pad.y + RULES.halfHeight, pad);
        for (let i = 0; i < 14; i++) r.step({ p0: { move: 1 } });
        let turn = 0;
        for (; turn < 60 && p.vx > 0; turn++) r.step({ p0: { move: -1 } });
        return { stopDistance, stopTicks: ticks, turnTicks: turn, topSpeed };
      } finally { r.dispose(); }
    };
    const clear = trial(false), wet = trial(true);
    assert.ok(wet.stopDistance > clear.stopDistance * 2, `비의 제동 거리 ${wet.stopDistance} vs ${clear.stopDistance}`);
    assert.ok(wet.turnTicks > clear.turnTicks * 1.25, `방향 전환 ${wet.turnTicks} vs ${clear.turnTicks}`);
    assert.ok(Math.abs(wet.topSpeed - clear.topSpeed) < 1e-6 && wet.topSpeed <= RULES.speed + 1e-6, '최고 속도는 그대로');
    assert.ok(Math.abs(core.horizontal(7.5, 0, false, true) - (7.5 - 24 * .35 * DT)) < 1e-12);
    assert.ok(Math.abs(core.horizontal(7.5, -1, false, true) - (7.5 - 46 * .7 * DT)) < 1e-12);
    assert.equal(core.horizontal(3, 1, false, true), core.horizontal(3, 1, false, false), '같은 방향 가속은 그대로');
    out.rain = { clear: Object.fromEntries(Object.entries(clear).map(([k, v]) => [k, rounded(v)])), wet: Object.fromEntries(Object.entries(wet).map(([k, v]) => [k, rounded(v)])),
      stopRatio: rounded(wet.stopDistance / clear.stopDistance, 2) };
  }

  // 태양풍: 활성 순간 방울 제거, 지속 중 획득 무효(아이템 유지), 끝나면 획득 가능
  {
    const r = weatherArena(51, 'solar', 50, 90, 2);
    try {
      const pad = findWide(r.map, 80, 100), [a, b] = r.players;
      const spot = (p, x) => hold(r, p, x, pad.y + RULES.halfHeight, pad);
      spot(a, -3); spot(b, 3);
      a.shieldCharges = 2; a.shieldUntil = r.time + 100;
      b.shieldCharges = 1; b.shieldUntil = r.time + 100;
      let strips = 0, lastId = 0, pickups = [];
      const watch = () => {
        for (const e of r.events) if (e.id > lastId) {
          if (e.type === 'solarStrip') strips++;
          if (e.type === 'pickup') pickups.push({ kind: e.kind, t: e.t });
        }
        lastId = r.serial;
      };
      lastId = r.events.length ? r.events[r.events.length - 1].id : 0;
      // 활성화 직전 맵에 아이템 3개(방울·스프링)와 적용 중인 사탕 효과를 만들어 둔다.
      b.springStacks = 2; b.springUntil = 9999;
      for (let k = 0; k < 3; k++) r.items.push({ id: ++r.serial, x: -6 + k, y: pad.y + 0.7, kind: k % 2 ? 'spring' : 'shield', until: 9999, pad: pad.id });
      const itemCount = r.items.length;
      let stripExtra = null;
      while (r.activeWeather() !== 'solar') { spot(a, -3); spot(b, 3); a.shieldCharges && (a.shieldUntil = r.time + 100); r.step(idle); watch(); assert.ok(r.time < 60); }
      stripExtra = r.events.find(e => e.type === 'solarStrip');
      assert.equal(r.items.length, 0, '활성화 틱에 맵의 아이템이 모두 사라진다.');
      assert.equal(stripExtra.items, itemCount, '이벤트 extra의 제거 개수 일치');
      assert.equal(b.springStacks, 0, '적용 중인 사탕 중첩은 0');
      assert.equal(b.springUntil, 0, '사탕 남은 시간 0');
      assert.equal(b.springJump, 14);
      assert.ok(!(b.springUntil > r.time), '스냅샷 기준 사탕 표시 조건(springUntil>time)이 거짓');
      const snap = r.snapshot().players.find(q => q.id === b.id);
      assert.ok(!(snap.springUntil > r.time) && snap.springStacks === 0);
      assert.equal(a.shieldCharges, 0); assert.equal(a.shieldUntil, 0);
      assert.equal(b.shieldCharges, 0); assert.equal(b.shieldUntil, 0);
      assert.equal(strips, 1, 'solarStrip 이벤트는 1회');
      const shieldItem = { id: ++r.serial, x: pad.x, y: pad.y + 0.7, kind: 'shield', until: r.time + 100, pad: pad.id };
      r.items.push(shieldItem);
      spot(a, pad.x); spot(b, 8);
      for (let i = 0; i < 60; i++) { spot(a, core.platformX(pad, r.time, r.climax)); spot(b, 8); r.step(idle); watch(); }
      assert.ok(r.items.includes(shieldItem) || r.items.some(o => o.id === shieldItem.id), '방울 아이템은 소모되지 않고 남는다.');
      assert.equal(a.shieldCharges, 0, '태양풍 중에는 방울이 효과가 없다.');
      assert.ok(!pickups.some(x => x.kind === 'shield'));
      assert.equal(r.weather.kind, 'solar');
      assert.ok(r.weather.endsAt - r.weather.startsAt === 8, '태양풍 지속 8초');
      // 끝난 뒤에는 남은 방울을 주울 수 있다.
      while (r.weather) { spot(a, core.platformX(pad, r.time, r.climax)); spot(b, 8); r.step(idle); watch(); assert.ok(r.time < 80); }
      for (let i = 0; i < 6; i++) { spot(a, core.platformX(pad, r.time, r.climax)); spot(b, 8); r.step(idle); watch(); }
      assert.equal(a.shieldCharges, 2, '태양풍이 끝나면 방울을 주울 수 있다.');
      assert.equal(strips, 1);
      out.solar = { strips, shieldItemKeptWhileActive: true, pickedAfter: true };
    } finally { r.dispose(); }
  }

  // 지진: 진폭 0.35m, 주기 약 0.9초, 발판마다 위상, 서 있는 토끼 동반 이동, 붕괴 시각·철골 불변
  {
    const r = weatherArena(61, 'quake', 50);
    try {
      const collapse = JSON.stringify(r.map.platforms.map(p => p.collapseAt));
      const barriers = JSON.stringify(r.map.barriers);
      const pad = r.map.platforms.find(p => p.level >= 80 && p.level <= 100 && p.amplitude === 0 && p.w >= 3 && p.w < 8 && p.kind !== 'start');
      const other = r.map.platforms.find(p => p.level >= 80 && p.level <= 100 && p.amplitude === 0 && p.id !== pad.id && p.w >= 3);
      assert.ok(pad && other);
      const p = r.players[0];
      const stand = () => hold(r, p, core.platformX(pad, r.time, r.climax, r.shake), pad.y + RULES.halfHeight, pad);
      stand();
      // 예고 구간에서는 흔들리지 않는다.
      runUntil(r, 51.5, () => { return idle; });
      stand();
      runUntil(r, 53 - DT / 2, () => { stand(); return idle; });
      assert.equal(r.shake.kind, 'quake');
      let lo = Infinity, hi = -Infinity, maxDrift = 0, shifts = [], otherShifts = [];
      stand();
      const startX = pad.x;
      let grounded = 0, total = 0;
      for (let i = 0; i < 12 * 30 - 6; i++) {
        r.step(idle);
        const shift = core.platformX(pad, r.time, false, r.weather) - pad.x;
        const oshift = core.platformX(other, r.time, false, r.weather) - other.x;
        shifts.push(shift); otherShifts.push(oshift);
        lo = Math.min(lo, p.x); hi = Math.max(hi, p.x);
        maxDrift = Math.max(maxDrift, Math.abs(p.x - core.platformX(pad, r.time, r.climax, r.shake)));
        total++; if (p.grounded && p.platformId === pad.id) grounded++;
      }
      const amp = Math.max(...shifts.map(Math.abs));
      assert.ok(amp > 0.33 && amp <= 0.35 + 1e-9, `진폭 ${amp}`);
      assert.ok(hi - lo > 0.6, `토끼가 발판과 함께 움직여야 합니다 ${hi - lo}`);
      assert.ok(maxDrift < 0.06, `서 있는 토끼가 발판에서 밀려남 ${maxDrift}`);
      assert.ok(grounded / total > 0.98, '진동 중에도 계속 발판 위');
      // 주기: 같은 발판의 흔들림에서 부호 변화 사이 간격 ≈ 0.45초(반주기)
      const crossings = [];
      for (let i = 1; i < shifts.length; i++) if (shifts[i - 1] < 0 !== shifts[i] < 0) crossings.push(i * DT);
      const periods = crossings.slice(2).map((t, i) => t - crossings[i]);
      const period = periods.reduce((a, b) => a + b, 0) / periods.length;
      assert.ok(Math.abs(period - 0.9) < 0.07, `주기 ${period}`);
      assert.notDeepEqual(shifts.map(v => rounded(v, 2)), otherShifts.map(v => rounded(v, 2)), '발판마다 위상이 다르다');
      assert.equal(JSON.stringify(r.map.platforms.map(q => q.collapseAt)), collapse, '붕괴 시각 불변');
      assert.equal(JSON.stringify(r.map.barriers), barriers, '철골·왕복문 불변');
      assert.equal(core.platformX(r.map.levels[0][0], 53.5, false, { kind: 'quake', startsAt: 53, endsAt: 65 }), r.map.levels[0][0].x, '시작 발판은 흔들리지 않는다');
      // 끝난 뒤에는 정위치
      runUntil(r, 66, () => { stand(); return idle; });
      assert.equal(r.weather, null);
      assert.equal(core.platformX(pad, r.time, false, r.shake), core.platformX(pad, r.time, false));
      out.quake = { amplitude: rounded(amp), period: rounded(period), standerTravel: rounded(hi - lo), maxDrift: rounded(maxDrift, 4), startX };
    } finally { r.dispose(); }
  }

  // 대전·연습에는 악천후가 없다.
  for (const mode of ['race', 'practice']) {
    const r = core.createRace(9, roster(2), mode);
    try {
      for (let i = 0; i < 60 * 30 && r.phase === 'racing'; i++) r.step(idle);
      assert.equal(r.weather, null);
      assert.equal(r.weatherRng, undefined);
      assert.ok(!r.events.some(e => e.type === 'weather'));
      const s = r.snapshot();
      assert.equal(s.mode, mode); assert.equal(s.weather, null); assert.deepEqual(s.bosses, []);
      assert.ok(!('galeV' in s.players[0]));
    } finally { r.dispose(); }
  }
  return out;
}

// 유성우 기준 토끼의 순위 구간 비중과 비선두 보호 방울 비율을 표본으로 확인한다(시드 고정 다회 표본).
// 무한: 선두/중간/후미 = showerLead/showerMid/나머지. 대전·연습: 선두 raceMeteorLead + 균등 몫(8명이면 0.65+0.35/8).
function checkShowerLeadAndShield(mode) {
  const rank = [];
  const r = core.createRace(901, Array.from({length:8},(_,i)=>({id:'p'+i,name:'시험'+i,color:'#f6a4b8'})), mode);
  try {
    const tops = r.players.map((p,i) => (p.y = 100 + i*10, p.y));
    const eligible = r.players;
    const n = 4000, counts = {lead:0, mid:0, rest:0};
    for (let k = 0; k < n; k++) {
      r.hazards.length = 0;
      r.meteorShower(eligible, core.RULES.showerCount);
      const base = r.hazards[0].startY - core.RULES.showerRise;
      const index = tops.findIndex(y => Math.abs(y - base) < 1e-6);
      assert.ok(index >= 0);
      counts[index === 7 ? 'lead' : index >= 3 ? 'mid' : 'rest']++;
    }
    const share = {lead: counts.lead/n, mid: counts.mid/n, rest: counts.rest/n};
    const R = core.RULES;
    if (mode === 'endless') {
      assert.ok(Math.abs(share.lead - R.showerLead) < .03, '무한 유성우 선두 비중 ' + share.lead);
      assert.ok(Math.abs(share.mid - R.showerMid) < .03, '무한 유성우 중간 비중 ' + share.mid);
    } else {
      assert.ok(Math.abs(share.lead - (R.raceMeteorLead + (1-R.raceMeteorLead)/8)) < .03, '대전 유성우 선두 비중(변경 없음) ' + share.lead);
    }
    // 보호 방울: 생존자가 한 명이면 대상은 늘 선두(방울 1-itemSpringChance), 여러 명이면 선두가 아닌 대상이 대부분이라 +itemOffLeadShield만큼 높다.
    const shieldShare = live => {
      for (const p of r.players) p.alive = false;
      live.forEach(p => { p.alive = true; });
      r.items.length = 0;
      const m = 4000;
      for (let k = 0; k < m; k++) { r.items.length = 0; r.spawn('item'); }
      let shield = 0;
      for (let k = 0; k < m; k++) { r.items.length = 0; r.spawn('item'); if (r.items[0].kind === 'shield') shield++; }
      return shield / m;
    };
    const exponent = mode === 'endless' ? R.endlessItemExp : 1.8;
    const offLead = 1 - (1 - Math.pow(7/8, 1/exponent)); // 8명 중 선두가 뽑힐 확률의 여집합
    const solo = shieldShare([r.players[7]]);
    const crowd = shieldShare(r.players);
    assert.ok(Math.abs(solo - (1 - R.itemSpringChance)) < .03, '선두만 있을 때 방울 비율 ' + solo);
    assert.ok(Math.abs(crowd - (1 - R.itemSpringChance + R.itemOffLeadShield * offLead)) < .03, '8명일 때 방울 비율 ' + crowd);
    return {mode, meteorBaseShare: share, shieldShareLeadOnly: solo, shieldShareEightPlayers: crowd};
  } finally { r.dispose(); }
}

(async () => {
  await RAPIER.init();
  if (process.argv[2] === '--bot-hashes') { // 결정성 검사용 자식 프로세스 모드
    console.log(JSON.stringify(botGame(Number(process.argv[3])).hashes));
    return;
  }
  const report = {};
  report.course = checkCourse();
  report.end = checkEndAndDeterminism();
  report.escalation = checkEscalation();
  report.weather = checkWeather();
  report.distribution = checkShowerLeadAndShield('endless');
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + '\n');
  console.log('무한 모드 코스·종료·유성/불량 토끼 증가·악천후 4종·결정성·직렬화 통과', JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; });
