'use strict';

const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { writeFileSync } = require('node:fs');
const { type, release, arch, loadavg } = require('node:os');

async function main() {
  const width = 1280, height = 800;
  const loadBefore = loadavg()[0];
  const seed=Number(process.env.RACE_SEED || 27);
  if(!Number.isInteger(seed) || seed<0 || seed>0xffffffff)throw Error('시드는 0~4294967295 정수여야 합니다.');
  const options = { headless: true, args: ['--enable-unsafe-swiftshader'] };
  if (process.env.CHROME_BIN) options.executablePath = process.env.CHROME_BIN;
  const browser = await chromium.launch(options);
  try {
    const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    const errors = [];
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', err => errors.push(err.message));
    await page.addInitScript(() => {
      let previous = 0, total = 0, started = false, peakRoster = 0, device = '';
      const intervals = [], cpuTimes = [], slow = [];
      const detailFrames = {'기본':0,'중간':0,'전체':0};
      const round = v => Math.round(v*10)/10;
      let frame = null, frameNumber = 0, initialMs = 0, course = null, simulationSeconds = 0, sampleStartedAt;
      let mislabeledLeaderFrames=0;
      let orbitLayer=null, fullOrbitFrames=0, firstFullOrbitSeconds=null, mostSuitedRunners=0;
      const meteorIds=new Set(), boltIds=new Set();
      let pilotFrames=0;
      // 실제 규칙과 그리기는 그대로 실행하고 각 호출 전후 벽시계 시간만 관찰한다.
      function observeFactory(globalName, method, methods) {
        Object.defineProperty(window,globalName,{configurable:true,set(api) {
          const factory=api[method];
          const wrapper={...api,[method](...args) {
            const object=factory.apply(api,args);
            if(globalName==='HopView'){
              const setMap=object.setMap;
              object.setMap=map=>{
                const rises=map.levelYs.slice(1).map((y,i)=>y-map.levelYs[i]);
                course={mode:map.mode,seed:map.seed,limitSeconds:map.limit,floors:map.levels.length-1,
                  goalHeightMeters:map.goalY, minRiseMeters:+Math.min(...rises).toFixed(3),
                  maxRiseMeters:+Math.max(...rises).toFixed(3),barriers:(map.barriers||[]).length,
                  spaceHeight:window.HopView.spaceHeight(map)};
                return setMap.call(object,map);
              };
            }
            for(const [name,field] of methods) {
              const original=object[name];
              object[name]=function(...parameters) {
                if(!frame)return original.apply(this,parameters);
                const start=performance.now();
                try { return original.apply(this,parameters); }
                finally {
                  frame[field]+=performance.now()-start;
                  if(name==='render'){
                    const state=parameters[0];
                    frame.sim=simulationSeconds=state.time;
                    if(state.boss)pilotFrames++;
                    for(const hazard of state.hazards) {
                      if(hazard.kind==='meteor')meteorIds.add(hazard.id);
                      if(hazard.kind==='ufoBolt')boltIds.add(hazard.id);
                    }
                    orbitLayer ??= document.querySelector('.orbit-sky');
                    const suited=state.players.reduce((total,p)=>total+Number(p.peak>=course.spaceHeight),0);
                    mostSuitedRunners=Math.max(mostSuitedRunners,suited);
                    if(orbitLayer?.style.opacity==='1') {
                      fullOrbitFrames++;
                      if(firstFullOrbitSeconds===null)firstFullOrbitSeconds=round(state.time);
                    }
                    if(state.phase==='racing' && object.cameraReason==='선두' && object.focusId!==state.ranks[0])
                      mislabeledLeaderFrames++;
                    if(started && object.detailLevel in detailFrames) detailFrames[object.detailLevel]++;
                  }
                }
              };
            }
            return object;
          }};
          Object.defineProperty(window,globalName,{configurable:true,writable:true,value:wrapper});
        }});
      }
      observeFactory('HopView','create',[['render','draw']]);
      observeFactory('HopCore','createRace',[['step','physics'],['snapshot','physics']]);
      const nativeFrame = window.requestAnimationFrame.bind(window);
      // 화면 간격과 게임 콜백 실행 시간을 각각 기록한다.
      window.requestAnimationFrame = callback => {
        if (callback.name !== 'animate') return nativeFrame(callback);
        return nativeFrame(time => {
          const begin = performance.now();
          frame={number:++frameNumber,sim:0,draw:0,physics:0};
          try { callback(time); } finally {
            const ms=performance.now()-begin;
            if(frameNumber===1)initialMs=ms;
            if(started)cpuTimes.push(ms);
            if(ms>100)slow.push({frame:frame.number,simulationSeconds:round(frame.sim),callbackMs:round(ms),
              drawMs:round(frame.draw),rulesAndSnapshotMs:round(frame.physics),otherMs:round(ms-frame.draw-frame.physics)});
            frame=null;
          }
        });
      };
      function sample(time) {
        const canvas = document.querySelector('#scene canvas');
        const count = document.querySelectorAll('#rank li').length;
        if (count) peakRoster = Math.max(peakRoster,count);
        if (canvas && count === 8 && !started) {
          started = true;
          sampleStartedAt=new Date().toISOString();
        }
        if (started) {
          if (previous > 0) { const ms = time-previous; total += ms; intervals.push(ms); }
          previous = time;
          const overlay = document.querySelector('#result');
          if (overlay && !overlay.classList.contains('hidden')) {
            const gl=canvas.getContext('webgl2') || canvas.getContext('webgl');
            const extension=gl?.getExtension('WEBGL_debug_renderer_info');
            device=gl ? gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : '확인 불가';
            intervals.sort((a,b)=>a-b); cpuTimes.sort((a,b)=>a-b);slow.sort((a,b)=>b.callbackMs-a.callbackMs);
            const rounded = n=>Number(n.toFixed(2));
            window.frameReport = {participants:peakRoster, course,simulationSeconds:rounded(simulationSeconds),renderer:device, frameCount:intervals.length,
              sampleStartedAt,sampleEndedAt:new Date().toISOString(),sampleSeconds:rounded(total/1000), meanMs:rounded(total/intervals.length),
              p95Ms:rounded(intervals[Math.ceil(intervals.length*.95)-1]),
              p99Ms:rounded(intervals[Math.ceil(intervals.length*.99)-1]),
              maxMs:rounded(intervals[intervals.length-1]),
              over50Ms:intervals.filter(ms=>ms>50).length,
              gameCallbackMeanMs:rounded(cpuTimes.reduce((a,b)=>a+b,0)/cpuTimes.length),
              gameCallbackP95Ms:rounded(cpuTimes[Math.ceil(cpuTimes.length*.95)-1]),
              gameCallbackMaxMs:rounded(cpuTimes[cpuTimes.length-1]),
              detailFrames, mislabeledLeaderFrames,fullOrbitFrames,firstFullOrbitSeconds,mostSuitedRunners,
              snapshotEncounters:{meteors:meteorIds.size,bolts:boltIds.size,pilotFrames},
              firstGameCallbackMs:rounded(initialMs), worstCallbacks:slow.slice(0,5),
              winner:document.querySelector('#champion').textContent,
              reason:document.querySelector('#finishReason').textContent};
            return;
          }
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    const url = new URL(process.env.GAME_URL || pathToFileURL(resolve(__dirname,'../index.html')));
    url.searchParams.set('mode','demo');
    url.searchParams.set('seed',String(seed));
    await page.goto(url.toString());
    await page.waitForFunction(()=>window.frameReport,{},{timeout:430000});
    const data = await page.evaluate(()=>window.frameReport);
    if(process.env.VICTORY_PNG) await page.screenshot({path:process.env.VICTORY_PNG});
    const result = { browser: await browser.version(), system: [type(),release()].join(' '), nodeArch:arch(),
      viewport: [width,height], deviceScaleFactor:1, loadAverage1Min:[loadBefore,loadavg()[0]], ...data, consoleErrors:errors };
    const output = JSON.stringify(result,null,2)+'\n';
    if(process.argv[2])writeFileSync(process.argv[2],output);
    console.log(output);
    if(data.participants!==8 || data.course?.seed!==seed || !data.winner || data.mislabeledLeaderFrames ||
       !data.fullOrbitFrames || !data.mostSuitedRunners || errors.length)process.exitCode=1;
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
