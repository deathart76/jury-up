'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const core = require('../core/race.js');
globalThis.RAPIER = require('../vendor/rapier.js');
const seed = 27;
const tester = [{id:'runner',name:'시험 토끼',color:'#f6a4b8'}];
const rounded = v => Number(v.toFixed(3));

function placeOn(r,p,pad) {
  const x=core.platformX(pad,r.time,r.climax), y=pad.y+core.RULES.halfHeight;
  Object.assign(p,{x,y,vx:0,vy:0,grounded:true,platformId:pad.id});
  const body=r.bodies.get(p.id);
  body.setTranslation({x,y},true);
  body.setLinvel({x:0,y:0},true);
}
function checkBelow(mode) {
  const r=core.createRace(seed,tester,mode);
  try {
    const floor=Math.floor(r.lastLevel*.48);
    placeOn(r,r.players[0],r.map.levels[floor][0]);
    for(let i=0;i<90;i++)r.step();
    assert.equal(r.boss,null);
    assert.ok(!r.hazards.some(h=>h.kind==='meteor'||h.kind==='ufoBolt'));
  } finally {r.dispose();}
}

// 불량 토끼 탄(ufoBolt): 예고 0.55초 → 고정 목표로 비행. 정지 피격·회피·방울 차단을 실제 스텝으로 확인한다.
function trial(mode,kind,response,gameSeed=seed) {
  const r=core.createRace(gameSeed,tester,mode);
  try {
    const p=r.players[0], threshold=r.bossY;
    const pad=r.map.platforms.find(s=>s.y>=threshold && s.w>=17);
    assert.ok(pad,'떨어짐과 횡밀림을 구분할 넓은 실제 발판이 필요합니다.');
    placeOn(r,p,pad);
    r.nextMeteor=Infinity; // UFO 공격을 유성우의 선행 밀침에서 분리한다.
    if (response==='shield') r.items.push({id:++r.serial,kind:'shield',x:p.x,y:p.y,pad:pad.id,until:6});
    const initialX=p.x;
    let warn,flight,hit,firstPatrol,lastPatrol,activeEnd,afterHitX,warningCount=0;
    let direction=0;
    for(let n=0;n<230;n++) {
      const move=direction && Math.abs(p.x-initialX)<3.0 ? direction : 0;
      r.step({runner:{move}});
      const s=r.snapshot(), h=s.hazards.find(v=>v.kind===kind && (!warn || v.id===warn.id));
      if(s.boss) {
        assert.equal(s.boss.id,'red-rabbit');
        if(!warn && s.boss.action==='patrol') {
          firstPatrol ||= {x:s.boss.x,t:s.time};
          lastPatrol={x:s.boss.x,t:s.time};
        }
      }
      if(!warn && h) {
        assert.equal(h.phase,'warning');
        assert.ok(s.time<h.activeAt);
        assert.deepEqual(JSON.parse(JSON.stringify(h)),h);
        warn={...h};
        if(response==='dodge') direction=Math.sign(h.targetX-h.startX)||1;
        assert.equal(s.boss.action,'aim');
        assert.equal(s.boss.targetId,p.id);
        assert.equal(s.boss.fireAt,h.activeAt);
      }
      if(h && s.time<h.activeAt){
        warningCount++;
        assert.equal(h.phase,'warning');
        assert.equal(h.x,warn.startX);assert.equal(h.y,warn.startY);
        assert.equal(s.events.some(e=>e.kind===kind && e.to===p.id),false);
      }
      if(h && h.phase==='flying'){
        assert.ok(s.time>=h.activeAt);
        assert.equal(h.targetX,warn.targetX);assert.equal(h.targetY,warn.targetY);
        if(h.y < h.startY-.025) flight ||= {x:h.x,y:h.y,t:s.time};
      }
      if(warn && !h){
        activeEnd ||= s.time;
        hit ||= s.events.find(e=>(e.type==='hazard'||e.type==='shieldBlock') && e.kind===kind && e.to===p.id);
        if (s.time>=activeEnd+.4) {afterHitX=p.x;break;}
      }
    }
    assert.ok(warn && flight && activeEnd,'실제 조준·비행·종료 상태를 모두 관찰해야 합니다.');
    assert.ok(warningCount>=15,'예고 0.55초 동안 스냅샷이 충분히 나와야 합니다. '+warningCount);
    assert.ok(Math.abs(warn.activeAt-warn.born-core.RULES.boltAim)<1e-8);
    assert.equal(core.RULES.boltAim,.55,'조준(예고) 시간은 0.55초');
    assert.ok(Math.abs(firstPatrol.x-lastPatrol.x)>1.5,'정식 발사 전 UFO가 실제 순찰해야 합니다.');
    assert.equal(r.boss.action,'patrol');
    if(response==='dodge'){
      assert.equal(hit,undefined,'조준을 보고 옆으로 이동하면 피해야 합니다.');
      assert.ok(Math.abs(afterHitX-initialX)>2);
      assert.equal(p.windUntil||0,0);
    }else if(response==='shield'){
      assert.equal(hit?.type,'shieldBlock');
      assert.equal(p.shieldCharges,1,'같은 탄 한 발은 방울 하나만 소비해야 합니다.');
      assert.ok(p.shieldUntil>r.time);
      assert.equal(p.windUntil||0,0);
    }else{
      assert.equal(hit?.type,'hazard');
      assert.equal(hit.from,'red-rabbit');
      assert.ok(Math.abs(afterHitX-initialX)>.35,'피격 뒤 실제 몸이 옆으로 밀려야 합니다.');
      assert.equal(p.stunUntil,0,'맵 투사체는 조작을 봉쇄하지 않습니다.');
    }
    return {mode,kind,response,seed:gameSeed,level:pad.level,surfaceY:rounded(pad.y),
      warningAt:rounded(warn.born),activeAt:rounded(warn.activeAt),origin:[rounded(warn.startX),rounded(warn.startY)],
      lockedTarget:[rounded(warn.targetX),rounded(warn.targetY)],firstFlight:[rounded(flight.x),rounded(flight.y)],
      patrolTravelM:rounded(Math.abs(lastPatrol.x-firstPatrol.x)),
      event:hit?.type||null,hitAt:hit?rounded(hit.t):null,displacementM:rounded(afterHitX-initialX)};
  }finally{r.dispose();}
}

