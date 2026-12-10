'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { runInNewContext } = require('node:vm');
const assert = require('node:assert/strict');

const root = resolve(__dirname, '..');
const baseline = '644ebbd';
const sampleSeeds = 32;
const sampleLevels = 12;
const diagramSeed = 27;
const diagramMode = 'practice';
const rapier = require('../vendor/rapier.js');
const round = (n) => Number(n.toFixed(3));

function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (q) => round(sorted[Math.round(q * (sorted.length - 1))]);
  return {
    min: at(0),
    p10: at(0.1),
    median: at(0.5),
    p90: at(0.9),
    max: at(1),
    mean: round(sorted.reduce((a, b) => a + b, 0) / sorted.length),
  };
}

function readVersions() {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const revision = git('rev-parse', baseline).trim();
  const previous = git('show', revision + ':core/race.js');
  const current = readFileSync(join(root, 'core/race.js'), 'utf8');
  // 과거 코드를 별도 JS 전역에서 읽는다. 작업 트리나 브라우저 모듈을 교체하지 않는다.
  return [
    [revision, previous],
    ['working-tree', current],
  ].map(([source, code]) => {
    const context = { RAPIER: rapier };
    runInNewContext(code, context, { filename: 'core/race.js@' + source });
    return { source, sha256: createHash('sha256').update(code).digest('hex'), core: context.HopCore };
  });
}

function coverage(intervals) {
  const sorted = intervals.slice().sort((a, b) => a[0] - b[0]);
  const result = [];
  for (const [left, right] of sorted) {
    const last = result.at(-1);
    if (last && left <= last[1]) last[1] = Math.max(last[1], right);
    else result.push([left, right]);
  }
  return result;
}

function ledgeIntervals(core, row, tolerance = 0) {
  return coverage(
    row.map((p) => {
      const center = core.platformX(p, 0, false);
      return [center - p.w / 2 - tolerance, center + p.w / 2 + tolerance];
    }),
  );
}

function intersect(a, b) {
  const result = [];
  for (const [l, r] of a)
    for (const [u, v] of b) {
      if (Math.min(r, v) >= Math.max(l, u)) result.push([Math.max(l, u), Math.min(r, v)]);
    }
  return result;
}

function metrics() {
  return {
    widths: [],
    rises: [],
    occupied: [],
    patterns: { one: 0, two: 0, threeOrMore: 0 },
    rows: 0,
    narrow: 0,
    large: 0,
    windows: 0,
    aligned: 0,
    gateRows: 0,
  };
}

function addSegment(m, core, map, low, high) {
  const gates = new Set(map.barriers.map((b) => b.level));
  let recent = [];
  for (let level = low; level <= high; level++) {
    const row = map.levels[level];
    const intervals = ledgeIntervals(core, row);
    for (const p of row) {
      m.widths.push(p.w);
      if (p.w <= 3) m.narrow++;
      if (p.w >= 6) m.large++;
    }
    m.rows++;
    m.patterns[row.length === 1 ? 'one' : row.length === 2 ? 'two' : 'threeOrMore']++;
    m.rises.push(row[0].y - map.levels[level - 1][0].y);
    // 전체 레인 폭 범위 안에 걸치는 발판 윗면의 수평 합집합이다.
    const inside = intersect(intervals, [[-map.width / 2, map.width / 2]]);
    m.occupied.push((100 * inside.reduce((total, [l, r]) => total + r - l, 0)) / map.width);
    if (gates.has(level)) m.gateRows++;
    recent.push(intervals);
    if (recent.length > 4) recent.shift();
    if (recent.length === 4) {
      m.windows++;
      if (recent.reduce(intersect).some(([left, right]) => right - left >= core.RULES.halfWidth * 2))
        m.aligned++;
    }
  }
}

