'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

async function checkStages() {
  const source=readFileSync(join(__dirname,'../game/network.js'),'utf8');
  const names=['broker','transport','admission','room'];
  for(const expected of [...names,'cancel','host']){
    const timers=new Map(),peers=[],stages=[],errors=[],rooms=[];
    const fallback={iceServers:[{urls:'stun:local.test'},{urls:'turn:local.test'}],sdpSemantics:'unified-plan'};
    let now=0;
    const later=(fn,delay)=>{const handle={};timers.set(handle,{fn,at:now+delay});return handle;};
    function advance(ms){
      const end=now+ms;
      while(true){
        const due=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
        if(!due || due[1].at>end)break;
        now=due[1].at;timers.delete(due[0]);due[1].fn();
      }
      now=end;
    }
    class Channel extends EventEmitter {
      constructor(peer){
        super();this.peer=peer;this.open=false;this.packets=[];
        this.peerConnection=new EventTarget();
        this.peerConnection.iceConnectionState='new';
      }
      send(m){this.packets.push(m);}
      close(){this.open=false;this.emit('close');}
      opened(){this.open=true;this.emit('open');}
    }
    class Peer extends EventEmitter {
      constructor(id,options){super();this.id=id;this.options=options;peers.push(this);}
      connect(id){return this.channel=new Channel(id);}
      destroy(){this.destroyed=true;}
    }
    const env={window:{peerjs:{util:{defaultConfig:fallback}}},HopUI:{colors:[['분홍','#123']],device:()=>'0'.repeat(32)},
      Peer,crypto:require('node:crypto').webcrypto,queueMicrotask,setTimeout:later,clearTimeout:id=>timers.delete(id),
      setInterval:()=>null,clearInterval:()=>{}};
    vm.runInNewContext(source,env);
    const net=env.window.HopNet.open({isHost:expected==='host',p:{name:'토끼',color:'#123'},code:'0007',
      onProgress:name=>stages.push(name),onError:(message,retry)=>errors.push({message,retry}),onRoom:(room,id)=>rooms.push({room,id}),
      onNotice:()=>{}});
    await new Promise(resolve=>setImmediate(resolve));
    const peer=peers[0];
    assert.equal(fallback.iceServers.length,2,'라이브러리 ICE 기본값을 변경하지 않는다');
    assert.deepEqual(Array.from(peer.options.config.iceServers,r=>r.urls),[
      'stun:local.test','turn:local.test','stun:stun.cloudflare.com:3478']);
    if(expected==='host'){
      assert.match(peer.id,/^cotton-hop-v1-[0-9]{4}$/);peer.emit('open');
      const slow=new Channel('slow-offer');peer.emit('connection',slow);advance(20000);
      slow.opened();advance(11000);slow.emit('data',{k:'hello',v:8,watch:true});
      assert.ok(slow.packets.some(p=>p.k==='accept'),'20초 ICE 뒤에도 입장을 승인한다');
      const stale=new Channel('expired');peer.emit('connection',stale);advance(51000);
      stale.opened();stale.emit('data',{k:'hello',v:8,watch:true});
      assert.equal(stale.packets.length,0,'이미 만료된 offer의 지연 도착을 무시한다');
    }else{
      assert.match(peer.id,/^cotton-hop-guest-[a-z0-9-]+$/i,'참가할 때 HTTP ID 발급 없이 전달하는 임의 ID');
      if(expected!=='broker'){advance(14000);peer.emit('open');}
      if(['admission','room','cancel'].includes(expected)){advance(44000);peer.channel.opened();}
      if(expected==='room')peer.channel.emit('data',{k:'accept',id:'me'});
      if(expected==='cancel'){
        net.close();peer.channel.emit('close');peer.emit('error',{type:'network'});advance(65000);
        assert.equal(errors.length,0,'취소한 시도의 늦은 오류가 다시 열린 화면을 방해하지 않는다');
      }else{
        const code={broker:'REG',transport:'ICE',admission:'JOIN',room:'ROOM'}[expected];
        assert.equal(stages.at(-1),expected);
        if(expected==='transport'){
          const rtc=peer.channel.peerConnection;
          rtc.remoteDescription={type:'answer',sdp:'비공개 SDP'};
          rtc.iceConnectionState='checking';
          rtc.dispatchEvent(new Event('signalingstatechange'));
          rtc.dispatchEvent(Object.assign(new Event('icecandidate'),{candidate:{type:'relay',address:'비공개 주소'}}));
        }
        advance(45001);
        assert.equal(errors.length,1);assert.ok(errors[0].message.endsWith('['+code+']') && errors[0].retry);
        if(expected==='transport'){
          assert.match(errors[0].message,/방장 협상 응답 수신, ICE checking, 로컬 중계 후보 관찰됨/);
          assert.doesNotMatch(errors[0].message,/비공개/);
          assert.match(errors[0].message,/핫스팟/);
        }
        assert.ok(peer.destroyed);
      }
    }
    net.close();assert.equal(timers.size,0,'종료한 연결의 예약 작업을 모두 해제한다');
  }
}

