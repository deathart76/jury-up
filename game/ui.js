(function () {
  'use strict';
  const paths = {
    book: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
    mute: 'M11 5 6 9H3v6h3l5 4z M16 9l6 6m0-6-6 6',
    sound: 'M11 5 6 9H3v6h3l5 4z M15 9q3 3 0 6m3-9q6 6 0 12',
    flag: 'M5 21V3m0 1q4-3 8 0t7 0v9q-4 2-7-1t-8 0',
    users: 'M4 20v-2a5 5 0 0 1 10 0v2 M18 14q3 1 3 6 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0m4-3q5 0 3 6',
    timer: 'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M9 2h6m-3 0v4m0 4v4l3 1',
    bunny:
      'M6 12Q2 0 6 2q3 0 5 8h2q2-9 5-8 3 1-1 10 5 3 2 7-2 3-7 3t-7-3q-2-4 1-7z M8 16h.1m7.9 0h.1m-5.2 2q1.2 1 2.4 0',
    gamepad:
      'M7 6h10q3 0 4 5l1 6q0 4-3 3l-4-4H9l-4 4q-3 1-3-3l1-6q1-5 4-5z M5.5 11h5m-2.5-2.5v5m7-3h.2m3 2h.2',
    plus: 'M12 5v14m-7-7h14',
    key: 'M14 3a6 6 0 1 1-2 11l-7 7H2v-4l7-7a6 6 0 0 1 5-7z M16 7h.1',
    shoe: 'm3 15 4-8 3 2q0 6 6 5l4 2q2 2 0 4H4q-3-1-1-5z M4 17q6 2 16 1',
    eye: 'M2 12q10-15 20 0-10 15-20 0z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    copy: 'M8 8h12v13H8z M5 16H3V3h13v2',
    trophy: 'M7 3h10v6q0 6-5 6t-5-6z M7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 3v5m-5 1h10',
    left: 'm14 5-7 7 7 7',
    right: 'm10 5 7 7-7 7',
    up: 'M12 20V4m-7 7 7-7 7 7',
    spark: 'm12 2 2.4 7.5L22 12l-7.6 2.5L12 22l-2.4-7.5L2 12l7.6-2.5z',
    close: 'm5 5 14 14m0-14L5 19',
    gale: 'M3 8h11a3 3 0 1 0-3-3 M3 12h16a3 3 0 1 1-3 3 M3 16h8',
    rain: 'M7 14a4 4 0 1 1 1-7.9 5 5 0 0 1 9.5 1.9 3.5 3.5 0 0 1-.5 6z M8 17l-1 3m5-3-1 3m5-3-1 3',
    solar: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2',
    quake: 'M3 12l3-4 3 8 3-8 3 8 3-4h3',
    mountain: 'm3 20 6-11 4 6 3-4 5 9z',
  };
  function icons(container = document) {
    for (const i of container.querySelectorAll('i[data-icon]')) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'icon');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', paths[i.dataset.icon]);
      svg.append(path);
      i.replaceWith(svg);
    }
  }
  const colors = [
    ['딸기', '#fa9cb8'],
    ['복숭아', '#ffba94'],
    ['레몬', '#f5d879'],
    ['민트', '#87d7b7'],
    ['소다', '#88caed'],
    ['블루베리', '#aaa7ee'],
    ['라일락', '#d2a1e6'],
    ['코코아', '#c99c8d'],
  ];
  const el = (id) => document.getElementById(id);
  const read = (key) => {
    try {
      return localStorage.getItem('cotton-' + key);
    } catch {
      return null;
    }
  };
  const save = (key, v) => {
    try {
      localStorage.setItem('cotton-' + key, v);
    } catch {}
  };
  // 방장의 강퇴 차단에 쓰는 기기 토큰. 저장소를 못 쓰면 이 페이지가 열려 있는 동안만 유지한다.
  let deviceToken = null;
  function device() {
    if (deviceToken) return deviceToken;
    const saved = read('device');
    if (typeof saved === 'string' && /^[0-9a-f]{32}$/.test(saved)) return (deviceToken = saved);
    deviceToken = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
    save('device', deviceToken);
    return deviceToken;
  }
  // 방 경기 시드(§10). 입력 문자열 "코드|회차|닉네임:색상,…"를 UTF-8 바이트 기준 FNV-1a 32비트로 해시한다.
  // 참가자는 `닉네임:색상` 문자열의 코드포인트 오름차순으로 정렬하며 관전자는 roster에 없으므로 영향이 없다.
  function codePointOrder(a, b) {
    const x = Array.from(a, (c) => c.codePointAt(0)),
      y = Array.from(b, (c) => c.codePointAt(0));
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
    return x.length - y.length;
  }
  function roomSeed(code, round, players) {
    const joined = players.map((p) => p.name + ':' + p.color).sort(codePointOrder).join(',');
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(code + '|' + round + '|' + joined)) {
      hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    }
    return hash;
  }
  // 무한 모드 개인 최고 기록. 저장소를 못 쓰면 null이고, 깨진 값은 무시한다.
  function endlessBest() {
    try {
      const v = JSON.parse(read('endless-best'));
      return Number.isFinite(v?.height) && Number.isFinite(v?.floor) ? v : null;
    } catch {
      return null;
    }
  }
  // 더 높을 때만 갱신하고 갱신 여부를 돌려준다.
  function recordEndless(height, floor) {
    const old = endlessBest();
    if (old && old.height >= height) return false;
    save('endless-best', JSON.stringify({ height, floor, at: Date.now() }));
    return true;
  }
  const colorButtons = colors.map(([name, color]) => {
    const button = document.createElement('button');
    button.className = 'swatch';
    button.style.setProperty('--swatch', color);
    button.setAttribute('aria-label', name);
    button.title = name;
    button.onclick = () => selectColor(color);
    el('swatches').append(button);
    return button;
  });
  let selected,
    audible = false,
    background = null;
  function selectColor(color) {
    let idx = colors.findIndex((v) => v[1] === color);
    if (idx < 0) idx = 0;
    selected = colors[idx][1];
    el('colorName').textContent = colors[idx][0];
    document.documentElement.style.setProperty('--color', selected);
    colorButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === idx)));
    save('color', selected);
  }
  function panel(id) {
    for (const name of ['home', 'room', 'game']) el(name).classList.toggle('hidden', name !== id);
    window.scrollTo(0, 0);
  }
  function dialog(html) {
    el('dialogContent').innerHTML = html;
    icons(el('dialogContent'));
    if (!el('dialog').open) el('dialog').showModal();
  }
  function identity(required) {
    const name = el('nickname').value.trim().slice(0, 12);
    if (!name && required) {
      el('notice').textContent = '참가자에게 보일 닉네임을 입력해 주세요.';
      el('nickname').focus();
      return null;
    }
    if (name) save('name', name);
    return { name: name || '연습 토끼', color: selected };
  }
  function music(on) {
    if (!audible || !on) {
      if (background) background.pause();
      return;
    }
    if (!background) {
      background = new Audio('assets/music.wav');
      background.loop = true;
      background.volume = 0.22;
    }
    background.play().catch(() => {});
  }
  const effects = new Map();
  function sound(name) {
    if (!audible) return;
    let a = effects.get(name);
    if (!a) {
      a = new Audio('assets/' + name + '.wav');
      a.volume = 0.39;
      effects.set(name, a);
    }
    a.currentTime = 0;
    a.play().catch(() => {});
  }
  function showHelp() {
    dialog(
      '<h2>게임 방법</h2><p><b>GOAL 우주선의 갑판에 먼저 착지한 토끼</b>가 이겨요. 대전은 최대 5분, 혼자 연습은 최대 2분 30초예요. 시간이 다 되거나 모두 떨어지면 최고 높이를 비교해요. 동점은 그 높이에 먼저 닿은 토끼가 이겨요.</p>' +
      '<ul><li>← → 또는 A·D로 이동하고 Space·↑·W로 점프해요. 폰에서는 왼쪽 화면을 누르고 좌우로 끌어 이동하고, 오른쪽 둥근 버튼으로 점프해요. 두 손으로 함께 쓸 수 있어요.</li><li>줄무늬 철골 아래에서는 틈으로 뛰세요. 왕복문은 두 발판 사이를 오가요. 문이 비키면 바로 위 발판으로 뛰거나 반대편 발판을 고르세요. 내려갈 때는 둘 다 통과해요.</li><li>35초 이후에는 착지해 잠깐 기다리면 발밑에 금빛 고리가 차올라요. 그때 뛰면 여러 층을 오를 수 있어요.</li><li>다른 토끼를 밀거나 머리를 밟고 뛰어넘을 수 있어요. 흔들리는 발판은 곧 무너져요.</li><li>분홍 포장의 <b>도약 사탕</b>에 닿으면 자동으로 주워요. 사탕 옆 숫자는 중첩 수와 남은 시간이에요. 시간이 끝나기 전에 또 주우면 최대 4중첩까지 점프가 조금씩 높아져요. 대전에서는 뒤처진 토끼의 첫 사탕도 더 높고 오래 가요.</li><li><b>힘내요</b>는 3마리 이상 남았을 때 10초 동안 꼴찌인 토끼가 받아요. 10초 동안 점프가 2m 더 높아지고, 한 번 받으면 1분 동안은 다시 못 받아요.</li><li>보호 방울은 5초 동안 돌풍·망치·솜사탕·유성·비행접시 공격을 합쳐 두 번까지 막아요. 방울을 써도 철골 아래에서는 빈틈으로 뛰어야 해요.</li><li>중상층에서는 별무늬 유성 여러 개가 유성우처럼 사선으로 지나가요. 먼저 보이는 점선 길 사이로 피하세요. 유성이 지나가면서 가끔 발판 일부가 부서져요. 결승 근처에서는 검은 선글라스를 낀 빨간 토끼의 비행접시의 조준선을 피하세요.</li><li>미니맵의 달 표시까지 오르면 우주 장비를 입어요. 장비는 한 판 동안 유지돼요. 우주에 있는 동안은 점프가 높아지고 천천히 떨어지며 발판 간격이 넓어져요.</li><li>탈락한 토끼가 던지는 솜사탕에 맞으면 잠깐 기절해요. 관전 화면에서 누가 누구에게 던졌는지 볼 수 있어요.</li></ul>' +
      '<p><b>무한 모드</b>는 GOAL 없이 5분 동안 가장 높이 오르는 토끼가 이겨요. 높이 오를수록 유성이 잦아지고 불량 토끼가 최대 세 마리까지 나와요. 돌풍·비·태양풍·지진 같은 악천후가 번갈아 찾아오고, 예고 배너가 먼저 알려 줘요. 태양풍이 불면 보호 방울과 도약 사탕 효과, 주변 아이템이 모두 사라져요. 방장이 대기실에서 모드를 고르고, 혼자 하기에서는 무한 도전 버튼으로 시작해요. 내 최고 기록은 이 기기에 저장돼요.</p>' +
      '<button class="primary" id="understood">알겠어요</button><a class="guide-link" href="guide.html">그림으로 보는 안내</a>',
    );
    el('understood').onclick = () => el('dialog').close();
  }
  el('help').onclick = showHelp;
  document.querySelector('.dialog-close').onclick = () => el('dialog').close();
  el('dialog').addEventListener('click', (e) => {
    if (e.target === el('dialog')) el('dialog').close();
  });
  el('audio').onclick = () => {
    audible = !audible;
    el('audio').setAttribute('aria-label', audible ? '소리 끄기' : '소리 켜기');
    el('audio').title = el('audio').getAttribute('aria-label');
    el('audio').innerHTML = '<i data-icon="' + (audible ? 'sound' : 'mute') + '"></i>';
    icons(el('audio'));
    if (audible) sound('item');
    music(!el('game').classList.contains('hidden'));
  };
  selectColor(read('color'));
  el('nickname').value = read('name') || '';
  icons();
  window.HopUI = { el, colors, identity, panel, dialog, sound, music, icons, device, roomSeed, endlessBest, recordEndless };
})();
