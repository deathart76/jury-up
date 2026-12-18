'use strict';

const { chromium } = require('playwright');
const { resolve, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { writeFileSync, mkdirSync } = require('node:fs');

async function inspectNames(page) {
  return page.locator('#rank li .name').evaluateAll(labels=>labels.map(label=>{
    const text=label.textContent, box=label.getBoundingClientRect();
    const range=document.createRange();
    range.setStart(label.firstChild,text.length-1);
    range.setEnd(label.firstChild,text.length);
    const last=range.getBoundingClientRect();
    const topmost=document.elementFromPoint(last.x+last.width/2,last.y+last.height/2);
    return {name:text,lastGlyph:text.at(-1),visible:last.width>0 && last.left>=box.left-1 &&
      last.right<=box.right+1 && last.top>=box.top-1 && last.bottom<=box.bottom+1 &&
      label.scrollWidth<=label.clientWidth+1 && label.contains(topmost)};
  }));
}

async function finishDemo(seed) {
  globalThis.RAPIER=require('../vendor/rapier.js');
  const rules=require('../core/race.js'), bots=require('../core/bots.js');
  await RAPIER.init();
  const roster=bots.roster(), race=rules.createRace(seed,roster,'race');
  try {
    const controller=bots.createController(seed,roster,race.map);
    while(race.phase==='racing')race.step(controller.inputs(race));
    return race.snapshot();
  } finally {race.dispose();}
}

async function main() {
  const options = {headless:true,args:['--enable-unsafe-swiftshader']};
  const seed=Number(process.env.RACE_SEED || 27);
  const longNames=Array.from('봄별달솔눈꽃빛샘',suffix=>'별빛솜사탕우주여행대원'+suffix);
  if(!Number.isInteger(seed) || seed<0 || seed>0xffffffff)throw Error('시드는 0~4294967295 정수여야 합니다.');
  if (process.env.CHROME_BIN) options.executablePath = process.env.CHROME_BIN;
  const browser = await chromium.launch(options);
  try {
    const ctx = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    const page = await ctx.newPage(), errors = [];
    await page.addInitScript(seed=>{
      Object.defineProperty(window,'HopCore',{configurable:true,set(api){
        const create=api.createRace;
        api.createRace=(requestedSeed,roster,mode)=>{
          const race=create(mode==='practice'?seed:requestedSeed,roster,mode);
          window.mobileCourse={seed:race.map.seed,mode:race.map.mode,limit:race.map.limit,floors:race.map.levels.length-1,barriers:race.map.barriers.length};
          return race;
        };
        Object.defineProperty(window,'HopCore',{configurable:true,writable:true,value:api});
      }});
    },seed);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if(msg.type()==='error') errors.push(msg.text()); });
    const url = new URL(process.env.GAME_URL || pathToFileURL(resolve(__dirname,'../index.html')));
    async function capture(name,source=page) {
      if (!process.env.CAPTURE_DIR) return;
      mkdirSync(process.env.CAPTURE_DIR,{recursive:true});
      await source.screenshot({path:join(process.env.CAPTURE_DIR,name+'.png')});
    }
    // 순위 칩이 접혀 있으면 눌러 펼친다(전체 순위 검사용).
    async function openRank() {
      if(!await page.locator('#score.open').count())await page.locator('#score').tap();
      await page.waitForSelector('#score.open');
    }
    // 전체화면 HUD: 게임 화면 채움, 스크롤 없음, 요소가 화면 안에서 서로 겹치지 않는지 본다.
    async function hud() {
      return page.evaluate(()=>{
        const box=selector=>{const n=document.querySelector(selector);if(!n)return null;const b=n.getBoundingClientRect();return b.width>0&&b.height>0?b:null;};
        const names=['.race-clock','#score','#exitRace','#audio','#stickBase','[data-control="jump"]'];
        if(box('#fsBtn'))names.push('#fsBtn');
        const rects=Object.fromEntries(names.map(n=>[n,box(n)]));
        const inside=b=>!!b&&b.left>=-.5&&b.right<=innerWidth+.5&&b.top>=-.5&&b.bottom<=innerHeight+.5;
        const overlaps=[];
        for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++){
          const a=rects[names[i]],b=rects[names[j]];
          if(a&&b&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)overlaps.push(names[i]+' x '+names[j]);
        }
        const v=document.querySelector('.viewport').getBoundingClientRect(), root=document.scrollingElement;
        return {width:innerWidth,height:innerHeight,fillX:v.width/innerWidth,fillY:v.height/innerHeight,
          noScroll:root.scrollWidth<=innerWidth&&root.scrollHeight<=innerHeight,
          missing:names.filter(n=>!rects[n]),outside:names.filter(n=>rects[n]&&!inside(rects[n])),overlaps,
          fullscreenButton:!!box('#fsBtn'),bodyPosition:getComputedStyle(document.body).position};
      });
    }
    const hudOk=h=>h.fillX>=.98&&h.fillY>=.98&&h.noScroll&&!h.missing.length&&!h.outside.length&&!h.overlaps.length;
    async function layout() {
      return page.evaluate(()=>{
        const fits = node => {
          const b=node.getBoundingClientRect();
          return b.width>0 && b.height>0 && b.left>=0 && b.right<=innerWidth+.5 && b.top>=0 && b.bottom<=innerHeight+.5;
        };
        const rank = Array.from(document.querySelectorAll('#rank li'));
        const clock=document.querySelector('#clock').textContent;
        const [minutes,seconds]=clock.split(':').map(Number);
        return {clock,remainingSeconds:minutes*60+seconds,course:window.mobileCourse,scrollWidth:document.documentElement.scrollWidth, viewportWidth:innerWidth,
          viewportHeight:innerHeight, canvasVisible:fits(document.querySelector('#scene canvas')),
          rankingRows:rank.length, allRanksVisible:rank.every(fits),
          touchButtonsVisible:Array.from(document.querySelectorAll('[data-control]')).every(fits)};
      });
    }
    await page.goto(url.toString());
    await capture('mobile-lobby');
    await page.evaluate(()=>{
      // 실제 UI가 만든 레이스의 좌표만 관찰한다.
      const create = HopCore.createRace;
      HopCore.createRace = (...args) => {
        const race=create(...args), step=race.step.bind(race), p=race.players[0];
        const x=p.x,y=p.y;
        window.inputTravel={dx:0,dy:0};
        race.step=input=>{
          step(input);
          window.inputTravel.dx=Math.max(inputTravel.dx,p.x-x);
          window.inputTravel.dy=Math.max(inputTravel.dy,p.y-y);
        };
        return window.observedRace=race;
      };
    });
    await page.evaluate(()=>{
      const play=HTMLMediaElement.prototype.play;
      window.playedCues=[];
      HTMLMediaElement.prototype.play=function(...args) {
        const result=play.apply(this,args);
        result.then(()=>playedCues.push(this.src.split('/').pop()),()=>{});
        return result;
      };
    });
    await page.locator('#audio').tap();
    await page.locator('#nickname').fill('터치 토끼');
    await page.locator('#practice').tap();
    await page.waitForFunction(()=>window.observedRace?.tick>=2 && document.querySelector('#scene canvas') && document.querySelectorAll('#rank li').length===1);
    const practice = await layout();
    const cdp = await ctx.newCDPSession(page);
    const rectOf = selector => page.evaluate(selector=>{
      const r=document.querySelector(selector).getBoundingClientRect();
      if(r.width===0)throw Error('조작 요소가 보이지 않습니다: '+selector+' · '+observedRace.time.toFixed(1)+'초');
      return {x:r.x,y:r.y,width:r.width,height:r.height};
    },selector);
    const pos = () => page.evaluate(()=>({x:observedRace.players[0].x,y:observedRace.players[0].y}));
    const controlLayout = () => page.evaluate(()=>{
      const inside=selector=>{
        const b=document.querySelector(selector).getBoundingClientRect();
        return b.width>0 && b.height>0 && b.left>=-.5 && b.right<=innerWidth+.5 && b.top>=-.5 && b.bottom<=innerHeight+.5;
      };
      const viewport=document.querySelector('.viewport').getBoundingClientRect(), jump=document.querySelector('[data-control="jump"]').getBoundingClientRect();
      return {width:innerWidth,height:innerHeight,stickZone:inside('#stickZone'),stickBase:inside('#stickBase'),jump:inside('[data-control="jump"]'),
        jumpInsideViewport:jump.left>=viewport.left && jump.right<=viewport.right && jump.top>=viewport.top && jump.bottom<=viewport.bottom,
        scrollWidth:document.documentElement.scrollWidth,hint:document.querySelector('#controlHint').textContent};
    });
    // (d) 세로·가로 화면에서 조이스틱 구역·받침·점프 버튼이 화면과 게임 화면 안에 있는지 본다.
    const portraitHud = await hud();
    const portraitControls = await controlLayout();
    await page.setViewportSize({width:844,height:390});
    await page.waitForTimeout(400);
    const landscapeHud = await hud();
    const landscapeControls = await controlLayout();
    await capture('mobile-landscape-controls');
    await capture('mobile-landscape-practice');
    await page.setViewportSize({width:390,height:844});
    await page.waitForTimeout(400);
    await capture('mobile-portrait-controls');
    await capture('mobile-portrait-practice');
    await page.locator('#score').tap();
    await page.waitForSelector('#score.open');
    await capture('mobile-portrait-rank-open');
    await page.locator('#score').tap();
    const touch = (type,touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    const zone = await rectOf('#stickZone'), jumpRect = await rectOf('[data-control="jump"]');
    const start = {x:zone.x+zone.width*.35,y:zone.y+zone.height*.55,id:1};
    const jumpPoint = {x:jumpRect.x+jumpRect.width/2,y:jumpRect.y+jumpRect.height/2,id:2};
    // (a) 조이스틱 구역을 누르고 오른쪽으로 끌면 토끼가 오른쪽으로 이동한다.
    const before = await pos();
    await touch('touchStart',[start]);
    await touch('touchMove',[{...start,x:start.x+55}]);
    try { await page.waitForFunction(x=>observedRace.players[0].x-x>.5,before.x,{polling:75,timeout:12000}); }
    catch(error) { throw Error('조이스틱 드래그 후 오른쪽 이동을 확인하지 못했습니다. '+JSON.stringify(await pos()),{cause:error}); }
    const stickActive = await page.evaluate(()=>({active:document.querySelector('#touch').classList.contains('stick-active'),knob:document.querySelector('#stickKnob').style.transform}));
    await capture('mobile-stick-drag');
    // (b) 끌던 손을 떼면 멈추고 받침이 기본 위치로 돌아온다.
    await touch('touchEnd',[]);
    await page.waitForTimeout(700);
    const stopA = await pos();
    await page.waitForTimeout(600);
    const stopB = await pos(), drift = Math.abs(stopB.x-stopA.x);
    const released = await page.evaluate(()=>({active:document.querySelector('#touch').classList.contains('stick-active'),knob:document.querySelector('#stickKnob').style.transform,baseLeft:document.querySelector('#stickBase').style.left}));
    // (c) 조이스틱을 누른 채 점프 버튼을 함께 누르면 점프한다(동시 터치).
    const before2 = await pos();
    await touch('touchStart',[start,jumpPoint]);
    await touch('touchMove',[{...start,x:start.x+55},jumpPoint]);
    try { await page.waitForFunction(y=>observedRace.players[0].y-y>.35,before2.y,{polling:50,timeout:12000}); }
    catch(error) { throw Error('조이스틱과 점프 동시 터치 후 점프를 확인하지 못했습니다. '+JSON.stringify(await pos()),{cause:error}); }
    finally { await touch('touchEnd',[]); }
    const {dx:moveX,dy:jumpedHeight} = await page.evaluate(()=>inputTravel);
    // (e) 나가기는 한 번 더 눌러야 하고, 로비로 돌아오면 스크롤 잠금이 풀린다.
    await page.locator('#exitRace').tap();
    const firstTapStayed = await page.locator('#game').isVisible();
    await page.locator('#exitRace').tap();
    await page.waitForSelector('#game',{state:'hidden'});
    const lobbyScroll = await page.evaluate(()=>{
      const root=document.scrollingElement, cs=getComputedStyle(document.body);
      window.scrollTo(0,60);
      return {bodyPosition:cs.position,overflow:getComputedStyle(document.documentElement).overflow,scrolled:window.scrollY>0||root.scrollHeight<=innerHeight};
    });
    await page.evaluate(()=>window.scrollTo(0,0));
    // 무한 도전 세로 화면: 높이·층수 HUD가 다른 HUD와 겹치는지 보기 위한 검사와 스크린샷.
    await page.locator('#endless').tap();
    await page.waitForFunction(()=>!document.querySelector('#altitude').classList.contains('hidden')&&document.querySelector('#scene canvas'),undefined,{timeout:20000});
    await page.waitForTimeout(800);
    const endlessHud = await hud();
    await capture('mobile-portrait-endless');
    await page.locator('#exitRace').tap();
    await page.locator('#exitRace').tap();
    await page.waitForSelector('#game',{state:'hidden'});
    const course = await page.evaluate(()=>window.mobileCourse);
    await capture('mobile-practice');
    const playedCues=await page.evaluate(()=>[...new Set(playedCues)].sort());
    await page.goto(url.toString());
    await page.evaluate(longNames=>{
      // 여덟 명 모두 찬 참가자 화면의 레이아웃만 검증하는 고정 참가자 목록이다.
      const create = HopCore.createRace;
      HopCore.createRace = (seed,roster,...options) => create(seed,[...roster,...HopBots.roster().slice(1)]
        .map((p,i)=>({...p,name:longNames[i]})),...options);
    },longNames);
    await page.locator('#practice').tap();
    await page.waitForFunction(()=>document.querySelectorAll('#rank li').length===8);
    await openRank();
    const fullPlayer = await layout();
    fullPlayer.names=await inspectNames(page);
    fullPlayer.avatarLabels=await page.locator('#scene span').evaluateAll((labels,names)=>
      labels.filter(label=>label.getBoundingClientRect().width>0)
        .map(label=>({name:names.find(name=>label.textContent.includes(name)),unclipped:label.scrollWidth<=label.clientWidth+1}))
        .filter(entry=>entry.name),longNames);
    await capture('mobile-full-player');
    url.searchParams.set('mode','demo');
    url.searchParams.set('seed',String(seed));
    await page.goto(url.toString());
    await page.waitForFunction(()=>document.querySelectorAll('#rank li').length===8);
    await openRank();
    const spectator = await layout();
    await capture('mobile-eight-rabbits');
    await ctx.close();
    // 마우스·키보드만 있는 데스크톱에서는 가상 패드를 숨기고 키보드 안내를 유지한다.
    const mouseOnly=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});
    const plain=new URL(url);plain.search='';
    await mouseOnly.goto(plain.toString());
    await mouseOnly.locator('#practice').click();
    await mouseOnly.waitForSelector('#scene canvas');
    const desktopPadHidden=await mouseOnly.evaluate(()=>({touchVisible:document.querySelector('#touch').getBoundingClientRect().width>0,hint:document.querySelector('#controlHint').textContent}));
    await mouseOnly.close();
    const desktop=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});
    desktop.on('pageerror',e=>errors.push(e.message));
    desktop.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const finish=await finishDemo(seed);
    await desktop.addInitScript(({names,finish})=>{
      Object.defineProperty(window,'HopCore',{configurable:true,set(api){
        const create=api.createRace;
        api.createRace=(seed,roster,mode)=>{
          const players=new URLSearchParams(location.search).has('longNames') ?
            roster.map((p,i)=>({...p,name:names[i]})):roster;
          const race=create(seed,players,mode), state=structuredClone(finish);
          // Node에서 같은 시드로 완주한 권한 스냅샷을 실제 게임의 결과 HUD에 제공한다.
          for(const p of state.players)p.name=players.find(row=>row.id===p.id).name;
          race.phase=state.phase;race.snapshot=()=>state;
          return race;
        };
        Object.defineProperty(window,'HopCore',{value:api,writable:true,configurable:true});
      }});
    },{names:longNames,finish});
    const desktopResults={};
    for(const style of ['normal','long']) {
      if(style==='long')url.searchParams.set('longNames','1');
      await desktop.goto(url.toString(),{waitUntil:'domcontentloaded',timeout:90000});
      await desktop.waitForFunction(()=>!document.querySelector('#result').classList.contains('hidden') &&
        document.querySelectorAll('#rank li').length===8,undefined,{timeout:60000}).catch(async error=>{
          throw Error('결승 화면 검사 실패 · '+(await desktop.locator('#notice').textContent())+' · '+errors.join(', '),{cause:error});
        });
      desktopResults[style]=await inspectNames(desktop);
      await capture(style==='long'?'desktop-long-names':'desktop-winner-layout',desktop);
    }
    const result = {browser:await browser.version(), mobileEmulation:true, course, practice, eightPlayerLayoutFixture:fullPlayer, eightBotSpectator:spectator,desktop1280ResultNames:desktopResults,
      touchMovedMeters:Number(moveX.toFixed(3)),touchJumpMeters:Number(jumpedHeight.toFixed(3)),portraitControls,landscapeControls,portraitHud,landscapeHud,endlessHud,firstTapStayed,lobbyScroll,stickActive,released,releaseDriftMeters:Number(drift.toFixed(3)),desktopPadHidden, playedCues, consoleErrors:errors};
    const output = JSON.stringify(result,null,2)+'\n';
    if(process.argv[2])writeFileSync(process.argv[2],output);
    console.log(output);
    if(!hudOk(portraitHud)||!hudOk(landscapeHud)||!hudOk(endlessHud)||!firstTapStayed||lobbyScroll.bodyPosition==='fixed'||lobbyScroll.overflow==='hidden'||!lobbyScroll.scrolled||
       !portraitControls.stickZone||!portraitControls.stickBase||!portraitControls.jump||!portraitControls.jumpInsideViewport||
       !landscapeControls.stickZone||!landscapeControls.stickBase||!landscapeControls.jump||!landscapeControls.jumpInsideViewport||
       !stickActive.active||released.active||released.knob||released.baseLeft||drift>.15||
       desktopPadHidden.touchVisible||!desktopPadHidden.hint.includes('Space')||!portraitControls.hint.includes('조이스틱')||
       [practice,fullPlayer,spectator].some(v=>v.scrollWidth!==390||!v.canvasVisible||!v.allRanksVisible)||
       !practice.touchButtonsVisible||!fullPlayer.touchButtonsVisible||spectator.touchButtonsVisible||
       practice.course.mode!=='practice'||practice.course.limit!==150||practice.remainingSeconds>150||
       spectator.course.mode!=='race'||spectator.course.limit!==300||spectator.remainingSeconds>300||errors.length||
       !fullPlayer.avatarLabels.length||fullPlayer.avatarLabels.some(label=>!label.unclipped)||
       [fullPlayer.names,desktopResults.normal,desktopResults.long].some(list=>list.length!==8||list.some(p=>!p.visible)) ||
       [fullPlayer.names,desktopResults.long].some(list=>longNames.some(name=>!list.some(p=>p.name===name))))process.exitCode=1;
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error.stack || error.message);process.exitCode=1});