function summarizeSegment(m) {
  const pct = (n, d) => round((n * 100) / d);
  return {
    rows: m.rows,
    platforms: m.widths.length,
    widthM: stats(m.widths),
    riseM: stats(m.rises),
    narrowAtMost3mPct: pct(m.narrow, m.widths.length),
    wideAtLeast6mPct: pct(m.large, m.widths.length),
    platformsPerRow: m.patterns,
    meanPlatformCoverPct: stats(m.occupied).mean,
    fourRowsWithBodyWideVerticalOverlapPct: pct(m.aligned, m.windows),
    rowsWithSolidBarrierPct: pct(m.gateRows, m.rows),
  };
}

function minimumTravel(core, map) {
  // 수평 이동을 가장 유리하게 계산한다. 고정한 발판 구간의 끝점과 시작점에 L1 최적해가 있다.
  // 기본 점프로 건너뛸 수 있는 층도 허용한다. 천장·가속·시간은 제약에서 제외한다.
  const ledges = map.levels
    .slice(0, sampleLevels + 1)
    .map((row) => ledgeIntervals(core, row, core.RULES.halfWidth * 0.56));
  const xs = [...new Set([0, ...ledges.flat(2)])].sort((a, b) => a - b);
  const apex = core.RULES.jump ** 2 / (2 * core.RULES.gravity);
  const costs = Array.from({ length: ledges.length }, () => new Float64Array(xs.length).fill(Infinity));
  costs[0][xs.indexOf(0)] = 0;
  for (let k = 1; k < ledges.length; k++) {
    for (let prev = k - 1; prev >= 0 && map.levels[k][0].y - map.levels[prev][0].y <= apex + 1e-7; prev--) {
      for (let i = 0; i < xs.length; i++) {
        if (!ledges[k].some(([left, right]) => left <= xs[i] && xs[i] <= right)) continue;
        for (let j = 0; j < xs.length; j++)
          costs[k][i] = Math.min(costs[k][i], costs[prev][j] + Math.abs(xs[i] - xs[j]));
      }
    }
  }
  return [1, 2, sampleLevels].map((k) => {
    const value = Math.min(...costs[k]);
    assert.ok(Number.isFinite(value), '초반 도약 경로의 기하 하한');
    return round(value);
  });
}

function play(core, seed, mode) {
  const race = core.createRace(seed, [{ id: 'solo', name: '계측', color: '#edabc0' }], mode);
  try {
    const p = race.players[0],
      spawnX = p.x;
    assert.ok(Math.abs(spawnX) < 1e-8, '단독 출발은 지도 중앙');
    let highest = 0;
    for (let i = 0; i < Math.round(20 / core.DT) && race.phase === 'racing'; i++) {
      race.step({ solo: { move: 0, jump: true } });
      if (p.grounded && p.platformId != null)
        highest = Math.max(highest, race.map.platforms[p.platformId].level);
    }
    return { map: race.map, highest, peakM: round(p.peak) };
  } finally {
    race.dispose();
  }
}

function compare(version) {
  const { core } = version;
  const result = {},
    diagrams = {};
  for (const mode of ['practice', 'race']) {
    const segments = { first12: metrics(), course: metrics() },
      ground = [],
      peak = [],
      distances = [[], [], []];
    let example;
    for (let seed = 1; seed <= sampleSeeds; seed++) {
      const sample = play(core, seed, mode);
      const map = sample.map;
      addSegment(segments.first12, core, map, 1, sampleLevels);
      addSegment(segments.course, core, map, 1, map.levels.length - 2);
      const travel = minimumTravel(core, map);
      travel.forEach((v, i) => distances[i].push(v));
      ground.push(sample.highest);
      peak.push(sample.peakM);
      if (seed === diagramSeed) {
        example = {
          seed,
          highestLanded: sample.highest,
          peakM: sample.peakM,
          firstFloorM: travel[0],
          secondFloorM: travel[1],
          twelfthFloorM: travel[2],
        };
        if (mode === diagramMode) diagrams[mode] = map;
      }
    }
    result[mode] = {
      first12: summarizeSegment(segments.first12),
      course: summarizeSegment(segments.course),
      liveJumpOnly20s: {
        highestLanded: stats(ground),
        peakMeters: stats(peak),
        reachedFloor12: ground.filter((v) => v >= sampleLevels).length,
      },
      relaxedMinimumHorizontalTravelM: {
        firstFloor: stats(distances[0]),
        secondFloor: stats(distances[1]),
        twelfthFloor: stats(distances[2]),
      },
      example,
    };
  }
  return {
    report: { source: version.source, coreSha256: version.sha256, ...result },
    map: diagrams[diagramMode],
    core,
  };
}

