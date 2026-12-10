'use strict';

// 지정 Git 커밋과 정적 파일의 바이트가 같은지 확인한 뒤 Chrome에 전달한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {promisify} = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const {chromium} = require('playwright');
const root = path.resolve(__dirname,'..');
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.wav':'audio/wav'};
const curlMarker = '\n__JURY_UP_HTTP__';

async function publicGet(url) {
  // curl 기본 환경에서 HTTP(S)_PROXY와 NO_PROXY를 그대로 따른다. 쿠키·사용자 curl 설정을 사용하지 않는다.
  const {stdout} = await exec('curl',['--disable','--silent','--show-error','--max-time','40',
    '--proto','=https','--compressed','--write-out',curlMarker+'%{http_code}\t%{content_type}',url.href],
    {encoding:'buffer',maxBuffer:12*1024*1024});
  const split = stdout.lastIndexOf(Buffer.from(curlMarker));
  assert.ok(split>=0,'Pages 응답 코드를 읽을 수 없습니다.');
  const [status,contentType] = stdout.subarray(split+curlMarker.length).toString('utf8').split('\t');
  assert.equal(status,'200',url.pathname+' HTTP '+status);
  return {body:stdout.subarray(0,split),contentType};
}

async function main() {
  const [mode,address,sha,output] = process.argv.slice(2);
  assert.ok(['--offline','--live'].includes(mode),'--offline 또는 --live, Pages URL, 배포 SHA, 선택 결과 경로가 필요합니다.');
  assert.match(sha||'',/^[\da-f]{40}$/,'배포 커밋 전체 SHA가 필요합니다.');
  const pages = new URL(address);
  assert.ok(pages.protocol==='https:' && /^[a-z\d-]+\.github\.io$/.test(pages.hostname) &&
    !pages.username && !pages.password && !pages.port && !pages.search && !pages.hash && pages.pathname.endsWith('/'),
    'HTTPS GitHub Pages의 슬래시로 끝나는 프로젝트 URL이 필요합니다.');
  const live = mode==='--live';
  const shown = live ? pages : new URL(pages.pathname,'http://127.0.0.1');
  async function blob(rel) {
    const r = await exec('git',['show',sha+':'+rel],{cwd:root,encoding:'buffer',maxBuffer:12*1024*1024});
    return r.stdout;
  }
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,
    args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  try {
    const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',
      isMobile:true,hasTouch:true,deviceScaleFactor:1});
    const fetched=new Set(), errors=[], refused=[], issues=[];
    await ctx.routeWebSocket('**/*',socket=>{refused.push('WebSocket');socket.close();});
    const cache=new Map();
    await ctx.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      const rel=u.pathname.slice(shown.pathname.length)||'index.html';
      if(req.method()!=='GET' || u.origin!==shown.origin || !u.pathname.startsWith(shown.pathname) ||
          !/^[\w./-]+$/.test(rel) || !Object.hasOwn(mime,path.extname(rel))) {
        refused.push(req.method()+' '+u.pathname);
        await route.abort();return;
      }
      try {
        if(!cache.has(rel)) cache.set(rel,(async()=>{
          const expected=await blob(rel);
          const response=live?await publicGet(new URL(rel==='index.html'?'':rel,pages)):
            {body:expected,contentType:mime[path.extname(rel)]};
          assert.ok(response.body.equals(expected),rel+' 응답이 지정한 커밋의 바이트와 다릅니다.');
          fetched.add(rel);
          return response;
        })());
        await route.fulfill(await cache.get(rel));
      } catch(err) {issues.push(String(err.message));await route.abort();}
    });
    await ctx.addInitScript(()=>{
      Object.defineProperty(window,'HopCore',{configurable:true,set(api){
        const create=api.createRace;
        const observed=(...args)=>{
          const race=create(...args), step=race.step;
          window.checkedRace=race;
          race.step=function(inputs){
            const local=this.players[0], wasGrounded=local.grounded;
            step.call(this,inputs);
            if(wasGrounded && inputs[local.id]?.jump && local.vy>0 && !local.grounded)
              window.observedJump={tick:this.tick,x:local.x,y:local.y,vy:local.vy};
          };
          return race;
        };
        Object.defineProperty(window,'HopCore',{configurable:true,writable:true,value:{...api,createRace:observed}});
      }});
    });
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    try {
      await page.goto(shown.href,{waitUntil:'load',timeout:80000});
      await page.locator('#nickname').fill('페이지 확인');
      await page.locator('#practice').tap();
      await page.waitForFunction(()=>window.checkedRace?.tick>0 && document.querySelector('#scene canvas') &&
        document.querySelectorAll('#rank li').length===1,undefined,{timeout:35000});
      await page.locator('[data-control="jump"]').tap();
      await page.waitForFunction(()=>window.observedJump,undefined,{timeout:10000});
    } catch(e) {
      if(issues.length)throw Error(issues.join('\n'));
      throw e;
    }
    const screen=await page.evaluate(()=>({
      title:document.title,mode:document.querySelector('#modeName').textContent,
      player:document.querySelector('#rank .name').textContent,clock:document.querySelector('#clock').textContent,
      canvasVisible:document.querySelector('#scene canvas').getBoundingClientRect().width>0,
      horizontalOverflow:document.documentElement.scrollWidth>innerWidth,
      limit:checkedRace.map.limit,floors:checkedRace.map.levels.length-1,jump:window.observedJump,
    }));
    assert.equal(screen.player,'페이지 확인');assert.equal(screen.mode,'혼자 연습');
    assert.ok(screen.canvasVisible && !screen.horizontalOverflow && screen.jump.vy>0);
    assert.deepEqual(issues,[]);assert.deepEqual(refused,[]);assert.deepEqual(errors,[]);
    for(const file of ['index.html','game/app.js','core/race.js','game/view.js','vendor/rapier.js','vendor/three.min.js'])
      assert.ok(fetched.has(file),file+' 응답을 받지 못했습니다.');
    const result={mode:live?'Pages GET → Chrome route.fulfill':'로컬 Git blob → Chrome route.fulfill',
      checkedAt:new Date().toISOString(),url:live?pages.href:shown.href,commit:sha,browser:await browser.version(),
      device:'390×844 터치 에뮬레이션',publicGetCount:live?fetched.size:0,
      matchedFiles:[...fetched].sort(),screen,consoleErrors:errors};
    if(output)fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
  } finally {await browser.close();}
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
