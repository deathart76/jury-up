'use strict';

const assert = require('node:assert/strict');
const game = require('../core/race.js');
globalThis.RAPIER = require('../vendor/rapier.js');

const roster = ['a','b','c'].map(id => ({id,name:id,color:'#eeaac0'}));
function place(race, player, x, y, pad) {
  Object.assign(player, {x,y,vx:0,vy:0,grounded:pad !== null,platformId:pad});
  const body = race.bodies.get(player.id);
  body.setTranslation({x,y},true);
  body.setLinvel({x:0,y:0},true);
}

async function check() {
  await RAPIER.init();
  for (let seed=1; seed<=1000; seed++) assert.equal(game.validateMap(game.generateMap(seed)),true);
  const broken = game.generateMap(2);
  broken.levels[7] = [];
  assert.equal(game.validateMap(broken),false);

  const race = game.createRace(18,roster);
  try {
    const [a,b,c] = race.players;
    assert.equal(new Set(race.players.map(p=>p.x)).size,3);
    const pad = race.map.levels[12][1];
    const px = game.platformX(pad,0,false);
    place(race,a,px+pad.w/2-1.3,pad.y+game.RULES.halfHeight,pad.id);
    place(race,b,px+pad.w/2-0.4,pad.y+game.RULES.halfHeight,pad.id);
    for(let i=0;i<22;i++) race.step({a:{move:1}});
    assert.ok(b.y < pad.y && b.x > px+pad.w/2,'같은 질량의 토끼가 밀려 발판 밖으로 낙하');

    place(race,a,-3,game.RULES.halfHeight,0);
    place(race,b,-3,game.RULES.halfHeight*3,null);
    for(let i=0;i<4;i++) race.step({});
    assert.equal(b.grounded,true,'다른 토끼 머리를 디딜 수 있음');
    race.step({b:{jump:true}});
    assert.ok(b.vy>8,'머리 위에서 점프');

    place(race,b,0,game.RULES.halfHeight,0);
    place(race,a,-5,game.RULES.halfHeight,0);
    race.out(c);
    race.step({c:{throw:true,target:b.id}});
    assert.equal(race.shots.length,1);
    const readyAt = c.throwAt;
    for(let i=0;i<30;i++) race.step({c:{throw:true,target:b.id}});
    assert.equal(c.throwAt,readyAt,'연속 입력에도 쿨타임 유지');
    assert.equal(race.events.filter(e=>e.type==='stun').length,1);
    race.out(a);
    race.step({a:{throw:true,target:b.id}});
    for(let i=0;i<30;i++) race.step({});
    assert.equal(race.events.filter(e=>e.type==='stun').length,1,'보호 중 재기절 차단');

    const goal = race.map.levels.at(-1)[0];
    place(race,b,goal.x,goal.y+0.04,null);
    race.step({});
    assert.equal(race.reason,'goal');
    assert.equal(race.winner,'b');
    const final = race.snapshot();
    race.step({b:{move:1}});
    assert.deepEqual(race.snapshot(),final,'결승 접촉 즉시 최종 결과 고정');
  } finally {race.dispose();}

  const photo = game.createRace(12,roster);
  try {
    const goal = photo.map.levels.at(-1)[0];
    const [firstInRoster, nearest, high] = photo.players;
    place(photo,high,0,goal.y+7,null);
    photo.step({});
    assert.equal(photo.winner,null,'깃발보다 높은 곳을 지나갈 때 결승 영역 접촉 검사');
    for(const [runner,x,below] of [[firstInRoster,-2,0.30],[nearest,2,0.11]]) {
      place(photo,runner,x,goal.y-game.RULES.halfHeight-below,null);
      runner.vy = 13;
      photo.bodies.get(runner.id).setLinvel({x:0,y:13},true);
    }
    photo.step({});
    assert.equal(photo.winner,nearest.id,'같은 물리 틱 안에서 먼저 결승 영역에 닿은 토끼가 우승');
  } finally {photo.dispose();}

  for (const reason of ['timeout','eliminated']) {
    const trial = game.createRace(3,roster);
    try {
      const peak = trial.map.goalY + 3;
      for(const [i,p] of trial.players.entries()) {p.peak=[peak,peak,peak-5][i];p.peakAt=[15,12,8][i];}
      if (reason==='timeout') {
        trial.tick = Math.round(trial.map.limit/game.DT)-1;
        trial.players.forEach((p,i)=>place(trial,p,-8+i*0.95,trial.map.goalY+2,null));
      }
      else trial.players.forEach(p=>trial.out(p));
      trial.step({});
      assert.equal(trial.reason,reason);
      assert.equal(trial.winner,'b','같은 높이를 먼저 기록한 참가자가 우승');
    } finally {trial.dispose();}
  }
  console.log('통과: 시드 1,000개, 경로 단절 검출, 출발 간격, 밀쳐 낙하, 머리 점프, 쿨타임·보호, 결승 동시 접촉 순서, 즉시 승리, 시간 종료·전멸 동률');
}
check().catch(error => {console.error(error);process.exitCode=1;});
