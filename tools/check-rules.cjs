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

  // ---- "힘내요" 버프(§16): 3마리 이상 + 10초 연속 꼴찌 → 10초 유지, 받은 시점부터 60초 재부여 제한 ----
  {
    const R=game.RULES, T=sec=>Math.round(sec/game.DT);
    const cheerRace=(seed,count,mode)=>{
      const r=game.createRace(seed,Array.from({length:count},(_,i)=>({id:'p'+i,name:'p'+i,color:'#eeaac0'})),mode);
      r.nextItem=r.nextHazard=r.nextMeteor=Infinity;
      return r;
    };
    // 매 틱 높이를 고정한다(ys[i]가 p{i}의 높이, 작을수록 아래).
    const run=(r,ticks,ys,log)=>{
      for(let n=0;n<ticks;n++){
        r.players.forEach((p,i)=>{if(p.alive)place(r,p,-6+i*3,ys[i],null);});
        r.step({});
        log?.();
      }
    };
    const HI=[80,84,88,92], HI3=[80,84,88];
    const grant=(r,i)=>r.players[i].cheerUntil>r.time;
    // (a) 3마리 중 꼴찌 10초 → 부여(±1틱), 9.9초에는 미부여
    const a=cheerRace(5,3);
    try{
      let first=null;
      run(a,T(9.9),HI3);
      assert.ok(!grant(a,0),'9.9초에는 미부여');
      run(a,T(0.2),HI3,()=>{if(first===null&&grant(a,0))first=a.tick;});
      assert.ok(first!==null&&Math.abs(first-T(10))<=1,'10초 부여 틱 '+first);
      assert.equal(a.events.filter(e=>e.type==='cheer').length,1,'(e) 이벤트 1회');
      assert.ok(!grant(a,1)&&!grant(a,2));
      const given=first;
      assert.ok(Math.abs(a.players[0].cheerUntil-(given*game.DT+R.cheerDuration))<1e-6);
      run(a,T(3),[94,84,88]);
      assert.ok(grant(a,0),'순위가 올라가도 유지');
      a.out(a.players[2]);
      run(a,T(2),[94,84,88]);
      assert.ok(grant(a,0),'2마리가 되어도 유지');
      let end=null;
      run(a,T(6),[94,84,88],()=>{if(end===null&&!grant(a,0))end=a.tick;});
      assert.ok(end!==null&&Math.abs(end-given-T(10))<=1,'부여 후 10초에 해제 '+(end-given));
      assert.ok(JSON.stringify(a.snapshot()).includes('cheerUntil'),'스냅샷 직렬화');
    }finally{a.dispose();}
    // (b) 2마리에서는 미부여, (g) 연습(1인)은 없음
    const b=cheerRace(5,2);
    try{run(b,T(12),[80,84]);assert.ok(!grant(b,0)&&!b.events.some(e=>e.type==='cheer'));}finally{b.dispose();}
    const g=cheerRace(5,1,'practice');
    try{run(g,T(12),[80]);assert.ok(!grant(g,0)&&!g.events.some(e=>e.type==='cheer'));}finally{g.dispose();}
    // 부여 후 60초 안에는 재부여 없음, 60초가 되는 틱에 즉시 재부여
    const c=cheerRace(6,4);
    try{
      let t1=null,second=null,count=0,seen=0;
      run(c,T(75),HI,()=>{
        const n=c.events.filter(e=>e.type==='cheer'&&e.to==='p0'&&e.id>seen);
        if(n.length){count++;seen=n[n.length-1].id;if(t1===null)t1=c.tick;else if(second===null)second=c.tick;}
      });
      assert.ok(Math.abs(t1-T(10))<=1);
      assert.ok(second!==null&&Math.abs(second-t1-T(60))<=1,'재부여는 받은 시점+60초 '+(second-t1));
      assert.equal(count,2);
    }finally{c.dispose();}
    // 한 번에 한 토끼만: A가 버프 중일 때 B가 꼴찌 10초를 채워도 미부여, A의 버프 종료 틱에 B 부여
    const d=cheerRace(7,4);
    try{
      let given=null;
      run(d,T(10),HI);
      assert.ok(grant(d,0));
      given=d.players[0].cheerUntil;
      let bAt=null;
      for(let n=0;n<T(12);n++){
        run(d,1,[HI[0]+10,HI[0],HI[2],HI[3]]);
        assert.ok(d.players.filter((p,i)=>grant(d,i)).length<=1,'동시 버프 금지');
        if(bAt===null&&grant(d,1))bAt=d.tick;
      }
      assert.ok(bAt!==null&&Math.abs(bAt*game.DT-given)<1e-6,'B는 A의 버프 종료 틱에 받는다 '+bAt);
      assert.equal(d.events.filter(e=>e.type==='cheer'&&e.to==='p1').length,1);
    }finally{d.dispose();}
    // 버프 중인 토끼가 탈락하면 그 틱부터 다른 토끼가 받을 수 있다
    const o=cheerRace(8,4);
    try{
      run(o,T(10)+1,HI);
      assert.ok(grant(o,0));
      o.out(o.players[0]);
      run(o,T(10)+1,[HI[0],HI[0]-10,HI[2],HI[3]]);
      assert.ok(grant(o,1)&&!o.players[0].cheerUntil,'탈락 뒤 해제, 다른 토끼 부여');
    }finally{o.dispose();}
    // (f) 같은 시드·입력은 같은 결과
    const replay=()=>{const r=cheerRace(9,4);try{run(r,T(25),HI);return JSON.stringify(r.snapshot().players.map(p=>[p.cheerUntil,p.lastTicks]));}finally{r.dispose();}};
    assert.equal(replay(),replay());
    // (c) 점프 정점 +2m: 기본·충전·도약 사탕
    const apex=(cheer,mode)=>{
      const r=cheerRace(11,3);
      try{
        r.players.slice(1).forEach((p,i)=>place(r,p,6+i*3,60,null));
        // 철골·왕복문이 머리 위 15m 안에 없고 시험 시간 동안 무너지지 않는 층을 고른다(천장이 점프를 막으면 높이를 잴 수 없다).
        const clear=l=>r.map.levels[l][0].collapseAt>T(40)*game.DT+4&&!(r.map.barriers||[]).some(b=>b.y>r.map.levels[l][0].y&&b.y<r.map.levels[l][0].y+15);
        const level=[...r.map.levels.keys()].find(l=>l>=3&&clear(l));
        const pad=r.map.levels[level][0], p=r.players[0];
        if(mode!=='base')r.tick=T(40);
        if(mode==='candy'){p.springUntil=1e9;p.springJump=14;}
        if(cheer)p.cheerUntil=1e9;
        place(r,p,game.platformX(pad,r.time,false),pad.y+R.halfHeight,pad.id);
        if(mode==='charge')for(let n=0;n<T(.6);n++)r.step({});
        const y0=p.y;
        let top=y0;
        r.step({p0:{jump:true}});
        for(let n=0;n<T(2);n++){r.step({});top=Math.max(top,p.y);}
        return top-y0;
      }finally{r.dispose();}
    };
    for(const mode of ['base','charge','candy']){
      const plain=apex(false,mode), cheered=apex(true,mode);
      assert.ok(Math.abs(cheered-plain-R.cheerRise)<=.05,mode+' 점프 정점 차이 '+(cheered-plain)+' plain '+plain);
    }
    // (h) 태양풍은 버프를 지우지 않는다
    const h=cheerRace(12,3,'endless');
    try{
      run(h,T(10)+1,HI3);
      assert.ok(grant(h,0));
      h.weather={kind:'solar',phase:'warning',startsAt:h.time+game.DT,endsAt:h.time+9,dir:1};
      run(h,3,HI3);
      assert.equal(h.weather?.phase,'active');
      assert.ok(grant(h,0),'태양풍 뒤에도 버프 유지');
    }finally{h.dispose();}
  }
  console.log('통과: 힘내요(부여·10초 유지·60초 제한·한 번에 한 토끼·재현·점프 +2m·태양풍), 시드 1,000개, 경로 단절 검출, 출발 간격, 밀쳐 낙하, 머리 점프, 쿨타임·보호, 결승 상승·측면 통과 무효, 같은 틱 착지 순서와 완전 동률, 즉시 승리, 시간 종료·전멸 동률');
}
check().catch(error => {console.error(error);process.exitCode=1;});
