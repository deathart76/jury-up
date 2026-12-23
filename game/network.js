(function () {
  'use strict';
  const prefix = 'cotton-hop-v1-',
    version = 8;
  const errors = {
    'peer-unavailable': '그 코드로 열린 방을 찾지 못했어요. 방장에게 4자리 코드를 다시 확인해 주세요.',
    'browser-incompatible':
      '이 브라우저에서 WebRTC를 사용할 수 없어요. 최신 브라우저로 HTTPS 주소를 열어 주세요.',
    'unavailable-id': '접속 코드가 사용 중이에요. 방 만들기를 다시 눌러 주세요.',
    network: '공개 연결 중개 서비스에 닿지 못했어요. 네트워크를 바꾸거나 혼자 연습해 주세요.',
    webrtc: '두 기기 사이에 WebRTC 경로를 열지 못했어요. 두 기기를 같은 일반 Wi-Fi나 한 휴대폰의 핫스팟에 연결한 뒤 다시 시도해 주세요.',
  };
  const stages = {
    broker: [15000, '공개 중개 서비스에 이 기기를 등록하고 있어요.',
      '중개 서비스 등록 시간이 초과됐어요. 두 기기의 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'],
    transport: [45000, '방장 기기와 연결 중이에요. 직접 연결과 중계 경로를 확인하고 있어요.',
      '방장과의 WebRTC 연결 시간이 초과됐어요. 방장 화면을 열어 두고, 두 기기를 같은 일반 Wi-Fi나 한 휴대폰의 핫스팟에 연결한 뒤 다시 시도해 주세요.'],
    admission: [15000, '기기 연결을 마쳤어요. 방장의 입장 응답을 기다리고 있어요.',
      '기기는 연결됐지만 방장의 입장 응답 시간이 초과됐어요. 방장이 게임 탭을 열어 둔 뒤 다시 시도해 주세요.'],
    room: [12000, '방장이 입장을 승인했어요. 대기실 정보를 받고 있어요.',
      '입장 승인 후 대기실 정보를 받는 시간이 초과됐어요. 방장 화면을 열어 둔 뒤 다시 시도해 주세요.'],
  };
  const stageCodes={broker:'REG',transport:'ICE',admission:'JOIN',room:'ROOM'};
  const uniqueId=()=>crypto.randomUUID?.() ||
    Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
  const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  // TURN 자격증명 Worker(jury-run 저장소의 turn-worker/와 같이 쓴다). 허용 출처에서만 응답하고, 자격증명은 2시간 뒤 만료된다.
  const ICE_URL = 'https://jury-run-turn.deathart.workers.dev/ice';
  const ICE_TIMEOUT_MS = 3000;
  const ICE_REUSE_MS = 3600000;
  let iceCache = null;

  // PeerJS 기본 ICE에서 이미 종료된 무료 TURN(turn.peerjs.com)을 빼고 STUN만 남긴다.
  function fallbackConfig() {
    const defaults = window.peerjs?.util?.defaultConfig;
    if (!Array.isArray(defaults?.iceServers)) return null;
    const stun = defaults.iceServers.filter((s) => ![].concat(s.urls).some((u) => /^turns?:/.test(u)));
    return { ...defaults, iceServers: [...stun, { urls: 'stun:stun.cloudflare.com:3478' }] };
  }
  // Worker에서 ICE 서버를 받는다. 실패·지연(3초)·형식 오류면 STUN만 쓰는 기본값으로 넘어간다.
  async function loadIce() {
    if (iceCache && Date.now() - iceCache.at < ICE_REUSE_MS) return iceCache.config;
    const abort = new AbortController();
    const clock = setTimeout(() => abort.abort(), ICE_TIMEOUT_MS);
    try {
      const res = await fetch(ICE_URL, { cache: 'no-store', signal: abort.signal });
      if (!res.ok) return fallbackConfig();
      const data = await res.json();
      if (!Array.isArray(data?.iceServers) || !data.iceServers.length) return fallbackConfig();
      const config = { ...window.peerjs?.util?.defaultConfig, iceServers: data.iceServers };
      iceCache = { at: Date.now(), config };
      return config;
    } catch {
      return fallbackConfig();
    } finally {
      clearTimeout(clock);
    }
  }
  function open(hooks) {
    const channels = new Map(),
      pairs = new Map(),
      admissions = new Map(),
      kicked = new Set();
    let peer,
      upstream,
      closed = false,
      phase = 'lobby',
      seq = 0,
      tries = 0,
      epoch = 0,
      lastSeen = Date.now(),
      timer,
      stage = null,
      iceInfo = null,
      stopIceWatch = null,
      heartbeat;
    let code = hooks.code,
      roster = [],
      localId = null,
      latest = null,
      joined = false;
    // 방장이 방을 만들 때 고른 "입장 코드 가리기". 켜진 방에서만 방 정보에 hideCode를 싣는다.
    const hideCode = hooks.isHost && hooks.hideCode === true;
    // 방장이 대기실에서 고르는 경기 모드('race'|'endless'). 방 정보에 실려 모두에게 전해진다.
    let mode = 'race',
      rounds = 0;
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
      resync,
      close,
      input,
      start,
      back,
      state,
      kick,
      setMode,
      get mode() {
        return mode;
      },
    };
    function send(c, m) {
      if (c?.open) c.send(m);
    }
    function broadcast(msg) {
      for (const c of channels.values()) send(c, msg);
    }
    function trackIce(c) {
      const rtc=c.peerConnection;
      if(!rtc)return;
      // 연결 실패 뒤 곧바로 읽을 판정값만 보관한다. 주소나 SDP 원문은 수집하지 않는다.
      const info=iceInfo={answer:false,state:'new',relay:false};
      const update=()=>{
        if(rtc.remoteDescription)info.answer=true;
        if(rtc.iceConnectionState && rtc.iceConnectionState!=='closed')info.state=rtc.iceConnectionState;
      };
      const candidate=e=>{
        if(e.candidate?.type==='relay' || / typ relay(?: |$)/.test(e.candidate?.candidate||''))info.relay=true;
      };
      update();
      rtc.addEventListener('icecandidate',candidate);
      rtc.addEventListener('iceconnectionstatechange',update);
      rtc.addEventListener('signalingstatechange',update);
      stopIceWatch=()=>{
        update();
        rtc.removeEventListener('icecandidate',candidate);
        rtc.removeEventListener('iceconnectionstatechange',update);
        rtc.removeEventListener('signalingstatechange',update);
        stopIceWatch=null;
      };
    }
    function beginStage(name) {
      clearTimeout(timer);
      stage=name;
      const [duration,message,reason]=stages[name];
      hooks.onProgress?.(name,message);
      const clock=setTimeout(()=>{if(timer===clock && stage===name)fail(reason,true);},duration);
      timer=clock;
    }
    function endStage() {
      clearTimeout(timer);
      stage=null;
    }
    function close() {
      if (closed) return;
      closed = true;
      stopIceWatch?.();
      endStage();
      for(const clock of admissions.values())clearTimeout(clock);
      admissions.clear();
      clearTimeout(prepareTimer);
      clearInterval(heartbeat);
      if (host) broadcast({ k: 'end' });
      peer?.destroy();
      channels.clear();
      pairs.clear();
    }
    function fail(msg,retryable=false) {
      if (closed) return;
      stopIceWatch?.();
      if(stage==='transport' && iceInfo){
        msg+=' (방장 협상 응답 '+(iceInfo.answer?'수신':'미수신')+', ICE '+iceInfo.state+
          ', 로컬 중계 후보 '+(iceInfo.relay?'관찰됨':'미관찰')+')';
      }
      const detail=stage?' ['+stageCodes[stage]+']':'';
      close();
      hooks.onError(msg+detail,retryable);
    }
    function info() {
      const room = { code, players: roster.slice(), mode };
      if (hideCode) room.hideCode = true;
      return room;
    }
    function lobby() {
      const room = info();
      broadcast({ k: 'room', room });
      hooks.onRoom(room, localId);
    }
    function reject(c, msg) {
      send(c, { k: 'reject', msg });
      admissions.set(c,setTimeout(()=>{admissions.delete(c);c.close();},250));
    }
    function admit(c, hello) {
      if (channels.has(c.peer)) return reject(c, '이미 이 방에 입장한 연결이에요.');
      // 내보내진 기기는 방이 살아 있는 동안 어느 시점에도 다시 들어올 수 없다.
      if (typeof hello.device === 'string' && kicked.has(hello.device))
        return reject(c, '이 방에서 내보내진 기기예요.');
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
        id = 'p-' + uniqueId();
        roster.push({ id, name, color: hello.color });
      }
      channels.set(c.peer, c);
      const device = typeof hello.device === 'string' && /^[0-9a-f]{32}$/.test(hello.device) ? hello.device : null;
      pairs.set(c.peer, { id, ack: 0, seen: Date.now(), misses: 0, device });
      send(c, { k: 'accept', id });
      lobby();
    }
    // 방장 전용. 알림을 보내고 잠시 뒤 연결을 닫아, 이후는 일반 퇴장 처리(depart)를 그대로 탄다.
    function kick(id) {
      if (!host || closed || !id || id === localId) return false;
      for (const [key, p] of pairs) {
        if (p.id !== id) continue;
        const c = channels.get(key);
        if (!c) return false;
        if (p.device) kicked.add(p.device);
        send(c, { k: 'kick' });
        setTimeout(() => c.close(), 250);
        return true;
      }
      return false;
    }
    function listen(c) {
      let hello=false,ended=false;
      function stopClock(){
        clearTimeout(admissions.get(c));
        admissions.delete(c);
      }
      function waitForHello(ms){
        stopClock();
        if(ended || closed || hello)return;
        admissions.set(c,setTimeout(()=>{
          ended=true;
          stopClock();
          c.close();
        },ms));
      }
      // 들어온 offer와 열린 데이터 채널은 별개다. ICE 협상 중에는 입장 요청 시간을 차감하지 않는다.
      waitForHello(c.open?15000:50000);
      c.on('open',()=>waitForHello(15000));
      c.on('data', (m) => {
        if (closed || ended || !m || typeof m !== 'object') return;
        if (!hello) {
          if (m.k !== 'hello') return;
          hello = true;
          stopClock();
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
          // 유성 파손 기록이 어긋난 화면을 위해 전체 목록을 실어 보낸다(같은 틱이라도 받아들이게 full 표시).
          const all = hooks.breaks?.();
          send(c, { k: 'state', epoch, s: all ? { ...latest, breaks: all } : latest, ack: p.ack, full: true });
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
        ended=true;
        stopClock();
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
    // 방장 전용. 대기실에서만 바꿀 수 있고, 바꾸면 모두의 대기실 정보를 즉시 갱신한다.
    function setMode(next) {
      if (!host || closed || phase !== 'lobby' || !['race', 'endless'].includes(next) || next === mode) return false;
      mode = next;
      lobby();
      return true;
    }
    // seed를 주지 않으면 방장이 접속 코드·회차·참가자로 시드를 계산한다(관전자는 roster에 없다).
    function start(seed) {
      if (!host || closed || !['lobby', 'finished'].includes(phase)) return;
      rounds++;
      if (!Number.isInteger(seed)) seed = HopUI.roomSeed(code, rounds, roster);
      phase = 'preparing';
      localReady = false;
      waiting.clear();
      for (const [key, value] of pairs) {
        value.ack = 0;
        waiting.add(key);
      }
      latest = null;
      epoch++;
      const info = { seed, roster: roster.map((p) => ({ ...p })), mode };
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
    // 참가자·관전자 전용. 방장에게 전체 상태(파손 기록 전체 포함)를 다시 요청한다. 1.5초 안의 반복 요청은 무시한다.
    let resyncAt = 0;
    function resync() {
      if (host || closed || !joined || phase !== 'racing' || Date.now() - resyncAt < 1500) return;
      resyncAt = Date.now();
      send(upstream, { k: 'resync', epoch });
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
        case 'kick':
          fail('방장이 방에서 내보냈어요.');
          break;
        case 'end':
          fail('방장이 나가서 레이스가 끝났어요. 새 방을 만들거나 다른 방의 코드로 입장해 주세요.');
          break;
        case 'accept':
          if(joined || stage!=='admission')break;
          joined = true;
          localId = m.id;
          beginStage('room');
          break;
        case 'room':
          if (joined) {
            endStage();
            mode = m.room?.mode === 'endless' ? 'endless' : 'race';
            hooks.onRoom(m.room, localId);
          }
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
            (latest && m.s.tick <= latest.tick && !m.full)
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
      beginStage('broker');
      // 명시적인 ID가 있으면 별도 HTTP ID 발급을 거치지 않는다. ICE 서버는 Worker에서 받고, 못 받으면 STUN만으로 접속한다.
      const peerId=host ? prefix+code : 'cotton-hop-guest-'+uniqueId();
      loadIce().then(config=>{
        if(!closed)startPeer(peerId,config);
      }).catch(()=>fail(errors.webrtc,true));
    }
    function startPeer(peerId,config) {
      const options={debug:0};
      if(config)options.config=config;
      const instance=new Peer(peerId,options);
      peer = instance;
      const active = () => !closed && instance === peer;
      instance.on('open', () => {
        if (!active()) return;
        if (host) {
          endStage();
          joined = true;
          localId = 'host';
          roster = [{ id: localId, ...hooks.p }];
          lobby();
        } else {
          beginStage('transport');
          const c=instance.connect(prefix+code,{reliable:true,serialization:'binary'});
          if(!c)return fail(errors.webrtc,true);
          upstream=c;
          trackIce(c);
          const current=()=>active() && upstream===c;
          c.on('open',()=>{
            if(!current())return;
            stopIceWatch?.();
            beginStage('admission');
            send(c,{k:'hello',v:version,watch:!hooks.p,device:HopUI.device(),...hooks.p});
          });
          c.on('data',m=>{if(current())receive(m);});
          const lost=()=>{
            if(!current())return;
            if(!stage)return fail('방장과의 연결이 종료됐어요. 새 방을 만들거나 다시 입장해 주세요.');
            const message=stage==='transport'?errors.webrtc:'입장 절차 중 방장과의 연결이 끊겼어요. 방장 화면과 코드를 확인한 뒤 다시 시도해 주세요.';
            fail(message,true);
          };
          c.on('error',lost);
          c.on('close',lost);
        }
      });
      instance.on('disconnected',()=>{
        if(!active())return;
        if(!joined)return fail('공개 중개 서비스와의 연결이 끊겼어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.',true);
        if(host)hooks.onNotice('중개 연결이 끊겼어요. 입장한 참가자는 계속 플레이할 수 있어요. 새 참가자가 들어오려면 방을 다시 만들어 주세요.');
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
          !joined && e.type!=='browser-incompatible' && e.type!=='peer-unavailable',
        );
      });
    }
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
        fail(errors.webrtc,true);
      }
    });
    return api;
  }
  window.HopNet = { open };
})();
