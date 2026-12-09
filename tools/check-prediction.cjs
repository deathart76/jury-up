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
    console.log('통과: 방장 응답 전 첫 틱에 이동·점프 표시, 확인된 입력 재적용 방지, 방장 좌표로 수렴');
  } finally {
    race.dispose();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
