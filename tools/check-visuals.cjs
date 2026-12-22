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
    const page = await browser.newPage({ viewport: { width: Number(process.env.DESKTOP_WIDTH || 1100), height: 740 } }),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    const capture = async (name, source=page) => {
      if (process.env.CAPTURE_DIR) {
        mkdirSync(process.env.CAPTURE_DIR, { recursive: true });
        await source.screenshot({ path: join(process.env.CAPTURE_DIR, name + '.png') });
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
      // 완주 장면이 필요한 시험이다. 유성 파손을 도입하면서 난수 흐름이 달라져 봇이 유성에 밀리거나 부서진 발판에 빠져 완주하지 못하는 시드가 나왔다. 봇은 파손을 모른다.
      // 그래서 이 한 판에서만 유성우를 끈다(유성 장면은 아래 stageRace가 따로 만든다).
      // 돌풍·망치도 피하지 않아 판정이 바뀌면 완주 여부가 달라지므로 함께 끈다(판정은 check-gust가 본다).
      race.nextMeteor = race.nextHazard = Infinity;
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
      for (const kind of ['meteor', 'ufoBolt']) {
        const stageRace = core.createRace(seed, racers, 'practice');
        const altitude = kind === 'meteor' ? stageRace.meteorY : stageRace.bossY;
        const pad = map.platforms.find(p => p.w >= 17 && p.y >= altitude);
        const seated = place(stageRace, pad.x, pad.y + height, pad.id);
        seated.peak = pad.y;
        stageRace.nextHazard = stageRace.nextItem = Infinity;
        if (kind === 'ufoBolt') stageRace.nextMeteor = Infinity;
        for (let i = 0; i < 115; i++) {
          stageRace.step({});
          const state = stageRace.snapshot(), hazard = state.hazards.find(p => p.kind === kind);
          if (kind === 'ufoBolt' && state.time > .93 && state.boss?.action === 'patrol')
            samples['ufo-patrol'] ??= state;
          if (!hazard) continue;
          if (kind === 'meteor') {
            // 유성우: 예고(첫 유성 출발 전, 경로 점선만)와 낙하(화면 안을 지나는 유성이 있는 순간, 나머지는 아직 예고 점선)
            if (state.hazards.every(h => h.kind !== 'meteor' || h.phase === 'warning') && state.time - hazard.born > .36)
              samples['meteor-warning'] ??= state;
            const player = state.players[0];
            const falling = state.hazards.find(h => h.kind === 'meteor' && h.phase === 'flying' && Math.abs(h.x - player.x) < 7 && h.y < player.y + 4 && h.y > player.y - 3);
            if (falling) samples['meteor-flight'] ??= state;
            // 예고 점선과 낙하 중인 유성이 한 화면에 함께 있는 순간(첫 유성이 출발한 직후)
            if (state.hazards.some(h => h.kind === 'meteor' && h.phase === 'flying') && state.hazards.some(h => h.kind === 'meteor' && h.phase === 'warning'))
              samples['meteor-mixed'] ??= state;
            continue;
          }
          if (hazard.phase === 'warning' && state.time - hazard.born > .36)
            samples[kind + '-warning'] ??= state;
          if (hazard.phase === 'flying' && state.time - hazard.activeAt > .14)
            samples[kind + '-flight'] ??= state;
        }
        stageRace.dispose();
      }
      // 돌진·스턴 장면: 실제 순찰 장면의 상태에서 보스 행동만 바꿔 그린다(화면 표현 확인용).
      for (const [name, boss] of [
        ['ufo-windup', { action: 'windup', ramDir: 1, windupUntil: 99, ramEnd: 7, ramFrom: -7 }],
        ['ufo-charge', { action: 'charge', ramDir: 1, ramEnd: 7, ramFrom: -7 }],
        ['ufo-stunned', { action: 'stunned', stunUntil: 99 }],
      ]) {
        const base = samples['ufo-patrol'];
        if (!base) continue;
        const state = JSON.parse(JSON.stringify(base));
        Object.assign(state.boss, boss, { x: -2, y: state.boss.y });
        samples[name] = state;
      }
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
        if(state.reason==='goal')samples.boarding=previous;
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
      let suits=0, trails=0, stars=0, lenses=0, decks=0, pathDots=0, oldRings=0;
      const starColor=new THREE.Color('#ffe58a'),glassesColor=new THREE.Color('#292837'),deckColor=new THREE.Color('#fff0bd');
      // 유성우 예고 점선의 색 3가지와, 예전 조준원·조준 점선에 쓰이던 색(더는 쓰이면 안 된다)
      const dotColors=['#9b78bd','#f4a98a','#ffc857'].map(c=>new THREE.Color(c)),oldAim=['#b78eaf','#ffdc9d'].map(c=>new THREE.Color(c));
      THREE.InstancedMesh.prototype.setColorAt = function (index, color) {
        if (color.equals(suitColor)) suits++;
        if (color.equals(trailColor)) trails++;
        if (color.equals(starColor)) stars++;
        if (color.equals(glassesColor)) lenses++;
        if (color.equals(deckColor)) decks++;
        if (dotColors.some(c => color.equals(c))) pathDots++;
        if (oldAim.some(c => color.equals(c))) oldRings++;
        return original.call(this, index, color);
      };
      window.visualScene = (name) => {
        const snapshot = samples[name];
        view.setMap(name === 'next-round' ? nextMap : map);
        suits=trails=stars=lenses=decks=pathDots=oldRings=0;
        view.render(snapshot, { localId: probe.id, dt: 1 / 60 });
        return {
          time: +snapshot.time.toFixed(3),
          suits,
          trails,
          meteorStars:stars, meteorPathDots:pathDots, oldMeteorAimPieces:oldRings, sunglassesPieces:lenses, shipDecks:decks,
          orbitOpacity: Number(stage.querySelector('.orbit-sky').style.opacity),
          footHeight: +(snapshot.players[0].y - height).toFixed(3),
          peak: snapshot.players[0].peak,
          candyLabels: [...stage.querySelectorAll('span')].filter(
            (s) => s.style.display === 'block' && s.textContent.includes('도약 사탕'),
          ).length,
        };
      };
      window.visualState=name=>samples[name];
      const landed=samples.summit.players[0], deck=map.levels.at(-1)[0];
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
        boarded:landed.grounded && landed.platformId===deck.id && Math.abs(landed.y-height-deck.y)<.001,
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
      'meteor-warning','meteor-mixed','meteor-flight','ufo-patrol','ufoBolt-warning','ufoBolt-flight','ufo-windup','ufo-charge','ufo-stunned','boarding',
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
    assert.equal(evidence.boarded,true);
    assert.equal(scenes.summit.shipDecks,1);
    // 유성우: 예고 장면에는 떨어지는 별이 없고 경로 점선만 있다. 예전 조준원·조준 점선(토끼 위)은 어느 장면에도 없다.
    assert.equal(scenes['meteor-warning'].meteorStars,0);
    assert.ok(scenes['meteor-warning'].meteorPathDots>=8,'예고 경로 점선이 보여야 한다.');
    assert.ok(scenes['meteor-flight'].meteorStars>=1,'낙하 장면에는 별 무늬 유성이 보여야 한다.');
    assert.ok(scenes['meteor-mixed'].meteorPathDots>=1,'첫 유성이 떠난 뒤에도 아직 출발하지 않은 유성의 점선이 남는다.');
    for(const name of ['meteor-warning','meteor-flight','meteor-mixed'])assert.equal(scenes[name].oldMeteorAimPieces,0,'조준원·조준 점선이 없어야 한다.');
    assert.equal(scenes['ufo-patrol'].sunglassesPieces,3);
    assert.equal(scenes['ufoBolt-warning'].sunglassesPieces,3);
    for(const name of ['ufo-windup','ufo-charge','ufo-stunned'])assert.equal(scenes[name].sunglassesPieces,3);
    // 같은 실제 경기를 세로 화면의 조작 버튼·순위표와 함께 재생한다.
    const mobileScenes=['meteor-warning','meteor-mixed','meteor-flight','ufo-patrol','ufoBolt-warning','ufoBolt-flight','boarding','summit'];
    const states=await page.evaluate(names=>Object.fromEntries(names.map(name=>[name,visualState(name)])),mobileScenes);
    await page.close();
    const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    mobile.on('pageerror',e=>errors.push(e.message));
    mobile.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await mobile.goto(process.env.GAME_URL || pathToFileURL(resolve(__dirname,'../index.html')).href);
    await mobile.evaluate(({seed,states})=>{
      const create=HopCore.createRace;
      HopCore.createRace=(_,roster,mode)=>{
        const race=create(seed,roster,mode),current=roster[0];
        for(const state of Object.values(states)) {
          const source=state.players[0].id;
          Object.assign(state.players[0],{id:current.id,name:current.name});
          state.ranks=[current.id];
          if(state.winner===source)state.winner=current.id;
          for(const event of state.events) {
            if(event.from===source)event.from=current.id;
            if(event.to===source)event.to=current.id;
          }
        }
        window.showSample='meteor-warning';
        race.step=()=>{race.tick++;race.time=race.tick*HopCore.DT;};
        race.snapshot=()=>{window.shownSample=window.showSample;return states[window.showSample];};
        return race;
      };
    },{seed:evidence.seed,states});
    await mobile.locator('#nickname').fill('달토끼');
    await mobile.locator('#practice').tap();
    const mobileLayouts={};
    for(const name of mobileScenes) {
      await mobile.evaluate(name=>{window.showSample=name;},name);
      await mobile.waitForFunction(name=>window.shownSample===name && document.querySelectorAll('#rank li').length===1,name);
      // 다른 고도의 장면으로 넘어가면 평상시의 카메라 이동을 마칠 시간을 준다.
      await mobile.waitForTimeout(900);
      mobileLayouts[name]=await mobile.evaluate(()=>{
        const fits=node=>{
          const r=node.getBoundingClientRect();
          return r.width>0 && r.height>0 && r.left>=0 && r.right<=innerWidth+1 && r.top>=0 && r.bottom<=innerHeight+1;
        };
        return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
          canvas:fits(document.querySelector('#scene canvas')),ranking:fits(document.querySelector('#rank li')),
          touch:[...document.querySelectorAll('[data-control]')].every(fits)};
      });
      const layout=mobileLayouts[name];
      assert.ok(layout.width===390 && layout.scrollWidth===390 && layout.canvas && layout.ranking && (name==='summit'||layout.touch));
      await capture('mobile-'+name,mobile);
    }
    await mobile.close();
    assert.deepEqual(errors, []);
    const output =
      JSON.stringify(
        { browser: await browser.version(), ...evidence, scenes, mobileEmulation:mobileLayouts, consoleErrors: errors },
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
