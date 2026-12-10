(function (global) {
  'use strict';

  const mix = (a, b, t) => a + (b - a) * t;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const spaceHeight = map => map.goalY*.65;
  const colors = {
    cloud: ['#e5b3bf', '#fbe7e0', '#fff7e9'],
    start: ['#d6a5ad', '#96c7a2', '#cef0bc'],
    moving: ['#a49bc9', '#b6b2df', '#e4dcfa'],
    wafer: ['#d19d88', '#e9b78d', '#ffe0ac'],
    goal: ['#d6a47c', '#eec671', '#ffe7a7']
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
      const arrival = (p.vy + Math.sqrt(p.vy*p.vy+2*rules.gravity*drop)) / rules.gravity;
      const footX = p.x + p.vx*Math.min(arrival,.45);
      if (map.levels[n].some(platform=>platform.collapseAt>state.time+arrival &&
          Math.abs(footX-global.HopCore.platformX(platform,state.time+arrival,state.climax))<platform.w/2+.2)) return false;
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
    let previousTime = 0;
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
      gateBands.length=0;
      const bandsByHeight=new Map();
      for (const barrier of nextMap.barriers || []) {
        let band=bandsByHeight.get(barrier.y);
        if (!band) {
          band={barriers:[],bottom:Infinity,top:-Infinity};
          bandsByHeight.set(barrier.y,band); gateBands.push(band);
        }
        band.barriers.push(barrier);
        band.bottom=Math.min(band.bottom,barrier.y-barrier.h/2);
        band.top=Math.max(band.top,barrier.y+barrier.h/2);
      }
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
    function platform(p, x, t, warn) {
      const [base, trim, top] = p.role==='catch' && p.kind==='cloud'
        ? ['#b4aaa9','#bfd2ba','#e3f0cb'] : colors[p.kind] || colors.cloud;
      const w = p.w, y = p.y;
      const sway = warn ? Math.sin(t * 39 + p.level) * .048 : 0;
      x += sway;
      const glaze = warn ? ((Math.floor(t * 7) % 2) ? '#ffa3b1' : '#ffd5bc') : top;
      const wafer = p.kind === 'wafer';
      piece(wafer ? 'wafer' : 'slab', base, x, y - .32, 0, w * .97, .5, 1.04);
      if (detail > 0) piece('slab', trim, x, y - .139, .012, w, .26, 1.15);
      piece('slab', glaze, x, y - .055, .016, w * 1.003, .108, 1.17);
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
      if (p.kind === 'goal') {
        for (const side of [-1, 1]) {
          const post = x+side*w*.48;
          piece('stick', '#bd8a88', post, y+1.13, -.34, .051, 2.27, .051);
          piece('ball', '#ffcc6f', post, y+2.32, -.34, .135);
        }
        piece('slab','#fff0d4',x,y+2.04,-.34,w*.96,.39,.06);
        for(let column=0;column<18;column++){
          const blockX=x+w*.96*((column+.5)/18-.5);
          piece('slab','#e783a0',blockX,y+1.947+(column%2)*.185,-.295,w*.96/18,.175,.022);
        }
        tag('goal', '★ GOAL', x, y+2.27, '#df9a78', true);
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
    function bunny(p, t, isLocal, isFront) {
      const out = !p.alive, stunned = p.stunUntil > t;
      const x = p.x, y = p.y + (out ? .15 + .15*Math.sin(t*2.8) : 0);
      const main = parse(p.color || '#ed9fab'), fur = tint.copy(main).lerp(parse('#fff6ec'), .36);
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
      piece('ball', suited?'#e1e7eb':'#fff7eb', x, y-.17, .165, suited?.218:.189,.191,.106);
      piece('ball', face, px(-.26), y-.12, -.045, .137, .13, .14);
      for (const side of [-1, 1]) {
        const tilt = (side*.115 - p.vx*.021 - jump*.11) * direction;
        piece('ball',face,px(side*.135),y+.53,.004,.092,.289,.086,tilt);
        piece('ball','#ebadb9',px(side*.135),y+.535,.067,.054,.209,.033,tilt);
        piece('ball',face,px(side*.151+side*run*.066),y-.355+side*run*.035,.099,.153,.093,.164,-side*.11);
      }
      piece('ball',face,px(.018),y+.162,.03,.332,.262,.235);
      piece('ball',main,px(.004),y-.017,.025,.268,.07,.228);
      piece('ball',main,px(-.215),y-.095,.114,.083,.13,.069,-.42*direction);
      if(suited) {
        piece('ball','#657890',x,y-.061,.135,.266,.049,.151);
        piece('slab','#687e9b',px(.053),y-.156,.276,.163,.114,.033);
        piece('gem','#ffda7f',px(.045),y-.15,.30,.049,.046,.021);
        piece('ink','#97d8d9',px(.103),y-.169,.30,.014);
      }
      for(const side of [-1,1]){
        const eyeX = px(.033+side*.135), eyeY = y+.18;
        piece('ink', '#53364b', eyeX, eyeY, .25, .035, stunned?.014:.05, .018, stunned?side*.25:0);
        if(!stunned)piece('ink','#fff9e8',eyeX-.006,eyeY+.014,.265,.011,.014,.008);
        piece('ink','#ec9eaf',px(.032+side*.206),y+.102,.217,.054,.025,.011);
      }
      piece('ink','#b87b8b',px(.035),y+.115,.271,.026,.019,.015);
      piece('ball',face,px(.21),y-.115,.143,.095,.139,.091,.25*direction);
      const charge = p.grounded && !out ? global.HopCore.chargeBonus(t, p.contactTime || 0, map.mode)/10 : 0;
      if(charge > 0) {
        piece('ring','#ffd79b',x,y-.37,.01,.23+.12*charge,.175,.19,0,1.13);
        piece('gem','#ffeaab',x+.37,y-.16+.17*Math.sin(t*7),.08,.047,.09*charge,.035);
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
    function hazard(h,t) {
      const x=h.x, y=h.y;
      if(h.kind==='hammer'){
        piece('stick','#967496',x,y+.343,.03,.053,.81,.058);
        piece('ball','#bd92b0',x,y,.03,.38,.21,.207,-.08);
        for (const s of [-1,1]) piece('ball','#e3a7bf',x+s*.27,y-.03*s,.038,.12,.213,.224);
      }else{
        for(let i=0;i<3;i++) {
          const cy=y-.18+i*.18;
          piece('ring','#abd9df',x+.10*Math.sin(t*4+i),cy,.025,.17+i*.085,.245,.19,0,1.21);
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
          const x=global.HopCore.platformX(next,t,s.climax);
          lookX+=clamp((x-player.x)*.20,-halfX*.23,halfX*.23);
          if(!opts.spectator && opts.localId===player.id) landingHint={x,pad:next,row:above};
        }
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
      camera.position.set(camX,camY+4.5,32);
      camera.lookAt(camX,camY,0);camera.updateMatrixWorld();
      if (landingHint && landingHint.row.every(p=>
        Math.abs(global.HopCore.platformX(p,t,s.climax)-camX)-p.w/2>halfX)) {
        const side=Math.sign(landingHint.x-camX);
        tag('landing-edge',side<0?'← 다음 발판':'다음 발판 →',
          camX+side*(halfX-.35),landingHint.pad.y+.30,'#adbd91');
      }
      const bottom = camY-halfY-1.8, top=camY+halfY+1.8;
      const visible=(x,y,r=0)=>y>=bottom-r && y<=top+r && Math.abs(x-camX)<=halfX+1.4+r;
      depthOffset = 0;
      const firstLevel = Math.max(0,global.HopCore.levelAtY(map,bottom));
      const lastLevel = global.HopCore.levelAtY(map,top);
      for (let level=firstLevel;level<=lastLevel;level++) {
        for (const p of map.levels[level]) {
          if(t>=p.collapseAt)continue;
          const x=global.HopCore.platformX(p,t,s.climax);
          if (Math.abs(x-camX)>halfX+p.w/2+.8) continue;
          platform(p,x,t,p.collapseAt-t<2);
        }
      }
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
      for(const h of s.hazards) if(visible(h.x,h.y)) hazard(h,t);
      for(const shot of s.shots) if(visible(shot.x,shot.y)) {
        const x=shot.x,y=shot.y;
        piece('stick','#d29d9c',x-.05,y-.13,.15,.026,.36,.026,-.4);
        piece('ball','#efaac9',x,y,.18,.18,.207,.14);
        piece('ball','#ffc9d7',x-.085,y+.026,.19,.101,.134,.10);
        piece('ink','#ffe8e6',x-.032,y+.103,.301,.043,.032,.012);
      }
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
      mat.dispose();unlit.dispose();tile.dispose();renderer.dispose();renderer.forceContextLoss();layer.remove();
    }
    return {setMap,render,dispose,get detailLevel(){return detailNames[detail];},get focusId(){return focusId;},get cameraReason(){return camReason;}};
  }
  global.HopView=Object.freeze({create,isAtRisk,spaceHeight});
})(globalThis);