// 유성우: 예고 0.7초, 같은 방향 사선 6줄(대전·연습)·줄마다 1~3개, 플레이어 x와 무관한 경로, 한 유성은 한 토끼를 한 번만 맞힌다.
function showerArena(mode,gameSeed,x0=0) {
  const r=core.createRace(gameSeed,tester,mode), p=r.players[0];
  const pad=r.map.platforms.find(s=>s.y>=r.meteorY && s.w>=17);
  assert.ok(pad,'넓은 실제 발판이 필요합니다.');
  placeOn(r,p,pad);
  if(x0)moveTo(r,p,x0,p.y);
  r.nextItem=r.nextHazard=Infinity;
  return {r,p,pad};
}
// 유성우 한 번이 생길 때까지 정지 상태로 돌린다. 생긴 틱의 스냅샷(예고 상태)을 돌려준다.
function awaitShower(r) {
  for(let n=0;n<120;n++){
    r.step(idle);
    const meteors=r.snapshot().hazards.filter(h=>h.kind==='meteor');
    if(meteors.length)return meteors;
  }
  throw Error('유성우가 발생하지 않았습니다.');
}
// 기준 고도(플레이어 높이)를 지나는 유성 i의 중심 x(공중 시간 무관, 중심선 기준).
const crossX=(m,y)=>m.startX+(y-m.startY)/m.vy*m.vx;

