'use strict';

const assert = require('node:assert/strict');
globalThis.RAPIER = require('../vendor/rapier.js');
const core = require('../core/race.js');
const {halfHeight, halfWidth} = core.RULES;
const roster = [{id:'trial',name:'연습 토끼',color:'#ffa6c5'}];

function sphere(x,y,vy) {
  return {x,y,vx:0,vy,grounded:false,platformId:null,shieldUntil:999};
}
function checkGeometry(map) {
  const gates = [...new Set(map.barriers.filter(b=>b.kind==='wafer').map(b => b.level))];
  assert.equal(gates[0],6);
  const first = map.barrierRows[gates[0]];
  assert.ok(first.every(b=>b.kind==='wafer'),'시범 구간에는 움직이는 문짝이 없다');
  const solid=first[1], underside=solid.y-solid.h/2-halfHeight;
  for(const vy of [10.8,20.8,37]) {
    const old=underside-.16, p=sphere(solid.x,old+vy*core.DT,vy);
    assert.equal(core.clipBarriers(map,1,solid.x,old,p), true);
    assert.equal(p.y,underside);
    assert.equal(p.vy,0,'보호 중의 충전 점프도 표면에서 멈춘다');
  }
  const tile=map.levels[gates[0]+1][0],open=sphere(tile.x,underside+.7,26);
  assert.equal(core.clipBarriers(map,1,tile.x,underside-.16,open), false,'뚫린 틈으로 상승');
  const moving=map.barriers.find(b=>b.kind==='shutter');
  const alternate=moving.routeX,y=moving.y-moving.h/2-halfHeight;
  let blocked=false,clear=false;
  for(let n=1;n<=140;n++) {
    const t=n*core.DT,p=sphere(alternate,y+.2,14);
    if(core.clipBarriers(map,t,alternate,y-.15,p))blocked=true;else clear=true;
  }
  assert.ok(blocked&&clear,'같은 위치에서 문짝이 닫힐 때와 열릴 때 결과가 다르다');

  for(const beam of [solid,moving]){
    const above=beam.y+beam.h/2+halfHeight, x=core.barrierX(beam,1);
    const fall=sphere(x+0.6,above-.3,-12);
    assert.equal(core.clipBarriers(map,1,x,above+.04,fall),false,'비스듬히 내려갈 때 철골·왕복문은 받침이 아니다');
    assert.equal(fall.grounded,false);
    const across=sphere(x+beam.w/2,beam.y,0);
    assert.equal(core.clipBarriers(map,1,x-beam.w,beam.y,across),false,'가림막 옆면은 토끼를 가두지 않는다');
  }

  const midway=gates.find(l=>gates.includes(l+4));
  assert.ok(midway,'중반부터 서로 반대 방향 틈이 연이어 나와야 한다');
  const a=map.barrierRows[midway][0], b=map.barrierRows[midway+4][0];
  for(let x=-11;x<=11;x+=.10) {
    let blocks=0;
    for(const gate of [a,b]) {
      const bottom=gate.y-gate.h/2-halfHeight;
      if(core.clipBarriers(map,0.7,x,bottom-.06,sphere(x,bottom+.8,30)))blocks++;
    }
    assert.ok(blocks>0,'연속 가림막을 제자리 수직 점프로 한 번에 넘을 수 없다');
  }
  const last=map.barrierRows[gates.at(-1)];
  const narrowGap=last[1].x-last[1].w/2-(last[0].x+last[0].w/2);
  const firstGap=first[1].x-first[1].w/2-(first[0].x+first[0].w/2);
  assert.ok(narrowGap<firstGap,'마지막 구간에서 틈이 좁아진다');

  const sealed={...map,barriers:[...map.barriers,{...solid,x:0,w:map.width+8}]};
  assert.equal(core.validateMap(sealed),false,'몸통이 빠져나갈 틈이 없는 코스는 거절한다');
  assert.equal(core.validateMap({...map,limit:3}),false,'제한 시간 안에 달성할 수 없는 경로도 거절한다');
  const tiny={...map,barriers:[...map.barriers.filter(b=>b.level!==gates[0]),
    {...solid,x:-6.16,w:12},{...solid,x:6.16,w:12}]};
  assert.ok(0.32<halfWidth*2);
  assert.equal(core.validateMap(tiny),false,'점만 통과하는 가는 틈도 거절한다');
}
function checkShutterRace(seed,mode) {
  const map=core.generateMap(seed,mode), fixed=map.barriers.filter(b=>b.kind==='wafer');
  const doors=map.barriers.filter(b=>b.role==='shutter-crossing');
  assert.ok(doors.length>=2,'왕복문을 도입한 뒤 뒤쪽에서 다시 만난다');
  for(const door of doors){
    assert.ok(fixed.every(b=>Math.abs(b.level-door.level)>=6),'움직이는 문은 고정 철골에서 여섯 층 이상 떨어진다');
    const from=map.platforms[door.fromPad],to=map.platforms[door.toPad];
    assert.equal(from.role,'shutter-launch');assert.equal(to.role,'shutter-landing');
    assert.equal(to.level,from.level+1);
    const underside=door.y-door.h/2,airGap=underside-to.y;
    assert.ok(airGap>=.47 && airGap<2*halfHeight,'착지면 위에 공기가 보이고, 닫힌 문에는 발보다 먼저 머리가 닿는다');
    const g=core.RULES.gravity,v=core.RULES.jump-g*core.DT/6;
    const headRise=underside-from.y-2*halfHeight;
    const hitTick=Math.ceil((v-Math.sqrt(v*v-2*g*headRise))/(g*core.DT));
    const alternate=map.levels[to.level].find(p=>p.id!==to.id);
    assert.ok(Math.abs(alternate.x-door.x)>door.amplitude+door.w/2+halfWidth+.25,'옆 착지대의 중앙은 항상 열려 있다');
    for(const isClosed of [false,true]){
      const race=core.createRace(seed,roster,mode);
      try{
        let tick=0;
        for(;tick<120;tick++){
          const dx=Math.abs(core.barrierX(door,(tick+hitTick)*core.DT)-door.routeX);
          if(isClosed?dx<door.w/2-.2:dx>door.w/2+halfWidth+.5)break;
        }
        assert.ok(tick<120);
        race.tick=tick;race.time=tick*core.DT;race.nextItem=Infinity;race.nextHazard=Infinity;race.nextMeteor=Infinity;
        const p=race.players[0],body=race.bodies.get(p.id);
        Object.assign(p,{x:door.routeX,y:from.y+halfHeight,vx:0,vy:0,grounded:true,platformId:from.id,contactTime:0});
        body.setTranslation({x:p.x,y:p.y},true);body.setLinvel({x:0,y:0},true);
        let hit=false;
        for(let n=0;n<45;n++){
          race.step({trial:{move:0,jump:n===0}});
          if(!p.grounded && Math.abs(p.y-(door.y-door.h/2-halfHeight))<.005 && p.vy===0)hit=true;
          if(p.grounded)break;
        }
        assert.equal(hit,isClosed,'문이 닫힌 위상에서만 상승이 막힌다');
        assert.equal(p.platformId,isClosed?from.id:to.id,'같은 이륙점과 점프로 열린 때는 목표, 닫힌 때는 아래에 착지한다');
        if(isClosed){
          race.tick=tick+hitTick;race.time=race.tick*core.DT;
          Object.assign(p,{x:door.routeX,y:door.y+door.h/2+halfHeight+.04,vx:0,vy:-2,grounded:false,platformId:null});
          body.setTranslation({x:p.x,y:p.y},true);body.setLinvel({x:0,y:-2},true);
          for(let n=0;n<30&&!p.grounded;n++){
            const before=p.y;race.step({});
            assert.ok(p.y<before,'닫힌 범퍼의 윗면에서도 멈추지 않고 계속 떨어진다');
          }
          assert.equal(p.platformId,to.id,'범퍼를 아래로 통과해 밑에 있는 정식 착지대에 닿는다');
        }
      }finally{race.dispose();}
    }
  }
}