async function check() {
  await checkStages();
  const peers = new Map(),
    received = [],
    colors = Array.from({ length: 8 }, (_, i) => ['색 ' + i, '#00000' + i]);
  const next = () => new Promise((resolve) => setImmediate(resolve));
  let serial = 0;
  class Connection extends EventEmitter {
    send(packet) {
      queueMicrotask(() => this.other.emit('data', structuredClone(packet)));
    }
    close() {
      this.open = this.other.open = false;
      this.emit('close');
      this.other.emit('close');
    }
  }
  class Peer extends EventEmitter {
    constructor(id) {
      super();
      this.id = id || 'peer-' + ++serial;
      peers.set(this.id, this);
      queueMicrotask(() => this.emit('open'));
    }
    connect(id) {
      const local = new Connection(),
        remote = new Connection();
      Object.assign(local, { other: remote, peer: id, open: true });
      Object.assign(remote, { other: local, peer: this.id, open: true });
      peers.get(id).emit('connection', remote);
      queueMicrotask(() => local.emit('open'));
      return local;
    }
    destroy() {
      peers.delete(this.id);
    }
  }
  const env = {
    window: {},
    HopUI: { colors, device: () => 'a'.repeat(32) },
    Peer,
    crypto: require('node:crypto').webcrypto,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(readFileSync(join(__dirname, '../game/network.js'), 'utf8'), env);
  const all = [], entries = [], departed = [];
  async function enter(host, n, code) {
    const entry = {};
    const person = n == null ? null : { name: '참가 ' + n, color: colors[n % 8][1] };
    entry.net = env.window.HopNet.open({
      isHost: host,
      p: person,
      code,
      onRoom: (room, id) => Object.assign(entry, { room, id }),
      onStart: () => {},
      onState: () => {},
      onInput: (id, input) => received.push({ id, input }),
      onError: (e) => (entry.error = e),
      onBack: () => {},
      onNotice: () => {},
      onDepart: (id) => departed.push(id),
    });
    all.push(entry.net);
    entries.push(entry);
    await next();
    return entry;
  }
  try {
    const host = await enter(true, 0);
    const code = host.room.code,
      watcher = await enter(false, null, code);
    const oldPeer = new Peer(), oldChannel = oldPeer.connect('cotton-hop-v1-' + code);
    const rejection = new Promise(resolve => oldChannel.once('data',resolve));
    oldChannel.send({k:'hello',v:6,watch:true});
    assert.match((await rejection).msg,/버전.*새로고침/);
    const v7 = new Peer(), v7Channel = v7.connect('cotton-hop-v1-' + code);
    const v7Rejection = new Promise(resolve => v7Channel.once('data',resolve));
    v7Channel.send({k:'hello',v:7,watch:true});
    assert.match((await v7Rejection).msg,/게임 버전이 달라요/, '구버전(v7) hello는 거절한다');
    v7.destroy();
    oldPeer.destroy();
    for (let i = 1; i < 8; i++) await enter(false, i, code);
    assert.equal(host.room.players.length, 8);
    assert.equal(watcher.id, null);
    assert.match((await enter(false, 0, code)).error, /8명/);
    host.net.start(12);
    await next();
    assert.ok(host.net.preparing);
    host.net.state({ tick: 0, phase: 'racing' });
    await next();
    assert.equal(watcher.net.latest.tick, 0, '준비 도중에도 첫 화면을 받아야 함');
    for (const net of all) if (net !== watcher.net) net.ready();
    await next();
    assert.ok(host.net.preparing, '첫 장면이 준비되기 전에 출발하면 안 됨');
    watcher.net.ready();
    await next();
    assert.equal(host.net.preparing, false);
    watcher.net.input({ move: 1, jump: true, throw: true });
    await next();
    assert.equal(received.length, 0);
    all[2].input({ move: 1, jump: true, throw: false });
    await next();
    assert.equal(received.length, 1);
    assert.match((await enter(false, null, code)).error, /이미 시작/);
    // 경기 중 강퇴: 대상은 안내를 받고 명단에서 빠지며, 같은 기기 토큰은 이후 입장이 거절된다.
    const target = entries[2], targetId = target.id;
    assert.equal(host.net.kick('host'), false, '방장 자신은 내보낼 수 없다');
    assert.equal(all[3].kick(targetId), false, '참가자는 내보내기를 할 수 없다');
    assert.equal(host.net.kick(targetId), true);
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.match(target.error, /방장이 방에서 내보냈어요/);
    assert.ok(departed.includes(targetId), '기존 퇴장 경로(onDepart)를 탄다');
    assert.match((await enter(false, 1, code)).error, /내보내진 기기/);
    assert.match((await enter(false, null, code)).error, /내보내진 기기/);
    console.log('통과: 중개·ICE·승인·로비 시간초과와 취소, 느린 ICE, STUN·TURN 후보 보존, 8인·관전·경기 도중 입장 규칙');
  } finally {
    for (const network of all) network.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