function showerShape(mode) {
  const {r,p}=showerArena(mode,seed);
  try {
    const meteors=awaitShower(r), base=p.y;
    const lanes=[...new Set(meteors.map(m=>m.lane))].map(lane=>meteors.filter(m=>m.lane===lane).sort((a,b)=>a.activeAt-b.activeAt));
    const heads=lanes.map(lane=>lane[0]);
    assert.equal(lanes.length,core.RULES.showerCount,'대전·연습 유성우는 6줄');
    assert.equal(lanes.length,6);
    for(const lane of lanes){
      assert.ok(lane.length>=1 && lane.length<=3,'한 줄에 1~3개');
      lane.forEach((m,n)=>{
        assert.ok(Math.abs(m.activeAt-lane[0].activeAt-n*.45)<1e-8,'같은 줄은 0.45초 간격');
        assert.deepEqual([m.startX,m.startY,m.targetX,m.targetY],[lane[0].startX,lane[0].startY,lane[0].targetX,lane[0].targetY],'같은 줄은 같은 경로');
        if(n)assert.equal(m.breakAt,-1,'발판은 줄의 첫 유성만 부순다');
      });
    }
    const first=Math.min(...meteors.map(m=>m.activeAt));
    assert.ok(Math.abs(first-meteors[0].born-.7)<1e-8,'첫 유성은 0.7초 전부터 예고');
    const times=heads.map(m=>m.activeAt).sort((a,b)=>a-b);
    times.slice(1).forEach((t,i)=>assert.ok(Math.abs(t-times[i]-.18)<1e-8,'0.18초 간격'));
    const dir=Math.sign(meteors[0].vx);
    for(const m of meteors){
      assert.equal(m.phase,'warning');
      assert.equal(Math.sign(m.vx),dir,'같은 방향의 사선');
      assert.ok(Math.abs(Math.hypot(m.vx,m.vy)-14)<1e-9,'속도 14m/s');
      const degrees=Math.atan2(-m.vy,Math.abs(m.vx))*180/Math.PI;
      assert.ok(degrees>=60-1e-9 && degrees<=70+1e-9,'수평에서 60~70도: '+degrees);
      assert.ok(Math.abs(m.startY-base-9)<1e-9,'시작 높이는 기준 고도 + 9m');
      assert.ok(Math.abs(m.targetY-(base-12))<1e-9,'기준 고도 아래 12m에서 소멸');
      assert.ok(m.targetX!==undefined && m.startX!==undefined,'경로(시작·끝 좌표)가 스냅샷에 있어야 합니다.');
      assert.ok(m.until>m.activeAt && m.radius===.48);
      assert.deepEqual(JSON.parse(JSON.stringify(m)),m);
      assert.ok(!('hit' in m),'내부 집합은 스냅샷에 나가지 않습니다.');
    }
    // 시작 x(기준 고도 통과 지점)가 코스 폭 전체에 구간 분할로 퍼진다: 구간(폭 3.5m)마다 하나씩.
    const crosses=heads.map(m=>crossX(m,base)).sort((a,b)=>a-b);
    crosses.forEach((x,i)=>{const lo=-10.5+i*3.5;assert.ok(x>=lo-1e-9 && x<=lo+3.5+1e-9,`${i}번 구간 ${lo}~${lo+3.5}: ${x}`);});
    return {mode,lanes:lanes.length,count:meteors.length,trains:lanes.map(lane=>lane.length),warningSeconds:rounded(first-meteors[0].born),directions:dir,crossXs:crosses.map(rounded),
      angleDegrees:meteors.map(m=>rounded(Math.atan2(-m.vy,Math.abs(m.vx))*180/Math.PI)).slice(0,1)[0]};
  } finally {r.dispose();}
}

// 같은 시드·같은 상태에서 플레이어 x만 달라도 유성우 경로는 같다(특정 토끼의 x를 겨누지 않는다).
function showerIgnoresX(mode) {
  const grab=x0=>{
    const {r}=showerArena(mode,seed,x0);
    try{return awaitShower(r).map(m=>[m.startX,m.startY,m.targetX,m.targetY,m.activeAt,m.vx,m.vy]);}finally{r.dispose();}
  };
  const a=grab(-7), b=grab(6.5);
  assert.deepEqual(a,b,'유성우 경로는 플레이어 x와 무관해야 합니다.');
  return true;
}