function checkFallingThroughCeiling(mode, removeDeck) {
  const race=core.createRace(19,roster,mode);
  try {
    const deck=race.map.levels[6][0], beam=race.map.barriers.filter(b=>b.level===6)[1];
    const p=race.players[0],body=race.bodies.get(p.id);
    if(removeDeck)for(const row of race.map.levels.slice(0,7))for(const pad of row)pad.collapseAt=0;
    const x=beam.x,y=beam.y+beam.h/2+halfHeight+0.04;
    Object.assign(p,{x,y,vx:0,vy:0,grounded:false,platformId:null});
    body.setTranslation({x,y},true);body.setLinvel({x:0,y:0},true);
    let prior=y;
    for(let i=0;i<40 && p.alive && !p.grounded;i++){
      race.step({trial:{jump:true}});
      assert.ok(p.y<=prior+.001,'철골 위에서 점프를 누르고 있어도 낙하가 이어진다');
      prior=p.y;
    }
    if(removeDeck)assert.equal(p.alive,false,'받침과 아래쪽 바닥이 무너졌으면 철골을 지나 탈락한다');
    else {
      assert.equal(p.platformId,deck.id,'철골 아래의 별도 발판에 착지한다');
      assert.ok(Math.abs(p.y-deck.y-halfHeight)<.001);
    }
  }finally{race.dispose();}
}

