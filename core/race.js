(function (root) {
  'use strict';

  const RULES = Object.freeze({
    dt: 1 / 30, gravity: 24, jump: 10.8, speed: 7.5, acceleration: 46,
    halfWidth: 0.385, halfHeight: 0.44, stun: 0.25, immunity: 3,
    cooldown: 7, warning: 2, limit: 300, floors: 344, spacing: 1.57,
    springStackLimit: 4, springStackBonus: 0.5,
    bossStun: 1, bossStunImmunity: 1.5, bossBoltDelay: 0.6,
    bossHeadX: 0.32, bossHeadBottom: 0.13, bossHeadTop: 0.75,
    bossDescendDrop: 2.0, bossDescendSpeed: 5, bossRamChance: 0.3, bossRamSpeed: 6, bossRamWindup: 0.8, bossChargeSpeed: 9,
    bossRamBodyDrop: 0.1, bossHullX: 0.58, bossHullBottom: 0.26, bossHullTop: 0.10
  });
  const { dt, halfHeight, halfWidth } = RULES;
  const physicsSubsteps=3;
  const empty = Object.freeze({});
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let n = Math.imul(state ^ state >>> 15, state | 1);
      n ^= n + Math.imul(n ^ n >>> 7, n | 61);
      return ((n ^ n >>> 14) >>> 0) / 4294967296;
    };
  }

  function platformX(p, t, climax) {
    if (p.kind === 'start' || p.kind === 'goal') return p.x;
    const movement = p.amplitude * Math.sin(p.phase + t * 1.45);
    const tremor = climax ? 0.17 * Math.sin(p.phase + t * 3.8) : 0;
    return p.x + movement + tremor;
  }

  const COURSES = {
    race: {floors: 344, limit: 300},
    practice: {floors: 110, limit: 150}
  };

  function barrierX(b, time) {
    return b.x + b.amplitude * Math.sin(b.phase + time * 1.85);
  }

  function levelAtY(map,y) {
    if(y<0)return -1;
    const heights=map.levelYs,last=heights.length-1;
    if(y>=heights[last])return last;
    let level=map.meterRows[Math.floor(y)];
    while(level<last && heights[level+1]<=y)level++;
    return level;
  }

  function indexHeights(heights) {
    const meters=[], top=Math.ceil(heights[heights.length-1]);
    let level=0;
    for(let meter=0;meter<=top;meter++){
      while(level+1<heights.length && heights[level+1]<=meter)level++;
      meters.push(level);
    }
    return meters;
  }

  function groupBarriers(map) {
    const rows = map.levels.map(() => []);
    for (const b of map.barriers) {
      // 장벽의 전체 높이를 색인한다. 두꺼운 기둥도 위·아래층에서 검사한다.
      const low = Math.max(0, levelAtY(map,b.y-b.h/2));
      const high = Math.min(rows.length-1, levelAtY(map,b.y+b.h/2));
      for(let l=low;l<=high;l++) rows[l].push(b);
    }
    return rows;
  }

  function gatePlan(floors, mode, rng) {
    const gates = new Map();
    let group = 0;
    for(let base=6; base<floors-4;) {
      const progress=base/floors;
      const count=progress<0.34 ? 1 : progress<0.75 ? 2 : 3;
      const facing=rng()<0.5 ? -1 : 1;
      for(let k=0;k<count && base+4*k<floors-3;k++) {
        gates.set(base+4*k,{dir:facing*(k%2?-1:1),stage:progress,group});
      }
      group++;
      base += (mode==='practice' ? 17 : 23) + Math.floor(rng()*6);
    }
    return gates;
  }

  function buildGate(map, gate, level, rng) {
    const base=map.levels[level][0], row=map.levels[level+1];
    const late=gate.stage>0.75;
    const width=gate.stage<0.16?4.0:late?2.45:3.15;
    const secondWidth=gate.stage<.16?width+.5:width*.72;
    const lanes=[{x:-5.35*gate.dir,w:width},{x:1.9*gate.dir,w:secondWidth}];
    const phase=rng()*2*Math.PI, y=base.y+1.29, h=0.28;
    function add(kind,x,w,amplitude=0) {
      map.barriers.push({id:map.barriers.length,level,kind,x,y,w,h,amplitude,phase,collapseAt:base.collapseAt});
    }
    // 넓은 하부 발판에서 걸어서 두 개구 중 하나를 고를 수 있다.
    Object.assign(base,{x:0,w:18,kind:'wafer',amplitude:0});
    lanes.forEach((lane,i)=>Object.assign(row[i],{
      x:lane.x,w:lane.w+0.35,kind:'cloud',amplitude:0
    }));
    const ordered=[...lanes].sort((a,b)=>a.x-b.x);
    let left=-12.5;
    for(const lane of ordered) {
      const right=lane.x-lane.w/2;
      add('wafer',(left+right)/2,right-left);
      left=lane.x+lane.w/2;
    }
    add('wafer',(left+12.5)/2,12.5-left);
  }

  // 왕복문은 고정 철골 군 사이의 빈 층에 놓는다. 한쪽 착지대까지의 점프만 가로지른다.
  function addShutterCrossings(map,gates) {
    const fixed=[...gates.keys()],crossings=[];
    let previous=-Infinity;
    for(let i=1;i<fixed.length;i++){
      const left=fixed[i-1],right=fixed[i],level=Math.floor((left+right)/2);
      if(right-left<13 || level-previous<(map.mode==='practice'?26:49))continue;
      previous=level;
      const direction=gates.get(left).dir,base=map.levels[level][0],row=map.levels[level+1];
      const target=row[0],side=row[1] || {...target};
      const routeX=direction*2.85;
      Object.assign(base,{x:0,w:12.4,kind:'cloud',role:'shutter-launch',amplitude:0});
      Object.assign(target,{x:routeX,w:3.35,kind:'cloud',role:'shutter-landing',amplitude:0});
      Object.assign(side,{x:-direction*4.15,w:3.10,kind:'cloud',role:'fork',amplitude:0});
      map.levels[level]=[base];
      map.levels[level+1]=[target,side];
      const b={id:map.barriers.length,level,kind:'shutter',role:'shutter-crossing',routeX,
        x:routeX+direction*.40,y:target.y+.65,w:crossings.length?2.12:1.8,h:.30,
        amplitude:2.45,phase:target.phase,collapseAt:base.collapseAt};
      map.barriers.push(b);
      crossings.push({b,base,target});
    }
    map.platforms=map.levels.flat();
    map.platforms.forEach((p,id)=>p.id=id);
    for(const {b,base,target} of crossings){b.fromPad=base.id;b.toPad=target.id;}
  }

  // 정지 궤도 증명에서는 발판·문짝이 움직이는 양 극단과 토끼의 몸통 여유를 모두 차감한다.
  function nearestColumn(left,right,position,occupied) {
    let best;
    function consider(lo,hi) {
      if(hi-lo<0.025)return;
      const x=clamp(position,lo+0.01,hi-0.01);
      if(best===undefined||Math.abs(x-position)<Math.abs(best-position))best=x;
    }
    for(const [a,b] of occupied) {
      if(b<=left)continue;
      consider(left,Math.min(right,a));
      left=Math.max(left,b);
      if(left>=right)break;
    }
    consider(left,right);
    return best;
  }

  // 정지 출발·정지 착지까지 가속과 제동을 모두 포함한다.
  function travelSeconds(distance) {
    if(distance<0.01)return 0;
    const cruiseDistance=RULES.speed**2/RULES.acceleration;
    return distance<cruiseDistance ? 2*Math.sqrt(distance/RULES.acceleration) :
      distance/RULES.speed+RULES.speed/RULES.acceleration;
  }

  function validateMap(map, route) {
    if(!map?.levels?.length || !Array.isArray(map.barriers) || !Array.isArray(map.levelYs) ||
       map.levels.some((row,i)=>!row?.length || row[0].y!==map.levelYs[i]))return false;
    const rows=groupBarriers(map), normal=RULES.jump, gravity=RULES.gravity;
    const arrivalTicks=new Float64Array(map.platforms.length).fill(Infinity);
    const landingX=new Float64Array(map.platforms.length), edges=route ? [] : null;
    for(const p of map.levels[0])if(p.kind==='start')arrivalTicks[p.id]=0;
    if(route)route.length=0;

    // 접지 틱마다 실제로 낼 수 있는 속도만 열거한다. 완충 이후에는 같은 속도가 유지된다.
    const launches=[{velocity:normal,minimumTicks:1}];
    const full=normal+chargeBonus(36,2,map.mode);
    for(let ticks=1;launches.at(-1).velocity<full;ticks++){
      const velocity=normal+chargeBonus(36,ticks*dt,map.mode);
      if(velocity!==launches.at(-1).velocity)launches.push({velocity,minimumTicks:ticks});
    }
    function columns(from,to) {
      const occupied=[];
      for(let l=Math.max(0,levelAtY(map,from));l<=levelAtY(map,to);l++){
        for(const b of rows[l]){
          if(b.y+b.h/2<from || b.y-b.h/2>to)continue;
          const radius=b.w/2+b.amplitude+halfWidth+0.07;
          occupied.push([b.x-radius,b.x+radius]);
        }
      }
      return occupied.sort((a,b)=>a[0]-b[0]);
    }
    function fallAfterBump(effective,ceiling,landing) {
      const up=(effective-Math.sqrt(effective**2-2*gravity*ceiling))/gravity;
      const loss=gravity*dt/6;
      const down=(Math.sqrt(loss**2+2*gravity*(ceiling-landing-.018))-loss)/gravity;
      return Math.ceil(up/dt)+Math.ceil(down/dt);
    }
    function departure(arrived,distance,minimumTicks,velocity) {
      const walkingTicks=Math.ceil(travelSeconds(distance)/dt)+1;
      let contactTicks=Math.max(walkingTicks,minimumTicks);
      if(velocity>normal)contactTicks=Math.max(contactTicks,Math.floor(35/dt)+1-arrived);
      const launchTick=arrived+contactTicks;
      const actual=normal+chargeBonus(launchTick*dt,contactTicks*dt,map.mode);
      return Math.abs(actual-velocity)<1e-8 ? {walkingTicks,contactTicks,launchTick,velocity:actual} : null;
    }
    function resetUnderBeam(prev,x0,takeoff,arrived) {
      if(prev.w<18)return null;
      let closest, resetX;
      for(const b of rows[prev.level]){
        if(b.level!==prev.level || b.amplitude)continue;
        const inside=b.w/2+halfWidth-.12;
        const x=clamp(takeoff,b.x-inside,b.x+inside);
        if(Math.abs(x)>prev.w/2-halfWidth-.17 || closest && Math.abs(x-takeoff)>=Math.abs(resetX-takeoff))continue;
        closest=b;resetX=x;
      }
      if(!closest)return null;
      const walkingTicks=Math.ceil(travelSeconds(Math.abs(x0-resetX))/dt)+1;
      const launchTick=arrived+walkingTicks;
      const velocity=normal+chargeBonus(launchTick*dt,walkingTicks*dt,map.mode);
      const effective=velocity-gravity*dt/6;
      const height=closest.y-closest.h/2-2*halfHeight-prev.y;
      if(height<=.018 || velocity**2/(2*gravity)<=height+.1)return null;
      const flightTicks=fallAfterBump(effective,height,0);
      if((launchTick+flightTicks)*dt>=Math.min(closest.collapseAt,prev.collapseAt))return null;
      return {x:resetX,walkingTicks,launchTick,flightTicks,velocity};
    }
    for(let i=0;i<map.levels.length-1;i++){
      const prevRow=map.levels[i],low=map.levelYs[i];
      for(const {velocity,minimumTicks} of launches){
        // Rapier는 한 물리 틱을 세 하위 단계로 적분한다. 그 정점 아래에서 가장 높은 층만 착지 후보로 삼는다.
        const effective=velocity-gravity*dt/6, peak=effective**2/(2*gravity);
        const j=levelAtY(map,low+peak+.035);
        if(j<=i)continue;
        const nextRow=map.levels[j],rise=map.levelYs[j]-low;
        if(rise+.12>=peak)continue;
        const catchHeight=rise+(nextRow[0].kind==='goal'?0:.018);
        const flight=(effective+Math.sqrt(effective**2-2*gravity*catchHeight))/gravity;
        const flightTicks=Math.ceil(flight/dt);
        const staging=nextRow.length===1 && nextRow[0].w>=18;
        const clearance=staging ? map.levelYs[j]+2*halfHeight+.06 : low+peak+2*halfHeight+.015;
        const occupied=columns(low,clearance);
        for(const prev of prevRow){
          const arrived=arrivalTicks[prev.id];
          if(!Number.isFinite(arrived))continue;
          for(const next of nextRow){
            const margin=halfWidth+0.17+0.065;
            const prevRadius=prev.w/2-prev.amplitude-margin,nextRadius=next.w/2-next.amplitude-margin;
            if(prevRadius<=0 || nextRadius<=0)continue;
            const x0=landingX[prev.id];
            let land,takeoff;
            if(occupied.length){
              land=nearestColumn(Math.max(prev.x-prevRadius,next.x-nextRadius),
                Math.min(prev.x+prevRadius,next.x+nextRadius),x0,occupied);
              if(land===undefined)continue;
              takeoff=land;
            }else{
              land=clamp(x0,next.x-nextRadius,next.x+nextRadius);
              takeoff=clamp(land,prev.x-prevRadius,prev.x+prevRadius);
              if(travelSeconds(Math.abs(land-takeoff))+2*dt>flight)continue;
            }
            // 이동과 대기 모두 접지 시간이다. 충전 개시 시각을 기다렸다면 그 틱도 포함한다.
            let launch=departure(arrived,Math.abs(x0-takeoff),minimumTicks,velocity),reset=null;
            if(!launch){
              // 넓은 관문에서는 낮은 고정 천장을 한 번 치고 같은 데크에 돌아와 접지를 새로 시작할 수 있다.
              reset=resetUnderBeam(prev,x0,takeoff,arrived);
              if(!reset)continue;
              launch=departure(reset.launchTick+reset.flightTicks,Math.abs(reset.x-takeoff),minimumTicks,velocity);
              if(!launch)continue;
            }
            let airborne=flightTicks;
            if(staging){
              // 같은 x로 전폭 데크에 진입할 때 그 위 고정 천장에 가장 먼저 닿는 높이를 반영한다.
              if(Math.abs(land-takeoff)>.025)continue;
              const beams=rows[j].filter(b=>b.level===j);
              const roof=beams.find(b=>!b.amplitude && Math.abs(land-b.x)<b.w/2+halfWidth-.06);
              const limit=roof ? roof.y-roof.h/2-2*halfHeight-low : Infinity;
              if(limit<peak){
                if(limit<=rise+.018)continue;
                airborne=fallAfterBump(effective,limit,rise);
              }else if(beams.some(b=>Math.abs(land-b.x)<b.w/2+b.amplitude+halfWidth+.06)){
                // 왕복문 가장자리의 불확실한 충돌 시간은 경로 증명에서 사용하지 않는다.
                continue;
              }
            }
            const arrival=launch.launchTick+airborne;
            if(launch.launchTick*dt>=prev.collapseAt || arrival*dt>=Math.min(next.collapseAt,map.limit) ||
                arrival>=arrivalTicks[next.id])continue;
            arrivalTicks[next.id]=arrival;landingX[next.id]=land;
            if(edges)edges[next.id]={from:prev.id,to:next.id,startX:x0,takeoff,land,...launch,flightTicks:airborne,reset};
          }
        }
      }
    }
    const goal=map.levels.at(-1).find(p=>p.kind==='goal' && Number.isFinite(arrivalTicks[p.id]));
    if(goal && edges){
      for(let edge=edges[goal.id];edge;edge=edges[edge.from])route.push(edge);
      route.reverse();
    }
    return Boolean(goal);
  }

  // 한 구간의 주행선·단차·폭·곁길을 함께 정한다. 좌우 반사와 폭 변주는 시드에 따른다.
  // 각 숫자는 구간 입구에서의 가로 이동, 아래층과의 단차, 발판 폭, 곁길의 수평 오프셋이다.
  const rooms = [
    [[1.8,1.08,4.9,0],[4.7,1.75,3.2,-5.5],[7.7,2.03,2.8,-5.8],[4.5,1.30,5.0,0],[1.0,1.49,3.8,5.8]],
    [[2.8,1.85,3.5,-5.7],[5.7,1.25,2.9,-5.3],[2.8,2.02,3.4,5.4],[-0.9,1.08,5.4,0],[-3.3,1.69,3.4,6.1],[0.1,1.75,3.6,5.4]],
    [[1.2,1.18,6.7,0],[4.2,1.93,3.1,-6.1],[7.2,1.38,2.6,-5.3],[4.5,2.05,3.0,-5.7],[1.0,1.15,5.5,0]],
    [[1.4,1.96,4.4,-6.4],[4.8,1.10,3.3,-5.7],[7.5,1.66,3.0,-6.3],[5.0,1.31,3.8,-6.0],[2.4,2.02,3.1,5.6],[-0.5,1.43,4.5,5.8]],
    [[2.6,1.02,5.0,0],[5.2,1.23,3.3,0],[7.5,1.88,2.6,-5.3],[4.5,2.06,3.0,0],[1.1,1.53,4.4,5.9]]
  ];

  function makeTerrain(seed,mode,rng,attempt) {
    const {floors,limit}=COURSES[mode];
    const platforms=[], levels=[], levelYs=[], barriers=[], gates=gatePlan(floors,mode,rng);
    const mirror=rng()<0.5?-1:1;
    const opening=[
      [0,0,18,'start'],[4.35,1.37,3.35,'perch'],[0.55,1.81,6.2,'catch'],
      [-4.05,1.16,3.05,'perch'],[-0.15,1.99,3.1,'perch'],[3.7,1.4,3.7,'terrace']
    ];
    let room=[],cursor=0,entrance=0,direction=1,lastX=0,y=0,previousRise=0;
    for(let level=0;level<=floors;level++){
      const row=[];levels.push(row);
      const progress=level/floors, end=level===floors;
      const collapseAt=end?limit+20:mode==='practice'?55+level*1.36:36+Math.min(level,56)*.76+Math.max(0,level-56)*1.05;
      let rise, pads=[];
      if(level<opening.length){
        const [offset,step,w,role]=opening[level];
        rise=level ? step+(rng()-.5)*.16 : 0;
        pads=[{x:mirror*(offset+(level?(rng()-.5)*.44:0)),w,role}];
      }else if(end || gates.has(level)){
        rise=1.72+rng()*.36;
        pads=[{x:0,w:end?9.6:18,role:'terrace'}];
        cursor=room.length;
      }else if(gates.has(level-1)){
        rise=1.59+rng()*.33;
        pads=[{x:-5,w:4.6,role:'perch'},{x:2,w:4.9,role:'perch'}];
        lastX=-4.9*gates.get(level-1).dir;
        cursor=room.length;
      }else{
        if(cursor>=room.length){
          room=rooms[Math.floor(rng()*rooms.length)];cursor=0;
          entrance=clamp(lastX,-5.8,5.8);
          direction=entrance>1?-1:entrance< -1?1:rng()<.5?-1:1;
        }
        const [offset,step,width,branch]=room[cursor++];
        const w=width+(rng()-.5)*.45, edge=8.8-w/2;
        rise=step+(rng()-.5)*.19;
        const x=clamp(entrance+direction*offset+(rng()-.5)*.48,-edge,edge);
        pads=[{x,w,role:w>=5?'catch':w>=4?'terrace':'perch'}];
        if(branch){
          const bw=2.65+rng()*1.25,limitX=8.85-bw/2;
          let side=direction*Math.sign(branch);
          if(Math.abs(x+side*Math.abs(branch))>limitX+.7)side=-side;
          const bx=clamp(x+side*Math.abs(branch),-limitX,limitX);
          if(Math.abs(bx-x)>(w+bw)/2+.9)pads.push({x:bx,w:bw,role:'fork'});
        }
      }
      // 보통 홉 한 번에 위쪽 두 선반을 동시에 가로지르지 않도록, 낮은 단차 뒤에는 긴 단차를 놓는다.
      if(level>1)rise=Math.max(rise,2.52-previousRise);
      previousRise=rise;
      y=Math.round((y+rise)*1000)/1000;levelYs.push(y);
      if(!gates.has(level-1))lastX=pads[0].x;
      for(const pad of pads){
        const moving=level>9 && pad.role!=='catch' && !end && !gates.has(level) && !gates.has(level-1) && rng()<(progress<.6?.16:.30);
        const kind=level===0?'start':end?'goal':moving?'moving':level>8 && rng()<.4?'wafer':'cloud';
        const p={id:platforms.length,level,...pad,y,kind,amplitude:moving?.22+.35*rng():0,phase:rng()*2*Math.PI,collapseAt};
        platforms.push(p);row.push(p);
      }
    }
    const map={mode,limit,retries:attempt,seed:seed>>>0,width:18,goalY:y,levelYs,meterRows:indexHeights(levelYs),platforms,levels,barriers};
    for(const [level,gate] of gates)buildGate(map,gate,level,rng);
    addShutterCrossings(map,gates);
    map.barrierRows=groupBarriers(map);
    return map;
  }

  function generateMap(seed, mode='race') {
    mode=mode==='practice'?'practice':'race';
    let rng=random(seed);
    for(let attempt=0;attempt<=16;attempt++){
      if(attempt===16)rng=random(1);
      const map=makeTerrain(seed,mode,rng,attempt);
      if(validateMap(map))return map;
    }
    throw Error('기본 코스의 통과 경로를 검사하지 못했습니다.');
  }

  // 철골은 위로 뛰는 토끼의 머리만 막는다. 착지·옆면·하강 중 접촉은 발판이 아니다.
  function clipBarriers(map,t,oldX,oldY,p) {
    if(!map.barrierRows || p.y<=oldY)return false;
    const from=Math.max(0,levelAtY(map,oldY+halfHeight));
    const to=Math.min(map.barrierRows.length-1,levelAtY(map,p.y+halfHeight));
    let first=Infinity, underside;
    for(let level=from;level<=to;level++)for(const b of map.barrierRows[level]){
      if(t>=b.collapseAt)continue;
      const bottom=b.y-b.h/2-halfHeight;
      if(oldY>bottom+1e-6 || p.y<=bottom)continue;
      const f=Math.max(0,(bottom-oldY)/(p.y-oldY));
      const before=barrierX(b,t-dt),after=barrierX(b,t);
      const dx=oldX+(p.x-oldX)*f-(before+(after-before)*f);
      if(f<first && Math.abs(dx)<b.w/2+halfWidth){first=f;underside=bottom;}
    }
    if(first===Infinity)return false;
    p.y=underside;p.vy=0;p.grounded=false;p.platformId=null;
    return true;
  }

  function chargeBonus(time, contactTime, mode='race') {
    const delay=mode==='practice'?0.28:0.323;
    if(time<=35)return 0;
    const ordinary=Math.min(10,Math.max(0,contactTime-delay)*65);
    const extra=mode==='race'?Math.min(2.8,Math.max(0,contactTime-.472)*48):0;
    return ordinary+extra;
  }

  // 토끼의 발이 갑판 윗면을 하강 통과한 시점에 수평으로도 디뎌야 한다.
  function goalLandingFraction(pad,x0,y0,x1,y1) {
    const top=pad.y+halfHeight;
    if(y1>=y0 || y0<top || y1>top)return Infinity;
    let before=y0;
    for(let i=1;i<=physicsSubsteps;i++){
      const t=i/physicsSubsteps;
      // 틱 양 끝점 사이에서 중력을 적용한 Rapier 하위 단계의 위치를 복원한다.
      const after=y0+(y1-y0)*t+RULES.gravity*dt*dt*t*(1-t)/2;
      if(after<=top && before>=top && before>after){
        const fraction=(i-1+(before-top)/(before-after))/physicsSubsteps;
        const x=x0+(x1-x0)*fraction;
        return Math.abs(x-pad.x)<=pad.w/2+halfWidth*.56 ? fraction : Infinity;
      }
      before=after;
    }
    return Infinity;
  }

  function sideLimit(map,time) {
    return map.width/2 - halfWidth + (time>20 ? 2.5 : 0);
  }

  function horizontal(vx, move, stunned) {
    if (stunned) return vx * 0.96;
    const target = clamp(Number(move) || 0, -1, 1) * RULES.speed;
    const acceleration = target ? RULES.acceleration : 24;
    return vx + clamp(target - vx, -acceleration * dt, acceleration * dt);
  }

  class Race {
    constructor(seed, roster, mode) {
      if (!root.RAPIER) throw Error('Rapier 물리 엔진을 먼저 초기화해 주세요.');
      if (!roster || !roster.length || roster.length > 8 || new Set(roster.map(p => p.id)).size !== roster.length)
        throw Error('서로 다른 참가자 1~8명이 필요합니다.');
      this.map = generateMap(seed,mode);
      this.lastLevel = this.map.levels.length - 1;
      this.rng = random(seed ^ 0x9275463b);
      this.world = new root.RAPIER.World({x: 0, y: -RULES.gravity});
      this.world.timestep = dt;
      this.world.numSolverIterations = physicsSubsteps;
      this.time = this.tick = this.serial = this.lowest = 0;
      this.collapseY = 0;
      this.climax = false;
      this.winner = this.reason = null;
      this.phase = 'racing';
      this.items = []; this.hazards = []; this.shots = []; this.events = [];
      this.encounterRng = random(seed ^ 0xa76391bf);
      this.meteorY = this.map.levelYs[Math.floor(this.lastLevel * .52)];
      this.bossY = this.map.levelYs[Math.floor(this.lastLevel * .88)];
      this.nextMeteor = this.nextBolt = 0;
      this.lastRam = false; this.gap = 4.8; // 직전 공격이 돌진이었는지, 이번 공격 차례의 다음 간격
      this.boss = null;
      this.patrolDirection = this.encounterRng() < .5 ? -1 : 1;
      this.bodies = new Map();
      this.nextItem = 0.65; this.nextHazard = 22;
      const starts = Array.from({length: roster.length}, (_, i) => (i - (roster.length - 1) / 2) * 1.7);
      for (let i = starts.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [starts[i], starts[j]] = [starts[j], starts[i]];
      }
      this.players = roster.map(({id,name,color}, i) => {
        const x = starts[i], y = halfHeight;
        const body = this.world.createRigidBody(root.RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y).lockRotations());
        this.world.createCollider(root.RAPIER.ColliderDesc.roundCuboid(halfWidth - 0.075, halfHeight - 0.075, 0.075)
          .setFriction(0).setRestitution(0).setMass(1), body);
        this.bodies.set(id, body);
        return {id,name,color,x,y,vx:0,vy:0,alive:true,grounded:true,platformId:0,peak:0,peakAt:0,
          stunUntil:0,immuneUntil:0,throwAt:0,contactTime:0,springUntil:0,springPickedAt:0,springJump:14,springStacks:0,shieldUntil:0,shieldCharges:0,outAt:null};
      });
      this.ranks = this.players.map(p => p.id);
    }

    emit(type, from, to, extra) {
      this.events.push(Object.assign({id: ++this.serial, t:this.time, type, from, to}, extra));
      if (this.events.length > 48) this.events.shift();
    }

    launch(p, targetId) {
      if (p.alive || this.time < p.throwAt) return;
      const available = this.players.filter(q => q.alive);
      const q = available.find(q => q.id === targetId) || available.sort((a,b) => b.y - a.y)[0];
      if (!q) return;
      const dir = q.x > 0 ? -1 : 1;
      const x = q.x + dir * 4.8, y = q.y + 0.35;
      this.shots.push({id:++this.serial,from:p.id,to:q.id,x,y,vx:-dir * 7.5,
        vy:clamp(q.vy * 0.10, -1.6, 1.6), until:this.time + 1.65});
      p.throwAt = this.time + RULES.cooldown;
      this.emit('throw',p.id,q.id);
    }

    blockWithShield(p, kind, sourceId, from = null) {
      if (!(p.shieldCharges > 0 && this.time < p.shieldUntil)) return false;
      p.shieldCharges--;
      if (p.shieldCharges === 0) p.shieldUntil = 0;
      this.emit('shieldBlock',from,p.id,{kind,sourceId,remaining:p.shieldCharges});
      return true;
    }

    projectiles() {
      this.shots = this.shots.filter(s => {
        s.x += s.vx * dt; s.y += s.vy * dt;
        const hit = this.players.find(p => p.alive && Math.abs(p.x-s.x) < 0.57 && Math.abs(p.y-s.y) < 0.67);
        if (hit) {
          if (this.time >= hit.immuneUntil && !this.blockWithShield(hit,'shot',s.id,s.from)) {
            hit.stunUntil = this.time + RULES.stun;
            hit.immuneUntil = hit.stunUntil + RULES.immunity;
            this.emit('stun',s.from,hit.id);
          }
          return false;
        }
        return this.time < s.until;
      });
    }

    spawn(kind) {
      const live = this.players.filter(p => p.alive).sort((a,b) => a.y - b.y);
      if (!live.length) return;
      const item = kind === 'item', r = this.rng();
      const quantile = item ? r ** 1.8 : 1 - r ** 1.8;
      const p = live[Math.min(live.length - 1, Math.floor(quantile * live.length))];
      const level = clamp(levelAtY(this.map,p.y-halfHeight) + 1 + Math.floor(this.rng()*2), this.lowest, this.lastLevel - 1);
      const row = this.map.levels[level];
      let pad = row.reduce((a,b) => Math.abs(a.x-p.x) < Math.abs(b.x-p.x) ? a : b);
      if (this.rng() < 0.22) pad = row[Math.floor(this.rng()*row.length)];
      const id = ++this.serial;
      const x = platformX(pad,this.time,this.climax);
      if (item) {
        this.items.push({id,x,y:pad.y+0.7,kind:this.rng()<0.68?'spring':'shield',until:this.time+8,pad:pad.id});
      } else {
        this.hazards.push({id,x,y:pad.y+0.68,kind:this.rng()<0.5?'gust':'hammer',until:this.time+5.5,
          born:this.time,pad:pad.id,dir:this.rng()<0.5?-1:1,hit:new Set()});
      }
    }

    aimProjectile(kind, sourceX, sourceY, targetX, targetY) {
      const meteor = kind === 'meteor';
      const dx = targetX-sourceX, dy = targetY-sourceY;
      const distance = Math.max(.01, Math.hypot(dx,dy)), speed = meteor ? 6.8 : 7.2;
      const activeAt = this.time + (meteor ? 1 : .95);
      this.hazards.push({id:++this.serial,kind,x:sourceX,y:sourceY,startX:sourceX,startY:sourceY,
        targetX,targetY,vx:dx/distance*speed,vy:dy/distance*speed,radius:meteor ? .48 : .31,
        born:this.time,activeAt,until:activeAt+distance/speed+1,phase:'warning'});
      return activeAt;
    }

    // 플레이어 몸통이 불량 토끼 머리(머리+귀)와 겹치면 스턴. 방향 무관, 참가 순서상 첫 한 명만 기록한다.
    stompBoss(b, live) {
      if (this.time < b.immuneUntil) return;
      const top = b.y + RULES.bossHeadTop, bottom = b.y + RULES.bossHeadBottom;
      const p = live.find(q => Math.abs(q.x-b.x) < (b.action === 'charge' ? RULES.bossHullX : RULES.bossHeadX) + halfWidth && q.y-halfHeight < top && q.y+halfHeight > bottom &&
        (b.action !== 'charge' || !q.grounded)); // 돌진 중에는 공중에 떠 있을 때만 머리 판정(지상은 선체 충돌)
      if (!p) return;
      b.stunUntil = this.time + RULES.bossStun;
      b.immuneUntil = b.stunUntil + RULES.bossStunImmunity;
      b.action = 'stunned'; b.targetId = null; b.fireAt = null;
      this.nextBolt = Math.max(this.nextBolt, b.stunUntil + RULES.bossBoltDelay);
      this.hazards = this.hazards.filter(h => !(h.kind === 'ufoBolt' && h.phase === 'warning')); // 발사 전 예고만 취소
      this.emit('bossStun',p.id,'red-rabbit');
    }

    encounters(live) {
      if (!live.length || (!this.boss && this.tick % 6)) return;
      const front = live.reduce((best,p) => p.y>best.y ? p : best);
      if (front.y < this.meteorY && !this.boss) return;
      if (front.y >= this.meteorY && this.time >= this.nextMeteor) {
        const eligible = live.filter(p => p.y >= this.meteorY);
        const target = this.encounterRng() < .65 ? front : eligible[Math.floor(this.encounterRng()*eligible.length)];
        const x = target.x, y = target.y;
        this.aimProjectile('meteor',x+(this.encounterRng()-.5)*1.8,y+4.8,x,y);
        this.nextMeteor = this.time + 6.5 + this.encounterRng()*3;
      }
      if (front.y < this.bossY && !this.boss) return;
      if (!this.boss) {
        this.boss = {id:'red-rabbit',kind:'ufo',x:this.patrolDirection*-5,y:front.y+3.2,
          facing:this.patrolDirection,action:'patrol',targetId:null,fireAt:null,stunUntil:0,immuneUntil:0};
        this.nextBolt = this.time + 1.5;
      }
      const b = this.boss;
      this.stompBoss(b,live);
      if (this.time < b.stunUntil) return; // 스턴 중에는 이동·조준·발사를 모두 멈춘다.
      if (b.action === 'aim' && this.time < b.fireAt) return;
      const edge = this.map.width*.34;
      const approach = (v,goal,step) => Math.abs(goal-v) <= step ? goal : v+Math.sign(goal-v)*step;
      if (b.action === 'descend') { // 조준 전 선두 쪽으로 내려온 뒤, 그 자리에서 조준한다.
        b.y = approach(b.y,b.descendY,RULES.bossDescendSpeed*dt);
        if (b.y !== b.descendY) return;
        b.facing=Math.sign(front.x-b.x) || this.patrolDirection;
        b.action='aim'; b.targetId=front.id;
        b.fireAt=this.aimProjectile('ufoBolt',b.x,b.y-.3,front.x,front.y);
        this.nextBolt=this.time+this.gap;
        return;
      }
      if (b.action === 'windup') { // 반대편 가장자리·선두 몸통 높이로 이동한 뒤 0.8초 예고
        b.x = approach(b.x,b.ramFrom,RULES.bossRamSpeed*dt);
        b.y = approach(b.y,b.ramY,RULES.bossRamSpeed*dt);
        if (b.x !== b.ramFrom || b.y !== b.ramY) return;
        if (!b.windupUntil) b.windupUntil = this.time + RULES.bossRamWindup;
        if (this.time < b.windupUntil) return;
        b.action='charge'; b.ramHit=[];
      }
      if (b.action === 'charge') { // 고정 고도로 수평 돌진, 선체에 닿은 플레이어를 돌진 방향으로 민다
        b.x = approach(b.x,b.ramEnd,RULES.bossChargeSpeed*dt);
        this.stompBoss(b,live); // 이동 뒤 위치 기준으로도 머리 판정을 먼저 한다(스턴 우선)
        if (b.action === 'stunned') return;
        for (const p of live) {
          if (b.ramHit.includes(p.id)) continue;
          if (Math.abs(p.x-b.x) >= RULES.bossHullX+halfWidth || p.y-halfHeight >= b.y+RULES.bossHullTop ||
              p.y+halfHeight <= b.y-RULES.bossHullBottom) continue;
          b.ramHit.push(p.id);
          this.pushHazard(p,{kind:'ram',id:++this.serial},b.ramDir);
        }
        if (b.x !== b.ramEnd) return;
        this.nextBolt=this.time+this.gap;
      }
      b.action='patrol'; b.targetId=null; b.fireAt=null;
      b.x = clamp(b.x+this.patrolDirection*2.5*dt,-edge,edge);
      if (Math.abs(b.x)>=edge) this.patrolDirection *= -1;
      b.facing=this.patrolDirection;
      const altitude = clamp(front.y+3.2,this.bossY+2,this.map.goalY+2);
      b.y += clamp(altitude-b.y,-6*dt,6*dt);
      if (front.y < this.bossY || this.time < this.nextBolt) return;
      // 공격 차례마다 encounterRng를 정확히 1회만 쓴다(스턴·분기와 무관). 하나의 값으로 돌진 여부와 다음 간격을 함께 정한다.
      const r=this.encounterRng(), ram=r < RULES.bossRamChance && !this.lastRam;
      this.lastRam=ram; this.gap=4.8+((r*10)%1)*1.8;
      this.nextBolt=this.time+this.gap; // 하강·돌진 도중 스턴돼도 다음 차례가 밀리도록 먼저 예약한다
      b.targetId=front.id;
      if (ram) {
        const from = front.x >= 0 ? -edge : edge;
        Object.assign(b,{action:'windup',ramFrom:from,ramEnd:-from,ramDir:-Math.sign(from),ramY:front.y-RULES.bossRamBodyDrop,windupUntil:0,ramHit:[]});
        b.facing=b.ramDir;
        return;
      }
      b.facing=Math.sign(front.x-b.x) || this.patrolDirection;
      b.action='descend'; b.descendY=front.y+RULES.bossDescendDrop;
    }

    pushHazard(p,o,side,airborne=false) {
      const from = o.kind==='ufoBolt' || o.kind==='ram' ? 'red-rabbit' : null;
      if (this.blockWithShield(p,o.kind,o.id,from)) return;
      // 조작은 유지한다. 하늘에서 온 단발 위협은 돌풍보다 짧고 약하다.
      p.windUntil=this.time+(airborne ? .28 : .98);
      p.windSpeed=side*(airborne?5.5:12.5);
      p.vx=side*(airborne?4.8:o.kind==='hammer'?11:9);
      this.bodies.get(p.id).setLinvel({x:p.vx,y:p.vy},true);
      this.emit('hazard',from,p.id,{kind:o.kind});
    }

    flyHazard(o) {
      if (this.time >= o.until) return false;
      if (this.time < o.activeAt) return true;
      const t=this.time-o.activeAt;
      o.phase='flying'; o.x=o.startX+o.vx*t; o.y=o.startY+o.vy*t;
      for (const p of this.players) {
        if (!p.alive) continue;
        const dx=Math.max(0,Math.abs(p.x-o.x)-halfWidth);
        const dy=Math.max(0,Math.abs(p.y-o.y)-halfHeight);
        if (dx*dx+dy*dy>o.radius*o.radius) continue;
        const side=Math.sign(o.vx) || Math.sign(p.x-o.x) || 1;
        this.pushHazard(p,o,side,true);
        return false;
      }
      return true;
    }

    scenery() {
      const long=this.map.mode==='race';
      const finale=long && (this.time>=this.map.limit-30 || this.climax);
      const middle=long && this.time>=80;
      if (this.time >= this.nextItem) {
        this.spawn('item');
        this.nextItem = this.time + (long ? (finale ? 0.72 : this.time<30 ? 0.85 : middle ? 1.62 : 1.35) : (this.time < 22 || this.climax ? 0.85 : 1.55));
      }
      if (this.time >= this.nextHazard) {
        this.spawn('hazard');
        this.nextHazard = this.time + (long ? (finale ? 0.88 : this.time<80 ? 3.2 : this.time<190 ? 2.0 : 1.45) : (this.time < 55 ? 3.2 : this.climax ? 0.95 : 1.6));
      }
      this.items = this.items.filter(o => {
        const pad = this.map.platforms[o.pad];
        if (o.until <= this.time || this.time >= pad.collapseAt) return false;
        o.x = platformX(pad,this.time,this.climax);
        const taker = this.players.find(p => p.alive && Math.abs(p.x-o.x)<0.96 && Math.abs(p.y-o.y)<0.70);
        if (!taker) return true;
        if (o.kind === 'spring') {
          const top = Math.max(...this.players.filter(p => p.alive).map(p => p.y));
          const gap = clamp(top - taker.y, 0, 24);
          const previous = this.time < taker.springUntil ? taker.springStacks : 0;
          const stacks = Math.min(previous + 1, RULES.springStackLimit);
          const base = 14 + gap * 0.37;
          // 선두와 가까워진 순간에 다시 주워도 기존 도약이나 남은 시간이 줄지 않는다.
          const kept = previous ? taker.springJump + (stacks - previous) * RULES.springStackBonus : 0;
          taker.springJump = Math.max(kept, base + (stacks - 1) * RULES.springStackBonus);
          taker.springStacks = stacks;
          taker.springPickedAt = this.time;
          taker.springUntil = Math.max(taker.springUntil, this.time + 2.1 + gap * 0.23);
        }
        else {
          taker.shieldCharges = 2;
          taker.shieldUntil = this.time + 5;
        }
        this.emit('pickup',taker.id,taker.id,{kind:o.kind});
        return false;
      });
      this.hazards = this.hazards.filter(o => {
        if (o.kind === 'meteor' || o.kind === 'ufoBolt') return this.flyHazard(o);
        const pad = this.map.platforms[o.pad];
        if (o.until <= this.time || this.time >= pad.collapseAt) return false;
        const age = this.time-o.born;
        o.x = platformX(pad,this.time,this.climax) + (o.kind==='hammer' ? Math.sin(age*2.9)*1.35 : 0);
        if (age < 0.65) return true;
        for (const p of this.players) {
          if (!p.alive || o.hit.has(p.id) || Math.abs(o.y-p.y)>0.85 ||
              Math.abs(o.x-p.x)>(o.kind==='hammer'?0.88:1.7)) continue;
          o.hit.add(p.id);
          const side = o.kind==='gust' ? o.dir : Math.sign(p.x-o.x) || o.dir;
          this.pushHazard(p,o,side);
        }
        return true;
      });
    }

    out(p) {
      if (!p || !p.alive || this.phase !== 'racing') return;
      p.alive = p.grounded = false;
      p.shieldCharges = p.shieldUntil = 0;
      p.platformId = null; p.vx = p.vy = 0; p.outAt = this.time;
      this.world.removeRigidBody(this.bodies.get(p.id));
      this.bodies.delete(p.id);
      this.emit('out',null,p.id);
    }

    finish(reason,winner) {
      this.phase = 'finished'; this.reason = reason; this.winner = winner.id;
      this.emit('win',winner.id,winner.id,{reason});
    }

    step(inputs = empty) {
      if (this.phase !== 'racing') return;
      this.time = ++this.tick * dt;
      while (this.lowest < this.lastLevel && this.map.levels[this.lowest][0].collapseAt <= this.time) this.lowest++;
      this.collapseY = this.map.levels[this.lowest][0].y;
      for (const p of this.players) {
        if (p.shieldCharges && this.time >= p.shieldUntil) p.shieldCharges = p.shieldUntil = 0;
        if (p.springStacks && this.time >= p.springUntil) p.springStacks = 0;
        const input = inputs[p.id] || empty;
        if (!p.alive) { if (input.throw) this.launch(p,input.target); continue; }
        p.contactTime = p.grounded ? p.contactTime + dt : 0;
        const stunned = this.time < p.stunUntil;
        const wind = p.windUntil > this.time ? p.windSpeed : 0;
        const vx = horizontal(p.vx - wind,input.move,stunned) + wind;
        let vy = p.vy;
        if (p.grounded && input.jump && !stunned) {
          vy = this.time < p.springUntil ? p.springJump : RULES.jump;
          vy += chargeBonus(this.time,p.contactTime,this.map.mode);
          p.contactTime = 0;
          p.grounded = false; p.platformId = null;
        }
        this.bodies.get(p.id).setLinvel({x:vx,y:vy},true);
      }
      this.world.step();
      let goal = null, first = Infinity;
      for (const p of this.players) {
        if (!p.alive) continue;
        const body = this.bodies.get(p.id);
        const pos = body.translation(), vel = body.linvel();
        const oldX = p.x, oldY = p.y;
        const oldPad = this.map.platforms[p.platformId];
        const edge = sideLimit(this.map,this.time);
        p.x = clamp(pos.x,-edge,edge);
        if (p.grounded && oldPad && this.time < oldPad.collapseAt)
          p.x += platformX(oldPad,this.time,this.climax) - platformX(oldPad,this.time-dt,this.climax);
        p.y = pos.y; p.vx = vel.x; p.vy = vel.y;
        p.grounded = false; p.platformId = null;
        clipBarriers(this.map,this.time,oldX,oldY,p);
        const bottom=p.y-halfHeight;
        if (!p.grounded && p.vy <= 0.22 && bottom <= oldY-halfHeight+0.045) {
          const hi = Math.min(this.lastLevel, levelAtY(this.map,oldY-halfHeight+0.055));
          const lo = Math.max(this.lowest, levelAtY(this.map,bottom-0.018-1e-8)+1);
          for (let level = hi; level >= lo && !p.grounded; level--) {
            for (const pad of this.map.levels[level]) {
              if(this.time>=pad.collapseAt)continue;
              if(pad.kind==='goal'){
                const fraction=goalLandingFraction(pad,oldX,oldY,p.x,p.y);
                if(!Number.isFinite(fraction))continue;
                p.x=oldX+(p.x-oldX)*fraction;
                // 분율까지 같으면 앞서 입장한 참가자의 기록을 유지한다.
                if(fraction<first){first=fraction;goal=p;}
              }else if(Math.abs(p.x-platformX(pad,this.time,this.climax))>pad.w/2+halfWidth*.56)continue;
              p.y = pad.y+halfHeight; p.vy = 0; p.grounded = true; p.platformId = pad.id;
              break;
            }
          }
        }
        if (p.y !== pos.y || p.x !== pos.x) body.setTranslation({x:p.x,y:p.y},true);
        if (p.vy !== vel.y || p.vx !== vel.x) body.setLinvel({x:p.vx,y:p.vy},true);
        const height = Math.round(Math.max(0,p.y-halfHeight)*100)/100;
        if (height > p.peak) {p.peak = height; p.peakAt = this.time;}
        if (p.y+halfHeight < this.collapseY-0.20) this.out(p);
      }
      // 편도 발판과 강체 접촉을 같은 높이에 고정해 가만히 서 있는 토끼가 아래 토끼로 파고들지 않게 한다.
      for (const p of this.players) {
        if (!p.alive || p.grounded) continue;
        const support = this.players.find(q => q !== p && q.alive && Math.abs(p.x-q.x)<halfWidth*1.68 &&
          Math.abs(p.y-q.y-halfHeight*2)<0.14 && p.vy <= q.vy+0.65);
        if (support) {
          p.grounded = true;
          const contactY=p.y;
          p.y = support.y + 2*halfHeight;
          p.vy = support.vy;
          clipBarriers(this.map,this.time,p.x,contactY,p);
          const body = this.bodies.get(p.id);
          body.setTranslation({x:p.x,y:p.y},true);
          body.setLinvel({x:p.vx,y:p.vy},true);
        }
      }
      if(!goal){this.projectiles();this.scenery();}
      const live = this.players.filter(p=>p.alive);
      if(!goal)this.encounters(live);
      if (!goal && !this.climax && ((this.players.length > 1 && live.length <= 2) ||
          live.some(p=>p.peak >= this.map.levelYs[Math.max(0,this.lastLevel-12)]))) {
        this.climax = true; this.emit('climax');
      }
      const peakOrder = (a,b) => b.peak-a.peak || a.peakAt-b.peakAt ||
        this.players.indexOf(a)-this.players.indexOf(b);
      if (goal) this.finish('goal',goal);
      else if (!live.length || this.tick >= this.map.limit / dt) {
        this.finish(!live.length?'eliminated':'timeout', [...this.players].sort(peakOrder)[0]);
      }
      const order = [...this.players].sort(this.phase==='finished' ? peakOrder :
        (a,b) => Number(b.alive)-Number(a.alive) || (a.alive?b.y-a.y:0) || peakOrder(a,b));
      this.ranks = order.map(p=>p.id);
      if (this.winner !== null) this.ranks = [this.winner,...this.ranks.filter(id=>id!==this.winner)];
    }

    snapshot() {
      return {tick:this.tick,time:this.time,phase:this.phase,winner:this.winner,reason:this.reason,
        climax:this.climax,collapseY:this.collapseY,ranks:[...this.ranks],boss:this.boss?{...this.boss}:null,
        players:this.players.map(p=>({...p})),items:this.items.map(o=>({...o})),
        hazards:this.hazards.map(({hit,...o})=>o),shots:this.shots.map(s=>({...s})),events:[...this.events]};
    }

    dispose() { if (this.world) this.world.free(); this.world = null; }
  }

  const api = {DT: dt, RULES,random,generateMap,validateMap,levelAtY,goalLandingFraction,platformX,barrierX,clipBarriers,horizontal,chargeBonus,sideLimit,createRace:(seed,roster,mode)=>new Race(seed,roster,mode)};
  root.HopCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
