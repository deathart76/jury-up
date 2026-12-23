'use strict';

// 검사 프로세스 안에서만 신호 중개와 TURN 할당을 열고, 모든 UDP·HTTP 리스너를 루프백에 묶는다.
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const dgram=require('node:dgram');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {PeerServer}=require('peer');
const Turn=require('node-turn');
const root=path.resolve(__dirname,'..'), host='127.0.0.1';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.wav':'audio/wav'};

function localEndpoints(signalPort,turnPort,user,secret) {
  // TURN 자격증명 Worker 대신 가짜 응답을 준다. 외부에는 요청하지 않는다.
  const request = window.fetch.bind(window);
  window.fetch = (url, init) => String(url).includes('.workers.dev/')
    ? Promise.resolve(Response.json({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'test', credential: 'test' }] }))
    : request(url, init);
  const PeerOriginal=window.Peer;
  window.Peer=class extends PeerOriginal {
    constructor(id,opts) {
      super(id,{...opts,host:'127.0.0.1',port:signalPort,path:'/',secure:false,
        config:{iceTransportPolicy:'relay',iceServers:[{urls:'turn:127.0.0.1:'+turnPort+'?transport=udp',
          username:user,credential:secret}]}});
    }
  };
}
function observeStart() {
  const open=HopNet.open;
  HopNet.open=hooks=>{
    const start=hooks.onStart;
    hooks.onStart=info=>{window.receivedStart={seed:info.seed,roster:info.roster};return start(info);};
    return open(hooks);
  };
}
async function selectedPair(page) {
  return page.evaluate(async()=>{
    for(const pc of window.relayConnections){
      const all=await pc.getStats();
      const transport=[...all.values()].find(t=>t.type==='transport'&&t.selectedCandidatePairId);
      if(!transport)continue;
      const pair=all.get(transport.selectedCandidatePairId);
      const local=all.get(pair.localCandidateId),remote=all.get(pair.remoteCandidateId);
      return {state:pair.state,nominated:pair.nominated,local:local.candidateType,remote:remote.candidateType,
        protocol:local.protocol,bytesSent:pair.bytesSent,bytesReceived:pair.bytesReceived,
        peerConnected:pc.connectionState==='connected'};
    }
    return null;
  });
}
async function run() {
  const udp=dgram.createSocket('udp4');
  udp.bind(0,host); await once(udp,'listening');
  const turnPort=udp.address().port;
  udp.close(); await once(udp,'close');
  const user=randomBytes(10).toString('hex'),secret=randomBytes(20).toString('base64url');
  const turn=new Turn({listeningPort:turnPort,listeningIps:[host],relayIps:[host],
    realm:'jury-up.local',authMech:'long-term',credentials:{[user]:secret},debugLevel:'FATAL'});
  turn.start();
  const broker=await new Promise(done=>PeerServer({host,port:0,path:'/'},done));
  const signalPort=broker.address().port;
  const localPath='/jury-up/';
  const httpServer=http.createServer((req,res)=>{
    const u=new URL(req.url,'http://127.0.0.1');
    const rel=u.pathname.slice(localPath.length)||'index.html';
    if(req.method!=='GET' || !u.pathname.startsWith(localPath) || !/^[\w./-]+$/.test(rel) ||
      !Object.hasOwn(mime,path.extname(rel)))return res.writeHead(404).end();
    const f=path.resolve(root,rel);
    if(!f.startsWith(root+path.sep)||!fs.existsSync(f))return res.writeHead(404).end();
    let b=fs.readFileSync(f);
    if(rel==='vendor/peerjs.min.js')b=Buffer.concat([b,Buffer.from('\n;('+localEndpoints.toString()+')('+
      [signalPort,turnPort,JSON.stringify(user),JSON.stringify(secret)].join(',')+');')]);
    if(rel==='game/network.js')b=Buffer.concat([b,Buffer.from('\n;('+observeStart.toString()+')();')]);
    res.writeHead(200,{'content-type':mime[path.extname(f)]}).end(b);
  });
  httpServer.listen(0,host);await once(httpServer,'listening');
  let browser;
  const errors=[];
  try {
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN,
      args:['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns',
        '--disable-background-networking','--enable-unsafe-swiftshader']});
    const pages=await Promise.all(['방장','참가'].map(async label=>{
      const ctx=await browser.newContext({viewport:{width:390,height:700},serviceWorkers:'block'});
      await ctx.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
      await ctx.addInitScript(()=>{
        const Original=RTCPeerConnection;
        window.relayConnections=[];
        window.RTCPeerConnection=class extends Original {
          constructor(...args){super(...args);window.relayConnections.push(this);}
        };
      });
      const page=await ctx.newPage();
      page.on('pageerror',e=>errors.push(label+' '+e.message));
      page.on('console',m=>{if(m.type()==='error')errors.push(label+' '+m.text());});
      await page.goto('http://127.0.0.1:'+httpServer.address().port+localPath);
      return page;
    }));
    const [leader,guest]=pages;
    await leader.fill('#nickname','릴레이 별');
    await leader.locator('#create').click(); await leader.waitForSelector('#room:not(.hidden)');
    const code=await leader.locator('#roomCode').textContent();assert.match(code,/^\d{4}$/);
    await guest.fill('#nickname','릴레이 달');
    await guest.locator('button[aria-label="민트"]').click();
    await guest.locator('#join').click();
    await guest.fill('#code',code);await guest.locator('#codeForm button').click();
    await guest.waitForSelector('#room:not(.hidden)',{timeout:30000});
    await Promise.all(pages.map(p=>p.waitForFunction(()=>document.querySelectorAll('#roster li').length===2)));
    const lobby=await Promise.all(pages.map(p=>p.locator('#roster li').evaluateAll(rows=>
      rows.map(row=>[...row.childNodes].find(n=>n.nodeType===Node.TEXT_NODE).textContent))));
    assert.deepEqual(lobby[0],lobby[1]);
    assert.deepEqual(lobby[0],['릴레이 별','릴레이 달']);
    const pairs=await Promise.all(pages.map(selectedPair));
    for(const s of pairs){
      assert.ok(s && s.state==='succeeded' && s.peerConnected);
      assert.equal(s.local,'relay');assert.equal(s.remote,'relay');
      assert.ok(s.bytesSent>0&&s.bytesReceived>0);
    }
    await leader.locator('#start').evaluate(b=>b.click());
    await Promise.all(pages.map(p=>p.waitForFunction(()=>window.receivedStart,null,{timeout:25000})));
    const packets=await Promise.all(pages.map(p=>p.evaluate(()=>window.receivedStart)));
    assert.deepEqual(packets[0],packets[1]);
    assert.deepEqual(packets[0].roster.map(p=>p.name),['릴레이 별','릴레이 달']);
    assert.deepEqual(errors,[]);
    const result={checkedAt:new Date().toISOString(),browser:await browser.version(),environment:'루프백 UDP TURN 및 PeerServer, 서로 다른 Chrome 컨텍스트',
      transportPolicy:'relay',separateContexts:true,lobbyNicknames:packets[0].roster.map(p=>p.name),
      selectedCandidatePairs:{host:pairs[0],guest:pairs[1]},matchingStart:true,receivedSeed:packets[0].seed,consoleErrors:errors};
    if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
  }finally{await browser?.close();httpServer.close();broker.close();turn.stop();}
}
run().then(()=>process.exit(0),err=>{console.error(err.message);process.exit(1);});
