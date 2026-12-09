(function (root) {
  'use strict';

  const RULES = Object.freeze({
    dt: 1 / 30, gravity: 24, jump: 10.8, speed: 7.5, acceleration: 46,
    halfWidth: 0.385, halfHeight: 0.44, stun: 0.25, immunity: 3,
    cooldown: 7, warning: 2, limit: 300, floors: 470, spacing: 1.57
  });
  const { dt, halfHeight, halfWidth } = RULES;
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
    race: {floors: 470, limit: 300},
    practice: {floors: 164, limit: 150}
  };

  function barrierX(b, time) {
    return b.x + b.amplitude * Math.sin(b.phase + time * 1.85);
  }

  function groupBarriers(map) {
    const rows = map.levels.map(() => []);
    for (const b of map.barriers) {
      // 장벽의 전체 높이를 색인한다. 두꺼운 기둥도 위·아래층에서 검사한다.
      const low = Math.max(0, Math.floor((b.y-b.h/2)/RULES.spacing));
      const high = Math.min(rows.length-1, Math.floor((b.y+b.h/2)/RULES.spacing));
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
    const lanes=[{x:-5.35*gate.dir,w:width},{x:1.9*gate.dir,w:width+0.5}];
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
    if(gate.stage>=0.16) {
      const lane=lanes[1];
      add('shutter',lane.x+gate.dir*0.68,lane.w*0.63,lane.w*0.68);
    }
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

  function validateMap(map) {
    if(!map?.levels?.length || !Array.isArray(map.barriers))return false;
    const rows=groupBarriers(map), normal=RULES.jump, charged=normal+10;
    const times=new Float64Array(map.platforms.length).fill(Infinity);
    const landingX=new Float64Array(map.platforms.length);
    for(const p of map.levels[0])if(p.kind==='start')times[p.id]=0;
    const columns=(from,to)=>{
      const occupied=[];
      for(let l=Math.max(0,Math.floor(from/RULES.spacing));l<=Math.min(rows.length-1,Math.floor(to/RULES.spacing));l++) {
        for(const b of rows[l]) {
          if(b.y+b.h/2<from || b.y-b.h/2>to)continue;
          const radius=b.w/2+b.amplitude+halfWidth+0.07;
          occupied.push([b.x-radius,b.x+radius]);
        }
      }
      return occupied.sort((a,b)=>a[0]-b[0]);
    };
    for(let i=1;i<map.levels.length;i++) {
      const nextRow=map.levels[i];
      if(!nextRow.length)return false;
      for(const stride of [1,5]) {
        if(i<stride)continue;
        const prevRow=map.levels[i-stride],low=prevRow[0].y,dy=nextRow[0].y-low;
        const velocity=stride===1?normal:charged;
        if(dy<=0 || dy+0.15>=velocity**2/(2*RULES.gravity))continue;
        const flight=(velocity+Math.sqrt(velocity**2-2*RULES.gravity*dy))/RULES.gravity;
        // 준비 발판은 전폭이다. 두 발이 넘어간 뒤 머리가 천장에 닿아도 착지한다.
        const staging=nextRow.length===1 && nextRow[0].w>=18;
        const high=staging?nextRow[0].y+2*halfHeight+0.06:low+velocity**2/(2*RULES.gravity)+2*halfHeight;
        const occupied=columns(low,high);
        for(const prev of prevRow) {
          if(!Number.isFinite(times[prev.id]))continue;
          for(const next of nextRow) {
            const margin=halfWidth+0.17+0.065;
            const prevRadius=prev.w/2-prev.amplitude-margin, nextRadius=next.w/2-next.amplitude-margin;
            if(prevRadius<=0 || nextRadius<=0)continue;
            const x0=landingX[prev.id];
            let land, takeoff;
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
            const walking=travelSeconds(Math.abs(x0-takeoff))+dt;
            // 5층 충전 홉은 정점이 6층보다 낮아서 내려오는 길에 상위 발판에 먼저 닿지 않는다.
            const launch=stride===1?times[prev.id]+walking:Math.max(35.1,times[prev.id])+0.49+walking;
            const arrival=launch+flight+dt;
            if(launch<prev.collapseAt && arrival<Math.min(next.collapseAt,map.limit,times[next.id])){
              times[next.id]=arrival;landingX[next.id]=land;
            }
          }
        }
      }
    }
    return map.levels.at(-1).some(p=>p.kind==='goal' && Number.isFinite(times[p.id]));
  }

  function generateMap(seed, mode='race') {
    mode=mode==='practice' ? 'practice' : 'race';
    const {floors,limit}=COURSES[mode];
    let rng=random(seed);
    for(let attempt=0;attempt<=16;attempt++) {
      // 정해진 횟수 안에 증명되지 않으면, 두 모드에서 검증된 시드 1의 코스를 마지막 후보로 쓴다.
      if(attempt===16)rng=random(1);
      const platforms=[], levels=[], barriers=[], gates=gatePlan(floors,mode,rng);
      for(let level=0;level<=floors;level++) {
        const row=[];levels.push(row);
        const end=level===floors,progress=level/floors;
        const fork=progress>0.14 && level%(progress<0.50?7:progress<0.78?5:3)===0;
        const n=level===0 || end || gates.has(level)?1:gates.has(level-1)||fork?2:3;
        for(let lane=0;lane<n;lane++){
          const early=progress<0.14;
          const moving=!early && rng()<(progress<0.6?0.23:0.48);
          const base=(lane-(n-1)/2)*5.6;
          const p={
            id:platforms.length, level, x:n===1?0:base+(rng()-.5)*(early?.9:2),
            y:level*RULES.spacing, w:n===1?(end?9.6:18):(early?4.3:3.1-.72*progress)+rng()*(early?.55:1.05),
            kind:level===0?'start':end?'goal':moving?'moving':(!early&&rng()<.4?'wafer':'cloud'),
            amplitude:n>1&&moving?.35+.44*rng():0,phase:rng()*2*Math.PI,
            collapseAt:end?limit+20:mode==='practice'?36+level*.89:24+Math.min(level,68)*.41+Math.max(0,level-68)*.69
          };
          platforms.push(p);row.push(p);
        }
      }
      const map={mode,limit,retries:attempt,seed:seed>>>0,width:18,goalY:floors*RULES.spacing,platforms,levels,barriers};
      for(const [level,gate] of gates)buildGate(map,gate,level,rng);
      map.barrierRows=groupBarriers(map);
      if(validateMap(map))return map;
    }
    throw Error('기본 코스의 통과 경로를 검사하지 못했습니다.');
  }

  // 움직이는 직사각형에 대해 이전 중심에서 다음 중심까지의 선분을 검사한다.
  // 충전 점프로 한 틱에 얇은 웨이퍼를 넘어가더라도 처음 닿은 면에서 멈춘다.
  function clipBarriers(map,t,oldX,oldY,p) {
    const rows=map.barrierRows;
    if(!rows)return false;
    const from=Math.max(0,Math.floor((Math.min(oldY,p.y)-halfHeight)/RULES.spacing));
    const to=Math.min(rows.length-1,Math.floor((Math.max(oldY,p.y)+halfHeight)/RULES.spacing));
    let touched=false;
    for(let pass=0;pass<2;pass++) {
      let first=2,hit=null,normal='';
      for(let l=from;l<=to;l++)for(const b of rows[l]) {
        if(t>=b.collapseAt)continue;
        const before=barrierX(b,t-dt),after=barrierX(b,t);
        const x0=oldX-before,x1=p.x-after,dx=x1-x0,dy=p.y-oldY;
        const side=b.w/2+halfWidth,bottom=b.y-b.h/2-halfHeight,top=b.y+b.h/2+halfHeight;
        if(dy>0 && oldY<=bottom+1e-6 && p.y>bottom){
          const f=Math.max(0,(bottom-oldY)/dy);
          if(f<first && Math.abs(x0+dx*f)<side){first=f;hit=b;normal='bottom';}
        }else if(dy<0 && oldY>=top-1e-6 && p.y<top){
          const f=Math.max(0,(top-oldY)/dy);
          if(f<first && Math.abs(x0+dx*f)<side){first=f;hit=b;normal='top';}
        }
        if(dx>0 && x0<=-side+1e-6 && x1>-side || dx<0 && x0>=side-1e-6 && x1<side){
          const f=Math.max(0,((dx>0?-side:side)-x0)/dx),y=oldY+dy*f;
          if(f<first && y>bottom && y<top){first=f;hit=b;normal=dx>0?'left':'right';}
        }
      }
      if(!hit)break;
      touched=true;
      if(normal==='bottom'||normal==='top'){
        p.y=hit.y+(normal==='top'?1:-1)*(hit.h/2+halfHeight);
        p.vy=0;p.grounded=normal==='top';p.platformId=null;
      }else{
        p.x=barrierX(hit,t)+(normal==='right'?1:-1)*(hit.w/2+halfWidth);
        p.vx=(barrierX(hit,t)-barrierX(hit,t-dt))/dt;
      }
    }
    return touched;
  }

  function chargeBonus(time, contactTime, mode='race') {
    const delay=mode==='practice'?0.29:0.33;
    return time > 35 ? Math.min(10, Math.max(0,contactTime-delay)*65) : 0;
  }

  // 한 틱 안에 여러 마리가 도착하면 결승 영역에 먼저 접촉한 비율을 비교한다.
  function gateEntry(x0,y0,x1,y1,arch) {
    let enter = 0, leave = 1;
    const extent = arch.w/2 + halfWidth;
    for (const [start, end, low, high] of [
      [x0,x1,arch.x-extent,arch.x+extent],
      [y0,y1,arch.y-halfHeight,arch.y+2.3+halfHeight]
    ]) {
      const delta = end-start;
      if (delta === 0) {
        if (start < low || start > high) return Infinity;
        continue;
      }
      const a = (low-start)/delta, b = (high-start)/delta;
      enter = Math.max(enter,Math.min(a,b));
      leave = Math.min(leave,Math.max(a,b));
    }
    return enter <= leave ? enter : Infinity;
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
      this.world.numSolverIterations = 3;
      this.time = this.tick = this.serial = this.lowest = 0;
      this.collapseY = 0;
      this.climax = false;
      this.winner = this.reason = null;
      this.phase = 'racing';
      this.items = []; this.hazards = []; this.shots = []; this.events = [];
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
          stunUntil:0,immuneUntil:0,throwAt:0,contactTime:0,springUntil:0,springJump:14,shieldUntil:0,shieldCharges:0,outAt:null};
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
      const level = clamp(Math.floor((p.y - halfHeight) / RULES.spacing) + 1 + Math.floor(this.rng()*2), this.lowest, this.lastLevel - 1);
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
        const taker = this.players.find(p => p.alive && Math.abs(p.x-o.x)<0.96 && Math.abs(p.y-o.y)<1.0);
        if (!taker) return true;
        if (o.kind === 'spring') {
          const top = Math.max(...this.players.filter(p => p.alive).map(p => p.y));
          const gap = clamp(top - taker.y, 0, 24);
          taker.springJump = 14 + gap * 0.37;
          taker.springUntil = this.time + 2.1 + gap * 0.23;
        }
        else {
          taker.shieldCharges = 2;
          taker.shieldUntil = this.time + 5;
        }
        this.emit('pickup',taker.id,taker.id,{kind:o.kind});
        return false;
      });
      this.hazards = this.hazards.filter(o => {
        const pad = this.map.platforms[o.pad];
        if (o.until <= this.time || this.time >= pad.collapseAt) return false;
        const age = this.time-o.born;
        o.x = platformX(pad,this.time,this.climax) + (o.kind==='hammer' ? Math.sin(age*2.9)*1.35 : 0);
        if (age < 0.65) return true;
        for (const p of this.players) {
          if (!p.alive || o.hit.has(p.id) || Math.abs(o.y-p.y)>0.85 ||
              Math.abs(o.x-p.x)>(o.kind==='hammer'?0.88:1.7)) continue;
          o.hit.add(p.id);
          if (this.blockWithShield(p,o.kind,o.id)) continue;
          const side = o.kind==='gust' ? o.dir : Math.sign(p.x-o.x) || o.dir;
          // 돌풍 안에서도 직접 반대로 달려 횡속도를 줄일 수 있다.
          p.windUntil = this.time + 0.98;
          p.windSpeed = side * 12.5;
          p.vx = side * (o.kind==='hammer'?11:9);
          this.bodies.get(p.id).setLinvel({x:p.vx,y:p.vy},true);
          this.emit('hazard',null,p.id,{kind:o.kind});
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
          const hi = Math.min(this.lastLevel, Math.floor((oldY-halfHeight+0.055) / RULES.spacing));
          const lo = Math.max(this.lowest, Math.ceil((bottom-0.018) / RULES.spacing));
          for (let level = hi; level >= lo && !p.grounded; level--) {
            for (const pad of this.map.levels[level]) {
              if (this.time >= pad.collapseAt || Math.abs(p.x-platformX(pad,this.time,this.climax)) > pad.w/2+halfWidth*0.56) continue;
              p.y = pad.y+halfHeight; p.vy = 0; p.grounded = true; p.platformId = pad.id;
              break;
            }
          }
        }
        if (p.y !== pos.y || p.x !== pos.x) body.setTranslation({x:p.x,y:p.y},true);
        if (p.vy !== vel.y || p.vx !== vel.x) body.setLinvel({x:p.vx,y:p.vy},true);
        const height = Math.round(Math.max(0,p.y-halfHeight)*100)/100;
        if (height > p.peak) {p.peak = height; p.peakAt = this.time;}
        const arch = this.map.levels[this.lastLevel][0];
        if (Math.max(p.y,oldY) >= arch.y-halfHeight) {
          const fraction = gateEntry(oldX,oldY,p.x,p.y,arch);
          if (fraction < first) {first = fraction; goal = p;}
        }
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
      this.projectiles();
      this.scenery();
      const live = this.players.filter(p=>p.alive);
      if (!this.climax && ((this.players.length > 1 && live.length <= 2) ||
          live.some(p=>p.peak >= this.map.goalY - RULES.spacing*12))) {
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
        climax:this.climax,collapseY:this.collapseY,ranks:[...this.ranks],
        players:this.players.map(p=>({...p})),items:this.items.map(o=>({...o})),
        hazards:this.hazards.map(({hit,...o})=>o),shots:this.shots.map(s=>({...s})),events:[...this.events]};
    }

    dispose() { if (this.world) this.world.free(); this.world = null; }
  }

  const api = {DT: dt, RULES,random,generateMap,validateMap,platformX,barrierX,clipBarriers,horizontal,chargeBonus,sideLimit,createRace:(seed,roster,mode)=>new Race(seed,roster,mode)};
  root.HopCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
