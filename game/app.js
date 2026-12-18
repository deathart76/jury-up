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
  // 가상 조이스틱 상태: 손가락 하나(id)와 현재 방향(dir: -1|0|1)만 기억한다.
  const stick = { id: null, dir: 0, cx: 0, cy: 0 };
  const STICK_DEAD = 12,
    STICK_RADIUS = 28;
  let race = null,
    bots = null,
    view = null,
    state = null,
    map = null,
    self = null,
    role = '',
    frame = 0,
    round = 0,
    gameMode = 'race'; // 현재 판의 규칙: 'race' | 'practice' | 'endless'
  let last = 0,
    accumulator = 0,
    hudAt = -1,
    lastEvent = 0,
    spaceNoticed = false,
    jumpTap = false,
    throwTap = false,
    touchSeen = false,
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
  // 방장 전용 내보내기 버튼. 방장 화면에서만 만들어 다른 화면에는 DOM 자체가 없다.
  function kickButton(p) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kick';
    b.textContent = '내보내기';
    b.setAttribute('aria-label', p.name + ' 내보내기');
    b.onclick = () => askKick(p, b);
    return b;
  }
  function askKick(p, button) {
    dialog('<h2>참가자 내보내기</h2><p id="kickAsk"></p><button class="primary" id="kickYes">내보내기</button><button class="secondary" id="kickNo">취소</button>');
    el('kickAsk').textContent = p.name + ' 님을 내보낼까요?';
    el('kickNo').onclick = () => el('dialog').close();
    el('kickYes').onclick = () => {
      el('dialog').close();
      if (net?.kick(p.id)) button.disabled = true;
    };
  }
  // 무한 모드의 높이(m)와 층수. 기록은 소수 2자리로 반올림된 peak라 0.005 여유를 둬 층 경계 오차를 막는다.
  const heightOf = (y) => Math.max(0, y - HopCore.RULES.halfHeight);
  // 무한 모드 참가자·관전자의 맵 확장: 방장 스냅샷의 맵 길이까지, 그리고 최고 peak가 끝에서 90층 안이면 더 이어 붙인다.
  // 방장(60층)보다 일찍 확장하므로 발판이 없는 프레임이 생기지 않는다. 구간 내용은 시드에서만 정해져 어느 쪽이 먼저여도 같다.
  const growMap = (s) => {
    if (!map || !s?.players?.length) return;
    if (map.mode === 'endless') HopCore.ensureMap(map, Math.max(...s.players.map((p) => p.peak)), 90, s.mapFloors || 0);
    // 유성에 부서진 발판 구멍: 방장이 보낸 최근 파손을 누적 적용하고, 개수가 어긋나면 전체 목록을 다시 요청한다.
    if (!HopCore.applyBreaks(map, s.breaks, s.breakCount)) net?.resync?.();
  };
  const floorAt = (height) => Math.max(0, HopCore.levelAtY(map, height + 0.005));
  const tenths = (height) => (Math.round(height * 10) / 10).toFixed(1);
  const MINIMAP_SPAN = 60; // 무한 모드 미니맵이 선두 아래로 보여 주는 높이(m)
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
    if (role === 'host' && net && p.id !== self) li.append(kickButton(p));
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
      const endless = map.mode === 'endless';
      if (finished && endless) status = '최고 ' + tenths(p.peak) + 'm · ' + floorAt(p.peak) + '층';
      else if (finished) status = '최고 ' + p.peak.toFixed(2) + 'm';
      else if (!p.alive) status = cd > 0 ? '탈락 · ' + cd.toFixed(1) + '초' : '탈락';
      else if (stunned) status = '기절';
      else if (endless) status = (risk ? '위험 · ' : '') + tenths(heightOf(p.y)) + 'm · ' + floorAt(heightOf(p.y)) + '층';
      else status = (risk ? '위험 · ' : '') + Math.max(0, Math.floor(p.y)) + 'm';
      textAt(row.number, String(i + 1));
      if (!finished && p.alive && p.cheerUntil > s.time) status = '힘내요 ★ · ' + status;
      textAt(row.detail, status);
      row.detail.classList.toggle('risk', risk);
      row.li.classList.toggle('out', !p.alive);
      row.li.classList.toggle('me', id === self);
      row.li.dataset.alive = p.alive;
      row.li.dataset.stunned = stunned;
      if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] || null);
    });
    // 무한 모드: GOAL이 없으므로 선두를 맨 위에 두고 그 아래 MINIMAP_SPAN m 안의 상대 위치를 보여 준다.
    const endlessMap = map.mode === 'endless';
    const lead = endlessMap ? Math.max(...s.players.map((p) => p.y)) : 0;
    if (endlessMap) {
      const line = 94 * (1 - (lead - map.spaceY) / MINIMAP_SPAN);
      el('mapDots').classList.toggle('no-space', line < 0 || line > 100);
      el('mapDots').style.setProperty('--space-line', line.toFixed(1) + '%');
    }
    s.players.forEach((p, i) => {
      let marker = mapMarkers.get(p.id);
      if (!marker) {
        marker = dot(p.color);
        marker.style.left = ((i % 3) - 1) * 3 + 'px';
        el('mapDots').append(marker);
        mapMarkers.set(p.id, marker);
      }
      const ratio = endlessMap ? 1 - (lead - p.y) / MINIMAP_SPAN : p.y / map.goalY;
      marker.style.bottom = (Math.min(1, Math.max(0, ratio)) * 94).toFixed(1) + '%';
      marker.style.opacity = p.alive ? 1 : 0.45;
    });
  }
  // 악천후 표시 이름과 짧은 설명. 종류는 코어 스냅샷 weather.kind와 같다.
  const WEATHER = { gale: '돌풍', rain: '비', solar: '태양풍', quake: '지진' };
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
    stickUi(false);
    for (const b of document.querySelectorAll('.pad.pressed')) b.classList.remove('pressed');
  }
  // 조이스틱 받침·손잡이를 기본 위치(왼쪽 아래)로 되돌리거나 활성 상태로 만든다.
  function stickUi(active) {
    stick.id = active ? stick.id : null;
    stick.dir = 0;
    el('touch').classList.toggle('stick-active', active);
    const base = el('stickBase');
    if (!active) base.style.left = base.style.top = base.style.bottom = '';
    el('stickKnob').style.transform = '';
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
    spaceNoticed = false;
    finalTime = 0;
    resetControls();
    networkInputs.clear();
    music(false);
    if (window.HopPrediction) HopPrediction.clear();
  }
  // 로비의 무한 모드 최고 기록. 기록이 없으면 숨긴다.
  function showBest() {
    const best = HopUI.endlessBest();
    show(el('endlessBest'), !!best);
    if (best) el('endlessBest').textContent = '내 최고 ' + best.height.toFixed(1) + 'm · ' + best.floor + '층';
  }
  function home(message = '') {
    stop();
    showBest();
    if (net) net.close();
    net = room = null;
    el('dialog').close();
    disarmExit();
    // 전체화면이 로비·대기실을 가리지 않게 풀어 준다.
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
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
  // 입력이 눌린 채 남는 사고를 막는 방어책: 터치가 모두 떨어졌거나 화면 상태가 바뀌면 입력을 전부 비우고 알린다.
  function releaseAll() {
    resetControls();
    transmit();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
  });
  window.addEventListener('pagehide', releaseAll);
  window.addEventListener('orientationchange', releaseAll);
  document.addEventListener('fullscreenchange', releaseAll);
  // 화면에 닿은 손가락이 하나도 없으면 포인터 이벤트를 놓쳤더라도 터치 입력을 비운다.
  function releaseTouches() {
    if (!pointers.size && stick.id === null) return;
    pointers.clear();
    stickUi(false);
    for (const b of document.querySelectorAll('.pad.pressed')) b.classList.remove('pressed');
    transmit();
  }
  for (const type of ['touchend', 'touchcancel'])
    window.addEventListener(
      type,
      (e) => {
        if (e.touches.length === 0) releaseTouches();
      },
      true,
    );
  // 요소의 포인터 이벤트를 놓쳐도 window까지 올라온 pointerup/cancel로 해당 포인터를 정리한다.
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(
      type,
      (e) => {
        if (!pointers.has(e.pointerId)) return;
        pointers.delete(e.pointerId);
        if (e.pointerId === stick.id) stickUi(false);
        for (const b of document.querySelectorAll('.pad.pressed')) b.classList.remove('pressed');
        transmit();
      },
      true,
    );
  for (const b of document.querySelectorAll('[data-control="jump"],[data-sr-move]')) {
    const value = b.dataset.srMove || 'jump';
    b.onpointerdown = (e) => {
      if (!allowed()) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, value);
      b.classList.add('pressed');
      if (value === 'jump') {
        jumpTap = true;
        // 진동을 지원하지 않는 기기에서는 조용히 건너뛴다.
        try {
          navigator.vibrate?.(10);
        } catch {}
      }
      transmit();
    };
    b.onpointerup =
      b.onpointercancel =
      b.onlostpointercapture =
        (e) => {
          pointers.delete(e.pointerId);
          b.classList.remove('pressed');
          transmit();
        };
    // 스크린리더 등 보조 기술이 누르면 포인터 없이 click만 오므로 짧게 한 번 움직인다.
    if (b.dataset.srMove)
      b.onclick = (e) => {
        if (e.detail !== 0 || !allowed()) return;
        keys.add(value);
        transmit();
        setTimeout(() => {
          keys.delete(value);
          transmit();
        }, 220);
      };
  }
  // 터치 기기 판별: 거친 포인터이거나 터치 입력이 한 번이라도 들어오면 가상 패드를 켠다.
  const coarse = matchMedia('(pointer: coarse)');
  const touchHint = '왼쪽 조이스틱으로 이동 · 오른쪽 버튼으로 점프';
  function syncTouchUi() {
    const on = coarse.matches || touchSeen;
    el('game').classList.toggle('touch-ui', on);
    if (!el('touch').classList.contains('hidden'))
      el('controlHint').textContent = on ? touchHint : '← → 이동 · Space 점프';
    // 순위 칩은 터치 전체화면에서만 눌러 펼치는 버튼으로 동작한다.
    const score = el('score');
    if (on) {
      score.setAttribute('role', 'button');
      score.tabIndex = 0;
      score.setAttribute('aria-expanded', String(score.classList.contains('open')));
      score.setAttribute('aria-label', '순위 펼치기·접기');
    } else {
      for (const name of ['role', 'tabindex', 'aria-expanded', 'aria-label']) score.removeAttribute(name);
      score.classList.remove('open');
    }
  }
  function toggleScore() {
    const score = el('score');
    score.setAttribute('aria-expanded', String(score.classList.toggle('open')));
  }
  el('score').addEventListener('click', (e) => {
    if (!el('game').classList.contains('touch-ui') || e.target.closest('button')) return;
    toggleScore();
  });
  el('score').addEventListener('keydown', (e) => {
    if (!el('game').classList.contains('touch-ui') || e.target !== el('score')) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    toggleScore();
  });
  // 브라우저 전체화면은 지원하는 기기에서만 버튼을 보이고, 사용자 동작으로만 들어간다.
  if (document.documentElement.requestFullscreen) show(el('fsBtn'), true);
  el('fsBtn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen().catch(() => {});
  };
  coarse.addEventListener?.('change', syncTouchUi);
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch' || touchSeen) return;
      touchSeen = true;
      syncTouchUi();
    },
    true,
  );
  el('touch').addEventListener('contextmenu', (e) => e.preventDefault());
  function releaseStick(e) {
    if (stick.id === null || e.pointerId !== stick.id) return;
    pointers.delete(stick.id);
    stickUi(false);
    transmit();
  }
  const zone = el('stickZone');
  zone.onpointerdown = (e) => {
    if (!allowed() || stick.id !== null) return;
    e.preventDefault();
    zone.setPointerCapture(e.pointerId);
    const box = zone.getBoundingClientRect(),
      half = el('stickBase').offsetWidth / 2;
    // 받침이 구역 밖으로 나가지 않게 중심을 보정한다.
    const x = Math.min(Math.max(e.clientX - box.left, half), box.width - half),
      y = Math.min(Math.max(e.clientY - box.top, half), box.height - half);
    stick.id = e.pointerId;
    stick.dir = 0;
    stick.cx = box.left + x;
    stick.cy = box.top + y;
    const base = el('stickBase');
    base.style.left = x - half + 'px';
    base.style.top = y - half + 'px';
    base.style.bottom = 'auto';
    el('touch').classList.add('stick-active');
    zone.onpointermove(e);
  };
  zone.onpointermove = (e) => {
    if (e.pointerId !== stick.id) return;
    const dx = e.clientX - stick.cx;
    // 세로 변위는 무시하고 가로로만 손잡이를 받침 반경 안에서 움직인다.
    el('stickKnob').style.transform = 'translateX(' + Math.max(-STICK_RADIUS, Math.min(STICK_RADIUS, dx)) + 'px)';
    const dir = Math.abs(dx) <= STICK_DEAD ? 0 : dx < 0 ? -1 : 1;
    if (dir === stick.dir) return;
    stick.dir = dir;
    if (dir) pointers.set(stick.id, dir < 0 ? 'left' : 'right');
    else pointers.delete(stick.id);
    transmit();
  };
  zone.onpointerup = zone.onpointercancel = zone.onlostpointercapture = releaseStick;
  el('throw').onclick = () => {
    if (allowed()) {
      throwTap = true;
      transmit();
    }
  };
  function displayRoster(info) {
    room = info;
    // 코드 가리기: 화면·낭독 속성에는 실제 숫자를 넣지 않는다. 복사는 room.code를 그대로 쓴다.
    const hidden = room.hideCode === true;
    el('roomCode').textContent = hidden ? '••••' : room.code;
    if (hidden) {
      el('roomCode').setAttribute('role', 'img');
      el('roomCode').setAttribute('aria-label', '가려진 접속 코드');
    } else {
      el('roomCode').removeAttribute('role');
      el('roomCode').removeAttribute('aria-label');
    }
    el('codeHint').classList.toggle('hidden', !hidden);
    el('capacity').textContent = room.players.length + ' / 8';
    el('roster').replaceChildren(
      ...room.players.map((p) => {
        const li = document.createElement('li');
        li.append(dot(p.color), document.createTextNode(p.name));
        const tag = document.createElement('small');
        tag.textContent = p.id === 'host' ? '방장' : p.id === self ? '나' : '';
        li.append(tag);
        if (self === 'host' && p.id !== 'host') li.append(kickButton(p));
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
    // 방장만 모드를 바꿀 수 있고, 다른 화면은 방장이 고른 현재 모드를 보여 준다.
    const endless = room.mode === 'endless';
    for (const [id, on] of [['modeRace', !endless], ['modeEndless', endless]]) {
      el(id).setAttribute('aria-pressed', String(on));
      el(id).disabled = self !== 'host';
    }
    textAt(el('startText'), endless ? '무한 모드 시작' : '레이스 시작');
    el('modeDesc').textContent = endless
      ? 'GOAL 없이 5분 동안 가장 높이 오르면 이겨요. 불량 토끼와 악천후가 찾아와요.'
      : '먼저 GOAL 우주선에 착지하면 이겨요.';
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
                : e.type === 'cheer'
                  ? names[e.to] + ' 힘내요!'
                : e.type === 'weather' && e.phase === 'warning' && WEATHER[e.kind]
                  ? '곧 ' + WEATHER[e.kind] + '!'
                  : e.type === 'solarStrip' && e.removed
                    ? '태양풍으로 보호 방울 ' + e.removed + '개가 터졌어요'
                    : '';
      if (line) feedLine(line);
      const cue = { throw: 'throw', stun: 'stun', bossStun: 'stun', out: 'out', climax: 'climax', win: 'win', pickup: 'item', shieldBlock: 'item' }[
        e.type
      ];
      if (cue && !(e.type === 'win' && role === 'practice' && gameMode === 'practice' && s.reason !== 'goal')) sound(cue);
      // 악천후는 예고가 뜰 때 기존 경고음(클라이맥스)을 한 번 울린다.
      if (e.type === 'weather' && e.phase === 'warning') sound('climax');
    }
  }
  // 무한 모드 전용 HUD: 현재 높이·층수와 악천후 배너. race/practice에서는 숨긴다.
  function drawEndlessHUD(s, subject) {
    const endless = map.mode === 'endless';
    show(el('altitude'), endless && !!subject);
    const w = endless && s.phase === 'racing' ? s.weather : null;
    show(el('weatherBanner'), !!w);
    if (endless && subject) {
      const height = heightOf(subject.y);
      textAt(el('altitude'), (subject.id === self ? '' : subject.name + ' · ') + tenths(height) + 'm · ' + floorAt(height) + '층');
    }
    if (!w) return;
    const banner = el('weatherBanner'), warning = w.phase === 'warning';
    banner.dataset.kind = w.kind;
    banner.dataset.phase = w.phase;
    textAt(el('weatherName'), (warning ? '곧 ' : '') + WEATHER[w.kind]);
    textAt(el('weatherTime'), Math.max(0, Math.ceil((warning ? w.startsAt : w.endsAt) - s.time)) + '초');
  }
  // 소식 창 맨 위에 한 줄을 추가한다(최대 4줄).
  function feedLine(text) {
    const entry = document.createElement('p');
    entry.textContent = text;
    el('feed').prepend(entry);
    while (el('feed').children.length > 4) el('feed').lastChild.remove();
  }
  function updateHUD(s) {
    handleEvents(s);
    const mine = s.players.find((p) => p.id === self),
      players = new Map(s.players.map((p) => [p.id, p]));
    const sec = Math.max(0, Math.ceil((map.limit ?? HopCore.RULES.limit) - s.time));
    el('clock').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    drawStandings(s, players);
    const subject = mine?.alive ? mine : players.get(view?.focusId);
    drawEndlessHUD(s, subject);
    // 우주 구역 안내: 보고 있는 토끼가 처음 경계를 넘을 때 한 번만 알려 준다(판마다).
    if (!spaceNoticed && s.phase === 'racing' && subject && subject.peak >= HopView.spaceHeight(map)) {
      spaceNoticed = true;
      feedLine('우주 구역! 우주에 있는 동안 점프가 높아지고 천천히 떨어져요');
    }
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
    // "힘내요" 안내: 보고 있는 토끼(본인 또는 관전 대상)에게 버프가 있으면 남은 시간을 막대로 보여 준다.
    const cheered = s.phase === 'racing' && subject?.alive && subject.cheerUntil > s.time;
    const cheerStatus = el('cheerStatus');
    textAt(cheerStatus, cheered
      ? (subject === mine ? '힘내요! 점프가 높아져요' : subject.name + ' · 힘내요 · 점프가 높아져요') + ' · ' + Math.ceil(subject.cheerUntil - s.time - 1e-8) + '초'
      : '');
    if (cheered) cheerStatus.style.setProperty('--remaining', Math.min(1, (subject.cheerUntil - s.time) / HopCore.RULES.cheerDuration).toFixed(3));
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
      show(el('stickZone'), !out);
      if (out) {
        // 점프 버튼이 숨겨지면 브라우저가 pointerup을 주지 않을 수 있어 눌림을 직접 해제한다.
        for (const [id, v] of pointers) if (v === 'jump') pointers.delete(id);
        el('jumpBtn')?.classList.remove('pressed');
        jumpTap = false;
      }
      if (out && stick.id !== null) {
        pointers.delete(stick.id);
        stickUi(false);
      }
      show(document.querySelector('.jump[data-control]'), !out);
      const wait = Math.max(0, mine.throwAt - s.time);
      el('throw').disabled = wait > 0 || s.phase === 'finished';
      el('throwText').textContent = wait > 0 ? '다시 던지기 ' + wait.toFixed(1) + '초' : '솜사탕 던지기';
    }
    if (s.phase === 'finished' && !finalTime) {
      finalTime = performance.now();
      music(false);
      const endless = gameMode === 'endless';
      const record = role === 'practice' && gameMode === 'practice' && s.reason !== 'goal';
      show(el('winnerRibbon'), !record && !endless);
      show(el('newRecord'), false);
      show(el('endlessBoard'), false);
      el('result').classList.toggle('endless', endless);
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
      if (!endless) el('finishCaption').textContent = record
        ? '정상까지 ' + Math.ceil(Math.max(0, map.goalY - mine.peak)) + 'm'
        : role === 'practice' ? '완주! ' + s.time.toFixed(1) + '초' : caption;
      el('again').textContent = record || (endless && s.players.length === 1) ? '다시 도전' : '다시 하기';
      if (endless) showEndlessResult(s, players, mine);
      show(el('result'), true);
      show(el('again'), false);
      el('finishExit').textContent = room ? '대기실로' : '로비로';
      show(el('finishExit'), !room || self === 'host');
    }
  }
  // 무한 모드 결과: 최고 높이 1위와 전원의 높이·층수 순위표, 내 기기 최고 기록 저장.
  function showEndlessResult(s, players, mine) {
    const board = el('endlessBoard'), top = players.get(s.ranks[0]);
    const solo = s.players.length === 1;
    const line = (p) => tenths(p.peak) + 'm · ' + floorAt(p.peak) + '층';
    el('champion').textContent = solo ? '최고 ' + tenths(top.peak) + 'm' : top.name;
    el('finishCaption').textContent = solo ? floorAt(top.peak) + '층까지 올랐어요' : '최고 높이 1위 · ' + line(top);
    board.replaceChildren(
      ...s.ranks.map((id, i) => {
        const p = players.get(id), li = document.createElement('li'), name = document.createElement('span'), h = document.createElement('small');
        const number = document.createElement('b');
        number.textContent = String(i + 1);
        name.className = 'name';
        name.textContent = (id === self ? '● ' : '') + p.name;
        h.textContent = line(p);
        li.append(number, dot(p.color), name, h);
        return li;
      }),
    );
    show(board, !solo);
    // 관전자와 봇 구경(demo)은 기록하지 않는다.
    if (role === 'spectator' || role === 'demo' || !mine) return;
    show(el('newRecord'), HopUI.recordEndless(Math.round(mine.peak * 10) / 10, floorAt(mine.peak)));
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
      // 참가자 입력이 0.6초 넘게 끊기면(백그라운드·연결 문제) 마지막 점프·이동 유지를 풀어 입력이 눌린 채 남지 않게 한다.
      for (const [id, v] of networkInputs) {
        if ((v.heldJump || v.move) && performance.now() - v.at > 600) {
          v.heldJump = v.jump = v.jumpEdge = false;
          v.move = 0;
        }
        controls[id] = v;
      }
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
  async function begin(mode, id, roster, raceSeed, kind = 'race') {
    stop(true);
    const generation = round;
    role = mode;
    gameMode = mode === 'practice' && kind === 'race' ? 'practice' : kind;
    self = id;
    panel('game');
    el('clock').textContent = '–:––';
    el('netStatus').textContent = net ? '참가자 화면이 준비되면 함께 출발해요.' : '';
    clearBoard();
    textAt(el('springStatus'), '');
    textAt(el('cheerStatus'), '');
    textAt(el('danger'), '');
    show(el('result'), false);
    el('feed').replaceChildren();
    show(el('touch'), !!id);
    disarmExit();
    el('score').classList.remove('open');
    el('score').setAttribute('aria-expanded', 'false');
    syncTouchUi();
    el('modeName').textContent =
      gameMode === 'endless'
        ? mode === 'practice' ? '무한 도전' : { spectator: '관전', host: '방장', guest: '플레이어' }[mode] + ' · 무한 모드'
        : {
            practice: '혼자 연습',
            spectator: '관전',
            demo: '봇 레이스',
            host: '방장',
            guest: '플레이어',
          }[mode];
    show(el('altitude'), false);
    show(el('weatherBanner'), false);
    el('mapDots').classList.remove('no-space');
    el('cameraTag').textContent = mode === 'spectator' || mode === 'demo' ? '자동 관전' : '내 토끼';
    el('controlHint').textContent = id
      ? coarse.matches || touchSeen ? touchHint : '← → 이동 · Space 점프'
      : '선두와 위험한 토끼를 번갈아 보여줘요.';
    if (!(await ready)) {
      if (generation === round)
        home('물리 엔진을 불러오지 못했어요. vendor 폴더를 확인하고 다시 열어 주세요.');
      return;
    }
    if (generation !== round) return;
    try {
      if (['practice', 'host', 'demo'].includes(mode)) {
        race = HopCore.createRace(raceSeed, roster, gameMode);
        map = race.map;
        state = race.snapshot();
        if (net) net.state(state);
        if (mode === 'demo') bots = HopBots.createController(raceSeed, roster, map);
      } else {
        map = HopCore.generateMap(raceSeed, gameMode);
        state = net?.latest || null;
        growMap(state);
      }
      if (!view) view = HopView.create(el('scene'));
      view.setMap(map);
      if (map.mode !== 'endless') el('mapDots').style.setProperty('--space-line', (94 * HopView.spaceHeight(map) / map.goalY) + '%');
      el('minimap').title =
        map.mode === 'endless'
          ? '선두를 맨 위에 둔 상대 위치 · 달 표시부터 우주 구역이에요'
          : '달 표시부터 우주 구역 · 처음 도달하면 우주 장비를 입어요';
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
  function practice(demo = false, raceSeed = seed(), kind = 'race') {
    const player = identity(false);
    begin(
      demo ? 'demo' : 'practice',
      demo ? null : 'local',
      demo ? HopBots.roster() : [{ id: 'local', ...player }],
      raceSeed,
      kind,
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
      hideCode: isHost && el('hideCode').checked,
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
        begin(self === 'host' ? 'host' : self ? 'guest' : 'spectator', self, info.roster, info.seed, info.mode === 'endless' ? 'endless' : 'race');
      },
      onGo() { if (race) origin=performance.now(); },
      breaks() { return race ? race.breaks : null; }, // 방장: 재동기화 요청에 실을 전체 파손 기록
      onState(s, ack) {
        if (role !== 'guest' && role !== 'spectator') return;
        state = s;
        growMap(s);
        HopPrediction.receive(s, ack, map, self);
        startDrawing();
      },
      onInput(id, v) {
        const old = networkInputs.get(id);
        const jumpEdge = !!old?.jumpEdge || (v.jump && !old?.heldJump);
        networkInputs.set(id, {
          at: performance.now(),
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
  el('endless').onclick = () => practice(false, seed(), 'endless');
  el('modeRace').onclick = () => net?.setMode('race');
  el('modeEndless').onclick = () => net?.setMode('endless');
  el('join').onclick = () => showJoin(false);
  el('spectate').onclick = () => showJoin(true);
  // 입장 코드 가리기 선택 상태는 이 기기에 기억한다(저장소를 못 쓰면 이번 방문 동안만 유지).
  try {
    el('hideCode').checked = localStorage.getItem('cotton-hide-code') === '1';
  } catch {}
  el('hideCode').onchange = () => {
    try {
      localStorage.setItem('cotton-hide-code', el('hideCode').checked ? '1' : '0');
    } catch {}
  };
  el('create').onclick = () => {
    if (location.protocol === 'file:') return connect(true, null);
    const p = identity(true);
    if (p) connect(true, p);
  };
  el('start').onclick = () => net?.start();
  el('leave').onclick = () => home();
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      el('roomNotice').textContent = '접속 코드를 복사했어요.';
    } catch {
      el('roomNotice').textContent = room.hideCode
        ? '복사하지 못했어요. 가려진 코드는 방장에게 직접 물어봐 주세요.'
        : '접속 코드 ' + room.code + '를 공유하세요.';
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
  // 터치 전체화면에서는 실수로 누르지 않게 3초 안에 한 번 더 눌러야 나간다.
  let exitArmed = 0;
  function disarmExit() {
    clearTimeout(exitArmed);
    exitArmed = 0;
    el('exitRace').classList.remove('armed');
  }
  el('exitRace').onclick = () => {
    if (!el('game').classList.contains('touch-ui') || exitArmed) {
      disarmExit();
      exit();
      return;
    }
    el('exitRace').classList.add('armed');
    exitArmed = setTimeout(disarmExit, 3000);
  };
  document.querySelector('.brand').onclick = (e) => {
    e.preventDefault();
    exit();
  };
  el('again').onclick = () => {
    if (net) {
      if (self === 'host') net.start();
    } else practice(role === 'demo', seed(), gameMode === 'endless' ? 'endless' : 'race');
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
