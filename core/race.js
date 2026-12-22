(function (root) {
  'use strict';

  const RULES = Object.freeze({
    dt: 1 / 30, gravity: 24, jump: 10.8, speed: 7.5, acceleration: 46,
    halfWidth: 0.385, halfHeight: 0.44, stun: 0.25, immunity: 3,
    cooldown: 7, warning: 2, limit: 300, floors: 340, spacing: 1.57,
    springStackLimit: 4, springStackBonus: 0.5,
    bossStun: 1, bossStunImmunity: 1.5, bossBoltDelay: 0.6,
    bossHeadX: 0.32, bossHeadBottom: 0.13, bossHeadTop: 0.75,
    bossDescendDrop: 2.0, bossDescendSpeed: 5, bossRamChance: 0.3, bossRamSpeed: 6, bossRamWindup: 0.8, bossChargeSpeed: 9,
    bossRamBodyDrop: 0.1, bossHullX: 0.58, bossHullBottom: 0.26, bossHullTop: 0.10,
    // 돌풍 회오리·망치는 생기고 hazardArm초 뒤부터 작용한다. 회오리 판정(중심 거리)은 그려진 고리 끝에 토끼 반폭·반높이를 더한 값이라 눈에 닿을 때만 민다.
    // gustSize는 회오리 그림의 배율이다. 바꾸면 판정도 가로 0.385+0.485×배율, 세로 0.44+0.30×배율로 맞춘다(check-gust가 확인한다).
    hazardArm: 0.65, gustSize: 1.6, gustReachX: 1.16, gustReachY: 0.92,
    // 불량 토끼 조준(탄 예고) 시간. 하강 조준·돌진(bossRamWindup)·스턴 규칙은 그대로다.
    boltAim: 0.55,
    // 유성우(모든 모드): 여러 줄이 같은 방향의 사선으로 showerGap 간격으로 지나간다. 첫 유성은 showerWarn초 뒤에 출발한다.
    // 한 줄에는 유성 1~showerTrainMax개가 showerTrainGap초 간격으로 같은 경로를 잇달아 지난다. 발판을 부술 수 있는 것은 줄의 첫 유성뿐이다.
    // 간격을 두어야 첫 유성을 우연히 지나친 토끼도 다음 유성에 걸린다(바짝 붙이면 이미 맞은 토끼만 더 맞는다).
    // 시작 x는 기준 고도를 가로지르는 지점이 코스 폭(±showerSpread)에 고르게 퍼지도록 정한다. 기준 고도 위 showerRise~아래 showerFall까지 날고 사라진다.
    showerWarn: 0.7, showerGap: 0.18, showerSpeed: 14, showerTrainMax: 3, showerTrainGap: 0.45, showerRise: 9, showerFall: 12, showerRadius: 0.48,
    showerAngleMin: 60, showerAngleMax: 70, showerSpread: 10.5,
    // 유성의 발판 파손(모든 모드): 유성 하나가 breakChance 확률로 발판을 지나다 한 곳을 부순다. 닿은 x가 가장자리에서 breakEdgeReach 이내면 가장자리가 깎이고
    // (그 가장자리부터 닿은 지점 +breakChipExtra까지, 최대 breakChipMax) 안쪽이면 폭 breakHole의 구멍이 난다.
    // 경로 보호: 남는 폭이 원래의 breakKeep 이상·breakMinTotal 이상, 남는 조각은 각각 breakMinPiece 이상, 발판당 breakPerPad곳, 유성우 한 번에 breakPerShower곳.
    // breakRecent는 스냅샷에 싣는 최근 파손 구간(초), breakSkipWidth 이상의 넓은 발판은 구조물(갑판·마감·준비 발판)이라 부수지 않는다.
    breakChance: 0.15, breakHole: 1.0, breakEdgeReach: 0.9, breakChipExtra: 0.4, breakChipMax: 1.0,
    breakKeep: 0.6, breakMinTotal: 2.3, breakMinPiece: 1.2, breakPerPad: 2, breakPerShower: 2, breakRecent: 3, breakSkipWidth: 9.5,
    showerCount: 6, showerCountDiv: 150, showerCountMax: 8, // 줄 수: 대전·연습 showerCount, 무한은 min(showerCountMax, showerCount + floor(선두 층 / showerCountDiv))
    // 무한 모드 유성우 기준 토끼의 순위 구간 가중(선두/중간/나머지 = showerLead/showerMid/나머지). 이전에는 attackLead·attackMid(0.40·0.35 → 선두 40/중간 35/후미 25)를 같이 썼다.
    // 선두 +10%p, 중간·후미는 현재 비율(35:25)대로 덜어 50/29/21. 불량 토끼 조준(attackLead/attackMid)은 그대로다. 대전·연습은 raceMeteorLead가 이미 0.65라 그대로 둔다.
    showerLead: 0.50, showerMid: 0.29,
    // 아이템 종류: 대상 토끼가 선두면 도약 사탕 itemSpringChance(나머지 보호 방울), 선두가 아니면(중간·후미) 보호 방울 +10%p(사탕 확률을 itemOffLeadShield만큼 낮춘다).
    // (이전: 모든 대상에게 사탕 68% / 방울 32%)
    itemSpringChance: 0.68, itemOffLeadShield: 0.10,
    raceMeteorLead: 0.65, // 대전·연습의 유성우 기준 토끼: 이 확률로 선두, 아니면 조건을 만족한 토끼 중 균등(기존 값)
    // 무한 모드(endless) 전용 상수. race/practice 규칙에는 쓰이지 않는다.
    meteorFloor: 100, meteorBase: 8.0, meteorDiv: 70, meteorMin: 2.4, meteorJitter: 2,
    // 공격 대상의 순위 구간 가중(선두/중간/후미 = attackLead/attackMid/나머지). 유성우 기준 토끼와 불량 토끼(1번) 조준에 쓴다. 중간은 선두를 뺀 윗절반, 후미는 아랫절반.
    // (이전: 불량 토끼 1번은 항상 선두, 유성 기준은 선두 65%)
    attackLead: 0.40, attackMid: 0.35,
    // 방해물(돌풍·망치) 배치 대상의 순위 구간 가중. 기존 분포(1-r^1.8)는 선두 약 31%·중간 약 46%·후미 약 23%였다.
    hazardLead: 0.25, hazardMid: 0.45,
    // 충전 점프: 0.472초를 넘겨 기다릴 때 더해지는 추가 발사 속도의 상한(m/s)과 초당 기울기(대전 값은 2.8·48 고정).
    // (이전 2.8·48. 만점 충전 기준 추가 상승 높이 2.59m → 2.01m)
    endlessChargeMax: 2.2, endlessChargeSlope: 40,
    // 일반 충전의 상한(m/s). 접지 시간이 길수록 늘어나는 기울기는 chargeBonus에 65로 고정이다. (이전 10 → 8: 만충 점프 높이 11.6m → 9.7m)
    chargeOrdinaryMax: 8,
    // 발판 붕괴 시각 = 시작 + 56층까지 층당 step + 56층 이후 층당 lateStep (초). 대전·무한·연습이 각자 값을 가진다.
    // 충전 상한을 낮춰 올라가는 속도가 줄어든 만큼 늦춘 값이다. (이전 대전·무한 36·0.76·1.05. 연습은 붕괴가 아니라 150초 제한에서 갈려 1.36 그대로)
    raceCollapseStart: 38, raceCollapseStep: 0.82, raceCollapseLateStep: 1.05,
    endlessCollapseStart: 40, endlessCollapseStep: 0.88, endlessCollapseLateStep: 1.2,
    practiceCollapseStep: 1.36,
    // 도약 사탕의 추격 보너스: 선두와 벌어진 거리(상한 endlessGapMax m) 1m당 발사 속도·지속 시간 증가율(대전 값은 24·0.37·0.23 고정), 사탕 배치의 낮은 쪽 편중 지수(대전 값은 1.8).
    // (이전 24·0.37·0.23·1.8)
    endlessGapMax: 24, endlessGapJump: 0.30, endlessGapTime: 0.20, endlessItemExp: 1.5,
    // 조각 이음매: 폭 seamNarrow 이하 발판에서 폭 seamNarrow 이하 발판으로 seamHigh 이상 오르는 접합은 seamRise로 낮춘다.
    seamRise: 1.75, seamHigh: 1.9, seamNarrow: 2.9,
    bossFloors: Object.freeze([120, 250, 380]), bossGapMin: 0.55, bossGapDiv: 900,
    weatherFirst: 45, weatherWarning: 3, weatherActive: 12, solarActive: 8, weatherGapBase: 16, weatherGapDiv: 30, weatherGapMin: 6,
    galeAir: 9, galeGround: 3, galeMax: 4.5, galeDecay: 12, galeFlip: 4,
    rainBrake: 0.35, rainTurn: 0.7,
    // "힘내요" 버프: 살아 있는 토끼가 cheerMinAlive 마리 이상일 때 cheerDelay초 연속 꼴찌면 cheerDuration초 동안 모든 점프 정점이 cheerRise m 높아지고, 받은 시점부터 cheerCooldown초 동안은 다시 받지 못한다.
    cheerDelay: 10, cheerRise: 2, cheerDuration: 10, cheerCooldown: 60, cheerMinAlive: 3,
    // 우주 묶음(대전·연습·무한): 토끼가 우주 경계(map.spaceY) 위에 있는 동안만 적용한다(착용 여부가 아니라 현재 위치 기준, 아래로 내려오면 일반 물리).
    // 발사 속도는 이륙하는 발판(발 높이)이 경계 이상일 때 spaceJumpBonus m/s 늘고, 중력은 매 틱 현재 발 높이가 경계 이상이고 내려오는 중(vy<0)일 때만 spaceFallGravity배다.
    // 이륙 층이 경계 이상인 층간 간격은 spaceRiseScale배(경계를 처음 넘는 한 층은 그대로). 대전·연습의 경계는 확대 전 코스 높이의 spaceRatio배다.
    spaceJumpBonus: 1.0, spaceFallGravity: 0.85, spaceRiseScale: 1.2, spaceRatio: 0.65,
    quakeAmp: 0.35, quakePeriod: 0.9, quakeFade: 0.3
  });
  const { dt, halfHeight, halfWidth } = RULES;
  const physicsSubsteps=3;
  const empty = Object.freeze({});
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

  function random(seed) {
    let state = seed >>> 0;
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let n = Math.imul(state ^ state >>> 15, state | 1);
      n ^= n + Math.imul(n ^ n >>> 7, n | 61);
      return ((n ^ n >>> 14) >>> 0) / 4294967296;
    };
    // 내부 상태 저장·복원(무한 모드 우주 경계 구간의 재시도가 경계 아래 맵을 바꾸지 않게 난수 위치를 맞추는 데 쓴다).
    next.state = () => state;
    next.restore = value => { state = value >>> 0; };
    return next;
  }

  // 지진(quake) 악천후의 발판 흔들림. 예고·종료 구간에서는 0이고 시작·끝 0.3초는 서서히 커지고 줄어든다.
  function quakeShift(p, t, weather) {
    const fade = RULES.quakeFade;
    const envelope = clamp(Math.min((t - weather.startsAt) / fade, (weather.endsAt - t) / fade), 0, 1);
    if (!envelope) return 0;
    return envelope * RULES.quakeAmp * Math.sin(p.phase * 3 + t * 2 * Math.PI / RULES.quakePeriod);
  }

  // weather는 선택 인자다. 스냅샷의 weather(또는 null)를 그대로 넘기면 지진 흔들림이 더해진다.
  function platformX(p, t, climax, weather) {
    if (p.kind === 'start' || p.kind === 'goal') return p.x;
    const movement = p.amplitude * Math.sin(p.phase + t * 1.45);
    const tremor = climax ? 0.17 * Math.sin(p.phase + t * 3.8) : 0;
    if (weather && weather.kind === 'quake') return p.x + movement + tremor + quakeShift(p, t, weather);
    return p.x + movement + tremor;
  }

  // 발판의 구멍(holes: 발판 중심 기준 상대 구간 [x0,x1] 목록, 정렬·비중첩)을 뺀 남은 윗면 구간들.
  function solidSegments(pad) {
    const half = pad.w / 2, out = [];
    let at = -half;
    for (const [a,b] of pad.holes || []) {
      if (a > at) out.push([at,a]);
      at = Math.max(at, b);
    }
    if (at < half) out.push([at,half]);
    return out;
  }

  // 발 중심의 발판 중심 기준 상대 위치 rel에서 발판이 받쳐 주는가. 가장자리 허용폭(halfWidth*.56)도 구멍이 가장자리에 닿아 있으면 함께 사라진다.
  function padSupports(pad, rel) {
    const half = pad.w / 2;
    if (Math.abs(rel) > half + RULES.halfWidth * .56) return false;
    if (!pad.holes) return true;
    for (const [a,b] of pad.holes) {
      if (rel > a && rel < b) return false;
      if (b >= half - 1e-9 && rel >= a) return false;
      if (a <= -half + 1e-9 && rel <= b) return false;
    }
    return true;
  }

  // 발판 pad의 상대 위치 u에 유성이 닿았을 때의 새 구멍 목록(경로 보호 규칙 ①~④). 부술 수 없으면 null.
  // soleInRow: 그 층에 발판이 하나뿐인가(가장자리 깎기만 허용). 순수 함수라 난수를 쓰지 않는다.
  function breakPad(pad, u, soleInRow) {
    if (pad.kind === 'start' || pad.kind === 'goal' || pad.w >= RULES.breakSkipWidth) return null;
    const half = pad.w / 2, old = pad.holes || [];
    if (old.length >= RULES.breakPerPad) return null;
    u = clamp(u, -half, half);
    let hole;
    if (u - -half <= RULES.breakEdgeReach) hole = [-half, Math.min(u + RULES.breakChipExtra, -half + RULES.breakChipMax)];
    else if (half - u <= RULES.breakEdgeReach) hole = [Math.max(u - RULES.breakChipExtra, half - RULES.breakChipMax), half];
    else if (soleInRow) return null;
    else hole = [u - RULES.breakHole / 2, u + RULES.breakHole / 2];
    // 소수 셋째 자리로 반올림하되 가장자리에 붙은 끝은 정확히 가장자리 값으로 둔다(반올림 자투리 방지). 규칙은 반올림한 값으로 판정한다.
    const round = v => Math.abs(v-half) < .002 ? half : Math.abs(v+half) < .002 ? -half : Math.round(v*1000)/1000;
    hole = hole.map(round);
    // 기존 구멍과 합치고 ②: 너무 작은 자투리는 함께 없앤다(그 구간을 구멍에 넣고 다시 합친다).
    const join = list => {
      const out = [];
      for (const h of list.map(v => [v[0],v[1]]).sort((x,y) => x[0]-y[0])) {
        const last = out.at(-1);
        if (last && h[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], h[1]);
        else out.push(h);
      }
      return out;
    };
    let merged = join([...old, hole]);
    const scraps = solidSegments({w: pad.w, holes: merged}).filter(([a,b]) => b - a < RULES.breakMinPiece);
    if (scraps.length) merged = join([...merged, ...scraps]);
    const result = merged;
    const left = solidSegments({w: pad.w, holes: result}).reduce((sum,[a,b]) => sum + b - a, 0);
    if (left < pad.w * RULES.breakKeep || left < RULES.breakMinTotal || result.length > RULES.breakPerPad) return null;
    return result;
  }

  // 구멍으로 나뉜 조각을 각각 발판으로 본 맵(검사용 사본). 경로 증명(validateMap)을 파손 뒤 모양에 그대로 적용하기 위한 것이다.
  function mapWithBreaks(map) {
    const platforms = [], levels = map.levels.map(row => {
      const out = [];
      for (const pad of row) {
        const parts = pad.holes?.length ? solidSegments(pad).map(([a,b]) => ({...pad, holes:null, x:pad.x+(a+b)/2, w:b-a})) : [{...pad}];
        for (const part of parts) { part.id = platforms.length; platforms.push(part); out.push(part); }
      }
      return out;
    });
    return {...map, platforms, levels};
  }

  // breakPad의 규칙에 더해, 부순 뒤에도 코스 전체의 경로 증명이 통과할 때만 구멍 목록을 돌려준다(통과하지 못하면 null).
  // 파손은 드물어(판당 수 회) 맵 전체를 다시 증명해도 비용이 작다. 방장만 호출한다.
  function tryBreak(map, pad, u, soleInRow) {
    const holes = breakPad(pad,u,soleInRow);
    if (!holes) return null;
    const before = pad.holes;
    pad.holes = holes;
    const ok = validateMap(mapWithBreaks(map));
    pad.holes = before;
    return ok ? holes : null;
  }

  // 방장이 보낸 파손 기록(i 순번, p 발판 id, h 그 발판의 새 구멍 목록)을 순서대로 적용한다. 지금까지 적용한 개수는 map.breakCount에 둔다.
  // 모두 적용돼 count와 같으면 true, 빠진 기록이 있으면 false(전체 목록을 다시 받아야 한다).
  function applyBreaks(map, breaks, count) {
    let n = map.breakCount || 0;
    for (const b of [...(breaks || [])].sort((a,c) => a.i-c.i)) {
      if (b.i < n) continue;
      if (b.i > n) break;
      const pad = map.platforms[b.p];
      if (!pad) break;
      pad.holes = b.h.map(v => [v[0],v[1]]);
      n++;
    }
    map.breakCount = n;
    return n === (count || 0);
  }

  // 무한 모드 조각 난도 환산의 기준 층수. 대전 코스 층수를 줄여도 무한 모드 맵이 달라지지 않도록 344로 고정한다.
  const ENDLESS_DIFFICULTY_FLOORS = 344;
  const COURSES = {
    race: {floors: RULES.floors, limit: 300},
    practice: {floors: 110, limit: 150},
    // 무한 모드: 맵을 구간 단위로 이어 붙이므로 고정 층수가 없다(조각 생성기 참고).
    endless: {limit: 300}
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
      const progress=Math.min(1,base/floors);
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

  // resume은 무한 모드 구간 이어 붙이기용 선택 인자다(basicOnly:true면 기본 점프만 허용). {from, rows:[{id,arrival,x}]}를 주면 그 층부터 이어서 검사하고,
  // 통과 후 다음 이어 검사를 위한 상태를 resume.out에 남긴다.
  function validateMap(map, route, resume) {
    if(!map?.levels?.length || !Array.isArray(map.barriers) || !Array.isArray(map.levelYs) ||
       map.levels.some((row,i)=>!row?.length || row[0].y!==map.levelYs[i]))return false;
    const rows=groupBarriers(map), normal=RULES.jump, gravity=RULES.gravity;
    // 무한 모드의 경로 증명은 제한시간이 아니라 발판 붕괴 시각만 따진다(최상층은 제한시간 안에 닿을 수 없다).
    const horizon=map.mode==='endless' ? Infinity : map.limit;
    const arrivalTicks=new Float64Array(map.platforms.length).fill(Infinity);
    const landingX=new Float64Array(map.platforms.length), edges=route ? [] : null;
    if(resume?.rows)for(const r of resume.rows){arrivalTicks[r.id]=r.arrival;landingX[r.id]=r.x;}
    else for(const p of map.levels[0])if(p.kind==='start')arrivalTicks[p.id]=0;
    if(route)route.length=0;

    // 접지 틱마다 실제로 낼 수 있는 속도만 열거한다. 완충 이후에는 같은 속도가 유지된다.
    // 우주 장비를 착용한 토끼(우주 경계 이상의 층에서 이륙)는 기본 발사 속도가 spaceJumpBonus만큼 높다. 층 i에서 이륙하는 토끼는 levelYs[i]가 경계 이상일 때만 착용 상태로 본다.
    const spaceY=resume?.plain ? Infinity : map.spaceY ?? Infinity; // 이 값 이상의 발 높이에서는 우주 물리(발사 +bonus, 하강 중력 배율)가 적용된다
    const makeLaunches=base=>{
      const list=[{velocity:base,minimumTicks:1}];
      const full=base+chargeBonus(36,2,map.mode);
      for(let ticks=1;list.at(-1).velocity<full;ticks++){
        const velocity=base+chargeBonus(36,ticks*dt,map.mode);
        if(velocity!==list.at(-1).velocity)list.push({velocity,minimumTicks:ticks});
      }
      if(resume?.basicOnly)list.length=1; // 조각 단독 검사용: 충전 점프 없이 기본 점프만으로 통과하는지 본다.
      return list;
    };
    const launchSets={plain:makeLaunches(normal),suit:makeLaunches(normal+RULES.spaceJumpBonus)};
    let launchBase=normal, fall=gravity; // 지금 검사 중인 층의 기본 발사 속도와 내려올 때의 중력(우주 층에서만 달라진다)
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
    // 정점이 우주 경계 위로 올라가는 점프의 착지 틱: Rapier의 한 틱(3개 하위 단계, 속도 갱신 뒤 위치 이동)을 그대로 따라 한다.
    // 중력은 틱 시작 시점의 높이·속도로 정한다(코어 step과 같다). 반환은 높이가 catch 이하가 되는 첫 틱.
    function simulateFlightTicks(low,velocity,catchHeight) {
      let y=0,vy=velocity;
      for(let tick=1;tick<400;tick++){
        const g=gravity*gravityScale(low+y>=spaceY-1e-6,vy), sub=dt/3;
        for(let k=0;k<3;k++){vy-=g*sub;y+=vy*sub;}
        if(vy<0 && y<=catchHeight)return tick;
      }
      return 400;
    }
    // 정점(절대 높이 apex)에서 catch 높이까지 내려오는 시간. 경계(spaceY) 이상 구간은 spaceFallGravity배 중력, 그 아래는 일반 중력이다.
    function descentSeconds(apex,catchAbs) {
      const gSpace=gravity*RULES.spaceFallGravity, loss=gSpace*dt/6;
      const upper=apex-Math.max(catchAbs,spaceY-1e-6);
      if(upper<=0)return (Math.sqrt((gravity*dt/6)**2+2*gravity*(apex-catchAbs))-gravity*dt/6)/gravity;
      const t1=(Math.sqrt(loss**2+2*gSpace*upper)-loss)/gSpace;
      if(catchAbs>=spaceY-1e-6)return t1;
      const v1=Math.sqrt(2*gSpace*upper), lower=spaceY-1e-6-catchAbs;
      return t1+(Math.sqrt(v1**2+2*gravity*lower)-v1)/gravity;
    }
    function fallAfterBump(effective,ceiling,landing) {
      const up=(effective-Math.sqrt(effective**2-2*gravity*ceiling))/gravity;
      const loss=fall*dt/6;
      const down=(Math.sqrt(loss**2+2*fall*(ceiling-landing-.018))-loss)/fall;
      return Math.ceil(up/dt)+Math.ceil(down/dt);
    }
    function departure(arrived,distance,minimumTicks,velocity) {
      const walkingTicks=Math.ceil(travelSeconds(distance)/dt)+1;
      let contactTicks=Math.max(walkingTicks,minimumTicks);
      if(velocity>launchBase)contactTicks=Math.max(contactTicks,Math.floor(35/dt)+1-arrived);
      const launchTick=arrived+contactTicks;
      const actual=launchBase+chargeBonus(launchTick*dt,contactTicks*dt,map.mode);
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
      const velocity=launchBase+chargeBonus(launchTick*dt,walkingTicks*dt,map.mode);
      const effective=velocity-gravity*dt/6;
      const height=closest.y-closest.h/2-2*halfHeight-prev.y;
      if(height<=.018 || velocity**2/(2*gravity)<=height+.1)return null;
      const flightTicks=fallAfterBump(effective,height,0);
      if((launchTick+flightTicks)*dt>=Math.min(closest.collapseAt,prev.collapseAt))return null;
      return {x:resetX,walkingTicks,launchTick,flightTicks,velocity};
    }
    for(let i=resume?.from||0;i<map.levels.length-1;i++){
      const prevRow=map.levels[i],low=map.levelYs[i];
      const suited=low>=spaceY-1e-6;
      launchBase=suited?normal+RULES.spaceJumpBonus:normal;
      fall=suited?gravity*RULES.spaceFallGravity:gravity;
      for(const {velocity,minimumTicks} of suited?launchSets.suit:launchSets.plain){
        // Rapier는 한 물리 틱을 세 하위 단계로 적분한다. 그 정점 아래에서 가장 높은 층만 착지 후보로 삼는다.
        const effective=velocity-gravity*dt/6, peak=effective**2/(2*gravity);
        const j=levelAtY(map,low+peak+.035);
        if(j<=i)continue;
        const nextRow=map.levels[j],rise=map.levelYs[j]-low;
        if(rise+.12>=peak)continue;
        const catchHeight=rise+(nextRow[0].kind==='goal'?0:.018);
        // 정점이 우주 경계 위로 올라가면 오를 때(중력 그대로)와 내려올 때(경계 위에서만 spaceFallGravity배)를 나누어 계산한다. 경계 아래만 오가는 점프의 식은 그대로다.
        const flight=low+peak<spaceY-1e-6 ? (effective+Math.sqrt(effective**2-2*gravity*catchHeight))/gravity :
          effective/gravity+descentSeconds(low+peak,low+catchHeight);
        const flightTicks=low+peak<spaceY-1e-6 ? Math.ceil(flight/dt) : simulateFlightTicks(low,velocity,catchHeight);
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
            if(launch.launchTick*dt>=prev.collapseAt || arrival*dt>=Math.min(next.collapseAt,horizon) ||
                arrival>=arrivalTicks[next.id])continue;
            arrivalTicks[next.id]=arrival;landingX[next.id]=land;
            if(edges)edges[next.id]={from:prev.id,to:next.id,startX:x0,takeoff,land,...launch,flightTicks:airborne,reset};
          }
        }
      }
    }
    const goal=map.levels.at(-1).find(p=>(p.kind==='goal' || map.mode==='endless') && Number.isFinite(arrivalTicks[p.id]));
    if(resume && goal){
      // 맨 위 7개 층을 뺀 그 아래 13개 층의 도착 상태만 남긴다. 맵 꼭대기에서는 더 높은 층이 아직 없어 최고점이 가장 높은 층으로
      // 잘려 계산되므로(한 번의 점프로 닿는 층은 8층을 넘지 않는다) 꼭대기 근처 도착 상태는 이어 붙일 때 다시 계산해야 한다.
      // 충전 상한을 낮춘 뒤 잘린 값을 그대로 이어 쓴 구간이 처음부터 다시 검사하면 실패하는 시드 82 사례가 나왔다.
      const from=Math.max(0,map.levels.length-20);
      resume.out={from,rows:map.levels.slice(from,Math.max(from,map.levels.length-7)).flat().map(p=>({id:p.id,arrival:arrivalTicks[p.id],x:landingX[p.id]}))};
    }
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

  // opts: flat(우주 규칙 이전 코스), out(결과 기록용 객체: 층 루프가 끝난 난수 위치 loopEnd), spaceY·reseedAfter·reseed·loopEnd(경계 구간 재시도용: 경계는 고정하고 reseedAfter층 다음부터 난수열을 바꾼다)
  function makeTerrain(seed,mode,rng,attempt,opts={}) {
    const flat=Boolean(opts.flat), original=rng;
    const {floors,limit}=COURSES[mode];
    const platforms=[], levels=[], levelYs=[], barriers=[], gates=gatePlan(floors,mode,rng);
    const mirror=rng()<0.5?-1:1;
    const opening=[
      [0,0,18,'start'],[4.35,1.37,3.35,'perch'],[0.55,1.81,6.2,'catch'],
      [-4.05,1.16,3.05,'perch'],[-0.15,1.99,3.1,'perch'],[3.7,1.4,3.7,'terrace']
    ];
    let room=[],cursor=0,entrance=0,direction=1,lastX=0,y=0,previousRise=0;
    const rises=[]; // 층별 확대 전 간격(우주 구역 간격 확대를 뒤에서 한 번에 적용하기 위해 모아 둔다)
    let switched=false;
    for(let level=0;level<=floors;level++){
      if(opts.reseed && !switched && level>opts.reseedAfter){switched=true;rng=opts.reseed();cursor=room.length;}
      const row=[];levels.push(row);
      const progress=Math.min(1,level/floors), end=level===floors;
      const collapseAt=end?limit+20:mode==='practice'?55+level*RULES.practiceCollapseStep:RULES.raceCollapseStart+Math.min(level,56)*RULES.raceCollapseStep+Math.max(0,level-56)*RULES.raceCollapseLateStep;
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
      previousRise=rise;rises.push(rise);
      y=Math.round((y+rise)*1000)/1000;levelYs.push(y);
      if(!gates.has(level-1))lastX=pads[0].x;
      for(const pad of pads){
        const moving=level>9 && pad.role!=='catch' && !end && !gates.has(level) && !gates.has(level-1) && rng()<(progress<.6?.16:.30);
        const kind=level===0?'start':end?'goal':moving?'moving':level>8 && rng()<.4?'wafer':'cloud';
        const p={id:platforms.length,level,...pad,y,kind,amplitude:moving?.22+.35*rng():0,phase:rng()*2*Math.PI,collapseAt};
        platforms.push(p);row.push(p);
      }
    }
    // 우주 구역: 경계는 간격 확대 전 코스 높이의 spaceRatio배로 고정한다(확대로 경계가 바뀌는 순환 정의를 피한다). 경계 층 이상의 층에서 위로 오르는 간격만 spaceRiseScale배다.
    // 경계 층까지 오르는 간격과 그 아래는 y 계산이 위 루프와 같아 맵이 그대로다. 난수는 쓰지 않는다.
    const spaceY=opts.spaceY ?? y*RULES.spaceRatio;
    if(opts.out)opts.out.loopEnd=original.state();
    if(opts.reseed){rng=original;original.restore(opts.loopEnd);} // 철골 문 위상은 재시도 전과 같은 난수 위치에서 이어 뽑는다
    for(let level=1;level<=floors;level++){
      const next=Math.round((levelYs[level-1]+rises[level]*(!flat && levelYs[level-1]>=spaceY-1e-6?RULES.spaceRiseScale:1))*1000)/1000;
      levelYs[level]=next;
      for(const p of levels[level])p.y=next;
    }
    y=levelYs[floors];
    const map={mode,limit,retries:attempt,seed:seed>>>0,width:18,goalY:y,levelYs,meterRows:indexHeights(levelYs),platforms,levels,barriers,spaceY};
    for(const [level,gate] of gates)buildGate(map,gate,level,rng);
    addShutterCrossings(map,gates);
    map.barrierRows=groupBarriers(map);
    return map;
  }

  // ───────── 무한 모드(endless) 조각 기반·구간 이어 붙이기 생성 ─────────
  // 행 표기: [rise, [offset,width,amp?], ...] — offset은 입구 x 기준(진행 방향 +), amp는 움직이는 발판 진폭.
  // disabled:true인 조각은 라이브러리에 남기되 배치하지 않는다.
  const PIECES = Object.freeze([
    {id:'zigzag',name:'지그재그',grade:1,intent:'좌우 번갈아 뛰는 기본기',rows:[[1.25,[2.6,4.2]],[1.55,[-0.4,4.0]],[1.3,[2.8,3.8]],[1.6,[-0.2,3.8]],[1.35,[2.6,4.4]]]},
    {id:'wide-stairs',name:'넓은 계단',grade:1,intent:'한 방향으로 오르다 되돌아옴',rows:[[1.1,[2.4,5.2]],[1.5,[4.8,4.6]],[1.2,[7.0,4.2]],[1.7,[4.6,4.6]],[1.3,[2.0,5.4]]]},
    {id:'rest',name:'쉼터',grade:1,rest:true,intent:'숨 고르기, 넓은 발판',rows:[[1.2,[1.5,7.5]],[1.6,[4.0,3.6],[-2.6,3.2]],[1.3,[1.0,6.5]]]},
    {id:'narrow-stairs',name:'좁은 계단',grade:2,intent:'착지 정밀도',rows:[[1.5,[2.6,2.9]],[1.6,[5.2,2.7]],[1.5,[7.6,2.6]],[1.7,[5.0,2.7]],[1.6,[2.4,2.9]],[1.4,[0.2,3.6]]]},
    {id:'fork',name:'갈림길',grade:2,intent:'곧은 좁은 길(빠름) vs 돌아가는 넓은 길(안전)',rows:[[1.6,[0.4,2.4],[4.6,5.0]],[1.7,[0.6,2.4],[6.8,4.6]],[1.6,[0.2,2.5],[4.4,4.8]],[1.4,[1.0,5.6]]]},
    {id:'raft',name:'구름 뗏목',grade:2,intent:'움직이는 발판 타이밍',rows:[[1.3,[2.4,4.6]],[1.6,[5.0,3.4,0.45]],[1.5,[2.2,3.4,0.45]],[1.6,[5.0,3.4,0.45]],[1.3,[2.4,4.8]]]},
    {id:'stepping-stones',name:'징검다리',grade:2,intent:'같은 높이에서 가로로 건너뛰기',rows:[[1.4,[2.0,2.3],[5.2,2.3],[8.4,2.3]],[1.7,[8.0,3.0]],[1.5,[4.8,2.3],[1.6,2.3]],[1.6,[1.0,4.6]]]},
    {id:'big-leap',name:'큰 도약',grade:3,intent:'최대 높이·최대 거리 점프 연속, 아래층이 받아 줌',rows:[[2.0,[3.2,2.6]],[1.0,[0.2,5.6]],[2.05,[3.3,2.5]],[1.0,[6.4,5.0]],[2.0,[3.2,2.8]]]},
    {id:'bottleneck',name:'병목',grade:3,bottleneck:true,intent:'한 줄 통로에서 몸싸움',rows:[[1.3,[1.2,6.4]],[1.8,[1.2,2.4]],[1.7,[1.4,2.4]],[1.3,[1.0,6.0]]]},
    {id:'swing-bridge',name:'흔들 다리',grade:3,intent:'크게 움직이는 발판에 올라타 건너기',rows:[[1.3,[2.0,4.4]],[1.7,[5.0,3.6,1.0]],[1.5,[8.0,2.8]],[1.7,[5.2,3.2,0.8]]]},
    {id:'needle-stairs',name:'바늘 계단',grade:3,intent:'좁고 움직이는 발판 혼합',rows:[[1.6,[2.8,2.5]],[1.6,[5.6,2.4,0.3]],[1.7,[2.8,2.4]],[1.6,[0.0,2.4,0.3]],[1.4,[2.6,3.8]]]},
    {id:'lookout',name:'전망대',grade:1,rest:true,intent:'조각 사이 연결·회복',rows:[[1.3,[0.8,8.0]],[1.5,[3.0,4.0]]]}
  ]);
  // 기존 rooms 5개는 '기본' 조각으로 편입한다(등급은 표시용 — 40% 몫으로 따로 뽑히므로 등급 가중에는 쓰이지 않는다).
  const ROOM_GRADES = [1,2,2,2,1];
  const SEGMENT = {first:200,step:100,retries:16,growMargin:60};
  const SPACE_Y = 357; // 우주복 경계(m). 대전 344층의 65% 지점 높이의 시드 평균에 맞춘 고정값(대전이 340층으로 줄었어도 무한 모드 맵이 달라지지 않게 그대로 둔다)
  const endlessState = new WeakMap();

  // (시드, 구간 번호, 재시도 번호)에서만 파생하는 난수. 시간·기기와 무관하다.
  function segmentRng(seed,index,attempt) {
    let h=(seed>>>0)^0x5bd1e995;
    for(const v of [index+1,attempt+1]){
      h=Math.imul(h^v,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);h^=h>>>16;
    }
    return random(h>>>0);
  }

  const collapseTime = level => RULES.endlessCollapseStart+Math.min(level,56)*RULES.endlessCollapseStep+Math.max(0,level-56)*RULES.endlessCollapseLateStep;

  // 병목류 조각: 8명이 가장 좁은 층을 지나가는 데 걸리는 시간이 그 층들의 붕괴 시각 폭보다 짧아야 한다.
  function bottleneckOk(piece,level) {
    if(!piece.bottleneck)return true;
    const capacity=Math.min(...piece.rows.map(([,...pads])=>pads.reduce((n,[,w])=>n+Math.floor(w/1.1),0)));
    const need=Math.ceil(8/Math.max(1,capacity))*.9;
    return need<=collapseTime(level+piece.rows.length)-collapseTime(level);
  }

  // 조각 한 개를 구체 좌표의 행 목록으로 바꾼다. 좌우 방향·폭/위치/단차 변주는 rng에서만 정한다.
  function pieceRows(piece,lastX,rng) {
    const entrance=clamp(lastX,-5.8,5.8);
    const overflow=dir=>{
      let left=0,right=0;
      for(const [,...pads] of piece.rows)for(const [off,w] of pads){
        const x=entrance+dir*off;
        left=Math.max(left,-8.8-(x-w/2));right=Math.max(right,x+w/2-8.8);
      }
      return {shift:left-right,over:left+right};
    };
    let dir=entrance>1?-1:entrance< -1?1:rng()<.5?-1:1;
    if(overflow(dir).over>.3 && overflow(-dir).over<overflow(dir).over)dir=-dir;
    const {shift}=overflow(dir);
    return piece.rows.map(([base,...pads])=>({
      rise:clamp(base+(rng()-.5)*.2,1.0,2.06),
      pads:pads.map(([off,w0,amp=0])=>{
        const w=Math.max(2.3,w0+(rng()-.5)*.44), edge=8.8-w/2-amp;
        const x=clamp(entrance+dir*off+shift+(rng()-.5)*.48,-edge,edge);
        return {x,w,amp,role:w>=5?'catch':w>=4?'terrace':'perch'};
      })
    }));
  }

  // 기존 room을 count행까지 구체화한다(철골 앞에서 잘릴 수 있다). 규칙은 makeTerrain과 같다.
  function roomRows(room,count,lastX,rng) {
    const entrance=clamp(lastX,-5.8,5.8);
    const direction=entrance>1?-1:entrance< -1?1:rng()<.5?-1:1;
    return room.slice(0,count).map(([offset,step,width,branch])=>{
      const w=width+(rng()-.5)*.45, edge=8.8-w/2;
      const rise=step+(rng()-.5)*.19;
      const x=clamp(entrance+direction*offset+(rng()-.5)*.48,-edge,edge);
      const pads=[{x,w,amp:0,role:w>=5?'catch':w>=4?'terrace':'perch',movable:true}];
      if(branch){
        const bw=2.65+rng()*1.25,limitX=8.85-bw/2;
        let side=direction*Math.sign(branch);
        if(Math.abs(x+side*Math.abs(branch))>limitX+.7)side=-side;
        const bx=clamp(x+side*Math.abs(branch),-limitX,limitX);
        if(Math.abs(bx-x)>(w+bw)/2+.9)pads.push({x:bx,w:bw,amp:0,role:'fork',movable:true});
      }
      return {rise,pads};
    });
  }

  function gradeWeights(level) {
    return level<80?[.7,.3,0]:level<220?[.3,.5,.2]:[.2,.4,.4];
  }

  // 이 구간의 철골 문 계획. 한 묶음(1~3개)은 구간 끝에서 잘리지 않게 줄이거나 버린다.
  function planSegmentGates(lo,hi,index,rng) {
    const gates=new Map();
    let base=index===0?6:lo+4+Math.floor(rng()*8);
    for(;;){
      const progress=Math.min(1,base/ENDLESS_DIFFICULTY_FLOORS);
      let count=progress<0.34 ? 1 : progress<0.75 ? 2 : 3;
      const facing=rng()<0.5 ? -1 : 1;
      while(count>0 && base+4*(count-1)+3>hi-4)count--;
      if(!count)break;
      for(let k=0;k<count;k++)gates.set(base+4*k,{dir:facing*(k%2?-1:1),stage:progress,group:0});
      base+=23+Math.floor(rng()*6);
    }
    return gates;
  }

  // 이 구간 안의 왕복문 위치. 구간을 넘나드는 쌍은 만들지 않고, 직전 왕복문과의 간격만 이어서 센다.
  function planCrossings(gates,previous) {
    const fixed=[...gates.keys()],plan=[];
    for(let i=1;i<fixed.length;i++){
      const left=fixed[i-1],right=fixed[i],level=Math.floor((left+right)/2);
      if(right-left<13 || level-previous<49)continue;
      previous=level;
      plan.push({level,dir:gates.get(left).dir});
    }
    return plan;
  }

  // 구간 한 개(lo..끝 층)의 행을 map.levels에 채운다. 실패해도 호출 쪽이 길이를 되돌린다.
  function fillSegment(map,rng,index,state,opts={}) {
    const lo=map.levels.length, hi=SEGMENT.first+SEGMENT.step*index;
    const gates=planSegmentGates(lo,hi,index,rng), crossings=planCrossings(gates,state.lastCrossing);
    const special=new Map(), stops=[hi];
    for(const [level,gate] of gates){special.set(level,{gate:true});special.set(level+1,{lastX:-4.9*gate.dir,afterGate:true});stops.push(level);}
    for(const c of crossings){special.set(c.level,{gate:true});special.set(c.level+1,{lastX:c.dir*2.85});stops.push(c.level);}
    const opening=[
      [0,0,18,'start'],[4.35,1.37,3.35,'perch'],[0.55,1.81,6.2,'catch'],
      [-4.05,1.16,3.05,'perch'],[-0.15,1.99,3.1,'perch'],[3.7,1.4,3.7,'terrace']
    ];
    const mirror=index===0 ? (rng()<0.5?-1:1) : 1;
    let y=lo?map.levelYs[lo-1]:0, previousRise=lo>1?y-map.levelYs[lo-2]:0, lastX=lo?map.levels[lo-1][0].x:0;
    const queue=[], units=[];
    let switched=false;
    let lastName=map.units.at(-1)?.name ?? null, sinceRest=0, restEvery=3+(rng()<.5?1:0), afterHard=false;
    function choose(level,span,cursor) {
      // 등급 3 조각은 뒤에 쉼터/전망대(2층 이상)가 올 자리를 남겨야 한다(끝까지 차지하거나 2층 이상 남김).
      const fits=p=>!p.disabled && p.rows.length<=span && (p.grade<3 || p.rest || span-p.rows.length!==1) && bottleneckOk(p,level);
      const pick=list=>list[Math.floor(rng()*list.length)];
      let piece=null;
      if((afterHard || (sinceRest>=restEvery && span>=3)) && !PIECES.some(p=>p.rest && p.name===lastName)){
        const rests=PIECES.filter(p=>p.rest && fits(p) && p.name!==lastName);
        if(rests.length)piece=pick(rests);
      }
      if(!piece && rng()<.6){
        const [w1,w2]=gradeWeights(level), r=rng(), first=r<w1?1:r<w1+w2?2:3;
        // 먼저 '남는 칸이 0이거나 4층 이상'인 조각만 본다(자투리가 잘린 room으로 채워지는 것을 줄인다). 없으면 제한을 푼다.
        for(const strict of [true,false])for(const grade of [first,...[1,2,3].filter(g=>g!==first)]){
          const list=PIECES.filter(p=>!p.rest && p.grade===grade && p.name!==lastName && fits(p) && (!strict || span-p.rows.length===0 || span-p.rows.length>=4));
          if(list.length){piece=pick(list);break;}
        }
      }
      if(piece)return {name:piece.name,grade:piece.grade,rest:!!piece.rest,kind:'piece',rows:pieceRows(piece,cursor,rng)};
      const choices=rooms.map((_,i)=>i).filter(i=>'기본 '+(i+1)!==lastName);
      const ri=pick(choices);
      return {name:'기본 '+(ri+1),grade:ROOM_GRADES[ri],rest:false,kind:'room',rows:roomRows(rooms[ri],span,cursor,rng)};
    }
    function refill(level) {
      const stop=Math.min(...stops.filter(s=>s>level));
      let span=stop-level, cursor=lastX, at=level;
      while(span>0){
        const unit=choose(at,span,cursor);
        units.push({name:unit.name,grade:unit.grade,kind:unit.kind,from:at,to:at+unit.rows.length-1});
        queue.push(...unit.rows);
        afterHard=unit.grade===3 && !unit.rest;
        if(unit.rest){sinceRest=0;restEvery=3+(rng()<.5?1:0);}else sinceRest++;
        lastName=unit.name;
        cursor=unit.rows.at(-1).pads[0].x;at+=unit.rows.length;span-=unit.rows.length;
      }
    }
    for(let level=lo;level<=hi;level++){
      const row=[];map.levels.push(row);
      const progress=Math.min(1,level/ENDLESS_DIFFICULTY_FLOORS), sp=special.get(level), end=level===hi;
      // 우주 경계 구간의 재시도: 경계 층 다음 층부터 새 난수열로 갈아탄다(그 아래 층은 기본 시도와 같은 난수열). 이미 만든 조각 대기열은 버린다.
      if(opts.reseed && !switched && y>=map.spaceY-1e-6){switched=true;rng=opts.reseed();queue.length=0;}
      let rise,pads;
      if(index===0 && level<opening.length){
        const [offset,step,w,role]=opening[level];
        rise=level ? step+(rng()-.5)*.16 : 0;
        pads=[{x:mirror*(offset+(level?(rng()-.5)*.44:0)),w,role,amp:0}];
      }else if(end || sp?.gate){
        rise=1.72+rng()*.36;
        pads=[{x:0,w:end?9.6:18,role:'terrace',amp:0}];
        queue.length=0;
      }else if(sp){
        rise=1.59+rng()*.33;
        pads=[{x:-5,w:4.6,role:'perch',amp:0},{x:2,w:4.9,role:'perch',amp:0}];
        queue.length=0;
      }else{
        if(!queue.length)refill(level);
        ({rise,pads}=queue.shift());
      }
      // 이음매 규칙: 폭 seamNarrow 이하 발판에서 폭 seamNarrow 이하 발판으로 seamHigh 이상 오르는 접합은 만들지 않는다(좁은 발판에서 큰 단차를 정밀하게 올라야 해 전원이 막힌 사례).
      // 철골 문 바로 위 층의 두 발판은 buildGate가 좁은 개구(폭 2.1~2.8)로 바꾸므로 좁은 층으로 본다.
      if(level>1 && rise>=RULES.seamHigh && pads.some(p=>p.w<=RULES.seamNarrow) &&
          (special.get(level-1)?.afterGate || map.levels[level-1].some(p=>p.w<=RULES.seamNarrow)))rise=RULES.seamRise;
      // 보통 홉 한 번에 위쪽 두 선반을 동시에 가로지르지 않도록, 낮은 단차 뒤에는 긴 단차를 놓는다.
      if(level>1)rise=Math.max(rise,2.52-previousRise);
      if(!opts.flat && y>=map.spaceY-1e-6)rise*=RULES.spaceRiseScale; // 우주 구역: 경계 층 이상에서 위로 오르는 간격이 넓어진다(조각·묶음·이어 붙이기 모두 같은 규칙)
      previousRise=rise;
      y=Math.round((y+rise)*1000)/1000;map.levelYs.push(y);
      lastX=sp && !sp.gate && !end ? sp.lastX : pads[0].x;
      const collapseAt=collapseTime(level);
      for(const pad of pads){
        let kind,amplitude=pad.amp||0;
        if(level===0)kind='start';
        else if(amplitude)kind='moving';
        else if(pad.movable && level>9 && pad.role!=='catch' && rng()<(progress<.6?.16:.30)){kind='moving';amplitude=.22+.35*rng();}
        else kind=level>8 && rng()<.4?'wafer':'cloud';
        row.push({id:-1,level,x:pad.x,w:pad.w,role:pad.role,y,kind,amplitude,phase:rng()*2*Math.PI,collapseAt});
      }
    }
    return {gates,crossings,units};
  }

  // 새 행들의 철골·왕복문을 붙이고 발판 id를 매긴다.
  function finishSegment(map,rng,lo,{gates,crossings},done) {
    for(const [level,gate] of gates)buildGate(map,gate,level,rng);
    const made=[];
    for(const c of crossings){
      const level=c.level,base=map.levels[level][0],row=map.levels[level+1];
      const target=row[0],side=row[1] || {...target},routeX=c.dir*2.85;
      Object.assign(base,{x:0,w:12.4,kind:'cloud',role:'shutter-launch',amplitude:0});
      Object.assign(target,{x:routeX,w:3.35,kind:'cloud',role:'shutter-landing',amplitude:0});
      Object.assign(side,{x:-c.dir*4.15,w:3.10,kind:'cloud',role:'fork',amplitude:0});
      map.levels[level]=[base];
      map.levels[level+1]=[target,side];
      const b={id:map.barriers.length,level,kind:'shutter',role:'shutter-crossing',routeX,
        x:routeX+c.dir*.40,y:target.y+.65,w:made.length+done?2.12:1.8,h:.30,
        amplitude:2.45,phase:target.phase,collapseAt:base.collapseAt};
      map.barriers.push(b);
      made.push({b,base,target});
    }
    for(const row of map.levels.slice(lo))for(const p of row){p.id=map.platforms.length;map.platforms.push(p);}
    for(const {b,base,target} of made){b.fromPad=base.id;b.toPad=target.id;}
  }

  // 구간 한 개를 이어 붙인다. 검사에 실패하면 되돌리고 (시드, 구간 번호, 재시도 번호)로 다시 만든다.
  function extendMap(map) {
    const state=endlessState.get(map);
    if(!state)throw Error('무한 모드 맵만 이어 붙일 수 있습니다.');
    const index=state.count, lo=map.levels.length, lengths=[map.levelYs.length,map.platforms.length,map.barriers.length];
    const spaceStart=lo>0 && map.levelYs[lo-1]>=map.spaceY-1e-6; // 첫 간격부터 우주 구역인 구간인가
    const restore=()=>{map.levels.length=lengths[0];map.levelYs.length=lengths[0];map.platforms.length=lengths[1];map.barriers.length=lengths[2];};
    for(let attempt=0;attempt<=SEGMENT.retries;attempt++){
      const seedOf=attempt===SEGMENT.retries?1:map.seed;
      const rng=segmentRng(seedOf,index,attempt);
      // 경계 아래에서 시작하는 구간은 우주 규칙 이전과 똑같이(간격 확대·우주 물리 없이) 먼저 만들어 검사한다. 이 결과가 경계 아래 맵을 정한다.
      const plan=fillSegment(map,rng,index,state,{flat:!spaceStart});
      const flatEnd=rng.state();
      finishSegment(map,rng,lo,plan,state.crossings);
      map.meterRows=indexHeights(map.levelYs);
      let resume={from:state.resume?.from||0,rows:state.resume?.rows,out:null,plain:!spaceStart};
      let ok=validateMap(map,null,resume), used=plan;
      if(ok && !spaceStart && map.levelYs.at(-1)>=map.spaceY-1e-6){
        // 경계를 넘는 구간: 같은 시도(경계 아래 층 동일)에 우주 규칙을 적용해 다시 만든다. 검사에 실패하면 경계 다음 층부터 난수열을 바꿔 다시 시도한다.
        ok=false;
        for(let variant=0;variant<=SEGMENT.retries && !ok;variant++){
          restore();
          const r=segmentRng(seedOf,index,attempt);
          const reseed=variant?()=>segmentRng(seedOf,index,1000+variant):undefined;
          const p2=fillSegment(map,r,index,state,{reseed});
          r.restore(flatEnd); // 철골 문의 위상 등은 우주 규칙 이전과 같은 난수 위치에서 이어 뽑는다
          finishSegment(map,r,lo,p2,state.crossings);
          map.meterRows=indexHeights(map.levelYs);
          resume={from:state.resume?.from||0,rows:state.resume?.rows,out:null};
          ok=validateMap(map,null,resume);
          used=p2;
        }
      }
      if(ok){
        map.goalY=map.levelYs.at(-1);
        map.barrierRows=groupBarriers(map);
        map.units.push(...used.units);
        state.count++;state.resume=resume.out;state.retries.push(attempt);
        if(used.crossings.length){state.lastCrossing=used.crossings.at(-1).level;state.crossings+=used.crossings.length;}
        return map.levels.length-1;
      }
      restore();
    }
    map.meterRows=indexHeights(map.levelYs);
    throw Error('무한 모드 구간의 통과 경로를 검사하지 못했습니다.');
  }

  // 선두 최고점(peakY)이 끝에서 margin층 안으로 들어오거나 맵이 minFloors보다 짧으면 구간을 이어 붙인다. 붙인 구간 수를 돌려준다.
  function ensureMap(map,peakY,margin=SEGMENT.growMargin,minFloors=0) {
    if(map.mode!=='endless')return 0;
    let added=0;
    while(map.levels.length-1<minFloors || levelAtY(map,peakY)>=map.levels.length-1-margin){extendMap(map);added++;}
    return added;
  }

  function makeEndlessMap(seed,floors=0) {
    const map={mode:'endless',limit:COURSES.endless.limit,retries:0,seed:seed>>>0,width:18,goalY:0,levelYs:[],meterRows:[],
      platforms:[],levels:[],barriers:[],barrierRows:[],units:[],spaceY:SPACE_Y};
    endlessState.set(map,{count:0,lastCrossing:-1e9,crossings:0,resume:null,retries:[]});
    extendMap(map);
    map.retries=endlessState.get(map).retries[0];
    ensureMap(map,0,0,floors);
    return map;
  }

  function generateMap(seed, mode='race', options) {
    mode=mode==='practice'||mode==='endless'?mode:'race';
    if(mode==='endless')return makeEndlessMap(seed,options?.floors);
    let rng=random(seed);
    for(let attempt=0;attempt<=16;attempt++){
      if(attempt===16)rng=random(1);
      // 우주 규칙 이전과 같은 코스(간격 확대·우주 물리 없음)가 먼저 통과해야 시도 번호가 정해진다 — 경계 아래 코스는 그 시도의 것과 같다.
      const start=rng.state(), out={};
      const flatMap=makeTerrain(seed,mode,rng,attempt,{flat:true,out});
      if(!validateMap(flatMap,null,{plain:true}))continue;
      const end=rng.state(), boundary=flatMap.levelYs.findIndex(v=>v>=flatMap.spaceY-1e-6);
      // 우주 규칙을 적용한 코스가 통과하지 못하면 경계 층 다음부터 난수열을 바꿔 다시 만든다(경계 아래 코스는 그대로).
      for(let variant=0;variant<=16;variant++){
        rng.restore(start);
        const map=makeTerrain(seed,mode,rng,attempt,variant ? {spaceY:flatMap.spaceY,reseedAfter:boundary,loopEnd:out.loopEnd,reseed:()=>segmentRng(seed,attempt,1000+variant)} : {});
        if(validateMap(map))return map;
      }
      rng.restore(end);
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
    const ordinary=Math.min(RULES.chargeOrdinaryMax,Math.max(0,contactTime-delay)*65);
    // 무한 모드의 추가 충전분은 RULES 값이다. 맵 경로 검사·발사·클라이언트 예측이 모두 이 함수를 쓰므로 같은 값이 적용된다.
    const extra=mode==='practice'?0:mode==='endless'?Math.min(RULES.endlessChargeMax,Math.max(0,contactTime-.472)*RULES.endlessChargeSlope):Math.min(2.8,Math.max(0,contactTime-.472)*48);
    return ordinary+extra;
  }

  // "힘내요" 버프 중이면 발사 속도를 정점이 cheerRise m 높아지게 올린다. 방장 step과 참가자 예측이 함께 쓴다.
  function cheerSpeed(v, active) {
    return active ? Math.sqrt(v*v + 2*RULES.gravity*RULES.cheerRise) : v;
  }

  // 우주 물리 적용 판정의 단일 기준: 발 높이(feet)가 우주 경계(map.spaceY) 이상이다. 장비(외형)는 한 번 착용하면 유지되지만 물리는 현재 위치로만 정한다.
  // 방장 step·참가자 예측·경로 검사가 같은 기준(오차 1e-6)을 쓴다. 경계가 없는 맵(검사용 가짜 맵 등)은 항상 false.
  function inSpace(map, feet) {
    return map?.spaceY != null && feet >= map.spaceY - 1e-6;
  }

  // 발사 속도: (기본 점프 또는 도약 사탕 속도) + 우주 가산(이륙 발판이 경계 이상) → 충전 → 힘내요 순이다. 방장 step과 참가자 예측이 함께 쓴다.
  // o = {spring(사탕 중이면 true), springJump, time, contactTime, mode, space(이륙 위치가 우주인가), cheer}
  function launchSpeed(o) {
    const base = (o.spring ? o.springJump : RULES.jump) + (o.space ? RULES.spaceJumpBonus : 0);
    return cheerSpeed(base + chargeBonus(o.time, o.contactTime, o.mode), o.cheer);
  }

  // 이번 틱의 수직 중력 배율: 현재 우주에 있고 내려오는 중(vy<0)일 때만 spaceFallGravity, 아니면 1. 방장은 Rapier 중력 배율로, 예측은 직접 적분에 쓴다.
  function gravityScale(space, vy) {
    return space && vy < 0 ? RULES.spaceFallGravity : 1;
  }

  // 토끼의 발이 갑판 윗면을 하강 통과한 시점에 수평으로도 디뎌야 한다.
  function goalLandingFraction(pad,x0,y0,x1,y1,scale=1) {
    const top=pad.y+halfHeight;
    if(y1>=y0 || y0<top || y1>top)return Infinity;
    let before=y0;
    for(let i=1;i<=physicsSubsteps;i++){
      const t=i/physicsSubsteps;
      // 틱 양 끝점 사이에서 중력을 적용한 Rapier 하위 단계의 위치를 복원한다.
      const after=y0+(y1-y0)*t+RULES.gravity*scale*dt*dt*t*(1-t)/2; // scale: 그 틱의 중력 배율(우주 낙하 0.85)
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

  // rain이 true이면(비 악천후) 입력을 뗄 때의 감속이 35%, 방향 전환 가속이 70%로 줄어든다.
  function horizontal(vx, move, stunned, rain) {
    if (stunned) return vx * 0.96;
    const target = clamp(Number(move) || 0, -1, 1) * RULES.speed;
    let acceleration = target ? RULES.acceleration : 24;
    if (rain) {
      if (!target) acceleration = 24 * RULES.rainBrake;
      else if (vx && Math.sign(target) !== Math.sign(vx)) acceleration = RULES.acceleration * RULES.rainTurn;
    }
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
      this.endless = this.map.mode === 'endless';
      this.meteorY = this.endless ? this.map.levelYs[RULES.meteorFloor] : this.map.levelYs[Math.floor(this.lastLevel * .52)];
      this.bossY = this.endless ? this.map.levelYs[RULES.bossFloors[0]] : this.map.levelYs[Math.floor(this.lastLevel * .88)];
      this.nextMeteor = this.nextBolt = 0;
      this.showerSeq = 0; this.showerBreaks = {}; this.breaks = []; // 유성 파손: 유성우별 파손 횟수와 전체 파손 기록
      this.lastRam = false; this.gap = 4.8; // 직전 공격이 돌진이었는지, 이번 공격 차례의 다음 간격
      this.bosses = []; this.brains = []; this.pickId = null; // 불량 토끼 목록과 마리별 공격 상태(0번은 Race 자신이 겸한다)
      this.weather = null; this.shake = null; // 무한 모드 악천후(예고·활성)와 마지막 지진 정보
      this.patrolDirection = this.encounterRng() < .5 ? -1 : 1;
      this.bodies = new Map();
      this.nextItem = 0.65; this.nextHazard = 22;
      const starts = Array.from({length: roster.length}, (_, i) => (i - (roster.length - 1) / 2) * 1.7);
      for (let i = starts.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [starts[i], starts[j]] = [starts[j], starts[i]];
      }
      if (this.endless) {
        // 악천후 전용 난수 스트림: 기존 rng·encounterRng와 분리해 대전·연습 결정성을 건드리지 않는다.
        this.weatherRng = random(seed ^ 0x3c6ef372);
        this.weatherLast = null;
        this.weatherPlan = this.planWeather(RULES.weatherFirst);
      }
      this.players = roster.map(({id,name,color}, i) => {
        const x = starts[i], y = halfHeight;
        const body = this.world.createRigidBody(root.RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y).lockRotations());
        this.world.createCollider(root.RAPIER.ColliderDesc.roundCuboid(halfWidth - 0.075, halfHeight - 0.075, 0.075)
          .setFriction(0).setRestitution(0).setMass(1), body);
        this.bodies.set(id, body);
        const player = {id,name,color,x,y,vx:0,vy:0,alive:true,grounded:true,platformId:0,peak:0,peakAt:0,
          stunUntil:0,immuneUntil:0,throwAt:0,contactTime:0,springUntil:0,springPickedAt:0,springJump:14,springStacks:0,shieldUntil:0,shieldCharges:0,outAt:null,cheerUntil:0,cheerLockUntil:0,lastTicks:0};
        if (this.endless) player.galeV = 0; // 돌풍으로 밀린 속도 성분(악천후 전용)
        return player;
      });
      this.ranks = this.players.map(p => p.id);
    }

    // 하위 호환: 첫 번째 불량 토끼(없으면 null).
    get boss() { return this.bosses[0] || null; }

    // 발판의 현재 가로 위치. 지진 흔들림을 포함한다.
    padX(pad, t) { return platformX(pad, t, this.climax, this.shake); }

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
      const quantile = item ? r ** (this.endless ? RULES.endlessItemExp : 1.8) : 1 - r ** 1.8;
      // 무한 모드의 방해물은 순위 구간 가중(hazardLead/hazardMid)으로 대상 구간을 고른다.
      const p = this.endless && !item ? this.bandPick(live, r, this.rng(), RULES.hazardLead, RULES.hazardMid)
        : live[Math.min(live.length - 1, Math.floor(quantile * live.length))];
      const level = clamp(levelAtY(this.map,p.y-halfHeight) + 1 + Math.floor(this.rng()*2), this.lowest, this.lastLevel - 1);
      const row = this.map.levels[level];
      let pad = row.reduce((a,b) => Math.abs(a.x-p.x) < Math.abs(b.x-p.x) ? a : b);
      if (this.rng() < 0.22) pad = row[Math.floor(this.rng()*row.length)];
      const id = ++this.serial;
      const x = this.padX(pad,this.time);
      if (item) {
        this.items.push({id,x,y:pad.y+0.7,kind:this.rng()<RULES.itemSpringChance-(p===live[live.length-1]?0:RULES.itemOffLeadShield)?'spring':'shield',until:this.time+8,pad:pad.id});
      } else {
        this.hazards.push({id,x,y:pad.y+0.68,kind:this.rng()<0.5?'gust':'hammer',until:this.time+5.5,
          born:this.time,pad:pad.id,dir:this.rng()<0.5?-1:1,hit:new Set()});
      }
    }

    // 불량 토끼 탄: 예고(boltAim초) 뒤 고정된 목표 방향으로 날아간다. 유성은 meteorShower가 만든다.
    aimProjectile(kind, sourceX, sourceY, targetX, targetY, owner) {
      const dx = targetX-sourceX, dy = targetY-sourceY;
      const distance = Math.max(.01, Math.hypot(dx,dy)), speed = 7.2;
      const activeAt = this.time + RULES.boltAim;
      this.hazards.push({id:++this.serial,kind,x:sourceX,y:sourceY,startX:sourceX,startY:sourceY,
        targetX,targetY,vx:dx/distance*speed,vy:dy/distance*speed,radius:.31,
        born:this.time,activeAt,until:activeAt+distance/speed+1,phase:'warning',...(owner ? {owner} : empty)});
      return activeAt;
    }

    // 순위 구간 가중으로 한 명을 고른다: r1로 선두(lead)/중간(mid)/후미 구간을 정하고 r2로 구간 안에서 균등하게 뽑는다.
    // 중간은 선두를 뺀 윗절반, 후미는 아랫절반이다. 구간이 비면 선두를 뺀 전체에서 뽑는다. 난수는 호출 쪽이 미리 뽑아 넘긴다.
    bandPick(pool, r1, r2, lead, mid) {
      const sorted = [...pool].sort((a,b) => b.y-a.y);
      if (sorted.length < 2 || r1 < lead) return sorted[0];
      const rest = sorted.slice(1), half = Math.ceil(rest.length/2);
      const band = r1 < lead + mid ? rest.slice(0,half) : rest.slice(half);
      const list = band.length ? band : rest;
      return list[Math.min(list.length-1, Math.floor(r2*list.length))];
    }

    // 유성우 한 번. 같은 방향의 사선으로 count줄이 showerGap 간격으로 지나가며 특정 토끼의 x를 겨누지 않는다.
    // 난수는 상태와 무관하게 항상 같은 횟수(2+2+showerCountMax*5)를 뽑는다: 기준 토끼 2, 방향·각도 2, 흔들림·순서·파손 여부·파손 지점·줄의 유성 수 각 showerCountMax.
    // 기준 고도는 eligible 중 한 토끼의 높이다(무한: showerLead/showerMid 순위 구간 가중, 대전·연습: raceMeteorLead 확률로 선두 아니면 균등).
    meteorShower(eligible, count) {
      const rand = () => this.encounterRng(), slots = RULES.showerCountMax;
      const r1 = rand(), r2 = rand(), dirR = rand(), angleR = rand();
      const jitter = Array.from({length:slots}, rand), key = Array.from({length:slots}, rand);
      const fate = Array.from({length:slots}, rand), where = Array.from({length:slots}, rand); // 파손: 이 유성이 부술지 · 비행 경로의 어느 지점부터 부술지
      const train = Array.from({length:slots}, rand); // 이 줄에 잇달아 떨어질 유성 수
      const shower = ++this.showerSeq;
      const front = eligible.reduce((best,p) => p.y>best.y ? p : best);
      const base = (this.endless ? this.bandPick(eligible,r1,r2,RULES.showerLead,RULES.showerMid)
        : r1 < RULES.raceMeteorLead ? front : eligible[Math.min(eligible.length-1,Math.floor(r2*eligible.length))]).y;
      const dir = dirR < .5 ? -1 : 1;
      const angle = (RULES.showerAngleMin + (RULES.showerAngleMax-RULES.showerAngleMin)*angleR) * Math.PI/180;
      const cos = Math.cos(angle), sin = Math.sin(angle), speed = RULES.showerSpeed;
      const length = (RULES.showerRise+RULES.showerFall) / sin;
      const shift = dir*cos/sin*RULES.showerRise; // 시작점에서 기준 고도까지 내려오는 동안의 가로 이동
      const slot = 2*RULES.showerSpread/count;
      // 왼쪽부터 번호를 붙인 구간을 난수 순서로 발사한다.
      const order = Array.from({length:count}, (_, i) => i).sort((a,b) => key[a]-key[b]);
      order.forEach((index, k) => {
        const cross = -RULES.showerSpread + (index + .5 + (jitter[index]-.5)*.8) * slot, startX = cross - shift;
        const size = 1 + Math.floor(train[index]*RULES.showerTrainMax);
        for (let n = 0; n < size; n++) {
          const activeAt = this.time + RULES.showerWarn + k*RULES.showerGap + n*RULES.showerTrainGap;
          this.hazards.push({id:++this.serial,kind:'meteor',lane:index,x:startX,y:base+RULES.showerRise,startX,startY:base+RULES.showerRise,
            targetX:startX+dir*cos*length,targetY:base-RULES.showerFall,vx:dir*speed*cos,vy:-speed*sin,radius:RULES.showerRadius,
            born:this.time,activeAt,until:activeAt+length/speed,phase:'warning',hit:new Set(),
            shower,breakAt:n === 0 && fate[index] < RULES.breakChance ? where[index] : -1,length});
        }
      });
    }

    // 플레이어 몸통이 불량 토끼 머리(머리+귀)와 겹치면 스턴. 방향 무관, 참가 순서상 첫 한 명만 기록한다.
    stompBoss(b, live, brain = this) {
      if (this.time < b.immuneUntil) return;
      const top = b.y + RULES.bossHeadTop, bottom = b.y + RULES.bossHeadBottom;
      const p = live.find(q => Math.abs(q.x-b.x) < (b.action === 'charge' ? RULES.bossHullX : RULES.bossHeadX) + halfWidth && q.y-halfHeight < top && q.y+halfHeight > bottom &&
        (b.action !== 'charge' || !q.grounded)); // 돌진 중에는 공중에 떠 있을 때만 머리 판정(지상은 선체 충돌)
      if (!p) return;
      b.stunUntil = this.time + RULES.bossStun;
      b.immuneUntil = b.stunUntil + RULES.bossStunImmunity;
      b.action = 'stunned'; b.targetId = null; b.fireAt = null;
      brain.nextBolt = Math.max(brain.nextBolt, b.stunUntil + RULES.bossBoltDelay);
      // 발사 전 예고만 취소한다. 무한 모드에서는 스턴된 그 토끼의 예고만 취소한다.
      this.hazards = this.hazards.filter(h => !(h.kind === 'ufoBolt' && h.phase === 'warning' && (!this.endless || h.owner === b.id)));
      this.emit('bossStun',p.id,b.id);
    }

    encounters(live) {
      if (this.endless) return this.endlessEncounters(live);
      if (!live.length || (!this.boss && this.tick % 6)) return;
      const front = live.reduce((best,p) => p.y>best.y ? p : best);
      if (front.y < this.meteorY && !this.boss) return;
      if (front.y >= this.meteorY && this.time >= this.nextMeteor) {
        this.meteorShower(live.filter(p => p.y >= this.meteorY), RULES.showerCount);
        this.nextMeteor = this.time + 6.5 + this.encounterRng()*3;
      }
      if (front.y < this.bossY && !this.boss) return;
      if (!this.boss) {
        this.bosses.push({id:'red-rabbit',kind:'ufo',x:this.patrolDirection*-5,y:front.y+3.2,
          facing:this.patrolDirection,action:'patrol',targetId:null,fireAt:null,stunUntil:0,immuneUntil:0});
        this.brains.push(this);
        this.nextBolt = this.time + 1.5;
      }
      this.runBoss(this.boss,this,live,front,0);
    }

    // 선두의 현재 층(0부터). 무한 모드의 유성·불량 토끼 증가 기준이다.
    floorOf(p) { return Math.max(0, levelAtY(this.map, p.y-halfHeight)); }

    // 무한 모드: 선두 층 F에 따라 유성 간격·개수와 불량 토끼 수(최대 3)가 늘어난다.
    endlessEncounters(live) {
      if (!live.length || (!this.bosses.length && this.tick % 6)) return;
      const front = live.reduce((best,p) => p.y>best.y ? p : best);
      const floor = this.floorOf(front);
      if (floor >= RULES.meteorFloor && this.time >= this.nextMeteor) {
        this.meteorShower(live.filter(p => this.floorOf(p) >= RULES.meteorFloor),
          Math.min(RULES.showerCountMax, RULES.showerCount + Math.floor(floor / RULES.showerCountDiv)));
        this.nextMeteor = this.time + Math.max(RULES.meteorMin, RULES.meteorBase - floor / RULES.meteorDiv) + this.encounterRng()*RULES.meteorJitter;
      }
      const index = this.bosses.length;
      if (index < RULES.bossFloors.length && floor >= RULES.bossFloors[index]) {
        const brain = index ? {nextBolt:0,gap:4.8,lastRam:false,pickId:null,
          patrolDirection:index % 2 ? -this.patrolDirection : this.patrolDirection,
          altOffset:[0,1.8,-1.0][index],bossY:this.map.levelYs[RULES.bossFloors[index]]} : this;
        this.bosses.push({id:index ? 'red-rabbit-'+(index+1) : 'red-rabbit',kind:'ufo',
          x:brain.patrolDirection*-(5-index*1.5),y:front.y+3.2+(brain.altOffset || 0),
          facing:brain.patrolDirection,action:'patrol',targetId:null,fireAt:null,stunUntil:0,immuneUntil:0});
        this.brains.push(brain);
        brain.nextBolt = this.time + 1.5;
      }
      const scale = Math.max(RULES.bossGapMin, 1 - floor / RULES.bossGapDiv);
      this.bosses.forEach((b,i) => {
        this.brains[i].gapScale = scale;
        this.runBoss(b,this.brains[i],live,front,i);
      });
    }

    // 무한 모드에서 여러 마리가 같은 대상을 겨누지 않도록 분산한다: 1번은 순위 구간 가중(attackLead/attackMid)으로 고른 한 명, 2번은 선두와 1번의 대상을 뺀 가장 높은 토끼, 3번은 무작위 생존자.
    // 1번이 고른 대상은 다음 공격이 시작될 때까지 유지한다(대전·연습의 1번은 항상 선두).
    bossTarget(b,index,live,front) {
      if (index === 0 && !this.endless) return front;
      const held = b.targetId && b.action !== 'patrol' ? live.find(p => p.id === b.targetId) : null;
      if (held) return held; // 공격이 시작된 뒤에는 그 대상을 끝까지 겨눈다.
      if (index === 0) {
        let pick = this.pickId && live.find(p => p.id === this.pickId);
        if (!pick) {
          // 다른 불량 토끼가 공격 중인 대상은 피해서 고른다(같은 대상을 겨누지 않게).
          const busy = new Set(this.bosses.filter((o,i) => i > 0 && o.action !== 'patrol' && o.targetId).map(o => o.targetId));
          const pool = live.filter(p => !busy.has(p.id));
          pick = this.bandPick(pool.length ? pool : live, this.encounterRng(), this.encounterRng(), RULES.attackLead, RULES.attackMid);
          this.pickId = pick.id;
        }
        return pick;
      }
      if (index === 1) {
        // 선두와 1번 토끼의 대상을 뺀 가장 높은 토끼(없으면 1번의 대상이 아닌 쪽, 그래도 없으면 선두).
        const avoid = this.bosses[0] && this.bosses[0].action !== 'patrol' && this.bosses[0].targetId || this.pickId;
        const pick = list => list.length ? list.reduce((best,p) => p.y>best.y ? p : best) : null;
        return pick(live.filter(p => p !== front && p.id !== avoid)) || pick(live.filter(p => p.id !== avoid)) || front;
      }
      const brain = this.brains[index];
      let pick = brain.pickId && live.find(p => p.id === brain.pickId);
      if (!pick) {
        pick = live[Math.floor(this.encounterRng()*live.length)];
        brain.pickId = pick.id;
      }
      return pick;
    }

    // 불량 토끼 한 마리의 행동. brain은 마리별 공격 상태(nextBolt·gap·lastRam·patrolDirection·bossY)다.
    runBoss(b,brain,live,front,index) {
      this.stompBoss(b,live,brain);
      if (this.time < b.stunUntil) return; // 스턴 중에는 이동·조준·발사를 모두 멈춘다.
      if (b.action === 'aim' && this.time < b.fireAt) return;
      const edge = this.map.width*.34;
      const approach = (v,goal,step) => Math.abs(goal-v) <= step ? goal : v+Math.sign(goal-v)*step;
      const target = this.bossTarget(b,index,live,front);
      const owner = this.endless ? b.id : undefined;
      if (b.action === 'descend') { // 조준 전 대상 쪽으로 내려온 뒤, 그 자리에서 조준한다.
        b.y = approach(b.y,b.descendY,RULES.bossDescendSpeed*dt);
        if (b.y !== b.descendY) return;
        b.facing=Math.sign(target.x-b.x) || brain.patrolDirection;
        b.action='aim'; b.targetId=target.id;
        b.fireAt=this.aimProjectile('ufoBolt',b.x,b.y-.3,target.x,target.y,owner);
        brain.nextBolt=this.time+brain.gap;
        return;
      }
      if (b.action === 'windup') { // 반대편 가장자리·대상 몸통 높이로 이동한 뒤 0.8초 예고
        b.x = approach(b.x,b.ramFrom,RULES.bossRamSpeed*dt);
        b.y = approach(b.y,b.ramY,RULES.bossRamSpeed*dt);
        if (b.x !== b.ramFrom || b.y !== b.ramY) return;
        if (!b.windupUntil) b.windupUntil = this.time + RULES.bossRamWindup;
        if (this.time < b.windupUntil) return;
        b.action='charge'; b.ramHit=[];
      }
      if (b.action === 'charge') { // 고정 고도로 수평 돌진, 선체에 닿은 플레이어를 돌진 방향으로 민다
        b.x = approach(b.x,b.ramEnd,RULES.bossChargeSpeed*dt);
        this.stompBoss(b,live,brain); // 이동 뒤 위치 기준으로도 머리 판정을 먼저 한다(스턴 우선)
        if (b.action === 'stunned') return;
        for (const p of live) {
          if (b.ramHit.includes(p.id)) continue;
          if (Math.abs(p.x-b.x) >= RULES.bossHullX+halfWidth || p.y-halfHeight >= b.y+RULES.bossHullTop ||
              p.y+halfHeight <= b.y-RULES.bossHullBottom) continue;
          b.ramHit.push(p.id);
          this.pushHazard(p,{kind:'ram',id:++this.serial,src:b.id},b.ramDir);
        }
        if (b.x !== b.ramEnd) return;
        brain.nextBolt=this.time+brain.gap;
      }
      b.action='patrol'; b.targetId=null; b.fireAt=null;
      b.x = clamp(b.x+brain.patrolDirection*2.5*dt,-edge,edge);
      if (Math.abs(b.x)>=edge) brain.patrolDirection *= -1;
      b.facing=brain.patrolDirection;
      const altitude = clamp(target.y+3.2+(brain.altOffset || 0),brain.bossY+2,this.map.goalY+2);
      b.y += clamp(altitude-b.y,-6*dt,6*dt);
      if (front.y < brain.bossY || this.time < brain.nextBolt) return;
      // 공격 차례마다 encounterRng를 정확히 1회만 쓴다(스턴·분기와 무관). 하나의 값으로 돌진 여부와 다음 간격을 함께 정한다.
      const r=this.encounterRng(), ram=r < RULES.bossRamChance && !brain.lastRam;
      brain.lastRam=ram; brain.gap=(4.8+((r*10)%1)*1.8)*(brain.gapScale || 1);
      brain.nextBolt=this.time+brain.gap; // 하강·돌진 도중 스턴돼도 다음 차례가 밀리도록 먼저 예약한다
      b.targetId=target.id;
      if (index > 0 || this.endless) brain.pickId = null; // 무한 모드: 다음 공격 때 대상을 다시 고른다.
      if (ram) {
        const from = target.x >= 0 ? -edge : edge;
        Object.assign(b,{action:'windup',ramFrom:from,ramEnd:-from,ramDir:-Math.sign(from),ramY:target.y-RULES.bossRamBodyDrop,windupUntil:0,ramHit:[]});
        b.facing=b.ramDir;
        return;
      }
      b.facing=Math.sign(target.x-b.x) || brain.patrolDirection;
      b.action='descend'; b.descendY=target.y+RULES.bossDescendDrop;
    }

    pushHazard(p,o,side,airborne=false) {
      const from = o.kind==='ufoBolt' || o.kind==='ram' ? o.owner || o.src || 'red-rabbit' : null;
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
      const t=this.time-o.activeAt, beforeX=o.x, beforeY=o.y;
      o.phase='flying'; o.x=o.startX+o.vx*t; o.y=o.startY+o.vy*t;
      if (o.kind === 'meteor' && o.breakAt >= 0 && !o.broke && t*RULES.showerSpeed >= o.breakAt*o.length) this.meteorBreak(o,beforeX,beforeY);
      for (const p of this.players) {
        if (!p.alive || o.hit?.has(p.id)) continue;
        const dx=Math.max(0,Math.abs(p.x-o.x)-halfWidth);
        const dy=Math.max(0,Math.abs(p.y-o.y)-halfHeight);
        if (dx*dx+dy*dy>o.radius*o.radius) continue;
        const side=Math.sign(o.vx) || Math.sign(p.x-o.x) || 1;
        this.pushHazard(p,o,side,true);
        if (!o.hit) return false; // 탄은 맞히면 사라진다.
        o.hit.add(p.id); // 유성은 계속 날며 같은 토끼를 한 번만 맞힌다(방울이 막아도 한 번으로 센다).
      }
      return true;
    }

    // 유성이 이번 틱에 지나간 발판 중 처음으로 부술 수 있는 곳을 부순다. 유성 하나당 1곳, 유성우 한 번에 breakPerShower곳.
    meteorBreak(o, beforeX, beforeY) {
      if ((this.showerBreaks[o.shower] || 0) >= RULES.breakPerShower) { o.broke = true; return; }
      const first = Math.max(0, levelAtY(this.map,o.y)+1), last = Math.min(this.lastLevel, levelAtY(this.map,beforeY));
      for (let level = Math.max(first,this.lowest); level <= last; level++) {
        const row = this.map.levels[level], fraction = (beforeY-row[0].y)/(beforeY-o.y);
        const x = beforeX+(o.x-beforeX)*clamp(fraction,0,1);
        for (const pad of row) {
          if (this.time >= pad.collapseAt || pad.kind === 'goal') continue;
          const u = x-this.padX(pad,this.time);
          if (Math.abs(u) > pad.w/2) continue;
          const holes = tryBreak(this.map,pad,u,row.length === 1);
          if (!holes) continue;
          const old = pad.holes || [];
          const fresh = holes.find(h => !old.some(v => v[0] === h[0] && v[1] === h[1])) || holes[0];
          pad.holes = holes;
          this.breaks.push({i:this.breaks.length,p:pad.id,t:this.time,s:o.shower,m:o.id,n:[fresh[0],fresh[1]],h:holes.map(h => [h[0],h[1]])});
          this.map.breakCount = this.breaks.length;
          this.showerBreaks[o.shower] = (this.showerBreaks[o.shower] || 0)+1;
          o.broke = true;
          return;
        }
      }
    }

    scenery() {
      const long=this.map.mode!=='practice';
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
        o.x = this.padX(pad,this.time);
        if (o.kind === 'shield' && this.activeWeather() === 'solar') return true; // 태양풍 중에는 방울을 주워도 효과가 없어 그대로 둔다.
        const taker = this.players.find(p => p.alive && Math.abs(p.x-o.x)<0.96 && Math.abs(p.y-o.y)<0.70);
        if (!taker) return true;
        if (o.kind === 'spring') {
          const top = Math.max(...this.players.filter(p => p.alive).map(p => p.y));
          const gap = clamp(top - taker.y, 0, this.endless ? RULES.endlessGapMax : 24);
          const previous = this.time < taker.springUntil ? taker.springStacks : 0;
          const stacks = Math.min(previous + 1, RULES.springStackLimit);
          const base = 14 + gap * (this.endless ? RULES.endlessGapJump : 0.37);
          // 선두와 가까워진 순간에 다시 주워도 기존 도약이나 남은 시간이 줄지 않는다.
          const kept = previous ? taker.springJump + (stacks - previous) * RULES.springStackBonus : 0;
          taker.springJump = Math.max(kept, base + (stacks - 1) * RULES.springStackBonus);
          taker.springStacks = stacks;
          taker.springPickedAt = this.time;
          taker.springUntil = Math.max(taker.springUntil, this.time + 2.1 + gap * (this.endless ? RULES.endlessGapTime : 0.23));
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
        o.x = this.padX(pad,this.time) + (o.kind==='hammer' ? Math.sin(age*2.9)*1.35 : 0);
        if (age < RULES.hazardArm) return true;
        const gust = o.kind === 'gust';
        const reachX = gust ? RULES.gustReachX : 0.88, reachY = gust ? RULES.gustReachY : 0.85;
        for (const p of this.players) {
          if (!p.alive) continue;
          if (Math.abs(o.y-p.y) > reachY || Math.abs(o.x-p.x) > reachX) {
            // 회오리를 벗어나 밀림까지 끝난 토끼는 다시 닿으면 또 밀린다. 계속 닿아 있는 동안은 한 번만 센다.
            if (gust && this.time >= p.windUntil) o.hit.delete(p.id);
            continue;
          }
          if (o.hit.has(p.id)) continue;
          o.hit.add(p.id);
          const side = gust ? o.dir : Math.sign(p.x-o.x) || o.dir;
          this.pushHazard(p,o,side);
        }
        return true;
      });
    }

    // 현재 지속 중인 악천후 종류(예고 중이거나 없으면 null).
    activeWeather() { return this.weather && this.weather.phase === 'active' ? this.weather.kind : null; }

    // 다음 악천후 계획. 종류는 전용 난수로 정하되 같은 종류가 연속되지 않는다.
    planWeather(warnAt) {
      const kinds = ['gale','rain','solar','quake'].filter(k => k !== this.weatherLast);
      const kind = kinds[Math.floor(this.weatherRng()*kinds.length)];
      const dir = this.weatherRng() < .5 ? -1 : 1;
      const startsAt = warnAt + RULES.weatherWarning;
      return {kind,dir,warnAt,startsAt,endsAt:startsAt + (kind === 'solar' ? RULES.solarActive : RULES.weatherActive)};
    }

    // 예고 3초 → 지속 → 맑음을 반복한다(동시에 하나만).
    updateWeather() {
      const t = this.time;
      if (!this.weather) {
        const plan = this.weatherPlan;
        if (t < plan.warnAt) return;
        this.weather = {kind:plan.kind,phase:'warning',startsAt:plan.startsAt,endsAt:plan.endsAt,warnAt:plan.warnAt,
          ...(plan.kind === 'gale' ? {dir:plan.dir} : empty)}; // dir은 돌풍에만 있다.
        if (plan.kind === 'quake') this.shake = this.weather;
        else this.shake = null;
        this.emit('weather',null,null,{kind:plan.kind,phase:'warning'});
      }
      const w = this.weather;
      if (w.phase === 'warning' && t >= w.startsAt) {
        w.phase = 'active';
        this.emit('weather',null,null,{kind:w.kind,phase:'active'});
        if (w.kind === 'solar') {
          let removed = 0;
          for (const p of this.players) {
            if (p.shieldCharges > 0 && t < p.shieldUntil) removed++;
            p.shieldCharges = p.shieldUntil = 0;
            // 적용 중인 도약 사탕 효과도 즉시 걷어 낸다(처음 상태와 같다). 이미 공중에 뜬 점프 속도는 그대로, 다음 점프부터 기본값.
            p.springStacks = 0; p.springUntil = 0; p.springPickedAt = 0; p.springJump = 14;
          }
          // 맵에 놓인 아이템도 모두 치운다(아이템은 토끼 근처 층에서만 생성됨). hazards·shots는 그대로 둔다.
          const items = this.items.length;
          this.items = [];
          this.emit('solarStrip',null,null,{removed,items});
        }
      }
      if (w.phase !== 'active') return;
      // 돌풍 방향은 지속 시작부터 4초마다 반전한다(처음 방향은 계획의 dir).
      if (w.kind === 'gale') w.dir = this.weatherPlan.dir * (Math.floor((t - w.startsAt) / RULES.galeFlip) % 2 ? -1 : 1);
      if (t < w.endsAt) return;
      this.emit('weather',null,null,{kind:w.kind,phase:'clear'});
      this.weather = null;
      this.weatherLast = w.kind;
      this.weatherPlan = this.planWeather(w.endsAt + Math.max(RULES.weatherGapMin, RULES.weatherGapBase - w.endsAt / RULES.weatherGapDiv));
    }

    out(p) {
      if (!p || !p.alive || this.phase !== 'racing') return;
      p.alive = p.grounded = false;
      p.shieldCharges = p.shieldUntil = 0; p.cheerUntil = 0; p.lastTicks = 0;
      p.platformId = null; p.vx = p.vy = 0; p.outAt = this.time;
      this.world.removeRigidBody(this.bodies.get(p.id));
      this.bodies.delete(p.id);
      this.emit('out',null,p.id);
    }

    // "힘내요": 현재 높이가 가장 낮은 살아 있는 토끼(동률이면 기존 순위가 뒤인 쪽)가 연속 꼴찌 틱을 세고, 조건이 차면 부여한다.
    updateCheer(live) {
      if (this.map.mode === 'practice') return;
      const eligible = live.length >= RULES.cheerMinAlive;
      let last = null;
      if (eligible) {
        const rank = id => this.ranks.indexOf(id);
        last = live.reduce((a,b) => b.y < a.y || (b.y === a.y && rank(b.id) > rank(a.id)) ? b : a);
      }
      // 동시에 버프를 받는 토끼는 하나뿐이다. 진행 중인 버프가 있으면 다른 토끼는 기다리고(꼴찌 틱은 계속 센다), 끝나는 틱에 바로 받는다.
      let busy = live.some(q => this.time < q.cheerUntil);
      const ticks = Math.round(RULES.cheerDelay / dt);
      for (const p of live) {
        p.lastTicks = p === last ? p.lastTicks + 1 : 0;
        if (busy || p !== last || p.lastTicks < ticks || this.time < p.cheerLockUntil) continue;
        // 종료·해제 시각을 틱 정수로 계산해 time(= tick*dt)과 부동소수 오차 없이 맞춘다.
        p.cheerUntil = (this.tick + Math.round(RULES.cheerDuration / dt)) * dt;
        p.cheerLockUntil = (this.tick + Math.round(RULES.cheerCooldown / dt)) * dt;
        this.emit('cheer',null,p.id);
        busy = true;
      }
    }

    finish(reason,winner) {
      for (const p of this.players) p.cheerUntil = 0;
      this.phase = 'finished'; this.reason = reason; this.winner = winner.id;
      this.emit('win',winner.id,winner.id,{reason});
    }

    // 무한 모드: 최고 peak가 끝에서 60층 안이면 다음 구간을 이어 붙인다(참가자 쪽은 더 일찍 확장한다).
    growMap() {
      const top = Math.max(...this.players.map(p => p.peak));
      ensureMap(this.map, top);
      this.lastLevel = this.map.levels.length - 1;
    }

    step(inputs = empty) {
      if (this.phase !== 'racing') return;
      this.time = ++this.tick * dt;
      if (this.endless) { this.growMap(); this.updateWeather(); }
      const weatherKind = this.endless ? this.activeWeather() : null;
      const gravityScales = new Map(); // 이번 틱에 각 토끼에게 적용한 중력 배율(갑판 착지 위치 복원에 쓴다)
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
        let galeV = 0;
        if (this.endless) {
          // 돌풍은 마찰에 먹히지 않도록 별도 속도 성분(galeV)에 가속을 쌓고, 끝나면 서서히 줄인다.
          if (weatherKind === 'gale') p.galeV = clamp(p.galeV + this.weather.dir * (p.grounded ? RULES.galeGround : RULES.galeAir) * dt, -RULES.galeMax, RULES.galeMax);
          else if (p.galeV) p.galeV = Math.abs(p.galeV) <= RULES.galeDecay * dt ? 0 : p.galeV - Math.sign(p.galeV) * RULES.galeDecay * dt;
          galeV = p.galeV;
        }
        let vx = horizontal(p.vx - wind - galeV,input.move,stunned,weatherKind === 'rain') + wind;
        if (galeV) vx += galeV;
        let vy = p.vy;
        if (p.grounded && input.jump && !stunned) {
          // 기본(또는 도약 사탕) + 우주 장비 가산 → 충전 → 힘내요 순서(launchSpeed)
          vy = launchSpeed({spring:this.time < p.springUntil, springJump:p.springJump, time:this.time, contactTime:p.contactTime,
            mode:this.map.mode, space:inSpace(this.map,p.y-halfHeight), cheer:this.time < p.cheerUntil});
          p.contactTime = 0;
          p.grounded = false; p.platformId = null;
        }
        const body = this.bodies.get(p.id);
        const scale = gravityScale(inSpace(this.map,p.y-halfHeight), vy);
        gravityScales.set(p.id, scale);
        body.setGravityScale(scale, true); // 현재 우주에 있고 내려올 때만 중력이 줄어든다
        body.setLinvel({x:vx,y:vy},true);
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
          p.x += this.padX(oldPad,this.time) - this.padX(oldPad,this.time-dt);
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
                const fraction=goalLandingFraction(pad,oldX,oldY,p.x,p.y,gravityScales.get(p.id));
                if(!Number.isFinite(fraction))continue;
                p.x=oldX+(p.x-oldX)*fraction;
                // 분율까지 같으면 앞서 입장한 참가자의 기록을 유지한다.
                if(fraction<first){first=fraction;goal=p;}
              }else if(!padSupports(pad,p.x-this.padX(pad,this.time)))continue;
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
      if(!goal)this.updateCheer(live);
      // 무한 모드의 클라이맥스는 층 기준 없이 마지막 30초 또는 다인전 생존자 2명 이하일 때만 발동한다.
      const climaxNow = this.endless
        ? this.time >= this.map.limit - 30 || (this.players.length > 1 && live.length <= 2)
        : (this.players.length > 1 && live.length <= 2) || live.some(p=>p.peak >= this.map.levelYs[Math.max(0,this.lastLevel-12)]);
      if (!goal && !this.climax && climaxNow) {
        this.climax = true; this.emit('climax');
      }
      const peakOrder = (a,b) => b.peak-a.peak || a.peakAt-b.peakAt ||
        this.players.indexOf(a)-this.players.indexOf(b);
      if (goal) this.finish('goal',goal);
      else if (!live.length || this.tick >= this.map.limit / dt) {
        this.finish(!live.length?'eliminated':'timeout', [...this.players].sort(peakOrder)[0]);
      }
      const order = [...this.players].sort(this.phase==='finished' || this.endless ? peakOrder :
        (a,b) => Number(b.alive)-Number(a.alive) || (a.alive?b.y-a.y:0) || peakOrder(a,b));
      this.ranks = order.map(p=>p.id);
      if (this.winner !== null) this.ranks = [this.winner,...this.ranks.filter(id=>id!==this.winner)];
    }

    snapshot() {
      return {tick:this.tick,time:this.time,phase:this.phase,winner:this.winner,reason:this.reason,
        climax:this.climax,collapseY:this.collapseY,ranks:[...this.ranks],boss:this.boss?{...this.boss}:null,
        bosses:this.bosses.map(b=>({...b})),weather:this.weather?{...this.weather}:null,mode:this.map.mode,
        ...(this.endless?{mapFloors:this.map.levels.length-1}:{}),
        breakCount:this.breaks.length,breaks:this.breaks.filter(b=>this.time-b.t<=RULES.breakRecent),
        players:this.players.map(p=>({...p})),items:this.items.map(o=>({...o})),
        hazards:this.hazards.map(({hit,...o})=>o),shots:this.shots.map(s=>({...s})),events:[...this.events]};
    }

    dispose() { if (this.world) this.world.free(); this.world = null; }
  }

  const api = {DT: dt, RULES,random,generateMap,extendMap,ensureMap,PIECES,ROOMS:rooms,pieceRows,validateMap,levelAtY,goalLandingFraction,platformX,solidSegments,padSupports,breakPad,tryBreak,mapWithBreaks,applyBreaks,barrierX,clipBarriers,horizontal,chargeBonus,cheerSpeed,inSpace,launchSpeed,gravityScale,sideLimit,createRace:(seed,roster,mode)=>new Race(seed,roster,mode)};
  root.HopCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
