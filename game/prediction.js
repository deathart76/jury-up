(function () {
  'use strict';
  const { RULES, DT, platformX, horizontal } = HopCore;
  let pending = [],
    body = null,
    prior = null,
    stamp = 0,
    seen = 0,
    offset = { x: 0, y: 0 },
    shown = null;
  function clear() {
    pending = [];
    body = prior = shown = null;
    stamp = seen = 0;
    offset = { x: 0, y: 0 };
  }
  // 무한 모드 악천후: 스냅샷의 weather(시작·끝 시각 포함)로 예측 시각 t에 활성인지 판단한다.
  // 스냅샷 이후에 예고가 활성으로 넘어가는 틱도 시각 기준으로 따라가고, 맑음에서 시작하는 악천후는 다음 스냅샷이 바로잡는다.
  function weatherAt(s, t) {
    const w = s.weather;
    return w && t >= w.startsAt && t < w.endsAt ? w : null;
  }
  // 돌풍 방향: 스냅샷의 dir은 그 시각의 방향이라, 지속 시작 기준 4초 반전 구간 번호로 처음 방향을 되돌린 뒤 t의 방향을 구한다.
  function galeDir(w, s, t) {
    const flips = (time) => (time >= w.startsAt && Math.floor((time - w.startsAt) / RULES.galeFlip) % 2 ? -1 : 1);
    return (w.dir || 1) * flips(s.time) * flips(t);
  }
  function advance(p, command, s, map) {
    if (!p?.alive || !map) return;
    const t = p.at + DT,
      stunned = t < p.stunUntil;
    const wind = p.windUntil > t ? p.windSpeed : 0;
    const weather = map.mode === 'endless' ? weatherAt(s, t) : null;
    // 돌풍은 별도 속도 성분(galeV)에 가속을 쌓고 끝나면 감쇠한다. 코어 step()과 같은 순서·상수다.
    let gale = 0;
    if (map.mode === 'endless') {
      let v = p.galeV || 0;
      if (weather?.kind === 'gale')
        v = Math.max(-RULES.galeMax, Math.min(RULES.galeMax, v + galeDir(weather, s, t) * (p.grounded ? RULES.galeGround : RULES.galeAir) * DT));
      else if (v) v = Math.abs(v) <= RULES.galeDecay * DT ? 0 : v - Math.sign(v) * RULES.galeDecay * DT;
      p.galeV = gale = v;
    }
    p.vx = horizontal(p.vx - wind - gale, command.move, stunned, weather?.kind === 'rain') + wind + gale;
    if (p.grounded && command.jump && !stunned) {
      p.vy = HopCore.cheerSpeed(
        (t < p.springUntil ? p.springJump : RULES.jump) + HopCore.chargeBonus(t, (p.contactTime || 0) + DT, map.mode),
        t < (p.cheerUntil || 0)
      );
      p.grounded = false;
    }
    const oldX = p.x, oldY = p.y;
    let x = p.x + p.vx * DT,
      y = p.y + p.vy * DT - RULES.gravity * DT * DT * 0.6;
    const support = p.grounded ? map.platforms[p.platformId] : null;
    if (support && support.collapseAt > t)
      x += platformX(support, t, s.climax, s.weather) - platformX(support, t - DT, s.climax, s.weather);
    p.platformId = null;
    p.vy -= RULES.gravity * DT;
    p.grounded = false;
    for (const q of s.players) {
      if (q.id === p.id || !q.alive) continue;
      const lead = Math.min(0.12, Math.max(0, t - s.time));
      const qx = q.x + q.vx * lead,
        qy = q.y + (q.grounded ? 0 : q.vy * lead);
      if (Math.abs(x - qx) >= RULES.halfWidth * 2 || Math.abs(y - qy) >= RULES.halfHeight * 2) continue;
      if (oldY > qy + RULES.halfHeight * 1.6 && p.vy <= 1) {
        y = qy + RULES.halfHeight * 2;
        p.vy = 0;
        p.grounded = true;
      } else if (Math.abs(oldY - qy) < RULES.halfHeight * 1.6) {
        const side = Math.sign(p.x - qx) || 1;
        x += (qx + side * RULES.halfWidth * 2 - x) * 0.65;
        p.vx = (p.vx + q.vx) * 0.5;
      }
    }
    const edge = HopCore.sideLimit(map, t);
    p.x = Math.max(-edge, Math.min(edge, x));
    p.y = y;
    if (map.barriers?.length) HopCore.clipBarriers(map, t, oldX, oldY, p);
    y = p.y;
    if (p.vy <= 0 && y <= oldY + 0.045 && !p.grounded) {
      const high = HopCore.levelAtY(map, oldY - RULES.halfHeight + 0.055);
      const low = Math.max(0, HopCore.levelAtY(map, y - RULES.halfHeight - 0.018 - 1e-8) + 1);
      for (let l = high; l >= low; l--) {
        let fraction=1;
        const pad=map.levels[l].find(o=>{
          if(o.collapseAt<=t)return false;
          if(o.kind==='goal'){
            fraction=HopCore.goalLandingFraction(o,oldX,oldY,p.x,y);
            return Number.isFinite(fraction);
          }
          return HopCore.padSupports(o,p.x-platformX(o,t,s.climax,s.weather)); // 유성에 부서진 구멍은 받치지 않는다
        });
        if (pad) {
          if(pad.kind==='goal')p.x=oldX+(p.x-oldX)*fraction;
          p.platformId = pad.id;
          y = pad.y + RULES.halfHeight;
          p.grounded = true;
          p.vy = 0;
          break;
        }
      }
    }
    p.contactTime = p.grounded ? (p.contactTime || 0) + DT : 0;
    p.y = y;
    p.at = t;
  }
  function receive(s, ack, map, id) {
    pending = pending.filter((v) => v.seq > ack);
    const auth = s.players.find((p) => p.id === id);
    if (auth) {
      body = { ...auth, at: s.time };
      for (const cmd of pending) advance(body, cmd, s, map);
      if (shown && auth.alive) {
        offset = {
          x: Math.max(-0.32, Math.min(0.32, shown.x - body.x)),
          y: Math.max(-0.38, Math.min(0.38, shown.y - body.y)),
        };
      } else offset = { x: 0, y: 0 };
    }
    prior = seen || s;
    seen = s;
    stamp = performance.now();
  }
  function tick(cmd, s, map, id, seq) {
    if (!body || !id || !body.alive || pending.length >= 12 || performance.now() - stamp > 400) return;
    pending.push({ ...cmd, seq });
    const grounded=body.grounded;
    advance(body, cmd, s, map);
    return grounded && !body.grounded && body.vy>3;
  }
  function frame(s, map, id, now) {
    if (!prior || s.phase === 'finished') return s;
    const f = Math.max(0, Math.min(1, (now - stamp) / Math.max(1, (s.time - prior.time) * 1000)));
    return {
      ...s,
      players: s.players.map((p) => {
        if (p.id === id && body && p.alive) {
          const blend = Math.exp(-Math.max(0, now - stamp) / 35);
          shown = { x: body.x + offset.x * blend, y: body.y + offset.y * blend };
          return { ...p, ...shown, vx: body.vx, vy: body.vy };
        }
        const prev = prior.players.find((q) => q.id === p.id);
        if (!prev || !p.alive) return p;
        return { ...p, x: prev.x + (p.x - prev.x) * f, y: prev.y + (p.y - prev.y) * f };
      }),
    };
  }
  window.HopPrediction = { clear, receive, tick, frame };
})();
