'use strict';

// 무한 모드(endless) 조각 기반·이어 붙이기 생성 검사.
// (a) 조각별 단독 통과(기본 점프·충전 점프) (b) 배치 규칙·통계 (c) 같은 시드 → 같은 맵(프로세스 2개)
// (d) 일괄 생성 vs 이어 붙이기 동일성 (e) 시드 200개 × 600층 validateMap, 확장 소요 시간
// 사용법: node tools/check-segments.cjs [결과파일.json] [--seeds=200]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const core = require('../core/race.js');

const seedCount = Number((process.argv.find(a => a.startsWith('--seeds=')) || '--seeds=200').slice(8));
const output = process.argv.slice(2).find(a => !a.startsWith('--'));
const rounded = (v, n = 2) => Number(v.toFixed(n));
const percentile = (values, q) => [...values].sort((a, b) => a - b)[Math.round(q * (values.length - 1))];
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// 조각 하나만 놓은 작은 맵: 지면 → 입구 발판(entrance) → 조각 → 마감 발판. 붕괴는 없는 것으로 둔다(경로만 본다).
function soloMap(piece, entrance, rng) {
  const rows = core.pieceRows(piece, entrance, rng);
  const levels = [], levelYs = [], platforms = [];
  const add = (level, x, w, kind, y, amplitude = 0) => {
    const p = { id: platforms.length, level, x, w, role: 'terrace', y, kind, amplitude, phase: rng() * 6, collapseAt: 999 };
    platforms.push(p);
    return p;
  };
  levelYs.push(0); levels.push([add(0, 0, 18, 'start', 0)]);
  let y = 1.6, previous = 1.6;
  levelYs.push(y); levels.push([add(1, entrance, 4.5, 'cloud', y)]);
  rows.forEach((row, i) => {
    const rise = Math.max(row.rise, 2.52 - previous);
    previous = rise;
    y = Math.round((y + rise) * 1000) / 1000;
    levelYs.push(y);
    levels.push(row.pads.map(p => add(i + 2, p.x, p.w, p.amp ? 'moving' : 'cloud', y, p.amp)));
  });
  y = Math.round((y + 1.8) * 1000) / 1000;
  levelYs.push(y); levels.push([add(levels.length, rows.at(-1).pads[0].x, 9.6, 'cloud', y)]);
  const meterRows = [];
  for (let m = 0, l = 0; m <= Math.ceil(y); m++) {
    while (l + 1 < levelYs.length && levelYs[l + 1] <= m) l++;
    meterRows.push(l);
  }
  return { mode: 'endless', limit: 300, levels, levelYs, meterRows, platforms, barriers: [], goalY: y };
}

// (a) 조각별 단독 통과: 입구 x를 -5.8~5.8로 훑고 변주를 바꿔 20 × 20 = 400가지
function checkPieces() {
  const report = [];
  for (const piece of core.PIECES) {
    let basicFail = 0, fullFail = 0;
    for (let k = 0; k < 400; k++) {
      const entrance = -5.8 + 11.6 * ((k % 20) / 19);
      if (!core.validateMap(soloMap(piece, entrance, core.random(k * 31 + 5)), null, { basicOnly: true })) basicFail++;
      if (!core.validateMap(soloMap(piece, entrance, core.random(k * 31 + 5)))) fullFail++;
    }
    // 공통 제약: 폭 ≥ 2.3, 단차 1.0~2.06, x ±8.8 이내
    for (const row of piece.rows) {
      assert.ok(row[0] >= 1.0 && row[0] <= 2.06, `${piece.name}: 단차 범위`);
      for (const [off, w] of row.slice(1)) assert.ok(w >= 2.3, `${piece.name}: 폭 ≥ 2.3 (${w})`);
    }
    if (!piece.disabled) {
      assert.equal(basicFail, 0, `${piece.name}: 기본 점프만으로 단독 통과`);
      assert.equal(fullFail, 0, `${piece.name}: 충전 점프 포함 단독 통과`);
    }
    report.push({ name: piece.name, grade: piece.grade, floors: piece.rows.length, disabled: !!piece.disabled, basicFail, fullFail, variants: 400 });
  }
  assert.equal(core.PIECES.length, 12, '조각 12개');
  return report;
}