function checkFirstSteps(mode) {
  const race=core.createRace(17,roster,mode);
  try {
    const rows=race.map.levels;
    const [first,catcher,turn,repeat]=[1,2,3,4].map(i=>rows[i][0]);
    assert.ok(Math.abs(first.x)>first.w/2+halfWidth,'출발 중심에서 첫 착지대로 옆점프해야 한다');
    assert.ok(rows[2][0].y>core.RULES.jump**2/(2*core.RULES.gravity)+.3,'제자리 점프 한 번으로 복귀받침까지 올라갈 수 없다');
    assert.equal(catcher.role,'catch');
    assert.ok(catcher.w>repeat.w*1.8,'되풀이되는 옆점프의 다음 착지대는 눈에 띄게 좁다');
    const p=race.players[0],body=race.bodies.get(p.id);
    const x=(catcher.x+turn.x)/2, y=turn.y+halfHeight+.25;
    Object.assign(p,{x,y,vx:0,vy:-2,grounded:false,platformId:null});
    body.setTranslation({x,y},true);body.setLinvel({x:0,y:-2},true);
    for(let i=0;i<40&&!p.grounded;i++)race.step({});
    assert.equal(p.platformId,catcher.id,'세 번째 착지대에 모자라게 떨어져도 아래 넓은 선반에서 다시 시도한다');
  }finally{race.dispose();}
}

function checkElevation(map) {
  const heights=map.levelYs, gaps=heights.slice(1).map((y,i)=>y-heights[i]);
  assert.equal(core.levelAtY(map,-.001),-1);
  assert.equal(core.levelAtY(map,map.goalY+10),heights.length-1);
  for(let i=0;i<heights.length;i++){
    assert.ok(map.levels[i].every(p=>p.y===heights[i]));
    assert.equal(core.levelAtY(map,heights[i]),i);
    assert.equal(core.levelAtY(map,heights[i]-.0001),i-1);
  }
  for(let segment=0;segment<4;segment++){
    const from=Math.floor(segment*gaps.length/4),to=Math.floor((segment+1)*gaps.length/4);
    const part=gaps.slice(from,to), rows=map.levels.slice(from,to);
    assert.ok(Math.max(...part)-Math.min(...part)>.7,'모든 구간에 높고 낮은 단차가 공존한다');
    assert.ok(rows.some(row=>row.length===1 && row[0].w<5) && rows.some(row=>row.length>1),'후반에도 단독 횡단과 갈림길이 교대한다');
  }
}

