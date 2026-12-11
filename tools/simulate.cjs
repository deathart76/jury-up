"use strict";

const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");
const { availableParallelism } = require("node:os");
const { writeFileSync, readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { resolve } = require("node:path");
const Bots = require("../core/bots.js");

function shuffledRoster(seed) {
  const roster = Bots.roster();
  const random = Bots.randomSource(seed ^ 0x925acdd3);
  for (let i = roster.length - 1; i >= 1; i--) {
    const j = Math.floor(random() * (i + 1));
    [roster[i], roster[j]] = [roster[j], roster[i]];
  }
  return roster;
}

function simulate(core, seed, mode) {
  const roster = shuffledRoster(seed);
  const endless = mode === "endless";
  const race = endless ? core.createRace(seed, roster, "endless") : core.createRace(seed, roster);
  try {
    const mapValid = core.validateMap(race.map);
    if (typeof mapValid !== "boolean") throw Error("맵 검사 함수 반환형 확인 필요");
    const controller = Bots.createController(seed, roster, race.map);
    const crowd = new Map(roster.map(p => [p.id, { stuns: [], until: 0, outAt: null }]));
    const leaders = [];
    let lastEvent = -1;
    let throws = 0;
    let protectedStuns = 0;
    let climax = false;
    let earlyOut = false;
    let maxBosses = 0;
    const weathers = {};
    const maxSteps = Math.ceil(race.map.limit / core.DT) + 2;
    if (!Number.isFinite(maxSteps)) throw Error("고정 시간 간격을 확인하세요.");
    let breakFalls = 0;
    // "힘내요" 계측: 부여 횟수, 받은 토끼, 토끼별 버프 보유 틱·생존 틱, 동시에 버프 중인 토끼 수의 최대값.
    let cheerGrants = 0, cheerMax = 0;
    const cheerHeld = new Map(roster.map(p => [p.id, 0])), cheerAlive = new Map(roster.map(p => [p.id, 0])), cheerGot = new Set();
    for (let tick = 0; tick < maxSteps && race.phase === "racing"; tick++) {
      // 유성 파손: 이번 틱에 부서진 발판의 구멍 위에 서 있던 토끼 수(파손으로 떨어진 횟수)를 센다.
      const standing = new Map(race.players.filter(p => p.alive && p.grounded).map(p => [p.id, {pad: p.platformId, x: p.x}]));
      const brokenBefore = race.breaks ? race.breaks.length : 0;
      race.step(controller.inputs(race));
      for (let i = brokenBefore; race.breaks && i < race.breaks.length; i++) {
        const pad = race.map.platforms[race.breaks[i].p];
        for (const was of standing.values()) {
          if (was.pad === pad.id && !core.padSupports(pad, was.x - core.platformX(pad, race.time, race.climax, race.shake))) breakFalls++;
        }
      }
      let holding = 0;
      for (const p of race.players) {
        if (!p.alive) continue;
        cheerAlive.set(p.id, cheerAlive.get(p.id) + 1);
        if (p.cheerUntil > race.time) { holding++; cheerHeld.set(p.id, cheerHeld.get(p.id) + 1); }
      }
      if (holding > 1) throw Error("힘내요 버프가 동시에 둘 이상입니다: 시드 " + seed + " 틱 " + tick);
      cheerMax = Math.max(cheerMax, holding);
      let firstNew = race.events.length;
      while (firstNew > 0 && race.events[firstNew - 1].id > lastEvent) firstNew--;
      for (let i = firstNew; i < race.events.length; i++) {
        const e = race.events[i];
        if (e.type === "throw") throws++;
        if (e.type === "climax") climax = true;
        if (e.type === "cheer") { cheerGrants++; cheerGot.add(e.to); }
        if (e.type === "weather" && e.phase === "warning") weathers[e.kind] = (weathers[e.kind] || 0) + 1;
        if (e.type === "stun") {
          const target = crowd.get(e.to);
          if (e.t + 1e-7 < target.until) protectedStuns++;
          target.stuns.push(e.t);
          target.until = race.players.find(p => p.id === e.to).immuneUntil;
        }
        if (e.type === "out") {
          const who = crowd.get(e.to);
          who.outAt = e.t;
          if (e.t < 20) earlyOut = true;
        }
        lastEvent = e.id;
      }
      if (endless) maxBosses = Math.max(maxBosses, race.bosses.length);
      const leader = race.ranks[0];
      if (leaders.length === 0 || leaders[leaders.length - 1].id !== leader) leaders.push({time: race.time, id: leader});
    }

    const final = race.snapshot();
    const secondHalf = final.time / 2;
    const first = leaders.findLast(change => change.time <= secondHalf);
    const finalStretch = leaders.findLast(change => change.time <= final.time - 30);
    const finishes = [...crowd.values()];
    const endlessReport = endless ? {
      peaks: final.players.map(p => ({id: p.id, peak: p.peak, floor: Math.max(0, core.levelAtY(race.map, p.peak))})),
      weathers, maxBosses, out: final.players.filter(p => !p.alive).length
    } : undefined;
    const outTimes = finishes.filter(p => p.outAt !== null).map(p => p.outAt);
    return {
      cheerGrants, cheerMax, cheerWinnerHadBuff: final.winner != null && cheerGot.has(final.winner),
      cheerHeld: roster.map(p => cheerHeld.get(p.id)), cheerAlive: roster.map(p => cheerAlive.get(p.id)),
      cheerRosterIndex: Bots.profiles.map((_, i) => roster.findIndex(p => p.id === "bot-" + i)),
      seed, mapValid, breaks: race.breaks ? race.breaks.length : 0, breakFalls, duration: final.time, winner: final.winner, reason: final.reason,
      firstOut: outTimes.length ? Math.min(...outTimes) : null,
      finalStretchChange: !!finalStretch && final.winner != null && finalStretch.id !== final.winner,
      earlyOut, climax: climax || final.climax, midpointChange: !!first && !!final.winner && first.id !== final.winner,
      regained: leaders.some(change => change.time > secondHalf && change.id === final.winner),
      stuns: finishes.reduce((sum, p) => sum + p.stuns.length, 0),
      maxStuns: Math.max(...finishes.map(p => p.stuns.length)), throws, protectedStuns,
      stunsThenOut: finishes.reduce((sum, p) => sum + (p.outAt === null ? 0 : p.stuns.filter(t => p.outAt >= t && p.outAt - t <= 3 + 1e-7).length), 0),
      ...(endless ? {endless: endlessReport} : {})
    };
  } finally {
    race.dispose();
  }
}

async function batch({indices, mode}) {
  globalThis.RAPIER = require("../vendor/rapier.js");
  await RAPIER.init();
  const core = require("../core/race.js");
  const reports = [];
  for (const seed of indices) reports.push(simulate(core, seed, mode));
  return reports;
}

function summarize(games, mode) {
  const ratio = (n, d) => d === 0 ? null : Number((n * 100 / d).toFixed(2));
  const round = x => Number(x.toFixed(3));
  const sum = key => games.reduce((total, game) => total + Number(game[key]), 0);
  const n = games.length;
  const durations = games.map(g => g.duration).sort((a, b) => a - b);
  const within = durations.filter(t => t >= 240 - 1e-7 && t <= 300 + 1e-7).length;
  const ordered = [...games].sort((a,b) => a.seed - b.seed);
  const totalStuns = sum("stuns");
  const firstOuts = games.map(g => g.firstOut).filter(t => t !== null).sort((a,b) => a-b);
  return {
    games: n, firstSeed: ordered[0].seed, lastSeed: ordered[n - 1].seed,
    controllerSha256: createHash("sha256").update(readFileSync(resolve(__dirname, "../core/bots.js"))).digest("hex"),
    invalidMaps: n - sum("mapValid"), noWinner: games.filter(g => g.winner == null).length,
    duration: { targetRangeSeconds: [240, 300], min: round(durations[0]), p05: round(durations[Math.floor((n - 1) * .05)]),
      median: round(durations[Math.floor((n - 1) * .5)]), p95: round(durations[Math.ceil((n - 1) * .95)]),
      max: round(durations[n-1]), inRangeCount: within, inRangePct: ratio(within, n),
      bins: ["<240", "240–254.99", "255–269.99", "270–284.99", "285–300", ">300"].map((label, i) => ({
        label, count: durations.filter(t => (t < 240 ? 0 : t < 255 ? 1 : t < 270 ? 2 : t < 285 ? 3 : t <= 300.0000001 ? 4 : 5) === i).length
      })) },
    outcomes: Object.fromEntries(["goal","timeout","eliminated"].map(reason => [reason, games.filter(g=>g.reason===reason).length])),
    skills: Bots.profiles.map((profile, i) => {
      const count = games.filter(g => g.winner === "bot-" + i).length;
      return { bot: i, ...profile, wins: count, winPct: ratio(count,n) };
    }),
    earlyOutPct: ratio(sum("earlyOut"), n), climaxPct: ratio(sum("climax"), n),
    gamesWithEliminations: firstOuts.length,
    firstEliminationMedianSeconds: firstOuts.length ? round(firstOuts[Math.floor((firstOuts.length - 1) / 2)]) : null,
    leader30SecondsBeforeFinishDifferentFromWinnerPct: ratio(sum("finalStretchChange"), n),
    midpointLeaderDifferentFromWinnerPct: ratio(sum("midpointChange"), n),
    winnerTookOrRetookLeadAfterMidpointPct: ratio(sum("regained"), n),
    breaksPerGame: round(sum("breaks") / n), gamesWithBreaks: games.filter(g => g.breaks > 0).length,
    breakFallsPerGame: round(sum("breakFalls") / n), gamesWithBreakFalls: games.filter(g => g.breakFalls > 0).length,
    cheerGrantsPerGame: round(sum("cheerGrants") / n), gamesWithCheer: games.filter(g => g.cheerGrants > 0).length,
    maxSimultaneousCheer: Math.max(...games.map(g => g.cheerMax)),
    cheerWinnerHadBuffGames: sum("cheerWinnerHadBuff"),
    cheerHeldPctByReactionMs: Object.fromEntries(Bots.profiles.map((profile, i) => {
      let held = 0, alive = 0;
      for (const g of games) {
        const idx = g.cheerRosterIndex[i];
        held += g.cheerHeld[idx]; alive += g.cheerAlive[idx];
      }
      return [profile.reactionMs, ratio(held, alive)];
    })),
    throws: sum("throws"), totalStuns, stunsPerGame: round(totalStuns/n),
    maxStunsOnOnePlayer: Math.max(...games.map(g=>g.maxStuns)),
    stunsThenOutWithin3s: sum("stunsThenOut"), stunsThenOutPct: ratio(sum("stunsThenOut"), totalStuns),
    stunsDuringProtection: sum("protectedStuns"),
    ...(mode === "endless" ? {mode, endless: summarizeEndless(games, ratio, round)} : {})
  };
}

// 무한 모드 전용 요약: 반응속도별 1위 비율, 최고 도달 층 분포, 탈락자 발생 판, 악천후·보스 통계.
function summarizeEndless(games, ratio, round) {
  const n = games.length;
  const stat = values => {
    const sorted = [...values].sort((a, b) => a - b);
    return {min: sorted[0], median: sorted[Math.floor((sorted.length - 1) / 2)], max: sorted[sorted.length - 1]};
  };
  const topFloors = games.map(g => Math.max(...g.endless.peaks.map(p => p.floor)));
  const topHeights = games.map(g => Math.max(...g.endless.peaks.map(p => p.peak)));
  const weatherCounts = {gale: 0, rain: 0, solar: 0, quake: 0};
  for (const g of games) for (const [kind, count] of Object.entries(g.endless.weathers)) weatherCounts[kind] = (weatherCounts[kind] || 0) + count;
  return {
    winPctByReactionMs: Object.fromEntries(Bots.profiles.map((profile, i) =>
      [profile.reactionMs, ratio(games.filter(g => g.winner === "bot-" + i).length, n)])),
    topFloor: stat(topFloors), topHeightMeters: stat(topHeights),
    reached1500Games: topFloors.filter(f => f >= 1500).length,
    medianFloorByBot: Bots.profiles.map((profile, i) => ({bot: i, reactionMs: profile.reactionMs,
      medianFloor: stat(games.map(g => g.endless.peaks.find(p => p.id === "bot-" + i).floor)).median})),
    gamesWithEliminatedPlayers: games.filter(g => g.endless.out > 0).length,
    gamesAllEliminated: games.filter(g => g.reason === "eliminated").length,
    weatherWarnings: weatherCounts, weatherWarningsPerGame: round(Object.values(weatherCounts).reduce((a, b) => a + b, 0) / n),
    maxSimultaneousBosses: Math.max(...games.map(g => g.endless.maxBosses)),
    gamesWithThreeBosses: games.filter(g => g.endless.maxBosses >= 3).length
  };
}

async function main() {
  // --mode=endless 플래그는 위치 인수와 무관하게 어디에 두어도 된다.
  const argv = process.argv.slice(2);
  const mode = argv.includes("--mode=endless") ? "endless" : undefined;
  const [countText = "1000", firstText = "1", path, workersText] = argv.filter(a => !a.startsWith("--"));
  const count = Number(countText), first = Number(firstText);
  const workers = Number(workersText || Math.min(availableParallelism(), 8));
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(first)
      || !Number.isSafeInteger(workers) || workers < 1) throw Error("인수 형식: 판수 시작시드 [결과파일] [워커수]");
  const chunks = Array.from({ length: Math.min(workers, count) }, () => []);
  for (let i = 0; i < count; i++) chunks[i % chunks.length].push(first + i);
  const groups = await Promise.all(chunks.map(indices => new Promise((accept, reject) => {
    const worker = new Worker(__filename, {workerData: {indices, mode}});
    worker.once("message", accept);
    worker.once("error", reject);
    worker.once("exit", code => { if (code !== 0) reject(Error("시뮬레이션 워커 종료 " + code)); });
  })));
  const result = summarize(groups.flat(), mode);
  const json = JSON.stringify(result, null, 2) + "\n";
  if (path) writeFileSync(path, json);
  process.stdout.write(json);
}

if (isMainThread) main().catch(error => { console.error(error); process.exitCode = 1; });
else batch(workerData).then(reports => parentPort.postMessage(reports));
