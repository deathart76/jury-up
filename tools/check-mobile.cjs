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
    const points = await page.evaluate(()=>['right','jump'].map((name,i)=>{
      const rect=document.querySelector('[data-control="'+name+'"]').getBoundingClientRect();
      if(rect.width===0)throw Error('터치 검사 전 경기 종료 · '+observedRace.time.toFixed(1)+'초');
      return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,id:i+1};
    }));
    // 두 실제 터치 포인터를 동시에 눌러 움직이면서 점프하는 동작을 검증한다.
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points});
    try { await page.waitForFunction(()=>inputTravel.dx>.25 && inputTravel.dy>.35,undefined,{polling:75,timeout:18000}); }
    catch(error) {
      const detail=await page.evaluate(()=>({time:observedRace.time,phase:observedRace.phase,travel:inputTravel}));
      throw Error('동시 터치 후 이동·점프를 확인하지 못했습니다. '+JSON.stringify(detail),{cause:error});
    }
    finally { await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); }
    const {dx:moveX,dy:jumpedHeight} = await page.evaluate(()=>inputTravel);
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
    const spectator = await layout();
    await capture('mobile-eight-rabbits');
    await ctx.close();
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
      touchMovedMeters:Number(moveX.toFixed(3)),touchJumpMeters:Number(jumpedHeight.toFixed(3)), playedCues, consoleErrors:errors};
    const output = JSON.stringify(result,null,2)+'\n';
    if(process.argv[2])writeFileSync(process.argv[2],output);
    console.log(output);
    if([practice,fullPlayer,spectator].some(v=>v.scrollWidth!==390||!v.canvasVisible||!v.allRanksVisible)||
       !practice.touchButtonsVisible||!fullPlayer.touchButtonsVisible||spectator.touchButtonsVisible||
       practice.course.mode!=='practice'||practice.course.limit!==150||practice.remainingSeconds>150||
       spectator.course.mode!=='race'||spectator.course.limit!==300||spectator.remainingSeconds>300||errors.length||
       !fullPlayer.avatarLabels.length||fullPlayer.avatarLabels.some(label=>!label.unclipped)||
       [fullPlayer.names,desktopResults.normal,desktopResults.long].some(list=>list.length!==8||list.some(p=>!p.visible)) ||
       [fullPlayer.names,desktopResults.long].some(list=>longNames.some(name=>!list.some(p=>p.name===name))))process.exitCode=1;
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error.stack || error.message);process.exitCode=1});
