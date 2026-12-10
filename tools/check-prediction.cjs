'use strict';

const assert = require('node:assert/strict');
global.window = global;
const core = require('../core/race.js');
require('../game/prediction.js');

async function check() {
  global.RAPIER = require('../vendor/rapier.js');
  await RAPIER.init();
  const race = core.createRace(17, [{ id: 'self', name: '검증 토끼', color: '#fa9cb8' }]);
  try {
    const first = race.snapshot(),
      controller = global.HopPrediction;
    controller.receive(first, 0, race.map, 'self');
    const jump = { move: 1, jump: true };
    controller.tick(jump, first, race.map, 'self', 1);
    const visible = controller.frame(first, race.map, 'self', performance.now());
    const p = visible.players[0];
    assert.ok(p.x > first.players[0].x && p.y > first.players[0].y);
    assert.equal(race.tick, 0, '방장 응답을 받기 전에 로컬 이동과 점프가 보여야 함');
    assert.equal(visible.winner, first.winner);
    race.step({ self: jump });
    const authoritative = race.snapshot();
    controller.receive(authoritative, 1, race.map, 'self');
    const reconciled = controller.frame(authoritative, race.map, 'self', performance.now() + 800);
    assert.ok(Math.abs(reconciled.players[0].y - authoritative.players[0].y) < 0.0001);
    controller.clear();
    controller.receive(first,0,race.map,'self');
    const held={move:1,jump:false};
    for(let i=1;i<=12;i++)controller.tick(held,first,race.map,'self',i);
    const limited=controller.frame(first,race.map,'self',performance.now()).players[0].x;
    controller.tick(held,first,race.map,'self',13);
    assert.equal(controller.frame(first,race.map,'self',performance.now()).players[0].x,limited,
      '확인되지 않은 입력 12틱을 넘어서면 위치 예측을 멈춰야 함');
    controller.clear();
    const ceiling = race.map.barriers.find(b => b.kind === 'wafer' && Math.abs(b.x) < 7);
    const bottom = ceiling.y - ceiling.h / 2 - core.RULES.halfHeight;
    const staged = race.players[0];
    Object.assign(staged, {x:ceiling.x, y:bottom - .06, vx:0, vy:12, grounded:false, platformId:null,
      shieldUntil:race.time + 5, shieldCharges:2});
    race.bodies.get('self').setTranslation({x: staged.x, y: staged.y}, true);
    race.bodies.get('self').setLinvel({x:0, y:12}, true);
    const underCeiling = race.snapshot();
    controller.receive(underCeiling, 0, race.map, 'self');
    controller.tick({move:0}, underCeiling, race.map, 'self', 1);
    const predicted = controller.frame(underCeiling, race.map, 'self', performance.now()).players[0];
    race.step({});
    assert.ok(Math.abs(staged.y - bottom) < .001, '방울을 착용해도 천장 밑면에서 멈춰야 함');
    assert.ok(Math.abs(predicted.y - staged.y) < .001, '예측과 방장 물리가 같은 천장 면에서 멈춰야 함');
    for (const barrier of [ceiling, race.map.barriers.find(b => b.kind === 'shutter')]) {
      const top = barrier.y + barrier.h / 2 + core.RULES.halfHeight;
      const gap = [-0.25, 0, 0.25].map(f => core.barrierX(barrier, race.time) + f * barrier.w).find(x =>
        Math.abs(x) < race.map.width / 2 && !race.map.platforms.some(p =>
          p.y + core.RULES.halfHeight >= top - 0.16 && p.y + core.RULES.halfHeight <= top + 0.06 &&
          Math.abs(core.platformX(p,race.time,false)-x) < p.w/2 + core.RULES.halfWidth));
      assert.notEqual(gap, undefined, '철골 바로 위에 일반 발판이 없는 검사 위치');
      controller.clear();
      Object.assign(staged,{x:gap,y:top,vx:0,vy:-3,grounded:false,platformId:null});
      race.bodies.get('self').setTranslation({x:gap,y:top},true);
      race.bodies.get('self').setLinvel({x:0,y:-3},true);
      const falling = race.snapshot();
      const heldJump = {move:0,jump:true};
      controller.receive(falling,0,race.map,'self');
      controller.tick(heldJump,falling,race.map,'self',1);
      const guest = controller.frame(falling,race.map,'self',performance.now()).players[0];
      race.step({self:heldJump});
      assert.ok(guest.y < top - 0.08 && staged.y < top - 0.08, '철골 위에서 점프를 누르고 있어도 양쪽 모두 아래로 통과');
      assert.ok(!staged.grounded && guest.vy < 0 && Math.abs(guest.y-staged.y)<.01);
    }
    const ledges = race.map.platforms.filter(pad =>
      pad.level > 8 && !pad.amplitude && Math.floor(pad.y / 1.57) !== pad.level);
    const samples = [0.1, 0.5, 0.9].map(f => ledges[Math.floor(ledges.length * f)]);
    assert.equal(new Set(samples.map(pad => pad.level)).size, 3);
    for (const pad of samples) {
      controller.clear();
      const x = core.platformX(pad, race.time, race.climax), y = pad.y + core.RULES.halfHeight + 0.06;
      Object.assign(staged, { x, y, vx: 0, vy: -3, grounded: false, platformId: null });
      race.bodies.get('self').setTranslation({x, y}, true);
      race.bodies.get('self').setLinvel({x: 0, y: -3}, true);
      const before = race.snapshot();
      controller.receive(before, 0, race.map, 'self');
      controller.tick({move: 0}, before, race.map, 'self', 1);
      const landing = controller.frame(before, race.map, 'self', performance.now()).players[0];
      race.step({});
      assert.equal(staged.platformId, pad.id);
      assert.ok(Math.abs(landing.y - staged.y) < 0.001 && landing.vy === 0,
        '높이 간격이 다른 발판에서도 같은 틱에 방장과 참가자가 착지');
    }
    controller.clear();
    console.log('통과: 즉시 입력·위치 보정, 철골 상승 차단·낙하 통과, 서로 다른 높이에서 참가자 착지 예측');
  } finally {
    race.dispose();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
