(function (root) {
  'use strict';

  const RULES = Object.freeze({
    dt: 1 / 30, gravity: 24, jump: 10.8, speed: 7.5, acceleration: 46,
    halfWidth: 0.385, halfHeight: 0.44, stun: 0.25, immunity: 3,
    cooldown: 7, warning: 2, limit: 120, floors: 150, spacing: 1.57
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

  function validateMap(map) {
    if (!map || !map.levels || !map.levels.length) return false;
    let reached = map.levels[0].filter(p => p.kind === 'start');
    for (let i = 1; i < map.levels.length; i++) {
      reached = map.levels[i].filter(next => reached.some(prev => {
        const height = next.y - prev.y;
        // 고정 틱 오차, 이동 발판 양 극단, 정지 상태의 가속 거리를 모두 예산에서 뺀다.
        const discriminant = RULES.jump ** 2 - 2 * RULES.gravity * (height + 0.15);
        if (!(height > 0 && discriminant > 0)) return false;
        const flight = (RULES.jump + Math.sqrt(discriminant)) / RULES.gravity;
        const travel = RULES.speed * (flight - 2 * dt) - RULES.speed ** 2 / (2 * RULES.acceleration);
        const gap = Math.abs(next.x - prev.x) + next.amplitude + prev.amplitude + 0.34
          - (next.w + prev.w) / 2 + 2 * halfWidth;
        // 발판 한가운데서 한 단계씩 올라가도 붕괴보다 먼저 도착할 여유가 있는 경로다.
        return gap <= travel && i * (flight + 0.18) < next.collapseAt;
      }));
      if (!reached.length) return false;
    }
    return reached.some(p => p.kind === 'goal');
  }

  function generateMap(seed) {
    const rng = random(seed);
    for (;;) {
      const platforms = [], levels = [];
      for (let level = 0; level <= RULES.floors; level++) {
        const row = [];
        levels.push(row);
        const end = level === RULES.floors;
        const progress = level / RULES.floors;
        const fork = progress > 0.18 && (level % (progress < 0.50 ? 7 : progress < 0.78 ? 5 : 3) === 0);
        const n = level === 0 || end ? 1 : fork ? 2 : 3;
        for (let lane = 0; lane < n; lane++) {
          const early = progress < 0.21;
          const moving = !early && rng() < (progress < 0.6 ? 0.23 : 0.48);
          const base = (lane - (n - 1) / 2) * 5.6;
          const p = {
            id: platforms.length, level, x: n === 1 ? 0 : base + (rng() - 0.5) * (early ? 0.9 : 2.0),
            y: level * RULES.spacing, w: n === 1 ? (end ? 9.6 : 18) :
              (early ? 4.3 : 3.1 - 0.72 * progress) + rng() * (early ? 0.55 : 1.05),
            kind: level === 0 ? 'start' : end ? 'goal' : moving ? 'moving' : (!early && rng() < 0.4 ? 'wafer' : 'cloud'),
            amplitude: n > 1 && moving ? 0.35 + 0.44 * rng() : 0, phase: rng() * 2 * Math.PI,
            collapseAt: end ? 160 : 24 + Math.min(level,52)*0.46 + Math.max(0,level-52)*0.88
          };
          platforms.push(p);
          row.push(p);
        }
      }
      const map = {seed: seed >>> 0, width: 18, goalY: RULES.floors * RULES.spacing, platforms, levels};
      if (validateMap(map)) return map;
    }
  }

  function chargeBonus(time, contactTime) {
    return time > 35 ? Math.min(10, Math.max(0,contactTime-0.29)*65) : 0;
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
    constructor(seed, roster) {
      if (!root.RAPIER) throw Error('Rapier 물리 엔진을 먼저 초기화해 주세요.');
      if (!roster || !roster.length || roster.length > 8 || new Set(roster.map(p => p.id)).size !== roster.length)
        throw Error('서로 다른 참가자 1~8명이 필요합니다.');
      this.map = generateMap(seed);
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
          stunUntil:0,immuneUntil:0,throwAt:0,contactTime:0,springUntil:0,springJump:14,shieldUntil:0,outAt:null};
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

    projectiles() {
      this.shots = this.shots.filter(s => {
        s.x += s.vx * dt; s.y += s.vy * dt;
        const hit = this.players.find(p => p.alive && Math.abs(p.x-s.x) < 0.57 && Math.abs(p.y-s.y) < 0.67);
        if (hit) {
          if (this.time >= Math.max(hit.immuneUntil,hit.shieldUntil)) {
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
      const level = clamp(Math.floor((p.y - halfHeight) / RULES.spacing) + 1 + Math.floor(this.rng()*2), this.lowest, RULES.floors - 1);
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
      if (this.time >= this.nextItem) {
        this.spawn('item');
        this.nextItem = this.time + (this.time < 22 || this.climax ? 0.85 : 1.55);
      }
      if (this.time >= this.nextHazard) {
        this.spawn('hazard');
        this.nextHazard = this.time + (this.time < 55 ? 3.2 : this.climax ? 0.95 : 1.6);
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
        else taker.shieldUntil = this.time + 5;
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
          if (!p.alive || o.hit.has(p.id) || this.time < p.shieldUntil || Math.abs(o.y-p.y)>0.85 ||
              Math.abs(o.x-p.x)>(o.kind==='hammer'?0.88:1.7)) continue;
          o.hit.add(p.id);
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
      while (this.lowest < RULES.floors && this.map.levels[this.lowest][0].collapseAt <= this.time) this.lowest++;
      this.collapseY = this.map.levels[this.lowest][0].y;
      for (const p of this.players) {
        const input = inputs[p.id] || empty;
        if (!p.alive) { if (input.throw) this.launch(p,input.target); continue; }
        p.contactTime = p.grounded ? p.contactTime + dt : 0;
        const stunned = this.time < p.stunUntil;
        const wind = p.windUntil > this.time ? p.windSpeed : 0;
        const vx = horizontal(p.vx - wind,input.move,stunned) + wind;
        let vy = p.vy;
        if (p.grounded && input.jump && !stunned) {
          vy = this.time < p.springUntil ? p.springJump : RULES.jump;
          vy += chargeBonus(this.time,p.contactTime);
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
        const oldX = p.x, oldY = p.y, bottom = pos.y-halfHeight;
        const oldPad = this.map.platforms[p.platformId];
        const edge = sideLimit(this.map,this.time);
        p.x = clamp(pos.x,-edge,edge);
        if (p.grounded && oldPad && this.time < oldPad.collapseAt)
          p.x += platformX(oldPad,this.time,this.climax) - platformX(oldPad,this.time-dt,this.climax);
        p.y = pos.y; p.vx = vel.x; p.vy = vel.y;
        p.grounded = false; p.platformId = null;
        if (p.vy <= 0.22 && bottom <= oldY-halfHeight+0.045) {
          const hi = Math.min(RULES.floors, Math.floor((oldY-halfHeight+0.055) / RULES.spacing));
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
        if (p.vy !== vel.y) body.setLinvel({x:p.vx,y:p.vy},true);
        const height = Math.round(Math.max(0,p.y-halfHeight)*100)/100;
        if (height > p.peak) {p.peak = height; p.peakAt = this.time;}
        const arch = this.map.levels[RULES.floors][0];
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
          p.y = support.y + 2*halfHeight;
          p.vy = support.vy;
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
      else if (!live.length || this.tick >= RULES.limit / dt) {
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

  const api = {DT: dt, RULES,random,generateMap,validateMap,platformX,horizontal,chargeBonus,sideLimit,createRace:(seed,roster)=>new Race(seed,roster)};
  root.HopCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
