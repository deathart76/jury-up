'use strict';

const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function main() {
  const options = { headless: true, args: ['--enable-unsafe-swiftshader'] };
  if (process.env.CHROME_BIN) options.executablePath = process.env.CHROME_BIN;
  const browser = await chromium.launch(options);
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 740 } }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const capture = async (name) => {
      if (process.env.CAPTURE_DIR) {
        mkdirSync(process.env.CAPTURE_DIR, { recursive: true });
        await page.screenshot({ path: join(process.env.CAPTURE_DIR, name + '.png') });
      }
    };
    await page.goto(process.env.GAME_URL || pathToFileURL(resolve(__dirname, '../index.html')).href);
    await capture('desktop-lobby');
    await page.waitForFunction(() => {
      try {
        return !!RAPIER.version();
      } catch {
        return false;
      }
    });
    const evidence = await page.evaluate(() => {
      const seed = 27,
        core = HopCore,
        height = core.RULES.halfHeight;
      const probe = HopBots.roster()[1],
        racers = [probe];
      const race = core.createRace(seed, racers, 'practice'),
        map = race.map,
        boundary = HopView.spaceHeight(map);
      const samples = {},
        door = map.barriers.find((b) => b.role === 'shutter-crossing');
      const place = (sim, x, y, pad) => {
        const p = sim.players[0],
          body = sim.bodies.get(p.id);
        Object.assign(p, {
          x,
          y,
          vx: 0,
          vy: 0,
          contactTime: 0,
          grounded: pad !== null,
          platformId: pad,
        });
        body.setTranslation({ x, y }, true);
        body.setLinvel({ x: 0, y: 0 }, true);
        return p;
      };
      const outcomes = [];
      for (const closed of [true, false]) {
        const sim = core.createRace(seed, racers, 'practice'),
          base = map.platforms[door.fromPad];
        let tick = 0;
        for (; tick < 120; tick++) {
          const distance = Math.abs(core.barrierX(door, (tick + 2) * core.DT) - door.routeX);
          if (closed ? distance < door.w / 2 - 0.2 : distance > door.w / 2 + core.RULES.halfWidth + 0.5)
            break;
        }
        sim.tick = tick;
        sim.time = tick * core.DT;
        sim.nextItem = sim.nextHazard = Infinity;
        const p = place(sim, door.routeX, base.y + height, base.id),
          state = sim.snapshot();
        // 화면에서는 토끼를 한 걸음 옆에 둬 도약점 표식이 가려지지 않게 한다. 물리 점프는 원래 위치에서 실행한다.
        state.players[0].x -= 1.15;
        samples[closed ? 'shutter-closed' : 'shutter-open'] = state;
        let highest = p.y;
        for (let n = 0; n < 45; n++) {
          sim.step({ [p.id]: { move: 0, jump: n === 0 } });
          highest = Math.max(highest, p.y);
          if (p.grounded) break;
        }
        outcomes.push({
          closed,
          time: state.time,
          blockerX: core.barrierX(door, state.time),
          routeX: door.routeX,
          landedLevel: map.platforms[p.platformId]?.level,
          riseMeters: +(highest - base.y - height).toFixed(3),
        });
        sim.dispose();
      }
      const itemRace = core.createRace(seed, racers, 'practice'),
        start = map.platforms[0];
      itemRace.nextItem = itemRace.nextHazard = Infinity;
      const item = { id: 413, kind: 'spring', x: start.x, y: start.y + 0.7, pad: start.id, until: 8 };
      itemRace.items.push(item);
      const eater = place(itemRace, -2, start.y + height, start.id);
      samples['candy-before'] = itemRace.snapshot();
      place(itemRace, start.x, start.y + height, start.id);
      itemRace.step({});
      for (let n = 0; n < 5; n++) itemRace.step({ [eater.id]: { jump: n === 0 } });
      samples['candy-after'] = itemRace.snapshot();
      const candy = {
        collected: itemRace.events.some((e) => e.type === 'pickup' && e.kind === 'spring'),
        active: eater.springUntil > itemRace.time,
        upwardSpeed: eater.vy,
      };
      itemRace.dispose();
      const controller = HopBots.createController(seed, racers, map);
      let previous = race.snapshot();
      samples['cloud-start'] = previous;
      while (race.phase === 'racing') {
        race.step(controller.inputs(race));
        const state = race.snapshot(),
          p = state.players[0];
        if (!samples['cloud-mid'] && p.peak >= map.goalY * 0.47) samples['cloud-mid'] = state;
        if (!samples['space-after'] && p.peak >= boundary) {
          samples['space-before'] = previous;
          samples['space-after'] = state;
        }
        previous = state;
      }
      samples['summit'] = previous;
      if (!samples['space-after']) throw Error('우주 경계까지 도달한 실경기 프레임이 없습니다.');
      // 경계를 통과했던 같은 토끼에게 가장자리에서 실제 낙하를 발생시킨다.
      const fall = core.createRace(seed, racers, 'practice'),
        reached = samples['space-after'];
      fall.time = reached.time;
      fall.tick = reached.tick;
      fall.nextItem = fall.nextHazard = Infinity;
      const falling = place(fall, 10.4, reached.players[0].y, null);
      falling.peak = reached.players[0].peak;
      for (let n = 0; n < 150 && falling.y - height > boundary - 7; n++) fall.step({});
      samples['returned-to-cloud'] = fall.snapshot();
      fall.dispose();
      race.dispose();
      const mixed = structuredClone(reached),
        a = mixed.players[0];
      mixed.players.push({
        ...a,
        id: '동행',
        name: '동행',
        x: a.x + 2.4,
        y: a.y - 1.5,
        peak: boundary - 1,
      });
      mixed.ranks.push('동행');
      samples['mixed-suits'] = mixed;
      const nextRound = core.createRace(seed + 1, racers, 'practice');
      const nextMap = nextRound.map;
      samples['next-round'] = nextRound.snapshot();
      nextRound.dispose();
      const stage = document.createElement('div');
      stage.style.cssText = 'position:fixed;inset:0;z-index:1000';
      document.body.appendChild(stage);
      const view = HopView.create(stage),
        suitColor = new THREE.Color('#556b88'),
        trailColor = new THREE.Color('#e973a6');
      const original = THREE.InstancedMesh.prototype.setColorAt;
      let suits = 0,
        trails = 0;
      THREE.InstancedMesh.prototype.setColorAt = function (index, color) {
        if (color.equals(suitColor)) suits++;
        if (color.equals(trailColor)) trails++;
        return original.call(this, index, color);
      };
      window.visualScene = (name) => {
        const snapshot = samples[name];
        view.setMap(name === 'next-round' ? nextMap : map);
        suits = trails = 0;
        view.render(snapshot, { localId: probe.id, dt: 1 / 60 });
        return {
          time: +snapshot.time.toFixed(3),
          suits,
          trails,
          orbitOpacity: Number(stage.querySelector('.orbit-sky').style.opacity),
          footHeight: +(snapshot.players[0].y - height).toFixed(3),
          peak: snapshot.players[0].peak,
          candyLabels: [...stage.querySelectorAll('span')].filter(
            (s) => s.style.display === 'block' && s.textContent.includes('도약 사탕'),
          ).length,
        };
      };
      return {
        seed,
        boundary,
        goalY: map.goalY,
        doorLevel: door.level,
        landingClearanceMeters: +(door.y - door.h / 2 - map.platforms[door.toPad].y).toFixed(3),
        practiceBot: probe.name,
        outcomes,
        candy,
        finish: samples.summit.reason,
      };
    });
    const scenes = {};
    for (const name of [
      'cloud-start',
      'shutter-closed',
      'shutter-open',
      'candy-before',
      'candy-after',
      'cloud-mid',
      'space-before',
      'space-after',
      'returned-to-cloud',
      'mixed-suits',
      'summit',
      'next-round',
    ]) {
      scenes[name] = await page.evaluate((name) => visualScene(name), name);
      await capture(name);
    }
    assert.equal(evidence.outcomes[0].landedLevel, evidence.doorLevel);
    assert.equal(evidence.outcomes[1].landedLevel, evidence.doorLevel + 1);
    assert.ok(evidence.landingClearanceMeters > 0.4, '줄무늬 봉과 착지대 사이에 빈 공기가 보인다.');
    assert.ok(evidence.candy.collected && evidence.candy.active && evidence.candy.upwardSpeed > 0);
    assert.equal(scenes['candy-before'].candyLabels, 1);
    assert.equal(scenes['candy-after'].candyLabels, 0);
    assert.ok(scenes['candy-after'].trails > 0);
    assert.equal(scenes['space-before'].suits, 0);
    assert.equal(scenes['space-after'].suits, 1);
    assert.equal(scenes['mixed-suits'].suits, 1);
    assert.equal(scenes['returned-to-cloud'].suits, 1);
    assert.equal(scenes['returned-to-cloud'].orbitOpacity, 0);
    assert.equal(scenes['cloud-start'].orbitOpacity, 0);
    assert.equal(scenes.summit.orbitOpacity, 1);
    assert.equal(scenes['next-round'].suits, 0);
    assert.equal(scenes['next-round'].orbitOpacity, 0);
    assert.equal(evidence.finish, 'goal');
    assert.deepEqual(errors, []);
    const output =
      JSON.stringify(
        { browser: await browser.version(), ...evidence, scenes, consoleErrors: errors },
        null,
        2,
      ) + '\n';
    if (process.argv[2]) writeFileSync(process.argv[2], output);
    console.log(output);
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
