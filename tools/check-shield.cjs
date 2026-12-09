'use strict';

const assert = require('node:assert/strict');
const game = require('../core/race.js');
globalThis.RAPIER = require('../vendor/rapier.js');

async function check() {
  await RAPIER.init();
  const race = game.createRace(7, [{ id: 'a', name: '검증 토끼', color: '#eeaac0' }]);
  try {
    const p = race.players[0],
      pad = race.map.levels[0][0];
    race.nextItem = race.nextHazard = Infinity;
    function receiveBubble() {
      race.items.push({
        id: ++race.serial,
        kind: 'shield',
        x: p.x,
        y: p.y,
        pad: pad.id,
        until: race.time + 8,
      });
      race.scenery();
    }
    function hazard(kind) {
      const h = {
        id: ++race.serial,
        kind,
        dir: 1,
        x: p.x,
        y: p.y,
        born: race.time - 1,
        until: race.time + 6,
        pad: pad.id,
        hit: new Set(),
      };
      // 망치의 진자가 토끼 위치를 가로지르는 위상으로 배치한다.
      if (kind === 'hammer') h.born = race.time - Math.PI / 2.9;
      race.hazards.push(h);
      race.scenery();
      return h;
    }
    function shoot() {
      race.shots.push({
        id: ++race.serial,
        from: 'ghost',
        to: p.id,
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
        until: race.time + 1,
      });
      race.projectiles();
    }
    receiveBubble();
    assert.equal(p.shieldCharges, 2);
    assert.equal(p.shieldUntil, race.time + 5);
    const gust = hazard('gust');
    assert.equal(p.shieldCharges, 1, '첫 돌풍 차단');
    for (let i = 0; i < 4; i++) race.scenery();
    assert.equal(p.shieldCharges, 1, '같은 돌풍과 계속 접촉해도 한 번만 차단');
    assert.ok(gust.hit.has(p.id));
    shoot();
    assert.equal(p.shieldCharges, 0);
    assert.equal(p.shieldUntil, 0);
    assert.equal(p.stunUntil, 0);
    assert.deepEqual(
      race
        .snapshot()
        .events.filter((e) => e.type === 'shieldBlock')
        .map((e) => [e.kind, e.remaining]),
      [
        ['gust', 1],
        ['shot', 0],
      ],
    );
    hazard('hammer');
    assert.ok(p.windUntil > race.time, '세 번째 위협은 실제 밀침');
    receiveBubble();
    shoot();
    assert.equal(p.shieldCharges, 1);
    race.step({});
    receiveBubble();
    receiveBubble();
    assert.equal(p.shieldCharges, 2, '재획득해도 최대 두 번');
    assert.equal(p.shieldUntil, race.time + 5, '재획득 시 지속시간도 5초까지 갱신');
    p.immuneUntil = race.time + 1;
    shoot();
    assert.equal(p.shieldCharges, 2, '기절 면역이면 방울을 소비하지 않음');
    race.hazards.length = 0;
    for (let i = 0; i < Math.ceil(5 / game.DT) + 1; i++) race.step({});
    const expired = race.snapshot().players[0];
    assert.equal(expired.shieldCharges, 0, '5초 후 남은 방어 횟수 만료');
    assert.equal(expired.shieldUntil, 0);
    shoot();
    assert.ok(p.stunUntil > race.time, '만료 후 솜사탕에 기절');
    p.x = pad.x;
    p.y = pad.y + game.RULES.halfHeight;
    receiveBubble();
    const ceiling = race.map.barriers.find((b) => b.kind === 'wafer' && Math.abs(b.x) < 7);
    const underside = ceiling.y - ceiling.h / 2 - game.RULES.halfHeight;
    Object.assign(p, { x: ceiling.x, y: underside - 0.08, vx: 0, vy: 12, grounded: false, platformId: null });
    race.bodies.get(p.id).setTranslation({ x: p.x, y: p.y }, true);
    race.step({});
    assert.equal(p.shieldCharges, 2, '고체 지형은 방어 횟수를 소모하지 않음');
    assert.ok(p.y <= underside + 1e-5 && p.vy === 0, '보호 방울을 가진 토끼도 웨이퍼 천장을 통과할 수 없음');
    console.log('통과: 2회 차단, 연속 접촉, 세 번째 위협, 면역 중 보존, 재획득과 만료, 고체 천장 충돌');
  } finally {
    race.dispose();
  }
}

check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