// (b) 배치 규칙과 통계 + (e) 600층 validateMap + 확장 시간
function checkPlacement(seeds) {
  const bands = [[0, 80], [80, 220], [220, 1e9]];
  const gradeCount = bands.map(() => [0, 0, 0]);
  const kindCount = { piece: 0, room: 0 }, appear = new Map();
  const floorsBy = { piece: 0, room: 0, rest: 0 }, unitsBy = { piece: 0, room: 0, rest: 0 };
  let consecutive = 0, hardTotal = 0, hardWithoutRest = 0, units = 0;
  const extendMs = [], retries = [], firstMs = [];
  let seamRows = 0, seamViolations = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const t0 = performance.now();
    const map = core.generateMap(seed, 'endless');
    firstMs.push(performance.now() - t0);
    while (map.levels.length - 1 < 600) {
      const t = performance.now();
      core.extendMap(map);
      extendMs.push(performance.now() - t);
    }
    assert.equal(map.levels.length, 601, `시드 ${seed}: 600층 + 지면`);
    assert.equal(core.validateMap(map), true, `시드 ${seed}: 600층 경로 검사`);
    assert.ok(!map.platforms.some(p => p.kind === 'goal'));
    // 이음매 규칙: 폭 seamNarrow 이하 발판에서 폭 seamNarrow 이하 발판으로 seamHigh 이상 오르는 접합이 없다(시드 675 정체 사례).
    for (let l = 1; l < map.levels.length; l++) {
      seamRows++;
      // 우주 경계 위(이륙 층 높이 ≥ spaceY)의 간격은 spaceRiseScale배로 넓어져 있으니 확대 전 값으로 되돌려 규칙을 본다.
      const scale = map.levelYs[l - 1] >= map.spaceY - 1e-6 ? core.RULES.spaceRiseScale : 1;
      const rise = (map.levelYs[l] - map.levelYs[l - 1]) / scale, narrow = row => row.some(p => p.w <= core.RULES.seamNarrow);
      if (rise >= core.RULES.seamHigh && narrow(map.levels[l]) && narrow(map.levels[l - 1])) seamViolations++;
    }
    map.platforms.forEach((p, i) => assert.equal(p.id, i, '발판 id는 목록 위치'));
    const list = map.units;
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      units++;
      kindCount[u.kind]++;
      {
        const isRest = u.kind === 'piece' && core.PIECES.find(p => p.name === u.name).rest;
        const key = isRest ? 'rest' : u.kind;
        unitsBy[key]++; floorsBy[key] += u.to - u.from + 1;
      }
      appear.set(u.name, (appear.get(u.name) || 0) + 1);
      if (i && list[i - 1].name === u.name) consecutive++;
      if (u.kind === 'piece') {
        const band = bands.findIndex(([a, b]) => u.from >= a && u.from < b);
        const piece = core.PIECES.find(p => p.name === u.name);
        if (!piece.rest) gradeCount[band][u.grade - 1]++;
        if (piece.grade === 3) {
          // 등급 3 바로 뒤(같은 구간 안)에는 쉼터·전망대가 와야 한다. 철골 앞이라 자리가 없으면 예외.
          const next = list[i + 1];
          if (next && next.from === u.to + 1) {
            hardTotal++;
            if (!(next.kind === 'piece' && core.PIECES.find(p => p.name === next.name).rest)) hardWithoutRest++;
          }
        }
      }
    }
    retries.push(...map.units.length ? [map.retries] : []);
  }
  assert.equal(consecutive, 0, '같은 조각 연속 금지');
  assert.equal(seamViolations, 0, '좁은 발판 → 좁은 발판 큰 단차 접합 금지');
  const pieceRatio = kindCount.piece / (kindCount.piece + kindCount.room);
  const bandRatios = gradeCount.map(g => { const n = g[0] + g[1] + g[2]; return g.map(v => rounded(v / n, 3)); });
  assert.ok(gradeCount[0][2] === 0, '0~80층에는 등급 3이 없다');
  assert.ok(bandRatios[1][2] > .1 && bandRatios[2][2] > bandRatios[1][2], '층이 높을수록 등급 3 비중 증가');
  // 철골 층 앞에서 잘려 쉼터가 못 오는 경우만 예외 — 대부분은 지켜져야 한다.
  assert.ok(hardWithoutRest / Math.max(1, hardTotal) < .03, '등급 3 뒤 쉼터/전망대');
  for (const p of core.PIECES) assert.ok(p.disabled || appear.get(p.name) > 0, `${p.name}이 한 번도 안 나옴`);
  return {
    seeds, units, pieceShare: rounded(pieceRatio, 3), consecutive, seam: { rowsChecked: seamRows, violations: seamViolations },
    // 쉼터/전망대(강제 삽입)를 뺀 실현 비율. 조각 60%·room 40%는 뽑을 때의 확률이고, 남은 칸이 조각 최소 길이(4층)보다 짧으면 잘린 room이 들어가므로 실현 비율은 이보다 room 쪽으로 기운다.
    realized: { units: unitsBy, floors: floorsBy,
      pieceShareOfNonRestUnits: rounded(unitsBy.piece / (unitsBy.piece + unitsBy.room), 3),
      pieceShareOfNonRestFloors: rounded(floorsBy.piece / (floorsBy.piece + floorsBy.room), 3) },
    gradeShareByBand: Object.fromEntries(bands.map((b, i) => [`${b[0]}~${b[1] > 1e8 ? '' : b[1]}`, bandRatios[i]])),
    grade3FollowedByRest: { checked: hardTotal, violations: hardWithoutRest },
    appearances: Object.fromEntries([...appear].sort()),
    firstSegmentMs: { median: rounded(percentile(firstMs, .5)), p95: rounded(percentile(firstMs, .95)), max: rounded(Math.max(...firstMs)) },
    extendMs: { n: extendMs.length, median: rounded(percentile(extendMs, .5)), p95: rounded(percentile(extendMs, .95)), max: rounded(Math.max(...extendMs)) },
  };
}

