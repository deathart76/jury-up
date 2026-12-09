(function(){
  'use strict';
  const {el,panel,dialog,identity,music,sound}=HopUI;
  const dt=HopCore.DT;
  const ready=RAPIER.init().then(()=>true,()=>false);
  const keys=new Set(), pointers=new Map();
  let race=null, bots=null, view=null, state=null, map=null, self=null, role='', frame=0, round=0;
  let last=0, accumulator=0, hudAt=-1, lastEvent=0, jumpTap=false, throwTap=false, net=null, room=null, finalTime=0;
  const networkInputs=new Map();
  const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
  const show=(node,on)=>node.classList.toggle('hidden',!on);
  function input(){const has=v=>keys.has(v)||Array.from(pointers.values()).includes(v);
    return {move:Number(has('right'))-Number(has('left')),jump:has('jump')||jumpTap,throw:throwTap}}
  function resetControls(){keys.clear();pointers.clear();jumpTap=throwTap=false}
  function stop(){cancelAnimationFrame(frame);frame=0;round++;if(view)view.dispose();if(race)race.dispose();race=bots=view=state=map=null;role='';last=accumulator=0;hudAt=-1;lastEvent=0;finalTime=0;resetControls();networkInputs.clear();music(false);if(window.HopPrediction)HopPrediction.clear()}
  function home(message=''){stop();if(net)net.close();net=room=null;el('dialog').close();panel('home');el('notice').textContent=message||(location.protocol==='file:'?'파일로 열었습니다. 혼자 연습할 수 있어요. 방 플레이는 배포된 HTTPS 주소에서 열어 주세요.':'')}
  function errorDialog(message){dialog('<h2>연결 안내</h2><p id="dialogError"></p><button class="primary" id="dismiss">확인</button>');el('dialogError').textContent=message;el('dismiss').onclick=()=>el('dialog').close()}
  function allowed(){return !!state && state.phase==='racing' && role!=='spectator' && !el('dialog').open}
  const bindings={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',Space:'jump',ArrowUp:'jump',KeyW:'jump'};
  function transmit(){if(role==='guest'&&net&&allowed())net.input(input(),dt)}
  window.addEventListener('keydown',e=>{if(!allowed()||!bindings[e.code]||e.target.closest('input,textarea'))return;e.preventDefault();if(!e.repeat){keys.add(bindings[e.code]);if(bindings[e.code]==='jump')jumpTap=true;transmit()}});
  window.addEventListener('keyup',e=>{if(bindings[e.code]){keys.delete(bindings[e.code]);transmit()}});
  window.addEventListener('blur',()=>{resetControls();transmit()});
  for(const b of document.querySelectorAll('[data-control]')){
    b.onpointerdown=e=>{if(!allowed())return;e.preventDefault();b.setPointerCapture(e.pointerId);pointers.set(e.pointerId,b.dataset.control);if(b.dataset.control==='jump')jumpTap=true;transmit()};
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{pointers.delete(e.pointerId);transmit()};
  }
  el('throw').onclick=()=>{if(allowed()){throwTap=true;transmit()}};
  function displayRoster(info){room=info;el('roomCode').textContent=room.code;el('capacity').textContent=room.players.length+' / 8';
    el('roster').replaceChildren(...room.players.map(p=>{const li=document.createElement('li');li.append(dot(p.color),document.createTextNode(p.name));const tag=document.createElement('small');tag.textContent=p.id==='host'?'방장':p.id===self?'나':'';li.append(tag);return li}));
    el('roomInfo').textContent=self==='host'?'코드를 공유하고 준비되면 시작하세요.':self?'방장이 시작하면 레이스에 입장해요.':'관전 중 · 방장이 시작하면 카메라가 선두를 따라가요.';
    show(el('start'),self==='host');el('roomNotice').textContent='';panel('room');
  }
  function dot(color){const d=document.createElement('i');d.className='dot';d.style.setProperty('--swatch',color);return d}
  function handleEvents(s){
    for(const e of s.events){if(e.id<=lastEvent)continue;lastEvent=e.id;const names=Object.fromEntries(s.players.map(p=>[p.id,p.name]));
      const line=e.type==='throw'?names[e.from]+' → '+names[e.to]+' 솜사탕!':e.type==='stun'?names[e.to]+' 기절!':e.type==='out'?names[e.to]+' 탈락':e.type==='climax'?'클라이맥스 시작!':'';
      if(line){const entry=document.createElement('p');entry.textContent=line;el('feed').prepend(entry);while(el('feed').children.length>4)el('feed').lastChild.remove()}
      const cue={throw:'throw',stun:'stun',out:'out',climax:'climax',win:'win',pickup:'item'}[e.type];if(cue)sound(cue);
    }
  }
  function updateHUD(s){
    handleEvents(s);const mine=s.players.find(p=>p.id===self),players=new Map(s.players.map(p=>[p.id,p]));
    const sec=Math.max(0,Math.ceil(120-s.time));el('clock').textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
    el('rank').replaceChildren(...s.ranks.map((id,i)=>{const p=players.get(id),li=document.createElement('li'),n=document.createElement('b'),name=document.createElement('span'),detail=document.createElement('small');
      li.dataset.id=p.id;li.dataset.alive=p.alive;li.dataset.stunned=p.stunUntil>s.time;n.textContent=i+1;name.className='name';name.textContent=p.name;detail.textContent=!p.alive?'탈락':p.stunUntil>s.time?'기절':Math.max(0,Math.floor(p.y))+'m';if(!p.alive)li.className='out';li.append(n,dot(p.color),name,detail);return li}));
    el('mapDots').replaceChildren(...s.players.map((p,i)=>{const d=dot(p.color);d.style.bottom=(Math.min(1,Math.max(0,p.y/map.goalY))*94)+'%';d.style.left=((i%3)-1)*3+'px';d.style.opacity=p.alive?1:.45;return d}));
    el('danger').textContent=mine&&!mine.alive?'탈락 · 솜사탕으로 응원해요':mine&&mine.stunUntil>s.time?'솜사탕에 맞았어요!':s.climax?'✦ 클라이맥스':'';
    if(mine){const out=!mine.alive;show(el('throw'),out);show(document.querySelector('.direction'),!out);show(document.querySelector('.jump[data-control]'),!out);
      const wait=Math.max(0,mine.throwAt-s.time);el('throw').disabled=wait>0||s.phase==='finished';el('throwText').textContent=wait>0?'다시 던지기 '+wait.toFixed(1)+'초':'솜사탕 던지기'}
    if(s.phase==='finished'&&!finalTime){finalTime=performance.now();music(false);el('champion').textContent=players.get(s.winner).name;el('finishReason').textContent={goal:'GOAL 첫 도착',timeout:'시간 종료 · 최고 높이',eliminated:'전원 탈락 · 최고 높이'}[s.reason];show(el('result'),true);show(el('again'),false);el('finishExit').textContent=room?'대기실로':'로비로';show(el('finishExit'),!room||self==='host')}
  }
  function animate(now){
    if(!view||!state)return;const elapsed=last?Math.max(0,(now-last)/1000):0;last=now;accumulator+=Math.min(elapsed,.35);
    while(accumulator>=dt&&state.phase==='racing'){
      if(race){const controls=bots?bots.inputs(race):{};for(const [id,value] of networkInputs)controls[id]=value;
        if(self)controls[self]=input();const old=state.players.find(p=>p.id===self);race.step(controls);state=race.snapshot();
        const next=state.players.find(p=>p.id===self);if(old?.grounded&&next?.vy>3&&!next.grounded)sound('jump');
        for(const value of networkInputs.values()){value.jump=value.heldJump;value.throw=false}
        if(net&&(state.tick%2===0||state.phase==='finished'))net.state(state);
      }else if(role==='guest'){const cmd=input(),seq=net.input(cmd);HopPrediction.tick(cmd,state,map,self,seq)}
      jumpTap=throwTap=false;accumulator-=dt;
    }
    if(state.phase==='finished')accumulator=0;
    const display=(!race&&window.HopPrediction)?HopPrediction.frame(state,map,self,now):state;
    view.render(display,{localId:self,spectator:role==='spectator'||role==='demo'||(self&&!state.players.find(p=>p.id===self)?.alive),dt:Math.min(elapsed,.1)});
    if(hudAt<0||now-hudAt>=65||state.phase==='finished'&&!finalTime){
      updateHUD(state);hudAt=now;
      if(role==='spectator'||role==='demo'||self&&!state.players.find(p=>p.id===self)?.alive){
        const focus=state.players.find(p=>p.id===view.focusId);
        el('cameraTag').textContent=focus?view.cameraReason+' · '+focus.name:'자동 관전';
      }
    }
    if(finalTime&&now-finalTime>=2400)show(el('again'),!net||self==='host');
    frame=requestAnimationFrame(animate);
  }
  async function begin(mode, id, roster, raceSeed){
    stop();const generation=round;role=mode;self=id;panel('game');show(el('result'),false);el('feed').replaceChildren();show(el('touch'),!!id);
    el('modeName').textContent={practice:'혼자 연습',spectator:'관전',demo:'봇 레이스',host:'방장',guest:'플레이어'}[mode];el('cameraTag').textContent=(mode==='spectator'||mode==='demo')?'자동 관전':'내 토끼';
    el('controlHint').textContent=id?'← → 이동 · Space 점프':'선두와 위험한 토끼를 번갈아 보여줘요.';
    if(!await ready){if(generation===round)home('물리 엔진을 불러오지 못했어요. vendor 폴더를 확인하고 다시 열어 주세요.');return}if(generation!==round)return;
    try{
      if(['practice','host','demo'].includes(mode)){race=HopCore.createRace(raceSeed,roster);map=race.map;state=race.snapshot();if(mode==='demo')bots=HopBots.createController(raceSeed,roster,map)}
      else {map=HopCore.generateMap(raceSeed);state=net?.latest||null}
      view=HopView.create(el('scene'));view.setMap(map);music(true);if(state)frame=requestAnimationFrame(animate);
    }catch(err){home('게임 화면을 시작하지 못했어요. WebGL을 켠 뒤 다시 시도하세요. '+err.message)}
  }
  function practice(demo=false){const player=identity(false);begin(demo?'demo':'practice',demo?null:'local',demo?HopBots.roster():[{id:'local',...player}],seed())}
  el('practice').onclick=()=>practice();
  for (const id of ['create','join','spectate']) el(id).onclick=()=>errorDialog('이 버전에서는 혼자 연습할 수 있어요.');
  el('start').onclick=()=>net?.start(seed());el('leave').onclick=()=>home();
  el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(room.code);el('roomNotice').textContent='접속 코드를 복사했어요.'}catch{el('roomNotice').textContent='접속 코드 '+room.code+'를 공유하세요.'}};
  function exit(){if(room&&self==='host'&&state?.phase==='racing'){dialog('<h2>레이스를 종료할까요?</h2><p>방장이 나가면 모든 참가자의 레이스가 끝나요.</p><button class="primary" id="endRoom">방 종료</button>');el('endRoom').onclick=()=>home();return}home()}
  el('exitRace').onclick=exit;document.querySelector('.brand').onclick=e=>{e.preventDefault();exit()};
  el('again').onclick=()=>{if(net){if(self==='host')net.start(seed())}else practice(role==='demo')};
  el('finishExit').onclick=()=>{if(net&&self==='host')net.back();else home()};
  window.addEventListener('pagehide',()=>net?.close());
  home();if(new URLSearchParams(location.search).get('mode')==='demo')practice(true);
})();
