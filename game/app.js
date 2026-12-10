(function () {
  'use strict';
  const { el, panel, dialog, identity, music, sound } = HopUI;
  const dt = HopCore.DT;
  const ready = RAPIER.init().then(
    () => true,
    () => false,
  );
  const keys = new Set(),
    pointers = new Map();
  let race = null,
    bots = null,
    view = null,
    state = null,
    map = null,
    self = null,
    role = '',
    frame = 0,
    round = 0;
  let last = 0,
    accumulator = 0,
    hudAt = -1,
    lastEvent = 0,
    jumpTap = false,
    throwTap = false,
    net = null,
    room = null,
    finalTime = 0;
  let origin = 0,
    lastPublished = -2,
    backgroundClock = 0,
    catchupClock = 0,
    lastPublishAt = 0;
  const networkInputs = new Map();
  const rankRows = new Map(),
    mapMarkers = new Map();
  function textAt(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }
  function clearBoard() {
    rankRows.clear();
    mapMarkers.clear();
    el('rank').replaceChildren();
    el('mapDots').replaceChildren();
  }
  function scoreRow(p) {
    if (rankRows.has(p.id)) return rankRows.get(p.id);
    const li = document.createElement('li'),
      number = document.createElement('b'),
      name = document.createElement('span'),
      detail = document.createElement('small');
    li.dataset.id = p.id;
    name.className = 'name';
    name.textContent = p.name;
    li.append(number, dot(p.color), name, detail);
    const row = { li, number, detail };
    rankRows.set(p.id, row);
    return row;
  }
  function drawStandings(s, players) {
    const list = el('rank');
    const finished = s.phase === 'finished';
    s.ranks.forEach((id, i) => {
      const p = players.get(id),
        row = scoreRow(p),
        risk = !finished && p.alive && HopView.isAtRisk(p, s, map);
      const cd = Math.max(0, p.throwAt - s.time),
        stunned = !finished && p.stunUntil > s.time;
      let status;
      if (finished) status = '최고 ' + p.peak.toFixed(2) + 'm';
      else if (!p.alive) status = cd > 0 ? '탈락 · ' + cd.toFixed(1) + '초' : '탈락';
      else if (stunned) status = '기절';
      else status = (risk ? '위험 · ' : '') + Math.max(0, Math.floor(p.y)) + 'm';
      textAt(row.number, String(i + 1));
      textAt(row.detail, status);
      row.detail.classList.toggle('risk', risk);
      row.li.classList.toggle('out', !p.alive);
      row.li.dataset.alive = p.alive;
      row.li.dataset.stunned = stunned;
      if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] || null);
    });
    s.players.forEach((p, i) => {
      let marker = mapMarkers.get(p.id);
      if (!marker) {
        marker = dot(p.color);
        marker.style.left = ((i % 3) - 1) * 3 + 'px';
        el('mapDots').append(marker);
        mapMarkers.set(p.id, marker);
      }
      marker.style.bottom = (Math.min(1, Math.max(0, p.y / map.goalY)) * 94).toFixed(1) + '%';
      marker.style.opacity = p.alive ? 1 : 0.45;
    });
  }
  const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  const show = (node, on) => node.classList.toggle('hidden', !on);
  function input() {
    const has = (v) => keys.has(v) || Array.from(pointers.values()).includes(v);
    return {
      move: Number(has('right')) - Number(has('left')),
      jump: has('jump') || jumpTap,
      throw: throwTap,
    };
  }
  function resetControls() {
    keys.clear();
    pointers.clear();
    jumpTap = throwTap = false;
  }
  function stop(keepView = false) {
    clearInterval(backgroundClock);
    clearTimeout(catchupClock);
    catchupClock = lastPublishAt = 0;
    origin = backgroundClock = 0;
    lastPublished = -2;
    cancelAnimationFrame(frame);
    frame = 0;
    round++;
    if (view && !keepView) {
      view.dispose();
      view = null;
    }
    if (race) race.dispose();
    race = bots = state = map = null;
    role = '';
    last = accumulator = 0;
    hudAt = -1;
    lastEvent = 0;
    finalTime = 0;
    resetControls();
    networkInputs.clear();
    music(false);
    if (window.HopPrediction) HopPrediction.clear();
  }
  function home(message = '') {
    stop();
    if (net) net.close();
    net = room = null;
    el('dialog').close();
    panel('home');
    el('notice').textContent =
      message ||
      (location.protocol === 'file:'
        ? '파일로 열었습니다. 혼자 연습할 수 있어요. 방 플레이는 배포된 HTTPS 주소에서 열어 주세요.'
        : '');
  }
  function errorDialog(message,retry) {
    dialog('<h2>연결 안내</h2><p id="dialogError"></p>'+
      (retry?'<button class="primary" id="retryConnect">다시 연결</button><button class="secondary" id="dismiss">닫기</button>':
        '<button class="primary" id="dismiss">확인</button>'));
    if(retry)el('retryConnect').onclick=retry;
    el('dialogError').textContent = message;
    el('dismiss').onclick = () => el('dialog').close();
  }
  function allowed() {
    return !!state && state.phase === 'racing' && role !== 'spectator' && !el('dialog').open;
  }
  const bindings = {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'jump',
    ArrowUp: 'jump',
    KeyW: 'jump',
  };
  function transmit() {
    if (role === 'guest' && net && allowed()) net.input(input(), dt);
  }
  window.addEventListener('keydown', (e) => {
    if (!allowed() || !bindings[e.code] || e.target.closest?.('input,textarea')) return;
    e.preventDefault();
    if (!e.repeat) {
      keys.add(bindings[e.code]);
      if (bindings[e.code] === 'jump') jumpTap = true;
      transmit();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (bindings[e.code]) {
      keys.delete(bindings[e.code]);
      transmit();
    }
  });
  window.addEventListener('blur', () => {
    resetControls();
    transmit();
  });
  for (const b of document.querySelectorAll('[data-control]')) {
    b.onpointerdown = (e) => {
      if (!allowed()) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, b.dataset.control);
      if (b.dataset.control === 'jump') jumpTap = true;
      transmit();
    };
    b.onpointerup =
      b.onpointercancel =
      b.onlostpointercapture =
        (e) => {
          pointers.delete(e.pointerId);
          transmit();
        };
  }
  el('throw').onclick = () => {
    if (allowed()) {
      throwTap = true;
      transmit();
    }
  };
  function displayRoster(info) {
    room = info;
    el('roomCode').textContent = room.code;
    el('capacity').textContent = room.players.length + ' / 8';
    el('roster').replaceChildren(
      ...room.players.map((p) => {
        const li = document.createElement('li');
        li.append(dot(p.color), document.createTextNode(p.name));
        const tag = document.createElement('small');
        tag.textContent = p.id === 'host' ? '방장' : p.id === self ? '나' : '';
        li.append(tag);
        return li;
      }),
    );
    el('roomInfo').textContent =
      self === 'host'
        ? '코드를 공유하고 준비되면 시작하세요.'
        : self
          ? '방장이 시작하면 레이스에 입장해요.'
          : '관전 중 · 방장이 시작하면 카메라가 선두를 따라가요.';
    show(el('start'), self === 'host');
    el('roomNotice').textContent = '';
    panel('room');
  }
  function dot(color) {
    const d = document.createElement('i');
    d.className = 'dot';
    d.style.setProperty('--swatch', color);
    return d;
  }
  function handleEvents(s) {
    for (const e of s.events) {
      if (e.id <= lastEvent) continue;
      lastEvent = e.id;
      const names = Object.fromEntries(s.players.map((p) => [p.id, p.name]));
      const line =
        e.type === 'throw'
          ? names[e.from] + ' → ' + names[e.to] + ' 솜사탕!'
          : e.type === 'shieldBlock'
            ? names[e.to] + (e.remaining ? ' 방울이 막았어요 · 1회 남음' : ' 마지막 방울이 터졌어요')
          : e.type === 'stun'
            ? names[e.to] + ' 기절!'
          : e.type === 'bossStun'
            ? names[e.from] + ' 불량 토끼 박치기!'
            : e.type === 'out'
              ? names[e.to] + ' 탈락'
              : e.type === 'climax'
                ? '클라이맥스 시작!'
                : '';
      if (line) {
        const entry = document.createElement('p');
        entry.textContent = line;
        el('feed').prepend(entry);
        while (el('feed').children.length > 4) el('feed').lastChild.remove();
      }
      const cue = { throw: 'throw', stun: 'stun', bossStun: 'stun', out: 'out', climax: 'climax', win: 'win', pickup: 'item', shieldBlock: 'item' }[
        e.type
      ];
      if (cue && !(e.type === 'win' && role === 'practice' && s.reason !== 'goal')) sound(cue);
    }
  }
  function updateHUD(s) {
    handleEvents(s);
    const mine = s.players.find((p) => p.id === self),
      players = new Map(s.players.map((p) => [p.id, p]));
    const sec = Math.max(0, Math.ceil((map.limit ?? HopCore.RULES.limit) - s.time));
    el('clock').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    drawStandings(s, players);
    const subject = mine?.alive ? mine : players.get(view?.focusId);
    const boosted = s.phase === 'racing' && subject?.alive && subject.springUntil > s.time;
    const boostLabel = boosted
      ? (subject === mine ? '' : subject.name + ' · ') + '도약 사탕 ×' + (subject.springStacks || 1) + ' · 남은 ' +
        (Math.ceil((subject.springUntil - s.time) * 10 - 1e-8) / 10).toFixed(1) + '초'
      : '';
    const springStatus = el('springStatus');
    textAt(springStatus, boostLabel);
    if (boosted) {
      const duration = subject.springUntil - (subject.springPickedAt ?? s.time);
      springStatus.style.setProperty('--remaining', Math.min(1,(subject.springUntil-s.time)/Math.max(dt,duration)).toFixed(3));
    }
    el('danger').textContent =
      mine && !mine.alive
        ? '탈락 · 솜사탕으로 응원해요'
        : mine && mine.stunUntil > s.time
          ? '솜사탕에 맞았어요!'
          : mine?.shieldCharges > 0 && mine.shieldUntil > s.time
            ? '보호 방울 ' + mine.shieldCharges + '/2 · ' + Math.ceil(mine.shieldUntil - s.time) + '초'
          : s.climax
            ? '✦ 클라이맥스'
            : '';
    if (mine) {
      const out = !mine.alive;
      show(el('throw'), out);
      show(document.querySelector('.direction'), !out);
      show(document.querySelector('.jump[data-control]'), !out);
      const wait = Math.max(0, mine.throwAt - s.time);
      el('throw').disabled = wait > 0 || s.phase === 'finished';
      el('throwText').textContent = wait > 0 ? '다시 던지기 ' + wait.toFixed(1) + '초' : '솜사탕 던지기';
    }
    if (s.phase === 'finished' && !finalTime) {
      finalTime = performance.now();
      music(false);
      const record = role === 'practice' && s.reason !== 'goal';
      show(el('winnerRibbon'), !record);
      el('champion').textContent = record ? '최고 ' + Math.floor(mine.peak) + 'm' : players.get(s.winner).name;
      el('finishReason').textContent = record
        ? (s.reason === 'timeout' ? '연습 시간 종료' : '구름 아래로 떨어졌어요')
        : {goal: 'GOAL 우주선 첫 착지', timeout: '시간 종료 · 최고 높이', eliminated: '전원 탈락 · 최고 높이'}[s.reason];
      const champion = players.get(s.winner), second = players.get(s.ranks[1]);
      let caption = '우승!';
      if (!record && s.reason !== 'goal' && second && champion.peak === second.peak) {
        const lead = second.peakAt - champion.peakAt;
        caption = lead > 0
          ? champion.peak.toFixed(2) + 'm에 ' + lead.toFixed(2) + '초 먼저 도달!'
          : '같은 높이·같은 시각 도달 · 참가 순서로 결정';
      }
      el('finishCaption').textContent = record
        ? '정상까지 ' + Math.ceil(Math.max(0, map.goalY - mine.peak)) + 'm'
        : role === 'practice' ? '완주! ' + s.time.toFixed(1) + '초' : caption;
      el('again').textContent = record ? '다시 도전' : '다시 하기';
      show(el('result'), true);
      show(el('again'), false);
      el('finishExit').textContent = room ? '대기실로' : '로비로';
      show(el('finishExit'), !room || self === 'host');
    }
  }
  function advanceAuthority(now) {
    if (!race || race.phase !== 'racing' || net?.preparing) return;
    if (!origin) return;
    const tick = Math.min(Math.floor((now - origin) / (dt * 1000)), Math.round((map.limit ?? HopCore.RULES.limit) / dt));
    if (race.tick >= tick) return;
    let jumped = false;
    const budgetEnd = performance.now() + 8;
    while (race.tick < tick && race.phase === 'racing') {
      const controls = bots ? bots.inputs(race) : {};
      for (const [id, v] of networkInputs) controls[id] = v;
      const local = race.players.find((p) => p.id === self);
      const grounded = local?.grounded;
      if (local) controls[self] = input();
      race.step(controls);
      if (grounded && local.vy > 3 && !local.grounded) jumped = true;
      for (const v of networkInputs.values()) {
        v.jumpEdge = false;
        v.jump = v.heldJump;
        v.throw = false;
      }
      jumpTap = throwTap = false;
      if (race.tick < tick && performance.now() >= budgetEnd) {
        if (!catchupClock)
          catchupClock = setTimeout(() => {
            catchupClock = 0;
            advanceAuthority(performance.now());
          }, 0);
        break;
      }
    }
    if (jumped) sound('jump');
    state = race.snapshot();
    if (
      net &&
      ((race.tick - lastPublished >= 2 && now - lastPublishAt >= 48) || state.phase === 'finished')
    ) {
      net.state(state);
      lastPublished = race.tick;
      lastPublishAt = now;
    }
  }
  function animate(now) {
    if (!view || !state) return;
    const elapsed = last ? Math.max(0, (now - last) / 1000) : 0;
    last = now;
    if (race) advanceAuthority(now);
    else if (role === 'guest' && !net.preparing && state.phase === 'racing') {
      accumulator += Math.min(elapsed, 0.15);
      while (accumulator >= dt) {
        const cmd = input(),
          seq = net.input(cmd);
        if(HopPrediction.tick(cmd, state, map, self, seq))sound('jump');
        jumpTap = throwTap = false;
        accumulator -= dt;
      }
    }
    const display = !race && window.HopPrediction ? HopPrediction.frame(state, map, self, now) : state;
    view.render(display, {
      localId: self,
      spectator:
        role === 'spectator' || role === 'demo' || (self && !state.players.find((p) => p.id === self)?.alive),
      dt: Math.min(elapsed, 0.1),
    });
    if (net?.preparing) net.ready();
    if (race && !origin && !net?.preparing) origin = performance.now();
    if (hudAt < 0 || now - hudAt >= 65 || (state.phase === 'finished' && !finalTime)) {
      updateHUD(state);
      hudAt = now;
      const focus = state.players.find(p => p.id === view.focusId);
      const watching = role === 'spectator' || role === 'demo' || (self && focus?.id !== self);
      const camera = watching ? (focus ? view.cameraReason + ' · ' + focus.name : '자동 관전') : '내 토끼';
      const space = focus && focus.y - HopCore.RULES.halfHeight >= HopView.spaceHeight(map);
      textAt(el('cameraTag'), camera + (space ? ' · 우주' : ''));
    }
    if (finalTime && now - finalTime >= 2400) show(el('again'), !net || self === 'host');
    frame = finalTime && now - finalTime > 6500 ? 0 : requestAnimationFrame(animate);
  }
  function startDrawing() {
    if (!view || !map || !state || frame) return;
    if (document.hidden) animate(performance.now());
    else frame=requestAnimationFrame(animate);
  }
  async function begin(mode, id, roster, raceSeed) {
    stop(true);
    const generation = round;
    role = mode;
    self = id;
    panel('game');
    el('clock').textContent = '–:––';
    el('netStatus').textContent = net ? '참가자 화면이 준비되면 함께 출발해요.' : '';
    clearBoard();
    textAt(el('springStatus'), '');
    textAt(el('danger'), '');
    show(el('result'), false);
    el('feed').replaceChildren();
    show(el('touch'), !!id);
    el('modeName').textContent = {
      practice: '혼자 연습',
      spectator: '관전',
      demo: '봇 레이스',
      host: '방장',
      guest: '플레이어',
    }[mode];
    el('cameraTag').textContent = mode === 'spectator' || mode === 'demo' ? '자동 관전' : '내 토끼';
    el('controlHint').textContent = id ? '← → 이동 · Space 점프' : '선두와 위험한 토끼를 번갈아 보여줘요.';
    if (!(await ready)) {
      if (generation === round)
        home('물리 엔진을 불러오지 못했어요. vendor 폴더를 확인하고 다시 열어 주세요.');
      return;
    }
    if (generation !== round) return;
    try {
      if (['practice', 'host', 'demo'].includes(mode)) {
        race = HopCore.createRace(raceSeed, roster, mode === 'practice' ? 'practice' : 'race');
        map = race.map;
        state = race.snapshot();
        if (net) net.state(state);
        if (mode === 'demo') bots = HopBots.createController(raceSeed, roster, map);
      } else {
        map = HopCore.generateMap(raceSeed);
        state = net?.latest || null;
      }
      if (!view) view = HopView.create(el('scene'));
      view.setMap(map);
      el('mapDots').style.setProperty('--space-line', (94 * HopView.spaceHeight(map) / map.goalY) + '%');
      el('minimap').title = '달 표시부터 우주 구역 · 처음 도달하면 우주 장비를 입어요';
      music(true);
      if (race)
        backgroundClock = setInterval(() => {
          if (document.hidden) advanceAuthority(performance.now());
        }, 120);
      startDrawing();
    } catch (err) {
      home('게임 화면을 시작하지 못했어요. WebGL을 켠 뒤 다시 시도하세요. ' + err.message);
    }
  }
  function practice(demo = false, raceSeed = seed()) {
    const player = identity(false);
    begin(
      demo ? 'demo' : 'practice',
      demo ? null : 'local',
      demo ? HopBots.roster() : [{ id: 'local', ...player }],
      raceSeed,
    );
  }
  function showJoin(spectating) {
    if (location.protocol === 'file:') {
      errorDialog('방 플레이는 HTTPS 주소에서 사용할 수 있어요. 지금은 혼자 연습을 눌러 주세요.');
      return;
    }
    const p = spectating ? null : identity(true);
    if (!spectating && !p) return;
    dialog(
      '<h2>' +
        (spectating ? '코드로 관전' : '코드로 참가') +
        '</h2><form id="codeForm"><label for="code">접속 코드 4자리</label><input id="code" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="off" placeholder="0000"><button class="primary">입장하기</button></form>',
    );
    el('code').focus();
    el('codeForm').onsubmit = (e) => {
      e.preventDefault();
      connect(false, p, el('code').value);
    };
  }
  function connect(isHost, p, code) {
    if (!window.HopNet || location.protocol === 'file:') {
      errorDialog('방 플레이는 배포된 HTTPS 주소에서 열어 주세요. 이 파일에서는 혼자 연습할 수 있어요.');
      return;
    }
    if (net) net.close();
    dialog(
      '<h2>방 연결 중</h2><p id="connectProgress" role="status">연결을 준비하고 있어요.</p><button id="cancelConnect" class="secondary">취소</button>',
    );
    net = HopNet.open({
      isHost,
      p,
      code,
      onProgress(stage,message) {
        const status=el('connectProgress');
        if(status){status.dataset.stage=stage;status.textContent=message;}
      },
      onRoom(info, id) {
        self = id;
        el('dialog').close();
        displayRoster(info);
      },
      onStart(info) {
        begin(self === 'host' ? 'host' : self ? 'guest' : 'spectator', self, info.roster, info.seed);
      },
      onGo() { if (race) origin=performance.now(); },
      onState(s, ack) {
        if (role !== 'guest' && role !== 'spectator') return;
        state = s;
        HopPrediction.receive(s, ack, map, self);
        startDrawing();
      },
      onInput(id, v) {
        const old = networkInputs.get(id);
        const jumpEdge = !!old?.jumpEdge || (v.jump && !old?.heldJump);
        networkInputs.set(id, {
          move: v.move,
          jump: v.jump || jumpEdge,
          jumpEdge,
          heldJump: v.jump,
          throw: v.throw || !!old?.throw,
        });
      },
      onDepart(id) {
        if (race) {
          const p = race.players.find((p) => p.id === id);
          if (p) race.out(p);
        }
        networkInputs.delete(id);
      },
      onBack(info) {
        stop();
        self = net.id;
        displayRoster(info);
        el('roomNotice').textContent = info.message || '';
      },
      onError(msg,retryable) {
        home(msg);
        errorDialog(msg,retryable?()=>connect(isHost,p,code):null);
      },
      onNotice(msg) {
        el('roomNotice').textContent = msg;
        el('netStatus').textContent = msg;
      },
    });
    el('cancelConnect').onclick = () => home('연결을 취소했어요.');
  }
  el('dialog').addEventListener('close', () => {
    if (net && !room && !role && !el('dialog').open) home('연결을 종료했어요.');
  });
  el('practice').onclick = () => practice();
  el('join').onclick = () => showJoin(false);
  el('spectate').onclick = () => showJoin(true);
  el('create').onclick = () => {
    if (location.protocol === 'file:') return connect(true, null);
    const p = identity(true);
    if (p) connect(true, p);
  };
  el('start').onclick = () => net?.start(seed());
  el('leave').onclick = () => home();
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      el('roomNotice').textContent = '접속 코드를 복사했어요.';
    } catch {
      el('roomNotice').textContent = '접속 코드 ' + room.code + '를 공유하세요.';
    }
  };
  function exit() {
    if (room && self === 'host' && state?.phase === 'racing') {
      dialog(
        '<h2>레이스를 종료할까요?</h2><p>방장이 나가면 모든 참가자의 레이스가 끝나요.</p><button class="primary" id="endRoom">방 종료</button>',
      );
      el('endRoom').onclick = () => home();
      return;
    }
    home();
  }
  el('exitRace').onclick = exit;
  document.querySelector('.brand').onclick = (e) => {
    e.preventDefault();
    exit();
  };
  el('again').onclick = () => {
    if (net) {
      if (self === 'host') net.start(seed());
    } else practice(role === 'demo');
  };
  el('finishExit').onclick = () => {
    if (net && self === 'host') net.back();
    else home();
  };
  window.addEventListener('pagehide', () => net?.close());
  home();
  const params = new URLSearchParams(location.search);
  if (params.get('mode') === 'demo') {
    const requested = params.get('seed');
    const fixedSeed = /^\d{1,10}$/.test(requested ?? '') && Number(requested) <= 0xffffffff;
    practice(true, fixedSeed ? Number(requested) : seed());
  }
})();