// 관문 재접지 경로(reset)는 충전 상한·붕괴 시각에 따라 시드마다 있고 없다(연습 모드는 상한을 낮춘 뒤 시드 1에 없다).
// 그래서 두 종류의 경로가 모두 있는 첫 시드를 골라 쓴다.
function chargedWalkSeed(mode) {
  for(let seed=1;seed<=50;seed++){
    const route=[];
    if(!core.validateMap(core.generateMap(seed,mode),route))continue;
    if(route.some(e=>e.reset && Math.abs(e.takeoff-e.land)<.001) &&
       route.some(e=>!e.reset && e.walkingTicks>=17 && e.contactTicks===e.walkingTicks && Math.abs(e.takeoff-e.land)<.001))return seed;
  }
  assert.fail('충전 이동과 관문 재접지 경로를 모두 가진 시드가 50개 안에 없다');
}

function checkChargedWalk(mode) {
  const race=core.createRace(chargedWalkSeed(mode),roster,mode);
  try {
    const route=[];
    assert.ok(core.validateMap(race.map,route));
    for(const edge of route){
      // 이륙 발판이 우주 경계 이상이면 기본 발사 속도에 우주 가산이 붙는다.
      const space=core.inSpace(race.map,race.map.platforms[edge.from].y)?core.RULES.spaceJumpBonus:0;
      const actual=core.RULES.jump+space+core.chargeBonus(edge.launchTick*core.DT,edge.contactTicks*core.DT,mode);
      assert.ok(Math.abs(actual-edge.velocity)<1e-8 && edge.contactTicks>=edge.walkingTicks);
    }
    const edge=route.find(e=>!e.reset && e.walkingTicks>=17 && e.contactTicks===e.walkingTicks &&
      e.launchTick*core.DT>35 && Math.abs(e.startX-e.takeoff)>3 && Math.abs(e.takeoff-e.land)<.001);
    assert.ok(edge,'긴 횡단으로 충전된 실전 경로가 있어야 한다');
    const p=race.players[0],body=race.bodies.get(p.id);
    function placeAtStart(segment,first) {
      const pad=race.map.platforms[segment.from];
      race.tick=first.launchTick-(first.contactTicks ?? first.walkingTicks);
      race.time=race.tick*core.DT;race.lowest=0;
      race.nextItem=Infinity;race.nextHazard=Infinity;
      race.nextMeteor=Infinity; // 시각을 옮겨 시험하므로 그 시각에 걸린 유성우가 점프 도중 토끼를 밀어내지 않게 끈다
      Object.assign(p,{x:segment.startX,y:pad.y+halfHeight,vx:0,vy:0,grounded:true,platformId:pad.id,contactTime:0});
      body.setTranslation({x:p.x,y:p.y},true);body.setLinvel({x:0,y:0},true);
    }
    function walkAndJump(x,ticks) {
      for(let tick=1;tick<=ticks;tick++){
        const dx=x-p.x,dir=Math.sign(dx),brake=p.vx*p.vx/(2*core.RULES.acceleration)+.075;
        let move=Math.abs(dx)<.06?0:dir;
        if(dir===Math.sign(p.vx) && Math.abs(dx)<brake)move=-dir;
        race.step({trial:{move,jump:tick===ticks}});
      }
    }
    function checkLanding(id,ticks) {
      let airborne=1;
      while(airborne<90 && !p.grounded){race.step({});airborne++;}
      assert.equal(p.platformId,id,'증명에서 선택한 정식 착지대에 도착한다');
      assert.equal(airborne,ticks,'예상한 물리 틱에 착지한다');
    }
    placeAtStart(edge,edge);
    walkAndJump(edge.takeoff,edge.contactTicks);
    assert.ok(Math.abs(p.vy+core.RULES.gravity*core.DT-edge.velocity)<.001,'이동 전체가 접지 충전에 들어간다');
    checkLanding(edge.to,edge.flightTicks);

    const fresh=route.find(e=>e.reset && Math.abs(e.takeoff-e.land)<.001);
    assert.ok(fresh,'관문에서 짧게 머리를 부딪힌 뒤 새로 접지하는 경로');
    placeAtStart(fresh,fresh.reset);
    walkAndJump(fresh.reset.x,fresh.reset.walkingTicks);
    assert.equal(p.vy,0,'관문 밑면에서 충전 점프가 멈춘다');
    checkLanding(fresh.from,fresh.reset.flightTicks);
    walkAndJump(fresh.takeoff,fresh.contactTicks);
    assert.ok(Math.abs(p.vy+core.RULES.gravity*core.DT-fresh.velocity)<.001,'재착지 이후의 접지만 다음 점프에 쓰인다');
    checkLanding(fresh.to,fresh.flightTicks);
  }finally{race.dispose();}
}

