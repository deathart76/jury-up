'use strict';

const assert = require('node:assert/strict');
const game = require('../core/race.js');
globalThis.RAPIER = require('../vendor/rapier.js');

const roster = ['a','b','c'].map(id => ({id,name:id,color:'#eeaac0'}));
function place(race, player, x, y, pad, vx=0, vy=0) {
  Object.assign(player, {x,y,vx,vy,grounded:pad !== null,platformId:pad});
  const body = race.bodies.get(player.id);
  body.setTranslation({x,y},true);
  body.setLinvel({x:vx,y:vy},true);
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
    place(race,b,goal.x,goal.y-game.RULES.halfHeight-.1,null,0,13);
    let aboveOnAscent=false;
    for(let i=0;i<75 && race.phase==='racing';i++){
      race.step({});
      if(b.vy>0 && b.y-game.RULES.halfHeight>goal.y){
        assert.equal(race.winner,null,'갑판을 아래에서 위로 통과할 때는 승리하지 않는다');
        aboveOnAscent=true;
      }
    }
    assert.ok(aboveOnAscent);
    assert.ok(b.grounded && b.platformId===goal.id && b.y===goal.y+game.RULES.halfHeight);
    assert.equal(race.reason,'goal');
    assert.equal(race.winner,'b');
    const final = race.snapshot();
    race.step({b:{move:1}});
    assert.deepEqual(race.snapshot(),final,'결승 착지 즉시 최종 결과 고정');
  } finally {race.dispose();}

  const photo = game.createRace(12,roster);
  try {
    const goal = photo.map.levels.at(-1)[0];
    const [firstInRoster, nearest, high] = photo.players;
    place(photo,high,0,goal.y+7,null);
    photo.step({});
    assert.equal(photo.winner,null,'깃발보다 높은 곳을 지나갈 때 결승 영역 접촉 검사');
    const top=goal.y+game.RULES.halfHeight,edge=goal.x+goal.w/2+game.RULES.halfWidth*.56;
    place(photo,nearest,goal.x,top-.025,null,0,-3);
    photo.step({});
    assert.equal(photo.winner,null,'윗면 밑에서 하강을 시작하면 갑판에 붙지 않는다');
    place(photo,nearest,edge+.14,top+.015,null,-7.5,-8);
    photo.step({[nearest.id]:{move:-1}});
    assert.ok(nearest.x<edge && !nearest.grounded && !photo.winner,'윗면을 지난 뒤 옆에서 들어오면 착지가 아니다');
    place(photo,firstInRoster,-2,top+.21,null,0,-9);
    place(photo,nearest,2,top+.03,null,0,-9);
    photo.step({});
    assert.equal(photo.winner,nearest.id,'같은 틱에 갑판을 먼저 밟은 토끼가 우승');
    assert.equal(nearest.platformId,goal.id);
  } finally {photo.dispose();}

  const tie=game.createRace(72,roster);
  try{
    const goal=tie.map.levels.at(-1)[0],top=goal.y+game.RULES.halfHeight;
    place(tie,tie.players[0],-2,top+.12,null,0,-8);
    place(tie,tie.players[1],2,top+.12,null,0,-8);
    tie.tick=5;
    tie.step({});
    assert.equal(tie.boss,null,'결승 착지 틱에는 보스·예고를 새로 만들지 않는다');
    assert.ok(!tie.climax && !tie.hazards.length);
    assert.equal(tie.winner,tie.players[0].id,'착지 순간까지 같으면 기존 참가 순서로 우승자 한 명 결정');
  }finally{tie.dispose();}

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
  console.log('통과: 시드 1,000개, 경로 단절 검출, 출발 간격, 밀쳐 낙하, 머리 점프, 쿨타임·보호, 결승 상승·측면 통과 무효, 같은 틱 착지 순서와 완전 동률, 즉시 승리, 시간 종료·전멸 동률');
}
check().catch(error => {console.error(error);process.exitCode=1;});
