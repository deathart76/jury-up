'use strict';

const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const game = require('../core/race.js');
const bots = require('../core/bots.js');
globalThis.RAPIER = require('../vendor/rapier.js');

function stats(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (q) => Number(sorted[Math.round(q * (sorted.length - 1))].toFixed(3));
  return { min: at(0), p05: at(0.05), median: at(0.5), p95: at(0.95), max: at(1) };
}

function play(seed, runner) {
  const race = game.createRace(seed, [runner], 'practice');
  try {
    assert.equal(race.map.limit, 150, '연습 코스의 150초 상한');
    const bot = bots.createController(seed, [runner], race.map);
    const player = race.players[0];
    let hits = 0,
      ceilingHits = 0,
      firstCeiling = null,
      firstHazard = null,
      recentEvent = 0;
    const maxSteps = Math.ceil(race.map.limit / game.DT) + 1;
    for (let tick = 0; tick < maxSteps && race.phase === 'racing'; tick++) {
      const jumpingUp = player.vy > game.RULES.gravity * game.DT;
      race.step(bot.inputs(race));
      if (jumpingUp && player.vy === 0 && !player.grounded && player.alive) {
        const head = player.y + game.RULES.halfHeight;
        const row = race.map.barrierRows[Math.floor(head / game.RULES.spacing)] || [];
        if (
          row.some(
            (b) =>
              Math.abs(head - (b.y - b.h / 2)) < 1e-4 &&
              Math.abs(player.x - game.barrierX(b, race.time)) < b.w / 2 + game.RULES.halfWidth,
          )
        ) {
          ceilingHits++;
          if (firstCeiling === null) firstCeiling = race.time;
        }
      }
      if (firstHazard === null && race.hazards.length) firstHazard = race.time;
      // 이벤트 버퍼가 유지되므로 새로운 사건만 한 번씩 센다.
      for (let i = race.events.length - 1; i >= 0 && race.events[i].id > recentEvent; i--) {
        if (race.events[i].type === 'hazard') hits++;
      }
      if (race.events.length) recentEvent = race.events.at(-1).id;
    }
    assert.equal(race.phase, 'finished', '연습 경기 종료');
    return {
      duration: race.time,
      reason: race.reason,
      hits,
      firstHazard,
      firstCeiling,
      ceilingHits,
      peak: race.players[0].peak,
      goalY: race.map.goalY,
    };
  } finally {
    race.dispose();
  }
}

async function main() {
  const [countText = '32', firstText = '1', output] = process.argv.slice(2);
  const count = Number(countText),
    first = Number(firstText);
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(first))
    throw Error('인수 형식: 시드 수 시작시드 [결과파일]');
  await RAPIER.init();
  const skills = [];
  const all = [];
  for (const runner of bots.roster()) {
    const races = [];
    for (let i = 0; i < count; i++) races.push(play(first + i, runner));
    const goals = races.filter((r) => r.reason === 'goal');
    skills.push({
      skill: runner.skill,
      ...bots.profiles[runner.skill],
      games: count,
      goals: goals.length,
      timeouts: races.filter((r) => r.reason === 'timeout').length,
      falls: races.filter((r) => r.reason === 'eliminated').length,
      goalTime: stats(goals.map((r) => r.duration)),
      peakProgressPct: stats(races.map((r) => Math.min(100, (100 * r.peak) / r.goalY))),
      hazardHitsPerGame: Number((races.reduce((sum, r) => sum + r.hits, 0) / count).toFixed(3)),
      ceilingContactsPerGame: Number((races.reduce((sum, r) => sum + r.ceilingHits, 0) / count).toFixed(3)),
    });
    all.push(...races);
  }
  const goals = all.filter((r) => r.reason === 'goal');
  const inRange = goals.filter((r) => r.duration >= 90 - 1e-7 && r.duration <= 150 + 1e-7).length;
  const report = {
    firstSeed: first,
    lastSeed: first + count - 1,
    games: all.length,
    targetGoalSeconds: [90, 150],
    goals: goals.length,
    goalPct: Number(((100 * goals.length) / all.length).toFixed(2)),
    goalsInRange: inRange,
    amongGoalsInRangePct: goals.length ? Number(((inRange * 100) / goals.length).toFixed(2)) : null,
    goalTime: stats(goals.map((r) => r.duration)),
    firstHazardSpawnSeconds: stats(all.map((r) => r.firstHazard).filter((t) => t !== null)),
    gamesWithCeilingContact: all.filter((r) => r.firstCeiling !== null).length,
    firstCeilingContactSeconds: stats(all.map((r) => r.firstCeiling).filter((t) => t !== null)),
    skills,
  };
  const json = JSON.stringify(report, null, 2) + '\n';
  if (output) writeFileSync(output, json);
  process.stdout.write(json);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
