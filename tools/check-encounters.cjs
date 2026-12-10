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
  const report={seed,lowerZoneSafe:true,deterministic:true,cases};
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
  console.log('연습·대전 유성/UFO 정지 피격·좌우 회피·보호 방울, 하층 부재, 시드 재현 통과',JSON.stringify(cases));
})().catch(error=>{console.error(error);process.exitCode=1;});
