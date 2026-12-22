'use strict';

// 돌풍(회오리) 판정 검사: 그림에 닿을 때만 밀고, 닿으면 빠짐없이 민다. node tools/check-gust.cjs
const assert = require('node:assert/strict');
const game = require('../core/race.js');
globalThis.RAPIER = require('../vendor/rapier.js');

// 그림(game/view.js hazard())의 가장 큰 고리 반지름 .34, 관 두께 비율 1.12, 좌우 흔들림 .10
const DRAWN_EDGE = (0.34 * 1.12 + 0.1) * game.RULES.gustSize;

async function check() {
  await RAPIER.init();
  const { RULES, DT } = game;
  const race = game.createRace(7, [{ id: 'a', name: '검증 토끼', color: '#eeaac0' }]);
  try {
    const p = race.players[0], pad = race.map.levels[0][0];
    race.nextItem = race.nextHazard = Infinity;
    const place = (dx, dy = -0.24) => { p.x = pad.x + dx; p.y = pad.y + 0.68 + dy; };
    const pushed = () => p.windUntil > race.time;
    function gust(age = 1) {
      race.hazards.length = 0;
      p.windUntil = p.shieldCharges = p.shieldUntil = 0;
      const h = { id: ++race.serial, kind: 'gust', dir: 1, x: pad.x, y: pad.y + 0.68,
        born: race.time - age, until: race.time + 5, pad: pad.id, hit: new Set() };
      race.hazards.push(h);
      return h;
    }

    const touch = DRAWN_EDGE + RULES.halfWidth;
    assert.ok(Math.abs(RULES.gustReachX - touch) < 0.03, '판정 폭은 그림 끝 + 토끼 반폭이어야 합니다.');
    assert.ok(Math.abs(RULES.gustReachY - (RULES.halfHeight + 0.3 * RULES.gustSize)) < 0.03, '판정 높이는 그림 끝 + 토끼 반높이여야 합니다.');
    // 위아래 층 발판에 선 토끼에게는 닿지 않는다.
    assert.ok(RULES.spacing + RULES.halfHeight - 0.68 > RULES.gustReachY, '위층 발판에 선 토끼는 밀리지 않아야 합니다.');
    for (const side of [-1, 1]) {
      gust(); place(side * (touch - 0.05)); race.scenery();
      assert.ok(pushed(), '그림에 닿으면 밀려야 합니다.');
      gust(); place(side * (touch + 0.05)); race.scenery();
      assert.ok(!pushed(), '그림과 떨어져 있으면 밀리지 않아야 합니다.');
      gust(); place(0, side * (RULES.gustReachY + 0.05)); race.scenery();
      assert.ok(!pushed(), '위아래로 떨어져 있으면 밀리지 않아야 합니다.');
    }

    gust(RULES.hazardArm - 0.05); place(0); race.scenery();
    assert.ok(!pushed(), '자라나는 동안은 밀지 않아야 합니다.');
    gust(RULES.hazardArm + 0.01); place(0); race.scenery();
    assert.ok(pushed(), '다 자란 뒤에는 겹쳐 있던 토끼도 밀려야 합니다.');

    // 계속 닿아 있으면 한 번, 벗어난 뒤 밀림까지 끝나고 다시 닿으면 또 민다.
    const pushes = () => race.events.filter(e => e.type === 'hazard' && e.kind === 'gust').length;
    gust(); place(0); race.events.length = 0;
    for (let i = 0; i < 5; i++) race.scenery();
    assert.equal(pushes(), 1, '계속 닿아 있는 동안은 한 번만 밀어야 합니다.');
    place(3); race.scenery(); place(0); race.scenery();
    assert.equal(pushes(), 1, '밀리는 도중에는 다시 세지 않아야 합니다.');
    p.windUntil = race.time;
    place(3); race.scenery(); place(0); race.scenery();
    assert.equal(pushes(), 2, '벗어났다가 다시 닿으면 또 밀어야 합니다.');

    // 실제 틱으로도 밀린다.
    const h = gust(); place(0); p.vx = p.vy = 0;
    const from = p.x;
    for (let i = 0; i < Math.round(0.3 / DT); i++) race.step({});
    assert.ok(h.hit.has(p.id) && p.x - from > 1, '실제 물리에서 돌풍 방향으로 움직여야 합니다.');
    console.log(JSON.stringify({ passed: true, reachX: RULES.gustReachX, drawnTouch: +touch.toFixed(3), moved: +(p.x - from).toFixed(2) }));
  } finally {
    race.dispose();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