function drawComparison(a, b) {
  const panels = [a, b];
  const shapes = panels.map(({ map, core }) => {
    const platforms = map.levels
      .slice(0, sampleLevels + 1)
      .flat()
      .map((p) => ({ x: core.platformX(p, 0, false), y: p.y, w: p.w, kind: 'pad' }));
    const barriers = map.barriers
      .filter((p) => p.level <= sampleLevels)
      .map((p) => ({ x: core.barrierX(p, 0), y: p.y, w: p.w, h: p.h, kind: 'barrier' }));
    return [...platforms, ...barriers];
  });
  const all = shapes.flat(),
    spanX = Math.ceil(
      Math.max(...all.map((p) => Math.abs(p.x) + p.w / 2), ...panels.map((p) => p.map.width / 2)),
    );
  const top = Math.ceil(Math.max(...all.map((p) => p.y + (p.h || 0) / 2))) + 1;
  const scale = Math.min(420 / (2 * spanX), 410 / (top + 1));
  const y = (v) => 123 + (top - v) * scale;
  const bottom = y(0);
  const height = Math.ceil(bottom + 106);
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="${height}" viewBox="0 0 1100 ${height}" role="img" aria-labelledby="title desc">
<title id="title">시드 27 연습 코스 출발부터 12층까지 비교</title>
<desc id="desc">두 도면의 가로와 세로는 동일 축척이다. 가로선은 발판의 실제 폭과 높이, 빗금은 철골과 왕복문이다. 변경 코스의 철골과 문은 올라갈 때만 머리를 막는다.</desc>
<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#f3c4af"/><path d="M-1 1L1 -1M0 5L5 0M4 6L6 4" stroke="#9c422c" stroke-width="1.2"/></pattern></defs>
<style>text{font-family:system-ui,sans-serif;fill:#2a3547}.head{font-size:23px;font-weight:700}.sub{font-size:14px}.cap{font-size:17px;font-weight:700}.tick{font-size:11px}.grid{stroke:#d3dce3;stroke-width:.65}.axis{stroke:#526271;stroke-width:1;fill:none}</style>
<rect width="1100" height="${height}" fill="#fbfcfd"/><text x="45" y="34" class="head">출발부터 12층까지</text>
<text x="45" y="59" class="sub">연습 · 시드 27 · 경기 시각 0초 · 가로와 세로 1m = ${scale.toFixed(2)} 도면 단위 (1:1)</text>`,
  ];
  for (let n = 0; n < 2; n++) {
    const center = 275 + n * 550,
      x = (v) => center + v * scale;
    svg.push(`<text x="${x(-spanX)}" y="92" class="cap">${n === 0 ? '이전 · 644ebbd' : '변경 코스'}</text>`);
    for (let t = 0; t <= top; t += 5) {
      svg.push(
        `<path class="grid" d="M${x(-spanX)} ${y(t)}H${x(spanX)}"/><text class="tick" x="${x(-spanX) - 9}" y="${y(t) + 4}" text-anchor="end">${t}m</text>`,
      );
    }
    for (let t = Math.ceil(-spanX / 5) * 5; t <= spanX; t += 5) {
      svg.push(
        `<path class="grid" d="M${x(t)} ${y(top)}V${bottom}"/><text class="tick" x="${x(t)}" y="${bottom + 21}" text-anchor="middle">${t}m</text>`,
      );
    }
    svg.push(`<path class="axis" d="M${x(-spanX)} ${y(top)}V${bottom}H${x(spanX)}"/>
<path d="M${center} ${y(top)}V${bottom}" stroke="#527b91" fill="none" stroke-dasharray="3 4"/>`);
    for (const p of shapes[n]) {
      if (p.kind === 'pad')
        svg.push(
          `<path d="M${x(p.x - p.w / 2)} ${y(p.y)}h${p.w * scale}" stroke="#1d6d80" stroke-width="2.8"/>`,
        );
      else
        svg.push(
          `<rect x="${x(p.x - p.w / 2)}" y="${y(p.y + p.h / 2)}" width="${p.w * scale}" height="${p.h * scale}" fill="url(#hatch)" stroke="#953a2c" stroke-width=".8"/>`,
        );
    }
    for (const level of [1, 6, sampleLevels]) {
      svg.push(`<text class="tick" x="${x(spanX) + 7}" y="${y(panels[n].map.levels[level][0].y) + 4}">${level}층</text>`);
    }
    svg.push(`<circle cx="${center}" cy="${bottom}" r="3.6" fill="#472d60"/>`);
  }
  const ly = height - 45;
  svg.push(`<path d="M48 ${ly}h23" stroke="#1d6d80" stroke-width="3"/><text x="80" y="${ly + 4}" class="sub">발판 윗면</text>
<rect x="203" y="${ly - 5}" width="22" height="8" fill="url(#hatch)" stroke="#953a2c"/><text x="236" y="${ly + 4}" class="sub">철골·왕복문</text>
<circle cx="397" cy="${ly}" r="3.6" fill="#472d60"/><text x="410" y="${ly + 4}" class="sub">출발 원점 (0m, 0m)</text>
<text x="45" y="${height - 14}" class="tick">가로는 좌우 위치, 세로는 출발 발판으로부터의 높이입니다. 이동하는 발판과 문도 같은 시각의 위치를 표시했습니다.</text></svg>\n`);
  return svg.join('\n');
}

async function main() {
  await rapier.init();
  const [previous, candidate] = readVersions().map(compare);
  const report = {
    seeds: { first: 1, last: sampleSeeds },
    modes: ['practice', 'race'],
    rowsInOpening: sampleLevels,
    definitions: {
      previousAndCandidate:
        '같은 시드를 썼으며 맵 생성기의 난수 소비 순서가 달라지면 서로 다른 지형이 만들어집니다.',
      course: '시작면과 GOAL을 제외한 발판입니다. 폭과 층간 높이는 물리 단위 m입니다.',
      verticalOverlap:
        '시간 0 발판 윗면들에서 연속 4층을 관통하는 토끼 몸 폭의 공통 x구간이 있는 창의 비율. 천장과 점프 시간은 제외합니다.',
      jumpOnly:
        '중앙 1인 출발, 20초간 매 물리 틱 좌우 0·점프 누름. 아이템·천장·바람을 포함한 실제 경기. highestLanded는 발판에 착지한 최고층이며 peakMeters는 공중 최고점입니다.',
      minimumTravel:
        '시간 0 발판을 고정하고 중앙에서 출발해 해당 층 발판에 착지할 때까지 필요한 누적 수평 이동의 기하 하한. 실제 착지 허용 폭과 기본 점프의 이론상 높이 이내 층 건너뛰기를 허용합니다. 충전·아이템·천장·동적 이동·수평 가속·점프 도달 시간은 계산하지 않습니다.',
    },
    previous: previous.report,
    candidate: candidate.report,
  };
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'docs/course-comparison.svg'), drawComparison(previous, candidate));
  writeFileSync(join(root, 'tools/layout-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('대전·연습 각 32개 시드의 이전/변경 배치 계측 및 시드 27 비교 도면 저장 완료');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
