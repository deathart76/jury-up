(function (global) {
  'use strict';

  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  // 무한 모드는 GOAL이 없어 코어가 주는 spaceY를 쓴다. 대전·연습은 기존처럼 goalY의 65%다.
  const spaceHeight = map => map.spaceY ?? map.goalY*.65;
  // 불량 토끼 마리별 색조(0번이 기존 빨강). 둘째·셋째는 분홍보라와 주황으로 살짝 달리한다.
  const bossTints = [
    {red:'#cf4d61',pink:'#f79b9d',back:'#b44963',bolt:['#e88e99','#ffbd7d','#e36d7e']},
    {red:'#b855a8',pink:'#e8a2dc',back:'#92468f',bolt:['#d19ad8','#f0b8e8','#c566c0']},
    {red:'#d8833f',pink:'#ffc79a',back:'#b86a38',bolt:['#f2b078','#ffd9a8','#e8924e']}
  ];
  const bossIndex = id => id==='red-rabbit-3' ? 2 : id==='red-rabbit-2' ? 1 : 0;
  const colors = {
    cloud: ['#e5b3bf', '#fbe7e0', '#fff7e9'],
    start: ['#d6a5ad', '#96c7a2', '#cef0bc'],
    moving: ['#a49bc9', '#b6b2df', '#e4dcfa'],
    wafer: ['#d19d88', '#e9b78d', '#ffe0ac']
  };
  const colorCache = new Map();

  function roundedSlab(T) {
    const shape = new T.Shape();
    shape.moveTo(-.39, -.5); shape.lineTo(.39, -.5);
    shape.quadraticCurveTo(.5, -.5, .5, -.26); shape.lineTo(.5, .24);
    shape.quadraticCurveTo(.5, .5, .39, .5); shape.lineTo(-.39, .5);
    shape.quadraticCurveTo(-.5, .5, -.5, .24); shape.lineTo(-.5, -.26);
    shape.quadraticCurveTo(-.5, -.5, -.39, -.5);
    const slab = new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 4 });
    slab.translate(0, 0, -.5);
    return slab;
  }

  function shipHull(T) {
    const s=new T.Shape();
    // 윗변은 양 끝까지 수평이다. 이 y=0 선이 실제 탑승 판정과 일치한다.
    s.moveTo(-.5,0); s.lineTo(.5,0);
    s.quadraticCurveTo(.49,-.25,.405,-.47);
    s.quadraticCurveTo(.28,-.97,.06,-1); s.lineTo(-.28,-.89);
    s.quadraticCurveTo(-.40,-.74,-.43,-.39); s.lineTo(-.5,-.24); s.lineTo(-.5,0);
    const hull=new T.ExtrudeGeometry(s,{depth:1,bevelEnabled:false,curveSegments:7});
    hull.translate(0,0,-.5); return hull;
  }

  function meteorStar(T) {
    const s=new T.Shape();
    for(let i=0;i<10;i++){
      const angle=Math.PI/2+i*Math.PI/5, radius=i%2===0?1:.44;
      const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius;
      if(i===0)s.moveTo(x,y);else s.lineTo(x,y);
    }
    s.lineTo(0,1);
    return new T.ExtrudeGeometry(s,{depth:.06,bevelEnabled:false});
  }

  function isAtRisk(p, state, map) {
    if (!p.alive || state.phase !== 'racing') return false;
    if (p.y - state.collapseY < 3.3 && state.time >= map.levels[0][0].collapseAt-1) return true;
    if (p.windUntil > state.time && Math.abs(p.x) > map.width / 2 - 2) return true;
    if (p.grounded || p.vy > -3) return false;
    const rules = global.HopCore.RULES;
    const feet = p.y - rules.halfHeight;
    const level = global.HopCore.levelAtY(map,feet);
    // 층 사이 높이가 달라져도 같은 낙하 거리에 있는 실제 받침을 확인한다.
    const lowest = Math.max(0,global.HopCore.levelAtY(map,feet-4.5));
    for (let n=level; n>=lowest; n--) {
      const drop = feet - map.levelYs[n];
      if (drop>4.5) break;
      // 우주(경계 이상)에서는 내려올 때 중력이 줄어든다.
      const g = rules.gravity * global.HopCore.gravityScale(global.HopCore.inSpace(map,feet), p.vy);
      const arrival = (p.vy + Math.sqrt(p.vy*p.vy+2*g*drop)) / g;
      const footX = p.x + p.vx*Math.min(arrival,.45);
      if (map.levels[n].some(platform=>platform.collapseAt>state.time+arrival &&
          Math.abs(footX-global.HopCore.platformX(platform,state.time+arrival,state.climax,state.weather))<platform.w/2+.2)) return false;
    }
    return true;
  }

  function cameraSubject(state, opts, map) {
    const winner = state.players.find(p => p.id === state.winner);
    if (state.phase === 'finished' && winner) return { player: winner, reason: '우승' };
    const self = state.players.find(p => p.id === opts.localId);
    if (!opts.spectator && self?.alive) return { player: self, reason: '내 토끼' };
    const living = state.players.filter(p => p.alive);
    const front = state.players.find(p => p.id === state.ranks[0] && p.alive) ||
      living.reduce((a, b) => !a || b.y > a.y ? b : a, null);
    if (!front) return { player: self || state.players[0], reason: '결과' };
    const danger = living.filter(p => p.id !== front.id && isAtRisk(p,state,map))
      .sort((a, b) => (a.y + a.vy * .4) - (b.y + b.vy * .4))[0];
    const urgent = danger && !danger.grounded && danger.y-state.collapseY < 3.8;
    const target = (urgent || Math.floor(state.time) % 9 >= 6) && danger;
    return { player: target || front, reason: target ? '위기' : '선두' };
  }

  function create(container) {
    const T = global.THREE;
    if (!T) throw new Error('3D 그래픽을 불러올 수 없어요. vendor 폴더가 있는지 확인해 주세요.');
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    } catch {
      throw new Error('3D 그래픽을 켤 수 없어요. 브라우저의 하드웨어 가속을 켜거나 다른 브라우저로 열어 주세요.');
    }
    renderer.setClearColor(0x000000, 0);
    const displayRatio = Math.min(global.devicePixelRatio || 1, 1.7);
    const pixelRatios = [Math.min(displayRatio * .72,1.05), Math.min(displayRatio * .86,1.35), displayRatio];
    const detailNames = ['기본','중간','전체'];
    let detail = 0, stableFrames = 0, slowFrames = 0, previousFrame = 0, nextChange = 0;
    renderer.setPixelRatio(pixelRatios[detail]);
    function adjustDetail(now) {
      if (!previousFrame) nextChange = now + 1500;
      const elapsed = previousFrame ? now - previousFrame : 0;
      previousFrame = now;
      if (!elapsed) return;
      slowFrames = elapsed > 34 ? Math.min(6,slowFrames+1) : Math.max(0,slowFrames-.5);
      stableFrames = elapsed < 24 ? stableFrames+1 : 0;
      if (now < nextChange) return;
      let next = detail;
      if (slowFrames >= 3 && detail > 0) next--;
      else if (stableFrames >= 75 && detail < 2) next++;
      if (next !== detail) {
        detail=next; stableFrames=0; slowFrames=0; nextChange=now+2500;
        renderer.setPixelRatio(pixelRatios[detail]);
      }
    }
    const layer = document.createElement('div');
    layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;isolation:isolate;pointer-events:none;background:#efd2df url("assets/world.svg") center 45%/cover no-repeat';
    container.appendChild(layer);
    const upperSky=document.createElement('div');
    upperSky.className='orbit-sky';
    upperSky.style.cssText='position:absolute;inset:0;opacity:0;pointer-events:none;background:#333964 url("assets/orbit.svg") center 45%/cover no-repeat';
    layer.appendChild(upperSky);
    let skyBand=-1;
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-label', '구름 위 별을 향해 오르는 우주 토끼 점프 레이스');
    canvas.style.cssText = 'display:block;width:100%;height:100%;position:absolute;inset:0';
    layer.appendChild(canvas);
    const glow = document.createElement('div');
    glow.style.cssText = 'position:absolute;inset:0;opacity:0;pointer-events:none;box-shadow:inset 0 0 clamp(25px,5vw,85px) #cf4e81aa;transition:opacity 1s';
    layer.appendChild(glow);
    // 악천후 화면 효과(돌풍 줄무늬·빗줄기·태양풍 가장자리). 모양은 style.css의 .weather-fx 규칙이 그린다.
    const weatherFx = document.createElement('div');
    weatherFx.className = 'weather-fx';
    layer.appendChild(weatherFx);
    let fxKey = '';
    const shieldSeen = new Map(), itemSeen = new Map(), bursts = [];
    const motion = !global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const confetti = ['#ffd776','#92d7bb','#ff92a9','#c6aff3','#fff2c7'];
    let finishStarted = null;
    const labels = new Map(), scene = new T.Scene();
    const camera = new T.OrthographicCamera(-10, 10, 7, -7, .1, 150);
    scene.add(new T.HemisphereLight(0xfff8ee, 0xf4ccdf, 1.72));
    const sun = new T.DirectionalLight(0xfff4e5, 2.05);
    sun.position.set(-6, 9, 11); scene.add(sun);
    const light = new T.DirectionalLight(0xf8d9f1, .29);
    light.position.set(5, -2, 5); scene.add(light);
    const mat = new T.MeshLambertMaterial({ color: 0xffffff });
    const unlit = new T.MeshBasicMaterial({ color: 0xffffff });
    const dot = new T.Object3D(), point = new T.Vector3();
    const slab = roundedSlab(T), ball = new T.SphereGeometry(1, 11, 7);
    const tile = mat.clone();
    let waferTexture = null, disposed = false;
    if (location.protocol !== 'file:') {
      new T.TextureLoader().load('assets/platform.svg', texture => {
        if (disposed) { texture.dispose(); return; }
        waferTexture = texture; tile.map = texture; tile.needsUpdate = true;
      });
    }
    const batches = new Map();
    function batch(key, geometry, material, limit) {
      const mesh = new T.InstancedMesh(geometry, material, limit);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.setColorAt(0, new T.Color(0xffffff));
      mesh.instanceColor.setUsage(T.DynamicDrawUsage);
      mesh.count = 0; scene.add(mesh);
      batches.set(key, { mesh, limit, used: 0 });
    }
    batch('ball', ball, mat, 1400);
    batch('ink', ball, unlit, 600);
    batch('slab', slab, mat, 800);
    batch('wafer', slab, tile, 128);
    batch('gem', new T.OctahedronGeometry(1), mat, 320);
    batch('ring', new T.TorusGeometry(1, .12, 7, 22), mat, 90);
    batch('stick', new T.CylinderGeometry(1, 1, 1, 9), mat, 140);
    // 이름 이스터에그의 수박망 끈. 뒤가 비치는 반투명이다.
    const cordMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: global.HopEasterEgg.NET_OPACITY, depthWrite: false });
    batch('cord', new T.CylinderGeometry(1, 1, 1, 9), cordMat, 48);
    batch('hull',shipHull(T),mat,14);
    batch('meteorStar',meteorStar(T),unlit,48);
    renderer.compile(scene,camera);
    const tint = new T.Color();
    let depthOffset = 0;
    function parse(color) {
      let result = colorCache.get(color);
      if (!result) {
        result = new T.Color(color);
        colorCache.set(color, result);
      }
      return result;
    }
    function piece(type, color, x, y, z, sx, sy = sx, sz = sx, rz = 0, rx = 0, ry = 0) {
      const b = batches.get(type);
      if (b.used >= b.limit) return;
      if (rx || ry || rz) {
        dot.position.set(x,y,z+depthOffset); dot.scale.set(sx,sy,sz);
        dot.rotation.set(rx,ry,rz); dot.updateMatrix();
      } else {
        dot.matrix.makeScale(sx,sy,sz).setPosition(x,y,z+depthOffset);
      }
      b.mesh.setMatrixAt(b.used, dot.matrix);
      b.mesh.setColorAt(b.used++, color?.isColor ? color : parse(color));
    }
    let map = null, camX = 0, camY = null, camReason = '', focusId = null, focusLock = 0;
    let width = 1, height = 1, halfY = 6, halfX = 9;
    const occupied = [], usedLabels = new Set(), gateBands = [];
    let previousTime = 0, rainy = false;
    const bandsByHeight = new Map();
    let bandedCount = 0;
    // 철골·왕복문 띠를 만든다. 무한 모드에서 맵이 이어 붙으면 새로 생긴 철골만 추가한다.
    function syncBands() {
      const barriers = map?.barriers || [];
      for (; bandedCount < barriers.length; bandedCount++) {
        const barrier = barriers[bandedCount];
        let band=bandsByHeight.get(barrier.y);
        if (!band) {
          band={barriers:[],bottom:Infinity,top:-Infinity};
          bandsByHeight.set(barrier.y,band); gateBands.push(band);
        }
        band.barriers.push(barrier);
        band.bottom=Math.min(band.bottom,barrier.y-barrier.h/2);
        band.top=Math.max(band.top,barrier.y+barrier.h/2);
      }
    }
    function resize() {
      width = Math.max(1, layer.clientWidth);
      height = Math.max(1, layer.clientHeight);
      const ratio = width / height;
      halfY = clamp(8.9 / ratio, 4.6, ratio < .9 ? 6.9 : 8.2);
      halfX = halfY * ratio;
      camera.left = -halfX; camera.right = halfX;
      camera.top = halfY; camera.bottom = -halfY;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(container); resize();
    function setMap(nextMap) {
      map = nextMap; finishStarted = null; camY = null; focusId = null; focusLock = 0; previousTime = 0;
      gateBands.length=0; shieldSeen.clear(); itemSeen.clear(); bursts.length=0;
      bandsByHeight.clear(); bandedCount=0;
      syncBands();
      for (const el of labels.values()) el.remove();
      labels.clear();
    }
    function tag(key, value, x, y, color, emphatic = false) {
      let label = labels.get(key);
      if (!label) {
        label = document.createElement('span');
        label.style.cssText = 'position:absolute;left:0;top:0;padding:2px 6px;border-radius:6px;font:700 clamp(10px,1vw,13px)/1.3 system-ui,sans-serif;white-space:nowrap;text-shadow:0 1px #fff8;box-shadow:0 1px 2px #663c6128;color:#53344f;background:#fff8efeb;border:1px solid #e2bacb;max-width:min(17em,calc(100% - 4px));overflow:hidden;text-overflow:ellipsis';
        labels.set(key, label); layer.appendChild(label);
      }
      const fontSize=clamp(global.innerWidth*.01,10,13);
      if (label.textContent!==value || label.hopFontSize!==fontSize) {
        label.textContent=value;
        label.hopFontSize=fontSize;
        // 한글 이름 끝 글자까지 화면 안에 놓는다. 글자 수가 바뀔 때만 배치 폭을 구한다.
        const units=Array.from(value).reduce((total,c)=>total+(c.codePointAt(0)>=0x2e80?1:.65),0);
        label.hopRadius=Math.ceil(8+units*fontSize*.52);
      }
      label.style.borderColor = color;
      label.style.fontWeight = emphatic ? '900' : '700';
      point.set(x, y, .2).project(camera);
      if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return;
      const radius = Math.min(width/2-2,label.hopRadius);
      const px = clamp(Math.round((point.x + 1) * width / 2),radius+2,width-radius-2);
      let py = Math.round((1-point.y) * height / 2);
      // 토끼가 같은 발판에 몰리면 이름표 세 줄까지 쌓고 나머지는 순위표에서 확인한다.
      const free = y => !occupied.some(other => Math.abs(other.x-px) < radius+other.radius && Math.abs(other.y-y) < 17);
      const row = [py,py-18,py-36].find(y=>y>15 && free(y));
      if(row===undefined && !emphatic)return;
      py=row ?? py;
      occupied.push({x:px,y:py,radius});
      usedLabels.add(key);
      label.style.display = 'block';
      label.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`;
    }
    function goalShip(p,x,t) {
      const y=p.y,w=p.w, bridge=x+w*.27, rear=x-w*.40;
      // 조타실과 꼬리날개는 갑판 뒤, 승선하는 토끼는 선체의 모든 장식보다 앞에 그린다.
      piece('gem','#d78aa5',rear,y+.27,-.88,.39,.79,.19,-.41);
      piece('gem','#f6c6b5',rear+.09,y+.27,-.77,.17,.46,.055,-.41);
      piece('ball','#647b9d',bridge,y+.09,-.90,w*.15,.66,.44);
      piece('ball','#87c9d3',bridge,y+.17,-.62,w*.134,.52,.255);
      piece('ball','#d8f9ec',bridge-w*.04,y+.40,-.40,w*.050,.065,.026,.21);
      piece('stick','#7791a2',bridge+w*.083,y+.73,-.88,.041,.64,.041,-.20);
      piece('ball','#ffd079',bridge+w*.092,y+1.05,-.86,.11);
      piece('hull','#727ca1',x,y-.075,-.45,w,1.00,1.06);
      piece('hull','#e7c6cf',x,y-.08,-.34,w*.995,.85,1.03);
      piece('hull','#d18ba6',x,y-.065,-.22,w,.34,1.01);
      piece('hull','#fff0bd',x,y,-.13,w,.115,1.02);
      for(let i=0;i<5;i++){
        const wx=x+w*(-.255+i*.108);
        piece('ball','#8a758d',wx,y-.49,.329,.181,.163,.047);
        piece('ball','#79b9cc',wx,y-.49,.369,.126,.113,.024);
        piece('ink','#daf6e7',wx-.038,y-.450,.389,.044,.026,.01,.28);
      }
      for(const side of [-1,1]){
        const engine=x+side*w*.276, flame=motion?.07*Math.sin(t*7+side):0;
        piece('slab','#777392',engine,y-.84,-.36,.78,.36,.45);
        piece('slab','#c9bbd3',engine,y-1.02,-.33,.58,.13,.48);
        piece('ball','#89d5d6',engine,y-1.17,-.36,.185,.29+flame,.12);
        piece('ball','#e8ffe7',engine,y-1.12,-.22,.096,.19+flame*.5,.04);
        const end=x+side*w*.454;
        piece('stick','#ba8097',end,y+.22,-.62,.041,.44,.041);
        piece('ball','#ffe197',end,y+.49,-.61,.098);
      }
      for(let i=0;i<9;i++)piece('slab',i%2?'#cb7797':'#f9d6bd',x+w*(i-4)*.074,
        y-.10,.401,w*.071,.091,.022);
      tag('goal','GOAL · 우주선 탑승',x,y+1.18,'#c99085',true);
    }

    // 유성에 부서진 발판은 남은 윗면 조각마다 따로 그리고, 잘린 단면과 부서지는 순간의 파편을 덧그린다.
    // recentBreaks: 발판 id -> 가장 최근 파손 후 경과 시간(초). 짧게 흔들린다.
    let recentBreaks = new Map();
    function platform(p, x, t, warn) {
      if(p.kind==='goal'){goalShip(p,x,t);return;}
      const shake = recentBreaks.get(p.id);
      const jolt = shake !== undefined && shake < .3 ? Math.sin(shake * 70) * .07 * (1 - shake / .3) : 0;
      if(!p.holes?.length){platformPart(p,x+jolt,t,warn,p.w);return;}
      const base = (colors[p.kind] || colors.cloud)[0];
      for(const [a,b] of global.HopCore.solidSegments(p)){
        platformPart(p,x+jolt+(a+b)/2,t,warn,b-a);
        // 깨진 단면: 구멍과 맞닿은 쪽(양 끝이 발판 가장자리면 온전한 끝이다)에 들쭉날쭉한 조각을 세운다.
        for(const [edge,side] of [[a,1],[b,-1]]){
          if(Math.abs(edge)>=p.w/2-1e-6)continue;
          for(let j=0;j<4;j++){
            const hash=Math.sin(p.id*12.9898+edge*78.233+j*37.719)*43758.5453, r=hash-Math.floor(hash);
            const cx=x+jolt+edge+side*(.03+.05*r), h=.12+.2*((j+r)%1);
            piece('slab',j%2?base:'#8e6272',cx,p.y-.12-j*.1,.02,.11+.05*r,h,1.0,side*(r-.5)*.5);
          }
          piece('gem','#f4d9d9',x+jolt+edge+side*.1,p.y-.04,.5,.05,.035,.012,.6*side);
        }
      }
    }
    // 부서지는 순간: 부서진 자리에서 파편이 떨어진다(스냅샷 최근 파손 기록 기준, 0.9초).
    function breakShards(s,t) {
      for(const b of s.breaks||[]){
        const age=t-b.t;
        if(age<0 || age>.9)continue;
        const pad=map.platforms[b.p];
        if(!pad || t>=pad.collapseAt)continue;
        const cx=global.HopCore.platformX(pad,t,s.climax,s.weather)+(b.n[0]+b.n[1])/2, span=Math.max(.5,b.n[1]-b.n[0]);
        const [base,,top]=colors[pad.kind]||colors.cloud;
        for(let j=0;j<8;j++){
          const hash=Math.sin(b.i*91.7+j*17.3+pad.id)*43758.5453, r=hash-Math.floor(hash), q=(r*7.3)%1;
          const x=cx+(r-.5)*span+(q-.5)*1.3*age, y=pad.y-.1+2.2*age*(.4+q)-9*age*age;
          piece('slab',j%3?base:top,x,y,.1,.09+.1*q,.07+.07*r,.5,(r-.5)*9*age);
        }
      }
    }
    function platformPart(p, x, t, warn, w) {
      const [base, trim, top] = p.role==='catch' && p.kind==='cloud'
        ? ['#b4aaa9','#bfd2ba','#e3f0cb'] : colors[p.kind] || colors.cloud;
      const y = p.y;
      const sway = warn ? Math.sin(t * 39 + p.level) * .048 : 0;
      x += sway;
      const glaze = warn ? ((Math.floor(t * 7) % 2) ? '#ffa3b1' : '#ffd5bc') : top;
      const wafer = p.kind === 'wafer';
      piece(wafer ? 'wafer' : 'slab', base, x, y - .32, 0, w * .97, .5, 1.04);
      if (detail > 0) piece('slab', trim, x, y - .139, .012, w, .26, 1.15);
      piece('slab', glaze, x, y - .055, .016, w * 1.003, .108, 1.17);
      if (rainy) piece('slab', '#e9f5ff', x, y - .03, .02, w * .88, .034, 1.19); // 비: 젖은 윗면 광택
      if (p.kind === 'cloud' && detail > 0) {
        const tufts = detail===1 ? 3 : Math.max(3, Math.round(w / .7));
        for (let j = 0; j < tufts; j++) {
          const offset = (j + .5) / tufts - .5;
          const center = x + w * offset;
          const sag = .07 * Math.sin(p.id * 2.3 + j * 2.8);
          piece('ball', trim, center, y - .36 + sag, .15, w/tufts*.66, .25, .4);
          if (detail===2) piece('ball', glaze, center, y - .147, .43, w/tufts*.65, .143, .21);
        }
      }
      if (detail===2 && (p.kind === 'start' || p.kind === 'cloud') && p.id % 5 === 0) {
        const edgeX = x - w * .34, grass = p.kind === 'start' ? '#91c59e' : '#dbaaba';
        piece('ball', grass, edgeX, y+.09, -.25, .055, .148, .035, .53);
        piece('ball', grass, edgeX+.077, y+.07, -.27, .048, .117, .04, -.48);
        piece('ball', '#f7c48d', edgeX-.11, y+.136, -.24, .060, .063, .046);
      }
      const n = detail === 2 ? Math.min(12,Math.max(2,Math.floor(w/.49))) : detail * 3;
      for (let i = 0; i < n; i++) {
        const a = x + w * ((i + .5) / n - .5);
        if (wafer) {
          piece('ink', '#af7f81', a, y - .345, .526, .014, .12, .01, -.67);
          piece('ink', '#af7f81', a, y - .345, .526, .014, .12, .01, .67);
        } else {
          piece('ball', glaze, a, y - .108, .49, .18, .08 + .03 * ((i + p.level) % 3), .10);
          if (i % 3 === 1) piece('gem', '#f5dad9', a + .08, y - .34, .536, .06, .04, .012);
        }
      }
      if (p.kind === 'moving') {
        for (const side of [-1, 1]) piece('gem', '#eee7ff', x + side*w*.37, y-.34, .54, .12, .067, .018);
      }
    }
    function solidBarrier(barrier,t) {
      const x=global.HopCore.barrierX(barrier,t), y=barrier.y, w=barrier.w, h=barrier.h;
      const edge='#915776', face='#b57183', stripe='#ffe0b2';
      // 착지 발판의 크림 윗면 대신 무광 격자를 놓고 충돌하는 아랫면에 빗금을 모은다.
      piece('slab',edge,x,y,0,w,h,.28);
      piece('slab',face,x,y,.15,w*.99,h*.89,.02);
      const stripeCount=Math.max(2,Math.min(16,Math.floor(w/.47)));
      for(let i=0;i<stripeCount;i++) {
        const sx=x+w*((i+.5)/stripeCount-.5);
        for(const side of [-1,1])
          piece('slab',stripe,sx+side*.047,y-h*.20,.18,.115,h*.16,.024,side*.61);
      }
      for (const side of [-1,1]) {
        const tip=x+side*(w*.5-.09);
        piece('stick',edge,tip,y,.16,.048,h*.89,.048);
      }
      piece('slab',edge,x,y-h*.43,.18,w*.985,Math.min(.045,h*.12),.027);
    }
    function movingBumper(b,t) {
      const x=global.HopCore.barrierX(b,t), y=b.y, r=b.h/2, width=b.w;
      // 배경의 점들은 움직임의 양 끝을 잇는다. 막히는 곳은 줄무늬 몸체의 실제 가로폭뿐이다.
      for(let i=0;i<=8;i++) {
        const tx=b.x+b.amplitude*(i/4-1);
        if(Math.abs(tx-x)>width/2+.07)
          piece('ink','#aa94ae',tx,y,-.36,i%8?.032:.054,.031,.022);
      }
      piece('stick','#795482',x,y,0,r,width-2*r,r,Math.PI/2);
      for(const side of [-1,1])
        piece('ball','#73517f',x+side*(width/2-r),y,0,r,r,r);
      const stripes=Math.max(3,Math.round(width/.35));
      for(let i=0;i<stripes;i++) {
        const sx=x+((i+.5)/stripes-.5)*(width-r);
        piece('slab','#f6bd86',sx,y,.92*r,.125,b.h*.81,.032,-.45);
      }
      if(!Number.isFinite(b.routeX))return;
      const base=map.platforms[b.fromPad], cx=b.routeX;
      const blocked=Math.abs(x-cx)<width/2+global.HopCore.RULES.halfWidth;
      if(blocked) {
        // 주 도약 열 바로 위에만 닫힘 표시를 둔다. 옆쪽 우회 발판은 그대로 비워 둔다.
        for(const angle of [-.72,.72])piece('slab','#b96178',cx,base.y+.17,.32,.25,.055,.035,angle);
      } else {
        for(const step of [0,1])for(const side of [-1,1])
          piece('slab',step?'#71b19a':'#417e78',cx+side*.079,base.y+.18+step*.27,.32,
            .224,.058,.028,-side*.65);
      }
    }
    function openPassages(barriers,t) {
      if(barriers.length<2)return;
      const ordered=barriers.map(barrier=>{
        const cx=global.HopCore.barrierX(barrier,t);
        return {left:cx-barrier.w/2,right:cx+barrier.w/2};
      }).sort((a,b)=>a.left-b.left);
      let end=ordered[0].right;
      const minimum=global.HopCore.RULES.halfWidth*2+.12;
      for(let i=1;i<ordered.length;i++) {
        const gap=ordered[i].left-end;
        if(gap>=minimum) {
          const x=end+gap/2, y=barriers[0].y;
          // 여닫히는 순간의 실제 몸 폭을 통과할 수 있는 틈만 위쪽 화살표로 가리킨다.
          for(const dy of [-.17,.08]) for(const side of [-1,1]) {
            piece('slab','#468d87',x+side*.116,y+dy,.48,.345,.09,.045,-side*.63);
            piece('slab','#d7ffe8',x+side*.116,y+dy+.007,.51,.29,.05,.017,-side*.63);
          }
        }
        end=Math.max(end,ordered[i].right);
      }
    }
    // 이름 이스터에그의 무늬: 배·머리핀·핸드백 자리에 붙는 작은 평면이다. 참가자마다 하나를 재사용하고, 텍스처는 무늬 종류별로 한 번만 만든다.
    const emblemMeshes = new Map(), emblemMaterials = new Map(), emblemGeometry = new T.PlaneGeometry(1, 1);
    function emblemPlate(id, look, x, y, z, size, angle = 0) {
      const e = look.emblem, key = [e.shape, e.ink, e.plate, e.outline].join('|');
      let material = emblemMaterials.get(key);
      if (!material) {
        const pixels = 96, texture = new T.DataTexture(global.HopEasterEgg.emblemPixels(look, pixels), pixels, pixels, T.RGBAFormat);
        texture.colorSpace = T.SRGBColorSpace;
        texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearFilter;
        texture.needsUpdate = true;
        material = new T.MeshBasicMaterial({ map: texture, transparent: true, opacity: e.opacity ?? 1 });
        emblemMaterials.set(key, material);
      }
      let mesh = emblemMeshes.get(id);
      if (!mesh) {
        mesh = new T.Mesh(emblemGeometry, material);
        scene.add(mesh); emblemMeshes.set(id, mesh);
      }
      mesh.material = material;
      // 토끼 도형은 piece()처럼 depthOffset을 더한 z에 그려지므로 같은 값을 더한다.
      mesh.position.set(x, y, z + depthOffset);
      mesh.scale.set(size, size, 1); mesh.rotation.z = angle;
      mesh.visible = true;
    }
    function bunny(p, t, isLocal, isFront) {
      const out = !p.alive, stunned = p.stunUntil > t;
      const x = p.x, y = p.y + (out ? .15 + .15*Math.sin(t*2.8) : 0);
      // 이름 이스터에그(game/easter-egg.js): 이름이 맞으면 털색·표식색·눈·볼·무늬를 그 차림새로 바꾼다.
      const look = global.HopEasterEgg.lookFor(p.name, global.HopEasterEgg.rollFor(map.seed+':'+p.id)); // 무늬 뽑기는 판마다 바뀌고 모든 화면에서 같다
      const main = parse(look ? look.fur : p.color || '#ed9fab'), fur = look ? main : tint.copy(main).lerp(parse('#fff6ec'), .36); // 차림새의 털색은 크림색을 섞지 않고 그대로 칠한다
      const face = out ? '#f9e8ed' : fur;
      const direction = Math.abs(p.vx) > .32 ? Math.sign(p.vx) : 1;
      const jump = Math.min(Math.abs(p.vy || 0) / 15, .57);
      const run = p.grounded ? Math.sin(t * 16) * Math.min(1, Math.abs(p.vx)/4) : 0;
      const px = (dx) => x + dx * direction;
      const suited=p.peak>=spaceHeight(map);
      if(suited) {
        // 산소통·가슴 배지는 토끼마다 권한 스냅샷에 기록된 최고 높이를 사용한다.
        piece('ball','#556b88',px(-.288),y-.085,-.08,.16,.248,.15);
        piece('stick','#9bb6c1',px(-.35),y-.085,-.01,.083,.31,.08);
        for(const edge of [-1,1])piece('ball','#e5d385',px(-.35),y-.085+edge*.154,.002,.081,.045,.084);
      }
      piece('ball', face, x, y - .12, .005, .285, .298, .246);
      // 바탕 판이 없는 무늬(우주리·베지)는 털 위에 바로 그리므로 배도 털색으로 둔다.
      piece('ball', look?.place==='belly' && !look.emblem.plate ? face : suited?'#e1e7eb':'#fff7eb', x, y-.17, .165, suited?.218:.189,.191,.106);
      piece('ball', face, px(-.26), y-.12, -.045, .137, .13, .14);
      for (const side of [-1, 1]) {
        const tilt = (side*.115 - p.vx*.021 - jump*.11) * direction;
        piece('ball',face,px(side*.135),y+.53,.004,.092,.289,.086,tilt);
        piece('ball','#ebadb9',px(side*.135),y+.535,.067,.054,.209,.033,tilt);
        // 차림새의 귀 끝은 표식색이다. 귀의 기울기를 따라 끝쪽으로 옮긴다.
        if(look) piece('ball',look.mark,px(side*.135)-Math.sin(tilt)*.215,y+.53+Math.cos(tilt)*.215,.03,.068,.082,.09,tilt);
        piece('ball',face,px(side*.151+side*run*.066),y-.355+side*run*.035,.099,.153,.093,.164,-side*.11);
      }
      piece('ball',face,px(.018),y+.162,.03,.332,.262,.235);
      piece('ball',look?.mark ? parse(look.mark) : main,px(.004),y-.017,.025,.268,.07,.228);
      piece('ball',main,px(-.215),y-.095,.114,.083,.13,.069,-.42*direction);
      if(suited) {
        piece('ball','#657890',x,y-.061,.135,.266,.049,.151);
        if(look?.place!=='belly') { // 차림새의 배 무늬가 있으면 같은 자리의 우주복 배지는 그리지 않는다.
          piece('slab','#687e9b',px(.053),y-.156,.276,.163,.114,.033);
          piece('gem','#ffda7f',px(.045),y-.15,.30,.049,.046,.021);
          piece('ink','#97d8d9',px(.103),y-.169,.30,.014);
        }
      }
      for(const side of [-1,1]){
        const eyeX = px(.033+side*.135), eyeY = y+.18;
        // 눈 색은 화면 왼쪽 눈이 eyes[0], 오른쪽 눈이 eyes[1]이다(토끼가 오른쪽을 보면 side −1이 화면 왼쪽).
        const eyeColor = look?.eyes ? look.eyes[side*direction < 0 ? 0 : 1] : '#53364b';
        piece('ink', eyeColor, eyeX, eyeY, .25, .035, stunned?.014:.05, .018, stunned?side*.25:0);
        if(!stunned)piece('ink','#fff9e8',eyeX-.006,eyeY+.014,.265,.011,.014,.008);
        piece('ink',look?.blush || '#ec9eaf',px(.032+side*.206),y+.102,.217,.054,.025,.011);
      }
      piece('ink','#b87b8b',px(.035),y+.115,.271,.026,.019,.015);
      piece('ball',face,px(.21),y-.115,.143,.095,.139,.091,.25*direction);
      // 이름 이스터에그의 무늬. 죽은 토끼에는 그리지 않는다.
      if(look && !out) {
        if(look.place==='hairpin') {
          const pinX=px(.2), pinY=y+.335;
          piece('slab','#ffe58a',pinX,pinY-.01,.24,.34,.036,.014,-.35*direction);
          emblemPlate(p.id,look,pinX,pinY,.29,.25,-.2*direction);
        } else if(look.place==='handbag') {
          // 앞발에 건 손잡이와 테두리(trim)가 있는 가방. 가방은 달릴 때 조금 흔들린다.
          const swing=run*.12, bagX=px(.3)+swing*.2, bagY=y-.27;
          piece('ring',look.trim,bagX,bagY+.135,.25,.075,.1,.12,swing);
          piece('slab',look.trim,bagX,bagY,.27,.265,.25,.04,swing);
          emblemPlate(p.id,look,bagX,bagY,.33,.215,swing);
        } else if(look.place==='watermelon') {
          // 그물망에 넣은 수박 한 통을 앞쪽 어깨에 걸어 옆구리로 늘어뜨리고, 달릴 때 조금 흔들린다. 무늬 평면은 공의 앞면 윤곽(판의 0.9배)에 맞춘다.
          const swing=run*.1, melonX=px(.33)+swing*.25, melonY=y-.265, shoulderX=px(.19), shoulderY=y+.005;
          const cord=(ax,ay,bx,by,z,r)=>piece('cord',look.net.ink,(ax+bx)/2,(ay+by)/2,z,r,Math.hypot(bx-ax,by-ay),r,Math.atan2(ax-bx,by-ay));
          for(const side of [-1,1])cord(melonX+side*.1,melonY+.12,shoulderX+side*.025,shoulderY,.36,.017);
          piece('ball',look.trim,melonX,melonY,.27,.175,.165,.14);
          emblemPlate(p.id,look,melonX,melonY,.42,.375,swing);
          emblemPlate(p.id+':net',{emblem:look.net},melonX,melonY,.425,.375,swing);
        } else if(look.place==='beanie') {
          // 넓게 접은 단의 비니를 쓰고 단 가운데에 로봇 얼굴 패치를, 볼에 반창고를 붙인다. 토끼의 몸과 얼굴은 바꾸지 않는다.
          piece('ball',look.trim,px(.018),y+.36,.035,.295,.25,.23);
          piece('slab','#dddde2',px(.018),y+.335,.262,.61,.165,.03);
          emblemPlate(p.id,look,px(.018),y+.337,.3,.165);
          piece('slab','#c9844f',px(.185),y+.082,.262,.2,.075,.01,.4*direction);
          piece('slab','#f6d9b4',px(.185),y+.082,.274,.07,.058,.01,.4*direction);
        } else emblemPlate(p.id,look,x,y-.22,.29,look.emblem.outline?.33:.26);
      }
      const charge = p.grounded && !out ? global.HopCore.chargeBonus(t, p.contactTime || 0, map.mode)/global.HopCore.RULES.chargeOrdinaryMax : 0;
      if(charge > 0) {
        piece('ring','#ffd79b',x,y-.37,.01,.23+.12*charge,.175,.19,0,1.13);
        piece('gem','#ffeaab',x+.37,y-.16+.17*Math.sin(t*7),.08,.047,.09*charge,.035);
      }
      if(!out && global.HopCore.inSpace(map, p.y-global.HopCore.RULES.halfHeight)) {
        // 우주 물리 적용 중(현재 우주에 있을 때만): 올라갈 때 발밑의 작은 분사, 내려올 때 느리게 퍼지는 고리, 서 있을 때 천천히 떠오르는 먼지.
        if(p.vy>2) for(const side of [-1,1])piece('gem','#bfeeff',x+side*.13,y-.52-.1*Math.abs(Math.sin(t*22+side)),.1,.05,.13,.03);
        else if(p.vy<-1.5) piece('ring','#bfe6ff',x,y-.45,.01,.25+.05*Math.sin(t*3),.16,.19,0,1.02);
        else if(p.grounded) for(const side of [-1,1]) {
          const drift=(t*.7+(side>0?.5:0))%1;
          piece('ball','#dce8ee',x+side*(.36+.22*drift),y-.4+.34*drift,.08,.07*(1-drift),.05*(1-drift),.04*(1-drift));
        }
      }
      if(p.springUntil>t && !out) {
        // 도약 사탕의 분홍 V자 날개를 두 발에 붙인다. 공중에서는 발밑에 포장지 빛이 남는다.
        for(const side of [-1,1]) {
          const heel=x+side*.18, foot=y-.36;
          piece('ball','#e75291',heel+side*.055,foot+.04,.29,.066,.15,.045,-side*.59);
          piece('ball','#ffd2e7',heel+side*.048,foot+.077,.323,.035,.099,.019,-side*.59);
        }
        if(!p.grounded) {
          const drift=clamp(p.vx*.032,-.25,.25), wave=motion?Math.sin(t*9)*.04:0;
          for(let i=0;i<3;i++) {
            const trail=(i+1)/3;
            piece('gem',i===1?'#e973a6':'#ffc0d7',x-drift*trail+(i%2?.13:-.11),y-.43-trail*.59+wave,
              .15,.088-.045*trail,.14-.06*trail,.04);
          }
        }
      }
      if(p.shieldCharges>0 && p.shieldUntil>t && !out) {
        const charges=Math.min(2,p.shieldCharges);
        piece('ring','#80ccb8',x,y+.06,.08,charges===2?.55:.45,charges===2?.68:.59,.38,0,.15);
        if(charges===2)piece('ring','#c7f2de',x,y+.06,.09,.395,.505,.35,0,.15);
        for(let i=0;i<charges;i++) {
          const bx=x+(i-(charges-1)/2)*.16;
          piece('ball','#70c9b7',bx,y-.43,.30,.073,.073,.044);
          piece('ink','#e9fff2',bx-.016,y-.406,.342,.022,.022,.01);
        }
      }
      if(p.immuneUntil>t && !stunned && !out) {
        for(const side of [-1,1]) {
          const sy=y+.67+.065*Math.sin(t*6+side);
          piece('gem','#b096da',x+side*.32,sy,.17,.064,.114,.024);
          piece('gem','#f5e3ff',x+side*.32,sy,.192,.094,.04,.017);
        }
      }
      if(stunned || out) {
        piece('ring',out?'#ffd784':'#f6c573',x,y+.94,.01,.235,.15,.16,0,1.02);
        if (stunned) {
          for(let i=0;i<3;i++)piece('gem','#ffd367',x+.3*Math.cos(t*8+i*2.1),y+.78+.07*Math.sin(t*8+i*2.1),.1,.055,.085,.04);
        }
        if (out) {
          piece('ball','#fff7ef',px(-.30),y+.07,-.02,.19,.078,.12,-.45*direction);
          piece('ball','#fff7ef',px(.30),y+.07,-.02,.19,.078,.12,.45*direction);
        }
      }
      tag(p.id, (isLocal ? '● ' : isFront ? '♛ ' : '') + p.name + (stunned ? ' ✦' : out ? ' ☁' : ''), x, y+1.04, p.color, isLocal||isFront);
      if(p.cheerUntil>t && !out) {
        // "힘내요" 버프: 몸 양옆(스턴 별·사탕 날개·면역 별과 다른 높이)에 반짝임을 두고, 이름표 바로 위에 남은 초를 적는다.
        for(const side of [-1,1]) {
          const sy=y+.3+.09*Math.sin(t*5+side*1.7);
          piece('gem','#ffc94d',x+side*.52,sy,.17,.07,.12,.03);
          piece('gem','#fff3b8',x+side*.52,sy,.19,.04,.065,.015);
        }
        tag('cheer-'+p.id, '힘내요 ↑ ' + Math.ceil(p.cheerUntil-t-1e-8) + '초', x, y+1.04, '#e8a23a', true);
      }
    }
    function item(item, t) {
      const x=item.x, y=item.y+Math.sin(t*3 + item.x)*.052;
      if(item.kind==='shield') {
        piece('ring','#9cdbca',x,y,.1,.26,.29,.24,0,0,t*.75);
        piece('gem','#d6fdea',x,y,.1,.133,.192,.12,0,0,t);
      } else {
        piece('ball','#d9558c',x,y,.12,.218,.198,.161,.12);
        for (const side of [-1,1]) {
          piece('gem','#e779a4',x+side*.28,y+side*.018,.12,.135,.128,.094,side*1.14);
          piece('slab','#fff0d9',x+side*.045,y+.027,.276,.127,.05,.022,-side*.69);
        }
        piece('slab','#fff0d9',x,y-.032,.276,.047,.112,.022);
      }
    }
    function saucer(b,t) {
      const windup=b.action==='windup'&&b.windupUntil>0, charge=b.action==='charge';
      const x=b.x+(windup&&motion?.05*Math.sin(t*55):0),y=b.y, facing=b.facing||1, aiming=b.action==='aim', stunned=b.action==='stunned';
      const tn=bossTints[bossIndex(b.id)], red=tn.red, pink=tn.pink;
      // 좌표가 가리키는 것은 공격의 출발점이다. 조종석은 그 뒤에서 토끼 몸통만 감싼다.
      piece('ball',tn.back,x,y+.14,-.05,.285,.29,.20);
      for(const side of [-1,1]){
        const ex=x+side*.13, tilt=side*.13-facing*.09;
        piece('ball',red,ex,y+.70,-.06,.095,.274,.084,tilt);
        piece('ball',pink,ex,y+.71,.012,.048,.184,.027,tilt);
      }
      const hx=x+facing*.045;
      piece('ball',red,hx,y+.39,.015,.322,.264,.225);
      piece('ball','#f8b2a4',hx+facing*.025,y+.30,.201,.14,.068,.045);
      for(const side of [-1,1]){
        piece('slab','#292837',hx+side*.133,y+.433,.227,.245,.139,.047,-side*.09);
        piece('ink','#7c777e',hx+side*.133-.034,y+.465,.256,.034,.012,.008,.36);
      }
      piece('slab','#292837',hx,y+.443,.25,.093,.041,.025);
      piece('ink','#88445a',hx+facing*.04,y+.344,.251,.024,.017,.012);
      piece('ball','#707a96',x,y-.084,-.06,.58,.174,.35);
      piece('ball','#c6a6c0',x,y-.035,-.04,.60,.109,.34);
      piece('ball','#859cb1',x,y+.012,-.12,.485,.098,.29);
      for(let i=-1;i<=1;i++)piece('ink','#ffdfa1',x+i*.26,y-.068,.262,.045,.027,.016);
      const muzzleY=y-.3;
      piece('ball',aiming?'#d26366':'#747489',x,muzzleY+.071,.08,.116,.107,.099);
      if(aiming) {
        const flash=motion?.018*Math.sin(t*18):0;
        piece('ink','#ffdda0',x,muzzleY,.161,.072+flash,.067+flash,.028);
      }
      if(charge)for(let i=1;i<=4;i++)piece('ink','#ffc59d',x-b.ramDir*(.7+.42*i),y-.08,-.06,.2-.035*i,.05,.016); // 돌진 잔상
      if(stunned)for(let i=0;i<3;i++)piece('gem','#ffd367',x+.36*Math.cos(t*8+i*2.1),y+1.0+.07*Math.sin(t*8+i*2.1),.1,.055,.085,.04); // 스턴 별
    }

    // 돌진 예고: 접시 높이를 가로지르는 점선(조준 예고와 같은 색·점 표현)
    function ramWarning(b,t,visible) {
      const length=Math.abs(b.ramEnd-b.x),count=Math.min(40,Math.max(2,Math.ceil(length/.48)));
      for(let i=1;i<count;i++){
        const x=b.x+(b.ramEnd-b.x)*i/count;
        if(visible(x,b.y-.1))piece('ink',i%3===0?'#ffc59d':'#d76778',x,b.y-.1,-.48,.039,.039,.016);
      }
    }

    // 유성우 예고: 각 유성의 예정 경로를 옅은 사선 점선으로만 보여 준다(조준원·특정 토끼를 향한 선 없음). 출발이 가까워지면 점이 밝아진다.
    function showerPath(h,t,visible) {
      const dx=h.targetX-h.startX,dy=h.targetY-h.startY,length=Math.hypot(dx,dy),count=Math.max(2,Math.ceil(length/.5));
      const soon=h.activeAt-t<.25;
      for(let i=0;i<count;i++){
        const f=(i+.5)/count,x=h.startX+dx*f,y=h.startY+dy*f;
        if(visible(x,y))piece('ink',soon?'#ffc857':i%3===0?'#f4a98a':'#9b78bd',x,y,-.48,.066,.066,.02);
      }
    }

    function warning(h,t,visible) {
      if(h.kind==='meteor')return showerPath(h,t,visible);
      const dx=h.targetX-h.startX,dy=h.targetY-h.startY;
      const length=Math.hypot(dx,dy),count=Math.min(28,Math.max(2,Math.ceil(length/.48)));
      const progress=clamp((t-h.born)/(h.activeAt-h.born),0,1);
      const tint='#d76778', bright='#ffc59d';
      // 충돌체가 화면 위에 있어도 실제 사선과 조준점 중 화면에 들어온 부분은 보인다.
      for(let i=1;i<count;i++){
        const f=i/count,x=h.startX+dx*f,y=h.startY+dy*f;
        if(visible(x,y))piece('ink',i%3===0?bright:tint,x,y,-.48,.039,.039,.016);
      }
      const x=h.targetX,y=h.targetY;
      if(!visible(x,y,1))return;
      const r=h.radius+.28+(1-progress)*.16;
      for(const side of [-1,1]) {
        piece('slab',tint,x+side*r,y,-.34,.19,.052,.027);
        piece('slab',tint,x,y+side*r,-.34,.052,.19,.027);
      }
      piece('ring',bright,x,y,-.40,r*.85,r*.85,.055);
    }

    function spaceProjectile(h,flying=true) {
      const x=h.x,y=h.y,r=h.radius, speed=Math.hypot(h.vx,h.vy)||1;
      const dx=h.vx/speed,dy=h.vy/speed,angle=Math.atan2(-dx,dy);
      const meteor=h.kind==='meteor', bolt=bossTints[bossIndex(h.owner)].bolt;
      for(let i=flying?2:0;i>=1;i--){
        const tail=r*(.65+i*.60);
        piece('ball',meteor?(i===2?'#d8adc0':'#f4c39d'):(i===2?bolt[0]:bolt[1]),
          x-dx*tail,y-dy*tail,-.09,r*(.48-i*.11),r*(.77-i*.11),r*.16,angle);
      }
      if(meteor) {
        piece('ball','#a487a5',x,y,.015,r,r,r*.82);
        piece('ball','#bf97ae',x-r*.49,y+r*.38,r*.48,r*.13,r*.096,r*.045);
        piece('ball','#826a90',x+r*.46,y-r*.37,r*.52,r*.15,r*.105,r*.047);
        // 앞면의 별은 꼭짓점 다섯 개로 만든 단 하나의 도형이다.
        piece('meteorStar','#ffe58a',x,y,r*.84+.025,r*.61,r*.61,.15,-.09);
      } else {
        piece('ball',bolt[2],x,y,.025,r,r,r*.75);
        piece('ball','#ffdb96',x+dx*r*.15,y+dy*r*.15,r*.53,r*.64,r*.64,r*.26);
        piece('ink','#fff3be',x+dx*r*.22,y+dy*r*.22,r*.77,r*.31,r*.31,r*.08);
      }
    }
    function hazard(h,t) {
      const x=h.x, y=h.y;
      if(h.kind==='hammer'){
        piece('stick','#967496',x,y+.343,.03,.053,.81,.058);
        piece('ball','#bd92b0',x,y,.03,.38,.21,.207,-.08);
        for (const s of [-1,1]) piece('ball','#e3a7bf',x+s*.27,y-.03*s,.038,.12,.213,.224);
      }else{
        // 작용하기 전에는 작고 옅은 고리로 자라나고, 다 커진 순간부터 민다. 토끼와 겹쳐도 보이게 토끼 앞에 그린다. 크기는 판정과 함께 RULES.gustSize로 정한다.
        const grow=clamp((t-h.born)/global.HopCore.RULES.hazardArm,0,1), size=global.HopCore.RULES.gustSize*(grow<1?.3+.4*grow:1);
        for(let i=0;i<3;i++) {
          const cy=y+(-.18+i*.18)*size;
          piece('ring',grow<1?'#e3f1f3':'#abd9df',x+.10*size*Math.sin(t*4+i),cy,.42,(.17+i*.085)*size,.245*size,.19*size,0,1.21);
        }
      }
    }
    function render(s, opts = {}) {
      if (!s || !map || disposed) return;
      adjustDetail(performance.now());
      occupied.length = 0; usedLabels.clear();
      for (const b of batches.values()) b.used = 0;
      const t = s.time;
      const dt = clamp(opts.dt || (t - previousTime) || 1/60, .001, .1);
      previousTime = t;
      let {player, reason} = cameraSubject(s, opts, map);
      if (!player) return;
      const current = s.players.find(p=>p.id===focusId);
      if (opts.spectator && player.id !== focusId && current?.alive && t < focusLock && s.phase !== 'finished') {
        player = current;
        reason = current.id===s.ranks[0] ? '선두' : isAtRisk(current,s,map) ? '위기' : '추격';
      }
      const changed = focusId !== player.id;
      if (changed) focusLock = t + 2;
      focusId = player.id; camReason=reason;
      const aimY = Math.max(halfY*.53, player.y+halfY*.30);
      const span = Math.max(0, global.HopCore.sideLimit(map,t) - halfX + .95);
      let lookX=player.x*.9, landingHint=null;
      if (halfX<6 && player.grounded && Number.isInteger(player.platformId)) {
        const ledge=map.platforms[player.platformId];
        const above=ledge && map.levels[ledge.level+1];
        if (above?.length) {
          const next=above.reduce((a,b)=>Math.abs(a.x-player.x)<Math.abs(b.x-player.x)?a:b);
          const x=global.HopCore.platformX(next,t,s.climax,s.weather);
          lookX+=clamp((x-player.x)*.20,-halfX*.23,halfX*.23);
          if(!opts.spectator && opts.localId===player.id) landingHint={x,pad:next,row:above};
        }
      }
      if (halfX<6 && map.mode!=='endless' && player.y>map.goalY-3) {
        // 세로 화면에서는 승선할 때 선수와 뱃머리·꼬리가 함께 화면에 들어오게 한다.
        const deck=map.levels[map.levels.length-1][0];
        const approach=clamp((player.y-map.goalY+3)/3,0,1);
        lookX=clamp(mix(lookX,deck.x,approach),player.x-halfX+.5,player.x+halfX-.5);
      }
      const aimX = clamp(lookX, -span, span);
      const smoothing = 1 - Math.exp(-dt*9);
      if(camY===null || (changed && Math.abs(camY-aimY)>halfY*1.8)) {
        camX=aimX; camY=aimY;
      } else {camX=mix(camX,aimX,smoothing);camY=mix(camY,aimY,smoothing);}
      // 배경은 현재 카메라 높이로 되돌아간다. 장비 판정에 쓰는 개인 최고 기록과 독립적이다.
      const horizon=spaceHeight(map), cameraHeight=camY-halfY*.30-global.HopCore.RULES.halfHeight;
      const skyProgress=clamp((cameraHeight-horizon+4)/8,0,1);
      const band=Math.round(skyProgress*skyProgress*(3-2*skyProgress)*40);
      if(band!==skyBand){upperSky.style.opacity=String(band/40);skyBand=band;}
      // 지진 동안만 아주 약하게 흔든다(멀미 방지로 움직임 줄이기 설정이면 생략).
      const quake = s.phase==='racing' && s.weather?.kind==='quake' ? s.weather : null;
      let shakeX=0, shakeY=0;
      if(quake && motion){
        const env=clamp(Math.min((t-quake.startsAt)/.3,(quake.endsAt-t)/.3),0,1);
        shakeX=.045*env*Math.sin(t*41); shakeY=.035*env*Math.sin(t*33+1.3);
      }
      camera.position.set(camX+shakeX,camY+4.5+shakeY,32);
      camera.lookAt(camX+shakeX,camY+shakeY,0);camera.updateMatrixWorld();
      // 악천후 화면 효과 갱신(종류·단계·돌풍 방향이 바뀔 때만 DOM을 건드린다).
      const wx = s.phase==='racing' ? s.weather : null;
      const key = wx ? wx.kind+':'+wx.phase+':'+(wx.dir>0?'r':'l') : '';
      if(key!==fxKey){
        fxKey=key;
        weatherFx.dataset.kind=wx?.kind||''; weatherFx.dataset.phase=wx?.phase||''; weatherFx.dataset.dir=wx?.dir>0?'r':'l';
      }
      rainy = wx?.kind==='rain' && wx.phase==='active';
      if (landingHint && landingHint.row.every(p=>
        Math.abs(global.HopCore.platformX(p,t,s.climax,s.weather)-camX)-p.w/2>halfX)) {
        const side=Math.sign(landingHint.x-camX);
        tag('landing-edge',side<0?'← 다음 발판':'다음 발판 →',
          camX+side*(halfX-.35),landingHint.pad.y+.30,'#adbd91');
      }
      syncBands();
      const bottom = camY-halfY-1.8, top=camY+halfY+1.8;
      const visible=(x,y,r=0)=>y>=bottom-r && y<=top+r && Math.abs(x-camX)<=halfX+1.4+r;
      depthOffset = 0;
      const firstLevel = Math.max(0,global.HopCore.levelAtY(map,bottom));
      const lastLevel = global.HopCore.levelAtY(map,top);
      recentBreaks = new Map();
      for (const b of s.breaks||[]) if (t-b.t>=0 && t-b.t<.9) recentBreaks.set(b.p,t-b.t);
      for (let level=firstLevel;level<=lastLevel;level++) {
        for (const p of map.levels[level]) {
          if(t>=p.collapseAt)continue;
          const x=global.HopCore.platformX(p,t,s.climax,s.weather);
          if (Math.abs(x-camX)>halfX+p.w/2+.8) continue;
          platform(p,x,t,p.collapseAt-t<2);
        }
      }
      breakShards(s,t);
      depthOffset=.29;
      for(const band of gateBands) {
        if(band.top<bottom || band.bottom>top)continue;
        const barriers=band.barriers;
        if(t>=barriers[0].collapseAt)continue;
        openPassages(barriers,t);
        for(const barrier of barriers) {
          if(t>=barrier.collapseAt || barrier.y+barrier.h/2<bottom || barrier.y-barrier.h/2>top)continue;
          if(Math.abs(global.HopCore.barrierX(barrier,t)-camX)<halfX+barrier.w/2+1 ||
             (barrier.kind==='shutter' && Math.abs(barrier.routeX-camX)<halfX+1)) {
            if(barrier.kind==='shutter')movingBumper(barrier,t);
            else solidBarrier(barrier,t);
          }
        }
      }
      depthOffset=0;
      if (s.climax) {
        glow.style.opacity = motion ? String(.53 + .15*Math.sin(t*2.2)) : '.57';
      } else { glow.style.opacity = '0'; }
      if (s.phase === 'finished' && motion && (map.mode !== 'practice' || s.reason === 'goal')) {
        if (finishStarted === null) finishStarted = performance.now();
        const age = (performance.now()-finishStarted)/1000;
        if (age < 5.5) {
          depthOffset = .9;
          for(let i=0; i<24*(detail+1); i++) {
            const wave = ((i * .61803398) % 1) * 2 - 1;
            const fall = age * (1.45 + (i%7) * .19) - (i%13)*.35;
            const x = camX + wave*halfX + .26*Math.sin(i + age*3);
            const y = camY + halfY*.94 - fall;
            if(y > top || y < bottom) continue;
            piece('gem', confetti[i%confetti.length], x,y,1,.065,.13,.029,age*3+i,age+i);
          }
          depthOffset = 0;
        }
      }
      // 붕괴가 시작된 뒤 실제 소실 경계에만 솜사탕 안개를 그린다.
      if(t>=map.levels[0][0].collapseAt && s.collapseY>-10 && s.collapseY>bottom-1 && s.collapseY<top) {
        for(let i=-13;i<=13;i++){
          const x=i*.85;
          piece('ball',i%3?'#d490aa':'#e5a5be',x,s.collapseY-.75+.12*Math.sin(i+t*2),.02,.8,.55,.48);
        }
      }
      depthOffset = .65;
      let nearestSweet=null, sweetDistance=4.2*4.2;
      for(const it of s.items) if(visible(it.x,it.y)) {
        item(it,t);
        const distance=(player.x-it.x)**2+(player.y-it.y)**2;
        if(it.kind==='spring' && distance<sweetDistance) {
          nearestSweet=it; sweetDistance=distance;
        }
      }
      // 발판 전면에서 진행하는 공중 공격은 비행접시와 탄체의 실루엣 전체가 보인다.
      depthOffset=.98;
      // 불량 토끼는 마리마다 돌진 예고·스턴 별을 따로 그린다(구 스냅샷은 boss만 있다).
      for(const b of s.bosses || (s.boss ? [s.boss] : [])){
        if(b.action==='windup' && b.windupUntil>0)ramWarning(b,t,visible);
        if(visible(b.x,b.y,1.1))saucer(b,t);
      }
      const lanes=new Set(); // 같은 경로를 잇달아 지나는 유성은 점선을 한 번만 그린다.
      for(const h of s.hazards) {
        if(h.kind==='meteor' && h.phase==='warning'){
          const lane=h.shower+':'+h.lane;
          if(lanes.has(lane))continue;
          lanes.add(lane);
        }
        if(h.kind==='meteor' || h.kind==='ufoBolt'){
          depthOffset=.98;
          if(h.phase==='warning')warning(h,t,visible);
          else if(visible(h.x,h.y,h.radius*2))spaceProjectile(h);
        } else if(visible(h.x,h.y)){depthOffset=.65;hazard(h,t);}
      }
      // 태양풍으로 보호 방울이 사라지는 순간 그 자리에 주황 파문을 잠깐 띄운다.
      for(const p of s.players){
        const has=p.shieldCharges>0 && p.shieldUntil>t;
        if(shieldSeen.get(p.id) && !has && wx?.kind==='solar' && wx.phase==='active') bursts.push({x:p.x,y:p.y,at:t});
        shieldSeen.set(p.id,has);
      }
      // 태양풍 활성 직후 아이템이 한꺼번에 사라지면 그 자리에도 같은 파문을 띄운다.
      const solarNow=wx?.kind==='solar' && wx.phase==='active' && t-wx.startsAt<.35;
      const itemsNow=new Map(s.items.map(it=>[it.id,it]));
      if(solarNow)for(const [id,it] of itemSeen)if(!itemsNow.has(id))bursts.push({x:it.x,y:it.y,at:t});
      itemSeen.clear();
      for(const [id,it] of itemsNow)itemSeen.set(id,{x:it.x,y:it.y});
      for(let i=bursts.length-1;i>=0;i--){
        const age=t-bursts[i].at;
        if(age<0 || age>.6){bursts.splice(i,1);continue;}
        const b=bursts[i], r=motion?.45+age*2.4:.9;
        piece('ring','#ffb26b',b.x,b.y+.06,.3,r,r*1.2,.3,0,.15);
        for(let k=0;k<6;k++){
          const a=k*Math.PI/3+age*2;
          piece('gem','#ffd9a0',b.x+Math.cos(a)*r*1.1,b.y+.06+Math.sin(a)*r*1.1,.32,.07,.1,.03,a);
        }
      }
      depthOffset=.65;
      for(const shot of s.shots) if(visible(shot.x,shot.y)) {
        const x=shot.x,y=shot.y;
        piece('stick','#d29d9c',x-.05,y-.13,.15,.026,.36,.026,-.4);
        piece('ball','#efaac9',x,y,.18,.18,.207,.14);
        piece('ball','#ffc9d7',x-.085,y+.026,.19,.101,.134,.10);
        piece('ink','#ffe8e6',x-.032,y+.103,.301,.043,.032,.012);
      }
      for(const mesh of emblemMeshes.values()) mesh.visible=false;
      const first = s.players.find(p=>p.id===focusId);
      if(first && visible(first.x,first.y)) bunny(first,t,first.id===opts.localId,first.id===s.ranks[0] && s.players.length>1);
      for(const p of s.players) if(p!==first && visible(p.x,p.y)) bunny(p,t,p.id===opts.localId,p.id===s.ranks[0] && s.players.length>1);
      if(nearestSweet)tag('spring-item','도약 사탕 ↑',nearestSweet.x,nearestSweet.y+.35,'#d96e99');
      for(const [key,label] of labels) if(!usedLabels.has(key)) label.style.display='none';
      for(const b of batches.values()){
        b.mesh.count=b.used;
        if(!b.used) continue;
        b.mesh.instanceMatrix.addUpdateRange(0,b.used*16);
        b.mesh.instanceColor.addUpdateRange(0,b.used*3);
        b.mesh.instanceMatrix.needsUpdate=true;
        b.mesh.instanceColor.needsUpdate=true;
      }
      renderer.render(scene,camera);
    }
    function dispose() {
      disposed=true;observer.disconnect();
      const geometries = new Set();
      for(const b of batches.values()){geometries.add(b.mesh.geometry);b.mesh.dispose();}
      for(const geometry of geometries) geometry.dispose();
      if(waferTexture) waferTexture.dispose();
      for(const mesh of emblemMeshes.values()) scene.remove(mesh);
      for(const material of emblemMaterials.values()){material.map.dispose();material.dispose();}
      emblemGeometry.dispose();
      mat.dispose();unlit.dispose();cordMat.dispose();tile.dispose();renderer.dispose();renderer.forceContextLoss();layer.remove();
    }
    return {setMap,render,dispose,get detailLevel(){return detailNames[detail];},get focusId(){return focusId;},get cameraReason(){return camReason;}};
  }
  global.HopView=Object.freeze({create,isAtRisk,spaceHeight});
})(globalThis);