// 유성우 대응: stand(맞는다), dodge(걸어서 피한다), shield(방울이 한 번 막는다), once(같은 유성은 한 번만 맞힌다)
function showerTrial(mode,response,gameSeed=seed) {
  const {r,p,pad}=showerArena(mode,gameSeed);
  try {
    const meteors=awaitShower(r), y=p.y;
    const cross=meteors.map(m=>crossX(m,y));
    // 한 줄만 지나는 자리(다른 줄의 중심선과 2.4m 이상 떨어진 곳)와, 모든 유성에서 1.4m 이상 떨어진(몸이 닿는 거리는 약 1.1m) 안전한 자리를 고른다.
    const limit=Math.min(8,pad.w/2-1);
    const lone=cross.map((x,i)=>({x,i})).filter(({x,i})=>Math.abs(x)<=limit && cross.every((o,k)=>meteors[k].lane===meteors[i].lane || Math.abs(o-x)>=2.4));
    assert.ok(lone.length,'한 줄만 지나는 자리가 있어야 합니다.');
    const train=meteors.filter(m=>m.lane===meteors[lone[0].i].lane).length;
    const hitX=lone[0].x, hitIndex=lone[0].i;
    let safeX=null;
    for(let x=-limit;x<=limit;x+=.05)if(cross.every(o=>Math.abs(o-x)>=1.4) && (safeX===null || Math.abs(x-hitX)<Math.abs(safeX-hitX)))safeX=x;
    assert.ok(safeX!==null,'안전한 자리가 있어야 합니다.');
    if(response==='shield'){
      // 방울은 발판 한가운데에 놓이므로 먼저 그 자리에서 주운 뒤 유성이 지나갈 자리로 옮긴다(첫 유성은 0.7초 뒤에야 출발한다).
      r.items.push({id:++r.serial,kind:'shield',x:p.x,y:p.y,pad:pad.id,until:6});
      r.step(idle);
      assert.equal(p.shieldCharges,2,'방울을 주워야 합니다.');
    }
    // 피하는 경우는 처음 그 자리에서 시작해 걸어서 안전한 자리로 옮긴다.
    moveTo(r,p,hitX,y);
    const meteorId=meteors[hitIndex].id;
    let hits=0,blocks=0,seen=0,afterX=null,activeEnd=null,pushed=0;
    for(let n=0;n<150;n++){
      const goal=response==='dodge'?safeX:hitX;
      const move=response==='dodge'&&Math.abs(goal-p.x-p.vx*.075)>.25?Math.sign(goal-p.x-p.vx*.075):0;
      if(response==='once')moveTo(r,p,hitX,y); // 같은 자리에 붙들어 두고 한 유성이 몸을 스치는 동안 피격 횟수를 센다.
      r.step({runner:{move}});
      const s=r.snapshot();
      for(const e of s.events)if(e.id>seen){seen=e.id;if(e.kind==='meteor' && e.to===p.id){if(e.type==='hazard')hits++;if(e.type==='shieldBlock')blocks++;}}
      if(response==='stand' && hits && !pushed)pushed=p.vx;
      const live=s.hazards.some(h=>h.kind==='meteor');
      if(!live){activeEnd??=s.time;if(s.time>=activeEnd+.3){afterX=p.x;break;}}
    }
    assert.ok(activeEnd!==null,'유성우가 끝까지 지나가야 합니다.');
    if(response==='dodge'){
      assert.equal(hits+blocks,0,'예고 경로를 보고 옆으로 비키면 피해야 합니다.');
      assert.ok(Math.abs(afterX-hitX)>=1,'실제로 옆으로 움직였어야 합니다.');
    }else if(response==='shield'){
      assert.equal(blocks,Math.min(2,train),'방울이 막은 횟수');
      assert.equal(hits,train-blocks);
      assert.equal(p.shieldCharges,2-blocks,'유성 하나는 방울 하나만 소비해야 합니다.');
      if(!hits)assert.equal(p.windUntil||0,0);
    }else if(response==='once'){
      assert.equal(hits,train,'같은 유성이 같은 토끼를 여러 번 맞히면 안 됩니다.');
    }else{
      assert.ok(hits>=1,'서 있으면 맞아야 합니다.'); // 밀려난 자리에서 옆 줄에 또 맞을 수 있다
      assert.equal(Math.sign(pushed),Math.sign(meteors[0].vx),'유성 진행 방향의 수평 쪽으로 밀립니다.');
      assert.ok(Math.abs(afterX-hitX)>.35,'피격 뒤 실제 몸이 옆으로 밀려야 합니다.');
      assert.equal(p.stunUntil,0);
    }
    return {mode,response,seed:gameSeed,meteorId,train,hitX:rounded(hitX),safeX:rounded(safeX),hits,blocks,
      displacementM:rounded(afterX-hitX),shieldCharges:p.shieldCharges};
  } finally {r.dispose();}
}

