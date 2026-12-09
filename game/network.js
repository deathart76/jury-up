(function () {
  'use strict';
  const prefix = 'cotton-hop-v1-',
    version = 1;
  const errors = {
    'peer-unavailable': '그 코드로 열린 방을 찾지 못했어요. 방장에게 4자리 코드를 다시 확인해 주세요.',
    'browser-incompatible':
      '이 브라우저에서 WebRTC를 사용할 수 없어요. 최신 브라우저로 HTTPS 주소를 열어 주세요.',
    'unavailable-id': '접속 코드가 사용 중이에요. 방 만들기를 다시 눌러 주세요.',
    network: '공개 연결 중개 서비스에 닿지 못했어요. 네트워크를 바꾸거나 혼자 연습해 주세요.',
    webrtc: '두 기기를 직접 연결하지 못했어요. 같은 Wi-Fi 또는 다른 네트워크에서 다시 시도해 주세요.',
  };
  const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  function open(hooks) {
    const channels = new Map(),
      pairs = new Map();
    let peer,
      upstream,
      closed = false,
      phase = 'lobby',
      seq = 0,
      tries = 0,
      epoch = 0,
      lastSeen = Date.now(),
      timer,
      heartbeat;
    let code = hooks.code,
      roster = [],
      localId = null,
      latest = null,
      joined = false;
    const host = hooks.isHost;
    let localReady = false,
      misses = 0,
      lastStateAt = 0,
      staleNotice = false,
      prepareTimer;
    const waiting = new Set();
    const api = {
      get id() {
        return localId;
      },
      get latest() {
        return latest;
      },
      get seq() {
        return seq;
      },
      get preparing() {
        return phase === 'preparing';
      },
      ready,
      close,
      input,
      start,
      back,
      state,
    };
    function send(c, m) {
      if (c?.open) c.send(m);
    }
    function broadcast(msg) {
      for (const c of channels.values()) send(c, msg);
    }
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      clearTimeout(prepareTimer);
      clearInterval(heartbeat);
      if (host) broadcast({ k: 'end' });
      peer?.destroy();
      channels.clear();
      pairs.clear();
    }
    function fail(msg) {
      if (closed) return;
      close();
      hooks.onError(msg);
    }
    function info() {
      return { code, players: roster.slice() };
    }
    function lobby() {
      const room = info();
      broadcast({ k: 'room', room });
      hooks.onRoom(room, localId);
    }
    function reject(c, msg) {
      send(c, { k: 'reject', msg });
      setTimeout(() => c.close(), 250);
    }
    function admit(c, hello) {
      if (channels.has(c.peer)) return reject(c, '이미 이 방에 입장한 연결이에요.');
      if (phase !== 'lobby') return reject(c, '이미 시작된 방이에요. 다음 판 대기실에서 입장해 주세요.');
      if (hello.v !== version) return reject(c, '게임 버전이 달라요. 페이지를 새로고침해 주세요.');
      let id = null;
      if (!hello.watch) {
        const name = typeof hello.name === 'string' ? hello.name.trim().slice(0, 12) : '';
        if (!name || !HopUI.colors.some((v) => v[1] === hello.color))
          return reject(c, '닉네임과 토끼 색상을 확인해 주세요.');
        if (roster.length >= 8) return reject(c, '참가자 8명이 모두 모였어요. 관전으로 입장해 주세요.');
        if (roster.some((p) => p.color === hello.color))
          return reject(c, '이 방에서 이미 사용 중인 색상이에요. 다른 색상을 골라 주세요.');
        id = 'p-' + crypto.randomUUID();
        roster.push({ id, name, color: hello.color });
      }
      channels.set(c.peer, c);
      pairs.set(c.peer, { id, ack: 0, seen: Date.now(), misses: 0 });
      send(c, { k: 'accept', id });
      lobby();
    }
    function listen(c) {
      let hello = false;
      const admission = setTimeout(() => {
        if (!hello) c.close();
      }, 12000);
      c.on('data', (m) => {
        if (closed || !m || typeof m !== 'object') return;
        if (!hello) {
          if (m.k !== 'hello') return;
          hello = true;
          clearTimeout(admission);
          admit(c, m);
          return;
        }
        const p = pairs.get(c.peer);
        if (!p || channels.get(c.peer) !== c) return;
        p.seen = Date.now();
        p.misses = 0;
        if (m.k === 'ready' && m.epoch === epoch) {
          waiting.delete(c.peer);
          release();
          return;
        }
        if (m.k === 'resync' && m.epoch === epoch && latest) {
          send(c, { k: 'state', epoch, s: latest, ack: p.ack });
          return;
        }
        if (m.k === 'pulse') return send(c, { k: 'pulse' });
        if (
          m.k !== 'input' ||
          !p.id ||
          phase !== 'racing' ||
          m.epoch !== epoch ||
          !Number.isSafeInteger(m.seq) ||
          m.seq <= p.ack
        )
          return;
        p.ack = m.seq;
        hooks.onInput(p.id, {
          move: m.move === 1 ? 1 : m.move === -1 ? -1 : 0,
          jump: m.jump === true,
          throw: m.throw === true,
        });
      });
      const depart = () => {
        clearTimeout(admission);
        if (closed || channels.get(c.peer) !== c) return;
        channels.delete(c.peer);
        const p = pairs.get(c.peer);
        pairs.delete(c.peer);
        if (!p) return;
        roster = roster.filter((v) => v.id !== p.id);
        if (p.id && (phase === 'racing' || phase === 'preparing')) hooks.onDepart(p.id);
        waiting.delete(c.peer);
        release();
        if (phase === 'lobby') lobby();
      };
      c.on('close', depart);
      c.on('error', depart);
    }
    function release() {
      if (!host || phase !== 'preparing' || !localReady || waiting.size) return;
      clearTimeout(prepareTimer);
      phase = 'racing';
      broadcast({ k: 'go', epoch });
      hooks.onGo?.();
      hooks.onNotice('');
    }
    function ready() {
      if (phase !== 'preparing' || localReady) return;
      localReady = true;
      if (host) release();
      else send(upstream, { k: 'ready', epoch });
    }
    function start(seed) {
      if (!host || closed || !['lobby', 'finished'].includes(phase)) return;
      phase = 'preparing';
      localReady = false;
      waiting.clear();
      for (const [key, value] of pairs) {
        value.ack = 0;
        waiting.add(key);
      }
      latest = null;
      epoch++;
      const info = { seed, roster: roster.map((p) => ({ ...p })) };
      prepareTimer = setTimeout(() => {
        if (phase !== 'preparing' || closed) return;
        phase = 'lobby';
        waiting.clear();
        const room = infoForRetry();
        broadcast({ k: 'back', room });
        hooks.onBack(room);
      }, 75000);
      broadcast({ k: 'start', epoch, info });
      hooks.onStart(info);
    }
    function infoForRetry() {
      return {
        ...info(),
        message:
          '일부 화면의 준비 시간이 초과됐어요. 참가자들이 게임 탭을 열었는지 확인한 뒤 다시 시작해 주세요.',
      };
    }
    function back() {
      if (!host || phase !== 'finished') return;
      phase = 'lobby';
      latest = null;
      const room = info();
      broadcast({ k: 'back', room });
      hooks.onBack(room);
    }
    function state(s) {
      if (!host || closed) return;
      latest = s;
      if (s.phase === 'finished') phase = 'finished';
      for (const [key, c] of channels) {
        if (s.phase !== 'finished' && c.dataChannel?.bufferedAmount > 64000) continue;
        send(c, { k: 'state', epoch, s, ack: pairs.get(key).ack });
      }
    }
    function input(value) {
      if (host || !localId || phase !== 'racing' || closed) return seq;
      send(upstream, {
        k: 'input',
        epoch,
        seq: ++seq,
        move: value.move,
        jump: !!value.jump,
        throw: !!value.throw,
      });
      return seq;
    }
    function receive(m) {
      if (closed || !m || typeof m !== 'object') return;
      lastSeen = Date.now();
      misses = 0;
      switch (m.k) {
        case 'reject':
          fail(m.msg);
          break;
        case 'end':
          fail('방장이 나가서 레이스가 끝났어요. 새 방을 만들거나 다른 방의 코드로 입장해 주세요.');
          break;
        case 'accept':
          joined = true;
          localId = m.id;
          clearTimeout(timer);
          break;
        case 'room':
          if (joined) hooks.onRoom(m.room, localId);
          break;
        case 'back':
          phase = 'lobby';
          latest = null;
          hooks.onBack(m.room);
          break;
        case 'start':
          if (m.epoch <= epoch) break;
          epoch = m.epoch;
          phase = 'preparing';
          localReady = false;
          lastStateAt = Date.now();
          seq = 0;
          latest = null;
          hooks.onStart(m.info);
          break;
        case 'go':
          if (m.epoch === epoch && phase === 'preparing') {
            phase = 'racing';
            hooks.onGo?.();
            lastStateAt = Date.now();
            hooks.onNotice('');
          }
          break;
        case 'state':
          if (
            m.epoch !== epoch ||
            !['preparing', 'racing'].includes(phase) ||
            (latest && m.s.tick <= latest.tick)
          )
            break;
          latest = m.s;
          lastStateAt = Date.now();
          if (m.s.phase === 'finished') phase = 'finished';
          if (staleNotice) {
            staleNotice = false;
            hooks.onNotice('');
          }
          hooks.onState(m.s, m.ack);
          break;
      }
    }
    function connect() {
      if (closed) return;
      if (host) code = String(random(10000)).padStart(4, '0');
      const instance = new Peer(host ? prefix + code : undefined, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
      });
      peer = instance;
      const active = () => !closed && instance === peer;
      instance.on('open', () => {
        if (!active()) return;
        if (host) {
          clearTimeout(timer);
          joined = true;
          localId = 'host';
          roster = [{ id: localId, ...hooks.p }];
          lobby();
        } else {
          const c = instance.connect(prefix + code, { reliable: true, serialization: 'binary' });
          upstream = c;
          c.on('open', () => send(c, { k: 'hello', v: version, watch: !hooks.p, ...hooks.p }));
          c.on('data', receive);
          c.on('error', () => fail(joined ? '방장과의 연결이 종료됐어요. 새 방을 만들어 주세요.' : errors.webrtc));
          c.on('close', () =>
            fail(joined ? '방장과의 연결이 종료됐어요. 새 방을 만들거나 다시 입장해 주세요.' : errors.webrtc),
          );
        }
      });
      instance.on('connection', (c) => {
        if (host && active()) listen(c);
        else c.close();
      });
      instance.on('error', (e) => {
        if (!active()) return;
        if (host && e.type === 'unavailable-id' && !joined && ++tries < 8) {
          peer = null;
          instance.destroy();
          connect();
          return;
        }
        if (
          host &&
          joined &&
          ['network', 'disconnected', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)
        ) {
          hooks.onNotice(
            '중개 연결이 끊겼어요. 현재 연결된 참가자는 진행할 수 있어요. 새로 입장하려면 방을 다시 만들어 주세요.',
          );
          return;
        }
        if (joined && host && ['peer-unavailable', 'webrtc'].includes(e.type)) {
          hooks.onNotice('한 참가자와 연결하지 못했어요. 해당 기기에서 코드를 다시 입력해 주세요.');
          return;
        }
        if (joined && !host && upstream?.open && e.type === 'network') return;
        fail(
          errors[e.type] ||
            '연결을 완료하지 못했어요. 네트워크와 접속 코드를 확인하고 다시 시도해 주세요. (' + e.type + ')',
        );
      });
    }
    timer = setTimeout(
      () =>
        fail(
          '연결 시간이 초과됐어요. 중개 서비스 차단 또는 직접 연결 제한일 수 있어요. 다른 Wi-Fi에서 시도하거나 혼자 연습해 주세요.',
        ),
      15000,
    );
    heartbeat = setInterval(() => {
      if (!joined || closed) return;
      if (host) {
        for (const [key, p] of pairs) {
          if (Date.now() - p.seen > 7000 && ++p.misses >= 10 && Date.now() - p.seen > 50000)
            channels.get(key)?.close();
        }
      } else {
        if (Date.now() - lastSeen > 7000) {
          if (++misses === 2)
            hooks.onNotice('방장의 응답을 기다리고 있어요. 방장 기기에서 게임 탭을 열어 주세요.');
          if (misses >= 10 && Date.now() - lastSeen > 50000)
            return fail('방장 화면에서 응답이 없어요. 새 방에서 다시 시작해 주세요.');
        }
        if (['preparing', 'racing'].includes(phase) && Date.now() - lastStateAt > 6000) {
          if (!staleNotice && phase === 'racing') {
            staleNotice = true;
            hooks.onNotice('경기 상태를 다시 받는 중이에요.');
          }
          send(upstream, { k: 'resync', epoch });
        }
        send(upstream, { k: 'pulse' });
      }
    }, 2000);
    queueMicrotask(() => {
      try {
        connect();
      } catch {
        fail(errors.webrtc);
      }
    });
    return api;
  }
  window.HopNet = { open };
})();