// (c) 같은 시드 → 같은 맵: 별도 프로세스 2개가 만든 600층 맵의 해시가 같다
function checkProcesses() {
  const script = `
    const c=require(${JSON.stringify(require.resolve('../core/race.js'))});
    const h=require('node:crypto').createHash('sha256');
    for(const s of [1,2,3,77,4242]){const m=c.generateMap(s,'endless',{floors:600});h.update(JSON.stringify(m));}
    console.log(h.digest('hex'));`;
  const run = () => spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' }).stdout.trim();
  const a = run(), b = run();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b, '프로세스가 달라도 같은 맵');
  return { hash: a.slice(0, 12) + '...' };
}

// (d) 일괄 생성(500층) vs 200층 후 3번 이어 붙이기, 그리고 중간에 다른 작업(검사·확장 순서)을 끼워도 동일
function checkExtension(seeds) {
  for (let seed = 1; seed <= seeds; seed++) {
    const bulk = core.generateMap(seed, 'endless', { floors: 500 });
    const grown = core.generateMap(seed, 'endless');
    assert.equal(grown.levels.length, 201);
    for (let i = 0; i < 3; i++) { core.validateMap(grown); core.extendMap(grown); }
    assert.equal(grown.levels.length, 501);
    assert.equal(sha(grown), sha(bulk), `시드 ${seed}: 일괄 생성과 이어 붙인 결과가 같아야 한다`);
    // ensureMap으로 임계값만 달리해 늘려도 같은 구간이 같은 내용
    const lazy = core.generateMap(seed, 'endless');
    core.ensureMap(lazy, lazy.levelYs[150], 60);   // 150층 도달 → 늘어남
    core.ensureMap(lazy, lazy.levelYs[390], 60);
    core.ensureMap(lazy, lazy.levelYs[440], 60);
    const upTo = lazy.levels.length;
    assert.equal(sha(lazy.levelYs), sha(bulk.levelYs.slice(0, upTo)), `시드 ${seed}: 임계값 방식이 달라도 높이열이 같다`);
    assert.equal(sha(lazy.platforms), sha(bulk.platforms.slice(0, lazy.platforms.length)));
  }
  // 임계 동작: 끝에서 60층 이내가 되면 확장, 아니면 그대로
  const m = core.generateMap(9, 'endless');
  assert.equal(core.ensureMap(m, m.levelYs[139], 60), 0, '139층(끝에서 61층)은 확장 안 함');
  assert.equal(core.ensureMap(m, m.levelYs[140], 60), 1, '140층(끝에서 60층)은 확장');
  assert.equal(m.levels.length, 301);
  assert.equal(core.ensureMap(m, 0, 60, 1000), 7, 'minFloors까지 확장');
  assert.equal(m.levels.length, 1001);
  // 경계 층: 구간 끝 층은 넓은 마감 발판 하나이고 철골·왕복문은 구간 경계를 넘지 않는다.
  const edge = core.generateMap(11, 'endless', { floors: 500 });
  for (const end of [200, 300, 400, 500]) {
    assert.equal(edge.levels[end].length, 1);
    assert.equal(edge.levels[end][0].w, 9.6);
    for (const b of edge.barriers) assert.ok(!(b.level >= end - 3 && b.level <= end), `철골/왕복문이 구간 경계 ${end}에 걸림`);
  }
  for (const b of edge.barriers) assert.ok(edge.levels[b.level + 1], '문 위층 존재');
  // 확장 중 map 객체 동일성 유지(방장 Race·화면이 같은 객체를 본다)
  const same = core.generateMap(3, 'endless'), ref = same;
  core.extendMap(same);
  assert.equal(same, ref);
  // 이어 붙이기 후에도 meterRows·levelAtY·barrierRows가 새 층을 가리킨다
  assert.equal(core.levelAtY(same, same.levelYs[250] + .01), 250);
  assert.equal(same.meterRows.length, Math.ceil(same.levelYs.at(-1)) + 1);
  assert.ok(same.barrierRows.length === same.levels.length);
  return { seeds };
}

const result = {};
result.pieces = checkPieces();
result.placement = checkPlacement(seedCount);
result.processes = checkProcesses();
result.extension = checkExtension(Math.min(seedCount, 50));
if (output) fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log('무한 모드 조각·이어 붙이기 검사 통과', JSON.stringify({ ...result, pieces: result.pieces.map(p => `${p.name}:${p.basicFail}/${p.fullFail}`) }));