// 불량 토끼 머리 스턴: 접촉·예고 탄 취소·면역·이벤트를 실제 스텝으로 확인한다.
function stompSetup() {
  const r=core.createRace(seed,tester,'race'), p=r.players[0];
  const pad=r.map.platforms.find(s=>s.y>=r.bossY && s.w>=17);
  placeOn(r,p,pad);
  r.nextMeteor=Infinity;
  for(let n=0;n<120 && !r.boss;n++)r.step({runner:{move:0}});
  assert.ok(r.boss,'불량 토끼가 등장해야 합니다.');
  return {r,p};
}
function moveTo(r,p,x,y) {
  Object.assign(p,{x,y,vx:0,vy:0});
  const body=r.bodies.get(p.id);
  body.setTranslation({x,y},true); body.setLinvel({x:0,y:0},true);
}
function checkStomp() {
  const {r,p}=stompSetup();
  try {
    const dtick=core.RULES.dt, b=r.boss;
    // (d) 접시 몸통 아래쪽만 닿으면 스턴 없음
    moveTo(r,p,b.x,b.y-.2-core.RULES.halfHeight+.1);
    r.step({runner:{move:0}});
    assert.notEqual(r.boss.action,'stunned','접시 부분 접촉은 스턴이면 안 됩니다.');
    assert.equal(r.snapshot().events.filter(e=>e.type==='bossStun').length,0);
    // (b) 예고 중인 ufoBolt가 있는 상태에서 (a) 머리 접촉
    r.nextBolt=0;
    for(let n=0;n<10 && !r.hazards.some(h=>h.kind==='ufoBolt');n++){moveTo(r,p,b.x+3,b.y-1.5);r.step({runner:{move:0}});}
    assert.ok(r.hazards.some(h=>h.kind==='ufoBolt'&&h.phase==='warning'),'예고 중인 탄이 필요합니다.');
    moveTo(r,p,r.boss.x,r.boss.y+.45);
    r.step({runner:{move:0}});
    const s=r.snapshot(), t0=s.time;
    assert.equal(s.boss.action,'stunned');
    assert.deepEqual(JSON.parse(JSON.stringify(s.boss)),s.boss);
    assert.ok(Math.abs(s.boss.stunUntil-t0-1)<1e-8);
    assert.ok(!s.hazards.some(h=>h.kind==='ufoBolt'&&h.phase==='warning'),'예고 중 탄은 취소돼야 합니다.');
    assert.ok(r.nextBolt>=s.boss.stunUntil+.6-1e-8);
    // (e) 이벤트 1회
    assert.equal(s.events.filter(e=>e.type==='bossStun').length,1);
    assert.equal(s.events.find(e=>e.type==='bossStun').from,'runner');
    // (a) 스턴 중 x·y 불변, 1초(±1틱) 뒤 해제. (c) 면역 동안 계속 머리에 붙어도 재스턴 없음
    const fx=s.boss.x, fy=s.boss.y, until=s.boss.stunUntil;
    let released=null, restunAt=null;
    for(let n=0;n<130;n++){
      moveTo(r,p,r.boss.x,r.boss.y+.45);
      r.step({runner:{move:0}});
      const q=r.snapshot();
      if(q.time<until-1e-9){assert.equal(q.boss.x,fx);assert.equal(q.boss.y,fy);assert.equal(q.boss.action,'stunned');}
      else if(!released && q.boss.action!=='stunned')released=q.time;
      if(released && !restunAt && q.boss.action==='stunned')restunAt=q.time;
      if(restunAt)break;
    }
    assert.ok(released && Math.abs(released-t0-1)<=dtick+1e-8,'1초(±1틱) 뒤 스턴이 풀려야 합니다.');
    assert.ok(restunAt,'면역 이후에는 다시 스턴돼야 합니다.');
    assert.ok(restunAt-until>=1.5-1e-8 && restunAt-until<=1.5+2*dtick,'재스턴은 해제 후 1.5초 면역 뒤여야 합니다.');
    assert.equal(r.snapshot().events.filter(e=>e.type==='bossStun').length,2);
    return {stunSeconds:1,immunitySeconds:1.5,releasedAfter:rounded(released-t0),restunGap:rounded(restunAt-until)};
  } finally {r.dispose();}
}

