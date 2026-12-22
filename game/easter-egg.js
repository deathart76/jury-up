(function (global) {
  'use strict';

  // 이름 이스터에그. 참가자 이름이 정확히 이 이름이면 기본 토끼 대신 이 차림새를 입는다.
  // 원본은 jury-run(dash/character.js)의 SPECIAL_LOOKS다. cotton-hop 토끼는 스킨 그림이 아니라 도형으로 그리므로,
  // 털색·표식색·눈·볼을 옮기고 무늬는 작은 평면(텍스처)으로 place 자리에 붙인다.
  //   fur     털색. 참가자가 고른 색 대신 쓴다
  //   mark    표식색(목도리 띠·귀 끝)
  //   place   무늬 자리. belly 배, hairpin 귀 밑 머리핀, handbag 앞발에 든 핸드백, watermelon 그물망에 넣어 어깨에 멘 수박, beanie 비니에 붙인 패치(볼에는 반창고)
  //   trim    핸드백 테두리·손잡이 색 또는 수박 껍질·비니의 바탕색
  //   net     수박 위에 겹쳐 그릴 그물망 무늬(끈도 이 색이다)
  //   emblems 그릴 무늬. 여럿이면 그중 하나를 고른다
  //   inks    모양마다 색이 다를 때 ink 대신 쓸 색
  //   outlines 외곽선을 두를 모양과 그 색
  //   ink     무늬 색, plate 무늬 바탕색(null 이면 털 위에 바로 그린다)
  //   eyes    눈 색 둘. 앞에서 볼 때 [왼쪽 눈, 오른쪽 눈]
  //   blush   볼 홍조 색
  // 수박망과 어깨끈의 불투명도
  const NET_OPACITY = 0.5;
  const SPECIAL_LOOKS = Object.freeze({
    "우주리": Object.freeze({ fur: "#fedbe0", mark: "#c2446b", place: "belly", emblems: Object.freeze(["rabbit", "star"]), ink: "#c2446b", inks: Object.freeze({ star: "#ffc800" }), outlines: Object.freeze({ star: "#c98a00" }), plate: null, eyes: Object.freeze(["#2f7bff", "#2fbf4f"]), blush: "#ff8fa9" }),
    "삭비": Object.freeze({ fur: "#a661c5", mark: "#3b1552", place: "hairpin", emblems: Object.freeze(["clover"]), ink: "#3ccf24", plate: null }),
    "베지": Object.freeze({ fur: "#2b2b30", mark: "#ffd21f", place: "belly", emblems: Object.freeze(["bolt"]), ink: "#ffd21f", plate: null }),
    "단미": Object.freeze({ fur: "#f8cdd0", mark: "#2a2340", place: "handbag", trim: "#d98a78", emblems: Object.freeze(["spade"]), ink: "#d98a78", plate: "#ffffff" }),
    "토랴몽": Object.freeze({ fur: "#8fdcff", mark: "#2f8fd0", place: "watermelon", trim: "#4fae45", emblems: Object.freeze(["melonStripes"]), ink: "#1f6b2e", plate: null, net: Object.freeze({ shape: "melonNet", ink: "#e5483f", plate: null, opacity: NET_OPACITY }) }),
    "김앗씨": Object.freeze({ fur: "#65666f", mark: "#1b1b20", place: "beanie", trim: "#c4c4ca", emblems: Object.freeze(["patchFace"]), ink: "#f2f1f4", plate: "#1b1b20", eyes: Object.freeze(["#e8202f", "#e8202f"]) })
  });

  // 무늬 모양. (x, y)가 모양 안인지 답한다. x 는 오른쪽, y 는 아래쪽이 양수이고 모양은 −1~1 안에 든다.
  const inPolygon = (points, x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[i], [bx, by] = points[j];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  };
  // 하트. 뾰족한 끝이 (0, −1), 둥근 쪽이 v 양수.
  const inHeart = (u, v) => { const a = u * u + v * v - 1; return a * a * a - u * u * v * v * v <= 0; };
  const STAR = Object.freeze(Array.from({ length: 10 }, (_, k) => {
    const r = k % 2 ? 0.44 : 1.04, a = -Math.PI / 2 + k * Math.PI / 5;
    return Object.freeze([r * Math.cos(a), r * Math.sin(a) + 0.08]);
  }));
  const BOLT = Object.freeze([[0.12, -1], [-0.62, 0.14], [-0.1, 0.14], [-0.34, 1], [0.62, -0.24], [0.1, -0.24], [0.52, -1]].map(Object.freeze));
  const EMBLEMS = Object.freeze({
    // 토끼 얼굴: 둥근 머리에 긴 귀 둘, 눈 자리는 비운다
    rabbit: (x, y) => {
      const ax = Math.abs(x);
      if (Math.hypot(ax - 0.27, y - 0.4) <= 0.1) return false;
      return Math.hypot(x / 0.68, (y - 0.46) / 0.5) <= 1 || Math.hypot((ax - 0.33) / 0.2, (y + 0.38) / 0.6) <= 1;
    },
    star: (x, y) => inPolygon(STAR, x, y),
    // 네잎 클로버: 하트 모양 잎 넷(대각선 방향). 줄기는 요청에 따라 뺐다
    clover: (x, y) => {
      const s = 0.42;
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const along = (x * dx + y * dy) / Math.SQRT2, across = (x * -dy + y * dx) / Math.SQRT2;
        if (inHeart(across / (s * 0.8), along / s - 1.08)) return true;
      }
      return false;
    },
    bolt: (x, y) => inPolygon(BOLT, x, y),
    // 수박 껍질의 물결 줄무늬: 둥근 면을 따라 가장자리로 갈수록 좁아지는 세로줄
    melonStripes: (x, y) => {
      if (x * x + y * y > 0.98) return false;
      const turn = Math.asin(Math.max(-1, Math.min(1, x / Math.sqrt(1 - y * y)))) + 0.1 * Math.sin(y * 11);
      return Math.abs(turn / 0.62 - Math.round(turn / 0.62)) < 0.2;
    },
    // 비니 패치의 로봇 얼굴: 동그란 눈 둘과 네모난 입. 작게 보여도 뭉개지지 않게 굵고 단순하게 둔다
    patchFace: (x, y) => {
      if (Math.hypot(Math.abs(x) - 0.42, y + 0.38) <= 0.25) return true;
      return Math.abs(x) <= 0.7 && y >= 0.2 && y <= 0.65;
    },
    // 수박을 감싼 그물: 둥근 면 위에서 비스듬히 엇갈리는 두 방향의 끈
    melonNet: (x, y) => {
      if (x * x + y * y > 0.98) return false;
      const lon = Math.asin(Math.max(-1, Math.min(1, x / Math.sqrt(1 - y * y)))), lat = Math.asin(y);
      const onString = v => Math.abs(v / 1.5 - Math.round(v / 1.5)) < 0.05;
      return onString(lon + lat) || onString(lon - lat);
    },
    // 스페이드: 끝은 안으로 휜 곡선을 따라 뾰족하고, 볼은 면 너비를 거의 채우며, 받침은 바닥에서 크게 퍼진다.
    spade: (x, y) => {
      const ax = Math.abs(x);
      // 끝에서 볼까지: 뾰족하게 시작해 볼의 원에 매끄럽게 이어지는 곡선(양 끝의 기울기를 맞춘 3차 곡선)
      if (y >= -0.97 && y <= -0.13) {
        const h = 0.84, t = (y + 0.97) / h, t2 = t * t, t3 = t2 * t;
        return ax <= (t3 - 2 * t2 + t) * h * 0.12 + (-2 * t3 + 3 * t2) * 0.759 + (t3 - t2) * h * 0.826;
      }
      if (Math.hypot(ax - 0.42, y - 0.15) <= 0.44 || (ax <= 0.42 && y >= -0.13 && y <= 0.15)) return true;
      return y >= 0.15 && y <= 0.96 && ax <= 0.08 + 0.36 * Math.pow((y - 0.15) / 0.81, 2.4);
    }
  });

  // 무늬가 판 가운데에서 차지하는 비율(판 한 변의 절반 대비)
  const EMBLEM_FIT = 0.9;
  // 외곽선 두께(모양의 반폭 1 대비). 외곽선이 있으면 그만큼 모양을 줄여 판 안에 담는다.
  const OUTLINE = 0.2;
  const AROUND = Object.freeze(Array.from({ length: 12 }, (_, k) => Object.freeze([Math.cos(k * Math.PI / 6), Math.sin(k * Math.PI / 6)])));
  // 판의 모서리 둥근 반지름(판 한 변의 절반 대비)
  const PLATE_RADIUS = 0.3;
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  const hexToRgb = hex => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) throw new Error("색 형식이 올바르지 않습니다.");
    const n = parseInt(m[1], 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  };

  // 이 이름이 이스터에그인지 확인한다. 앞뒤 공백과 풀어 쓴 한글(NFD)은 같은 이름으로 본다.
  function specialKey(name) {
    const key = typeof name === "string" ? name.normalize("NFC").trim() : "";
    return hasOwn(SPECIAL_LOOKS, key) ? key : null;
  }

  // 판 시드와 참가자 id를 이은 문자열에서 0 이상 1 미만의 값을 만든다. 같은 문자열은 모든 화면에서 같은 값이라 무늬가 화면마다 달라지지 않는다.
  function rollFor(id) {
    let h = 0x811c9dc5;
    for (const ch of String(id)) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0) / 4294967296;
  }

  // 이름에 맞는 차림새를 돌려준다. 이스터에그 이름이 아니면 null이다.
  // roll 은 0 이상 1 미만의 수로, 무늬가 여럿일 때 하나를 고른다. 넘기지 않으면 부를 때마다 새로 뽑는다.
  function lookFor(name, roll) {
    const key = specialKey(name);
    if (!key) return null;
    const special = SPECIAL_LOOKS[key];
    const r = typeof roll === "number" && roll >= 0 && roll < 1 ? roll : Math.random();
    const look = {
      name: key, fur: special.fur, mark: special.mark, place: special.place
    };
    if (special.emblems) {
      const shape = special.emblems[Math.floor(r * special.emblems.length)];
      look.emblem = { shape, ink: special.inks?.[shape] || special.ink, plate: special.plate };
      if (special.outlines?.[shape]) look.emblem.outline = special.outlines[shape];
    }
    if (special.net) look.net = special.net;
    if (special.trim) look.trim = special.trim;
    if (special.eyes) look.eyes = special.eyes;
    if (special.blush) look.blush = special.blush;
    return look;
  }

  // 무늬를 size×size RGBA 픽셀로 그린다. 첫 행이 판의 아래쪽이다(텍스처의 v=0이 평면의 아래쪽).
  // 칸마다 3×3 표본을 평균내 가장자리를 부드럽게 한다. 무늬가 없으면 null이다.
  function emblemPixels(look, size = 96) {
    if (!look || !look.emblem) return null;
    const emblem = look.emblem;
    if (!hasOwn(EMBLEMS, emblem.shape)) throw new Error("모르는 무늬입니다.");
    const plate = emblem.plate ? hexToRgb(emblem.plate) : null;
    const shape = EMBLEMS[emblem.shape], ink = hexToRgb(emblem.ink);
    const outline = emblem.outline ? hexToRgb(emblem.outline) : null, fit = EMBLEM_FIT / (outline ? 1 + OUTLINE : 1);
    // 모양 안인지를 표본마다 한 번만 계산해 두고, 외곽선은 이 표에서 둘레 칸을 찾아본다(모양 계산을 되풀이하면 화면이 멈칫한다).
    const grid = size * 3, inside = new Uint8Array(grid * grid);
    for (let v = 0; v < grid; v++) for (let u = 0; u < grid; u++) {
      if (shape((2 * (u + 0.5) / grid - 1) / fit, (1 - 2 * (v + 0.5) / grid) / fit)) inside[v * grid + u] = 1;
    }
    const reach = OUTLINE * fit * grid / 2;
    const around = AROUND.map(([dx, dy]) => [Math.round(dx * reach), Math.round(dy * reach)]);
    const nearShape = (u, v) => around.some(([du, dv]) => {
      const a = u + du, b = v + dv;
      return a >= 0 && a < grid && b >= 0 && b < grid && inside[b * grid + a] === 1;
    });
    const onPlate = (x, y) => {
      const qx = Math.max(Math.abs(x) - (1 - PLATE_RADIUS), 0), qy = Math.max(Math.abs(y) - (1 - PLATE_RADIUS), 0);
      return qx * qx + qy * qy <= PLATE_RADIUS * PLATE_RADIUS;
    };
    const out = new Uint8Array(size * size * 4);
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
      let painted = 0; const sum = [0, 0, 0];
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
        const u = col * 3 + sx, v = row * 3 + sy, px = 2 * (u + 0.5) / grid - 1, py = 1 - 2 * (v + 0.5) / grid;
        let color = null;
        if (inside[v * grid + u]) color = ink;
        else if (outline && nearShape(u, v)) color = outline;
        if (!color && plate && onPlate(px, py)) color = plate;
        if (!color) continue;
        painted++; sum[0] += color[0]; sum[1] += color[1]; sum[2] += color[2];
      }
      if (!painted) continue;
      const i = (row * size + col) * 4;
      out[i] = Math.round(sum[0] / painted); out[i + 1] = Math.round(sum[1] / painted); out[i + 2] = Math.round(sum[2] / painted);
      out[i + 3] = Math.round(255 * painted / 9);
    }
    return out;
  }

  global.HopEasterEgg = Object.freeze({ SPECIAL_LOOKS, NET_OPACITY, EMBLEMS, lookFor, rollFor, emblemPixels, specialKey, hexToRgb });
})(globalThis);
