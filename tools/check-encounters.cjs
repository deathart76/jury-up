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

function trial(mode,kind,response,gameSeed=seed) {
  const r=core.createRace(gameSeed,tester,mode);
  try {
    const p=r.players[0], meteor=kind==='meteor', threshold=meteor?r.meteorY:r.bossY;
    const pad=r.map.platforms.find(s=>s.y>=threshold && s.w>=17);
    assert.ok(pad,'떨어짐과 횡밀림을 구분할 넓은 실제 발판이 필요합니다.');
    placeOn(r,p,pad);
    if (!meteor) r.nextMeteor=Infinity; // UFO 공격을 유성의 선행 밀침에서 분리한다.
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
        if(!meteor){
          assert.equal(s.boss.action,'aim');
          assert.equal(s.boss.targetId,p.id);
          assert.equal(s.boss.fireAt,h.activeAt);
        }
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
    assert.ok(warningCount>=25);
    assert.ok(Math.abs(warn.activeAt-warn.born-(meteor?1:.95))<1e-8);
    if(meteor)assert.equal(r.boss,null);
    else {
      assert.ok(Math.abs(firstPatrol.x-lastPatrol.x)>1.5,'정식 발사 전 UFO가 실제 순찰해야 합니다.');
      assert.equal(r.boss.action,'patrol');
    }
    if(response==='dodge'){
      assert.equal(hit,undefined,'조준을 보고 옆으로 이동하면 피해야 합니다.');
      assert.ok(Math.abs(afterHitX-initialX)>2);
      assert.equal(p.windUntil||0,0);
    }else if(response==='shield'){
      assert.equal(hit?.type,'shieldBlock');
      assert.equal(p.shieldCharges,1,'같은 별 한 개는 방울 하나만 소비해야 합니다.');
      assert.ok(p.shieldUntil>r.time);
      assert.equal(p.windUntil||0,0);
    }else{
      assert.equal(hit?.type,'hazard');
      assert.equal(hit.from,meteor?null:'red-rabbit');
      assert.ok(Math.abs(afterHitX-initialX)>.35,'피격 뒤 실제 몸이 옆으로 밀려야 합니다.');
      assert.equal(p.stunUntil,0,'맵 투사체는 조작을 봉쇄하지 않습니다.');
    }
    return {mode,kind,response,seed:gameSeed,level:pad.level,surfaceY:rounded(pad.y),
      warningAt:rounded(warn.born),activeAt:rounded(warn.activeAt),origin:[rounded(warn.startX),rounded(warn.startY)],
      lockedTarget:[rounded(warn.targetX),rounded(warn.targetY)],firstFlight:[rounded(flight.x),rounded(flight.y)],
      patrolTravelM:firstPatrol?rounded(Math.abs(lastPatrol.x-firstPatrol.x)):null,
      event:hit?.type||null,hitAt:hit?rounded(hit.t):null,displacementM:rounded(afterHitX-initialX)};
  }finally{r.dispose();}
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
    for(let n=0;n<28 && !stunned;n++){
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

(async()=>{
  await RAPIER.init();
  const cases=[];
  for(const mode of ['race','practice']){
    checkBelow(mode);
    for(const kind of ['meteor','ufoBolt'])for(const move of ['stand','dodge','shield'])cases.push(trial(mode,kind,move));
  }
  assert.deepEqual(cases[0],trial('race','meteor','stand'),'같은 시드·입력은 같은 유성 궤적과 피격 결과를 내야 합니다.');
  const other=trial('race','meteor','stand',28);
  assert.notEqual(other.origin[0],cases[0].origin[0],'다른 시드에서 유성의 진입 방향이 달라져야 합니다.');
  const stomp=checkStomp();
  const descend=checkDescend(), ram=checkRam();
  const report={seed,lowerZoneSafe:true,deterministic:true,cases,stomp,descend,ram};
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
  console.log('연습·대전 유성/UFO 정지 피격·좌우 회피·보호 방울, 하층 부재, 시드 재현 통과',JSON.stringify(cases));
})().catch(error=>{console.error(error);process.exitCode=1;});