// 조준 전 하강·돌진·머리 밟기: 실제 물리 스텝과 점프 입력으로 확인한다.
// 위쪽 철골이 머리를 막는 자리에서는 점프가 짧아지므로 발판 위 가로 위치(xo)를 바꿔 가며 시험한다.
const offsets=[0,-1.5,1.5,-3,3,-4.5,4.5,-6,6].map(v=>v);
function arena(gameSeed,xo=0) {
  const r=core.createRace(gameSeed,tester,'race'), p=r.players[0];
  const pad=r.map.platforms.find(v=>v.y>=r.bossY && v.w>=17);
  placeOn(r,p,pad);
  if(xo)moveTo(r,p,p.x+xo,p.y);
  r.nextMeteor=r.nextItem=r.nextHazard=Infinity;
  return {r,p,pad};
}
const idle={runner:{move:0}};
function descendTry(xo) {
  const {r,p}=arena(seed,xo);
  try {
    let aimed=null, sawDescend=false;
    for(let n=0;n<200 && !aimed;n++){
      r.step(idle);
      const b=r.boss;
      if(b?.action==='descend')sawDescend=true;
      const h=r.hazards.find(v=>v.kind==='ufoBolt');
      if(h)aimed={h:{...h},boss:{...b},frontY:p.y};
    }
    assert.ok(sawDescend && aimed,'하강 뒤 조준해야 합니다.');
    assert.equal(aimed.h.startX,aimed.boss.x,'탄환 출발점 x가 보스 위치와 같아야 합니다.');
    assert.equal(aimed.h.startY,aimed.boss.y-.3,'탄환 출발점 y가 보스 위치와 같아야 합니다.');
    assert.ok(Math.abs(aimed.boss.y-(aimed.frontY+core.RULES.bossDescendDrop))<.05,'조준 고도는 선두 +2.0m여야 합니다.');
    // 조준 중 정지. 보스 아래 발판에서 기본 점프(사탕 없음)로 머리를 밟는다(보스 x만 플레이어 위로 맞춘다).
    r.boss.x=p.x;
    const y0=r.boss.y,y1=p.y;let stunned=false,peak=0,jumped=null;
    assert.equal(p.springUntil,0);
    for(let n=0;n<15 && !stunned;n++){ // 조준 0.55초(약 16.5틱) 안에 밟아야 한다
      assert.equal(r.boss.action,'aim');assert.equal(r.boss.y,y0);
      r.step({runner:{move:0,jump:n===0}});
      if(n===0)jumped=r.time;
      peak=Math.max(peak,p.y-y1);
      stunned=r.boss.action==='stunned';
    }
    return {stunned,peak,aimed,afterJump:r.time-jumped,warningCancelled:!r.hazards.some(h=>h.kind==='ufoBolt'&&h.phase==='warning')};
  } finally {r.dispose();}
}
function checkDescend() {
  let last;
  for(const xo of offsets){
    last=descendTry(xo);
    if(last.stunned)break;
    assert.ok(last.peak<2.2,'스턴이 안 났다면 위쪽 철골이 점프를 막은 경우여야 합니다. 상승 '+last.peak);
  }
  assert.ok(last.stunned,'하강한 머리를 기본 점프로 밟으면 스턴돼야 합니다.');
  assert.ok(last.warningCancelled,'스턴 시 예고 탄 취소');
  const {aimed}=last;
  return {aimAltitudeAboveFront:rounded(aimed.boss.y-aimed.frontY),originMatchesBoss:true,stompAfterJump:rounded(last.afterJump),peakRise:rounded(last.peak)};
}
function firstAttack(gameSeed) {
  const {r}=arena(gameSeed);
  try {
    for(let n=0;n<240;n++){
      r.step(idle);
      const a=r.boss?.action;
      if(a==='windup'||a==='descend')return a;
    }
    return null;
  } finally {r.dispose();}
}
function ramScenario(gameSeed,{jumpDist=null,leadTicks=null,shield=false,xo=0}={}) {
  const {r,p,pad}=arena(gameSeed,xo);
  try {
    if(shield)r.items.push({id:++r.serial,kind:'shield',x:p.x,y:p.y,pad:pad.id,until:12});
    const x0=p.x, y0=p.y, seen=new Map(), trace=[];
    let jumped=false, peak=0, stunAt=null, chargeSeen=false, done=false, ramHitsAfterStun=0;
    for(let n=0;n<600 && !done;n++){
      const b=r.boss;
      const lead=leadTicks!=null && !jumped && b?.action==='charge' && Math.sign(p.x-b.x)===b.ramDir && Math.abs(p.x-b.x)<=leadTicks*core.RULES.bossChargeSpeed*core.RULES.dt*1+1e-9;
      const jump=lead || jumpDist!=null && !jumped && b?.action==='charge' && Math.sign(p.x-b.x)===b.ramDir && Math.abs(p.x-b.x)<=jumpDist;
      if(jump)jumped=true;
      r.step({runner:{move:0,jump}});
      peak=Math.max(peak,p.y-y0);
      const q=r.boss;
      if(!q)continue;
      if(trace[trace.length-1]!==q?.action)trace.push(q?.action);
      if(q.action==='charge')chargeSeen=true;
      for(const e of r.events)if((e.type==='hazard'||e.type==='shieldBlock'||e.type==='bossStun')&&!seen.has(e.id))seen.set(e.id,e);
      const evs=[...seen.values()];
      if(evs.some(e=>e.type==='bossStun')){stunAt??=r.time;}
      if(stunAt!==null && r.time>stunAt+.5)done=true;
      if(chargeSeen && q.action==='patrol')done=true;
    }
    const evs=[...seen.values()];
    const stun=evs.find(e=>e.type==='bossStun');
    return {peak,chargeSeen,trace,hits:evs.filter(e=>e.type==='hazard'&&e.kind==='ram'),
      blocks:evs.filter(e=>e.type==='shieldBlock'&&e.kind==='ram'),stuns:evs.filter(e=>e.type==='bossStun').length,
      displaced:rounded(p.x-x0),shieldCharges:p.shieldCharges,from:evs.find(e=>e.kind==='ram')?.from??null,stunFrom:stun?.from??null};
  } finally {r.dispose();}
}
function checkRam() {
  let ramSeed=null;
  for(let g=1;g<=80 && ramSeed===null;g++)if(firstAttack(g)==='windup')ramSeed=g;
  assert.ok(ramSeed!==null,'첫 공격이 돌진인 시드를 찾아야 합니다.');
  const stand=ramScenario(ramSeed);
  assert.ok(stand.chargeSeen && stand.trace.includes('windup'));
  assert.equal(stand.hits.length,1,'정지 피격은 hazard 이벤트 1회');
  assert.equal(stand.hits[0].from,'red-rabbit');
  assert.ok(Math.abs(stand.displaced)>.35,'돌진에 맞으면 밀려야 합니다.');
  assert.equal(stand.stuns,0);
  const guard=ramScenario(ramSeed,{shield:true});
  assert.equal(guard.blocks.length,1,'방울 차단 1회');
  assert.equal(guard.hits.length,0);
  assert.equal(guard.shieldCharges,0,'방울 1회 소모');
  assert.ok(Math.abs(guard.displaced)<.2,'방울이 막으면 밀리지 않습니다.');
  let high=null,openXo=0;
  for(const xo of offsets){
    const t=ramScenario(ramSeed,{jumpDist:4,xo});
    if(t.peak>=2.2){high=t;openXo=xo;break;}
  }
  assert.ok(high,'철골이 없는 자리에서 높이 뛸 수 있어야 합니다.');
  assert.equal(high.hits.length,0,'높이 뛰면 피격 0');
  assert.equal(high.stuns,0,'머리 위를 넘으면 스턴도 아님');
  // 돌진이 닿기 직전 0.05~0.25초 사이 어느 틱에 점프해도 스턴돼야 한다. 점프 시점(도달까지 남은 시간)을 틱 단위로 훑는다.
  const okTicks=[];
  for(let k=1;k<=12;k++){
    const t=ramScenario(ramSeed,{leadTicks:k,xo:openXo});
    if(process.env.DBG)console.log(k,t.stuns,t.hits.length,t.peak,t.chargeSeen);
    if(t.stuns===1&&t.hits.length===0)okTicks.push(k);
  }
  if(process.env.DBG)console.log('okTicks',okTicks);
  for(let k=4;k<=6;k++)assert.ok(okTicks.includes(k),'도달 '+(k/30).toFixed(2)+'초 전 점프는 스턴이어야 합니다.');
  assert.ok(!okTicks.some(k=>k>6),'일찍 뛰어 머리 위를 넘으면 스턴이 아니라 회피입니다.');
  const stomp=ramScenario(ramSeed,{leadTicks:4,xo:openXo}), dist=okTicks.length;
  assert.ok(stomp,'살짝 뛰어 머리를 밟으면 스턴돼야 합니다.');
  assert.equal(stomp.hits.length,0);
  assert.equal(stomp.stunFrom,'runner');
  assert.ok(stomp.trace.includes('stunned') && !stomp.trace.slice(stomp.trace.indexOf('stunned')).includes('charge'),'스턴 뒤 돌진이 이어지면 안 됩니다.');
  // 연속 돌진 금지 + 같은 시드 재현
  const sequence=()=>{
    const {r,p}=arena(seed);
    try {
      const x=p.x,y=p.y,attacks=[];let prev='patrol';
      for(let n=0;n<7200;n++){
        moveTo(r,p,x,y);
        r.step(idle);
        const a=r.boss?.action;
        if(a!==prev&&(a==='windup'||a==='descend'))attacks.push(a);
        prev=a;
      }
      return attacks;
    } finally {r.dispose();}
  };
  const attacks=sequence();
  assert.ok(attacks.includes('windup') && attacks.includes('descend'));
  assert.ok(!attacks.some((a,i)=>a==='windup'&&attacks[i-1]==='windup'),'돌진이 연속되면 안 됩니다.');
  assert.deepEqual(attacks,sequence(),'같은 시드·입력은 같은 공격 순서를 내야 합니다.');
  assert.deepEqual(ramScenario(ramSeed),stand,'돌진 결과가 재현돼야 합니다.');
  return {ramSeed,stompWindowSeconds:rounded(okTicks.length/30),stompLeadTicks:okTicks,standDisplacement:stand.displaced,attacks:attacks.length,rams:attacks.filter(a=>a==='windup').length};
}

