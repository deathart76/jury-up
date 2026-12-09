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

function simulate(core, seed) {
  const roster = shuffledRoster(seed);
  const race = core.createRace(seed, roster);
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
    const maxSteps = Math.ceil(race.map.limit / core.DT) + 2;
    if (!Number.isFinite(maxSteps)) throw Error("고정 시간 간격을 확인하세요.");
    for (let tick = 0; tick < maxSteps && race.phase === "racing"; tick++) {
      race.step(controller.inputs(race));
      let firstNew = race.events.length;
      while (firstNew > 0 && race.events[firstNew - 1].id > lastEvent) firstNew--;
      for (let i = firstNew; i < race.events.length; i++) {
        const e = race.events[i];
        if (e.type === "throw") throws++;
        if (e.type === "climax") climax = true;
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
      const leader = race.ranks[0];
      if (leaders.length === 0 || leaders[leaders.length - 1].id !== leader) leaders.push({time: race.time, id: leader});
    }

    const final = race.snapshot();
    const secondHalf = final.time / 2;
    const first = leaders.findLast(change => change.time <= secondHalf);
    const finalStretch = leaders.findLast(change => change.time <= final.time - 30);
    const finishes = [...crowd.values()];
    const outTimes = finishes.filter(p => p.outAt !== null).map(p => p.outAt);
    return {
      seed, mapValid, duration: final.time, winner: final.winner, reason: final.reason,
      firstOut: outTimes.length ? Math.min(...outTimes) : null,
      finalStretchChange: !!finalStretch && final.winner != null && finalStretch.id !== final.winner,
      earlyOut, climax: climax || final.climax, midpointChange: !!first && !!final.winner && first.id !== final.winner,
      regained: leaders.some(change => change.time > secondHalf && change.id === final.winner),
      stuns: finishes.reduce((sum, p) => sum + p.stuns.length, 0),
      maxStuns: Math.max(...finishes.map(p => p.stuns.length)), throws, protectedStuns,
      stunsThenOut: finishes.reduce((sum, p) => sum + (p.outAt === null ? 0 : p.stuns.filter(t => p.outAt >= t && p.outAt - t <= 3 + 1e-7).length), 0)
    };
  } finally {
    race.dispose();
  }
}

async function batch(indices) {
  globalThis.RAPIER = require("../vendor/rapier.js");
  await RAPIER.init();
  const core = require("../core/race.js");
  const reports = [];
  for (const seed of indices) reports.push(simulate(core, seed));
  return reports;
}

function summarize(games) {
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
    throws: sum("throws"), totalStuns, stunsPerGame: round(totalStuns/n),
    maxStunsOnOnePlayer: Math.max(...games.map(g=>g.maxStuns)),
    stunsThenOutWithin3s: sum("stunsThenOut"), stunsThenOutPct: ratio(sum("stunsThenOut"), totalStuns),
    stunsDuringProtection: sum("protectedStuns")
  };
}

async function main() {
  const [countText = "1000", firstText = "1", path, workersText] = process.argv.slice(2);
  const count = Number(countText), first = Number(firstText);
  const workers = Number(workersText || Math.min(availableParallelism(), 8));
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(first)
      || !Number.isSafeInteger(workers) || workers < 1) throw Error("인수 형식: 판수 시작시드 [결과파일] [워커수]");
  const chunks = Array.from({ length: Math.min(workers, count) }, () => []);
  for (let i = 0; i < count; i++) chunks[i % chunks.length].push(first + i);
  const groups = await Promise.all(chunks.map(indices => new Promise((accept, reject) => {
    const worker = new Worker(__filename, {workerData: indices});
    worker.once("message", accept);
    worker.once("error", reject);
    worker.once("exit", code => { if (code !== 0) reject(Error("시뮬레이션 워커 종료 " + code)); });
  })));
  const result = summarize(groups.flat());
  const json = JSON.stringify(result, null, 2) + "\n";
  if (path) writeFileSync(path, json);
  process.stdout.write(json);
}

if (isMainThread) main().catch(error => { console.error(error); process.exitCode = 1; });
else batch(workerData).then(reports => parentPort.postMessage(reports));
