(function (root) {
  "use strict";

  // 등급 0이 가장 숙련된 봇이다. 경기 규칙과 독립적으로 같은 조종기를 사용한다.
  const profiles = Array.from({length: 8}, (_, i) => Object.freeze({
    reactionMs: Math.round(80 + i * 320 / 7),
    timingErrorMs: Math.round(14 + i * 84 / 7)
  }));
  const colors = ["#fa91ac", "#aa89e8", "#87caff", "#57c7ac", "#f6b853", "#fa9674", "#8298ec", "#d980c1"];

  function randomSource(seed) {
    let n = seed >>> 0;
    return function () {
      n = (n + 0x6d2b79f5) >>> 0;
      let v = Math.imul(n ^ (n >>> 15), n | 1);
      v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
      return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roster() {
    return profiles.map((_, i) => ({ id: "bot-" + i, name: "연습 토끼 " + (i + 1), color: colors[i], skill: i }));
  }

  function createController(seed, contestants, map) {
    const core = root.HopCore;
    const memory = new Map(contestants.map((p, i) => {
      const skill = Number.isInteger(p.skill) ? Math.max(0, Math.min(7, p.skill)) : i % 8;
      const random = randomSource((seed >>> 0) ^ Math.imul(2038074743, skill + 1));
      return [p.id, { profile: profiles[skill], random, takeoff: 0, route: null, aim: 0, observed: null, since: 0, prepared: null }];
    }));
    const commands = {};
    // 무한 모드에서만 쓰는 충전 정책: 접지 시간(충전)을 반응속도가 아니라 모든 봇 공통 기준으로 정한다.
    const endless = map.mode === 'endless';
    const chargeHold = 0.49;        // 충전 점프에 쓰는 접지 시간(초). 일반 충전 상한(8m/s)이 닿는 0.446초보다 길어 추가 충전분까지 이어지는 값
    const chargeStart = 35;         // 충전 보너스는 경기 시작 35초 뒤부터 적용되므로 그 전에는 기다려 봐야 소용없다
    const chargeSafeMargin = 3;     // 현재 발판이 이만큼(초) 넘게 남아 있어야 충전을 기다린다

    function pickRoute(baseLevel, x, time, climax, random) {
      const choices = map.levels[baseLevel + 1];
      if (!choices) return null;
      let best = null;
      let cost = Infinity;
      for (const p of choices) {
        if (time >= p.collapseAt) continue;
        const dx = Math.abs(core.platformX(p, time + 0.55, climax) - x);
        // 거리가 비슷하면 서로 다른 길로 갈 수 있다.
        const score = Math.max(0, dx - p.w * 0.32) + random() * 1.15;
        if (score < cost) {
          best = p;
          cost = score;
        }
      }
      return best;
    }

    function aimFor(m, base, p, time, climax) {
      m.route = pickRoute(base, p.x, time, climax, m.random);
      m.aim = (m.random() - 0.5) * 0.48;
    }

    function control(p, m, state) {
      let cmd = commands[p.id];
      if (!cmd) cmd = commands[p.id] = {move: 0, jump: false, throw: false};
      cmd.move = 0;
      cmd.jump = false;
      cmd.throw = false;
      const time = state.time;
      if (!p.alive) {
        if (time >= p.throwAt) {
          const live = state.players.filter(other => other.alive);
          if (live.length) {
            const target = live[Math.floor(m.random() * live.length)];
            cmd.throw = true;
            cmd.target = target.id;
          }
        }
        return;
      }

      const base = map.platforms[p.platformId];
      const delay = m.profile.reactionMs / 1000;
      const feet = p.y - 0.44;
      if (p.grounded) {
        let level = base && base.level;
        // 다른 토끼 머리도 이륙 지점이다.
        if (!Number.isInteger(level)) {
          level = 0;
          while (level + 1 < map.levels.length && map.levels[level + 1][0].y <= feet + 0.15) level++;
        }
        const landing = base ? base.id : "head-" + level;
        if (m.observed !== landing) {
          const anticipated = base && m.prepared === base.id;
          const jitter = (m.random() * 2 - 1) * m.profile.timingErrorMs / 1000;
          // 무한 모드: 반응 지연으로 서 있는 시간이 늘어 충전이 저절로 붙지 않도록, 충전 여부를 반응속도와 무관한 공통 정책으로 정한다.
          // 발판이 곧 무너지지 않으면 모두 chargeHold만큼 기다려 충전하고(입력 오차는 짧게가 아니라 길게만 작용한다), 아니면 준비되는 즉시 뛴다.
          if (endless) {
            const charge = time > chargeStart && base && base.collapseAt - time > chargeSafeMargin;
            m.takeoff = time + (charge ? chargeHold + Math.abs(jitter) : Math.max(0.01, 0.065 + jitter));
          } else m.takeoff = time + Math.max(0.01, (anticipated ? 0.065 : delay) + jitter);
          m.since = time;
          m.observed = landing;
          m.prepared = null;
          aimFor(m, level, p, time, state.climax);
        }
      } else {
        m.observed = null;
        if (m.route && feet >= m.route.y - 0.30) {
          const ledgeX = core.platformX(m.route, time, state.climax);
          if (Math.abs(p.x - ledgeX) <= m.route.w * 0.48 + 0.7) {
            if (m.seen !== m.route.id) {
              m.seen = m.route.id;
              m.seenAt = time;
            }
            if (time - m.seenAt >= delay) m.prepared = m.route.id;
          }
        }
      }

      if (!m.route) return;
      const target = m.route;
      const tx = core.platformX(target, time + 0.18, state.climax) + m.aim * Math.min(2.2, target.w);
      const dx = tx - p.x;
      // 가까이 오면 제동 거리를 남겨 발판을 지나치지 않는다.
      const stop = p.vx * 0.075;
      cmd.move = Math.abs(dx - stop) > 0.27 ? Math.sign(dx - stop) : 0;
      if (!p.grounded || time < m.takeoff) return;
      const sourceEdge = base && Math.abs(p.x - core.platformX(base, time, state.climax)) >= base.w / 2 - 0.55;
      const close = Math.abs(dx) < 3.35 + target.w * 0.33;
      if (close || sourceEdge || time - m.since > 0.54) {
        cmd.jump = true;
        m.takeoff = time + 0.12;
      }
    }

    return {
      inputs(state) {
        for (const p of state.players) {
          const m = memory.get(p.id);
          if (m) control(p, m, state);
        }
        return commands;
      }
    };
  }

  const api = {profiles: Object.freeze(profiles), createController, roster, randomSource};
  root.HopBots = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