// 유성우 기준 토끼의 순위 구간 비중과 비선두 보호 방울 비율을 표본으로 확인한다(시드 고정 다회 표본).
// 무한: 선두/중간/후미 = showerLead/showerMid/나머지. 대전·연습: 선두 raceMeteorLead + 균등 몫(8명이면 0.65+0.35/8).
function checkShowerLeadAndShield(mode) {
  const rank = [];
  const r = core.createRace(901, Array.from({length:8},(_,i)=>({id:'p'+i,name:'시험'+i,color:'#f6a4b8'})), mode);
  try {
    const tops = r.players.map((p,i) => (p.y = 100 + i*10, p.y));
    const eligible = r.players;
    const n = 4000, counts = {lead:0, mid:0, rest:0};
    for (let k = 0; k < n; k++) {
      r.hazards.length = 0;
      r.meteorShower(eligible, core.RULES.showerCount);
      const base = r.hazards[0].startY - core.RULES.showerRise;
      const index = tops.findIndex(y => Math.abs(y - base) < 1e-6);
      assert.ok(index >= 0);
      counts[index === 7 ? 'lead' : index >= 3 ? 'mid' : 'rest']++;
    }
    const share = {lead: counts.lead/n, mid: counts.mid/n, rest: counts.rest/n};
    const R = core.RULES;
    if (mode === 'endless') {
      assert.ok(Math.abs(share.lead - R.showerLead) < .03, '무한 유성우 선두 비중 ' + share.lead);
      assert.ok(Math.abs(share.mid - R.showerMid) < .03, '무한 유성우 중간 비중 ' + share.mid);
    } else {
      assert.ok(Math.abs(share.lead - (R.raceMeteorLead + (1-R.raceMeteorLead)/8)) < .03, '대전 유성우 선두 비중(변경 없음) ' + share.lead);
    }
    // 보호 방울: 생존자가 한 명이면 대상은 늘 선두(방울 1-itemSpringChance), 여러 명이면 선두가 아닌 대상이 대부분이라 +itemOffLeadShield만큼 높다.
    const shieldShare = live => {
      for (const p of r.players) p.alive = false;
      live.forEach(p => { p.alive = true; });
      r.items.length = 0;
      const m = 4000;
      for (let k = 0; k < m; k++) { r.items.length = 0; r.spawn('item'); }
      let shield = 0;
      for (let k = 0; k < m; k++) { r.items.length = 0; r.spawn('item'); if (r.items[0].kind === 'shield') shield++; }
      return shield / m;
    };
    const exponent = mode === 'endless' ? R.endlessItemExp : 1.8;
    const offLead = 1 - (1 - Math.pow(7/8, 1/exponent)); // 8명 중 선두가 뽑힐 확률의 여집합
    const solo = shieldShare([r.players[7]]);
    const crowd = shieldShare(r.players);
    assert.ok(Math.abs(solo - (1 - R.itemSpringChance)) < .03, '선두만 있을 때 방울 비율 ' + solo);
    assert.ok(Math.abs(crowd - (1 - R.itemSpringChance + R.itemOffLeadShield * offLead)) < .03, '8명일 때 방울 비율 ' + crowd);
    return {mode, meteorBaseShare: share, shieldShareLeadOnly: solo, shieldShareEightPlayers: crowd};
  } finally { r.dispose(); }
}