function checkWorld(mode) {
  const r=core.createRace(19,roster,mode);
  try {
    const map=r.map, first=map.barrierRows[6][1],pad=map.levels[6][0],p=r.players[0];
    const x=first.x,y=pad.y+halfHeight;
    Object.assign(p,{x,y,vx:0,vy:0,grounded:true,platformId:pad.id,springUntil:100,springJump:28,shieldUntil:100});
    const body=r.bodies.get(p.id);
    body.setTranslation({x,y},true);
    const bottom=first.y-first.h/2-halfHeight;
    let highest=y;
    for(let i=0;i<25;i++){r.step({trial:{jump:true}});highest=Math.max(highest,p.y);}
    assert.ok(Math.abs(highest-bottom)<0.015,'실제 Rapier 월드의 빠른 상승도 천장에 닿아 멈춘다');
    const last=map.levels.at(-1)[0];
    const winner=core.createRace(88,roster,mode);
    try {
      const q=winner.players[0],goal=winner.map.levels.at(-1)[0];
      Object.assign(q,{x:goal.x,y:goal.y+halfHeight+.05,vx:0,vy:-3,grounded:false,platformId:null});
      winner.bodies.get(q.id).setTranslation({x:q.x,y:q.y},true);
      winner.bodies.get(q.id).setLinvel({x:0,y:-3},true);
      winner.step({});
      assert.equal(winner.reason,'goal');
      assert.ok(q.grounded && q.platformId===goal.id);
      const route=[];
      assert.ok(core.validateMap(winner.map,route) && route.at(-1).to===goal.id,'경로의 마지막 도착점이 실제 GOAL 발판이다');
    }finally{winner.dispose();}
    assert.equal(last.level,map.levels.length-1);
    r.tick=Math.round(map.limit/core.DT)-1;
    Object.assign(p,{x:-8,y:map.goalY+5,vx:0,vy:0,grounded:false,platformId:null});
    body.setTranslation({x:p.x,y:p.y},true);body.setLinvel({x:0,y:0},true);
    r.step({});
    assert.equal(r.reason,'timeout');assert.equal(r.time,map.limit);
    return {mode,floors:last.level,limit:map.limit,gateCount:new Set(map.barriers.map(b=>b.level)).size};
  }finally{r.dispose();}
}
(async()=>{
  await RAPIER.init();
  const results=[];
  for(const mode of ['race','practice']){
    checkGeometry(core.generateMap(17,mode));
    checkElevation(core.generateMap(17,mode));
    for(const seed of [1,17,27])checkShutterRace(seed,mode);
    checkFirstSteps(mode);
    checkChargedWalk(mode);
    assert.notDeepEqual(core.generateMap(18,mode).levelYs,core.generateMap(17,mode).levelYs);
    checkFallingThroughCeiling(mode,false);
    checkFallingThroughCeiling(mode,true);
    const sample=checkWorld(mode);
    let failures=0, regenerated=0, maxRetries=0;
    for(let seed=1;seed<=1000;seed++){
      const map=core.generateMap(seed,mode);
      if(!core.validateMap(map))failures++;
      if(map.retries)regenerated++;
      maxRetries=Math.max(maxRetries,map.retries);
    }
    assert.equal(failures,0);
    results.push({...sample,seeds:1000,invalid:failures,regenerated,maxRetries});
  }
  console.log('천장·움직이는 문·반대 방향 연속 틈·강한 점프·보호막·닫힌 코스 검증 통과',JSON.stringify(results));
})().catch(error=>{console.error(error);process.exitCode=1;});