(async()=>{
  await RAPIER.init();
  const cases=[],shower=[],showerCases=[];
  for(const mode of ['race','practice']){
    checkBelow(mode);
    for(const move of ['stand','dodge','shield'])cases.push(trial(mode,'ufoBolt',move));
    shower.push(showerShape(mode),showerIgnoresX(mode));
    for(const move of ['stand','dodge','shield','once'])showerCases.push(showerTrial(mode,move));
  }
  assert.deepEqual(showerCases[0],showerTrial('race','stand'),'같은 시드·입력은 같은 유성우 궤적과 피격 결과를 내야 합니다.');
  const other=showerShape('race'),another=(()=>{const {r}=showerArena('race',28);try{return awaitShower(r);}finally{r.dispose();}})();
  assert.notEqual(another[0].startX,(()=>{const {r}=showerArena('race',seed);try{return awaitShower(r)[0].startX;}finally{r.dispose();}})(),'다른 시드에서는 유성우 경로가 달라져야 합니다.');
  const stomp=checkStomp();
  const descend=checkDescend(), ram=checkRam();
  const distribution=['race','endless'].map(checkShowerLeadAndShield);
  const report={seed,lowerZoneSafe:true,deterministic:true,cases,shower,showerCases,stomp,descend,ram,distribution};
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
  console.log('연습·대전 UFO 탄 정지 피격·좌우 회피·보호 방울(예고 0.55초), 유성우(예고 0.7초·6줄·줄마다 1~3개·같은 방향·x 무관·피격·회피·방울·1회 피격), 하층 부재, 시드 재현 통과',JSON.stringify({cases,showerCases}));
})().catch(error=>{console.error(error);process.exitCode=1;});
