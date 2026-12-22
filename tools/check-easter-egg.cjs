'use strict';

// 이름 이스터에그(game/easter-egg.js) 검사. 브라우저 없이 Node에서 돈다: node tools/check-easter-egg.cjs
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../game/easter-egg.js'), 'utf8');
const context = { globalThis: null };
context.globalThis = context;
vm.runInNewContext(source, context, { filename: 'easter-egg.js' });
const E = context.HopEasterEgg;

let passed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed++;
    console.log('ok  ' + name);
  } catch (e) {
    console.log('FAIL ' + name + '\n     ' + e.message);
    process.exitCode = 1;
  }
};

const pixelAt = (pixels, size, col, row) => {
  const i = (row * size + col) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
};
const near = (a, b, tol = 3) => a.every((v, k) => Math.abs(v - b[k]) <= tol);

check('여섯 이름이 모두 이스터에그다', () => {
  for (const name of ['우주리', '삭비', '베지', '단미', '토랴몽', '김앗씨']) assert.ok(E.lookFor(name, 0), name);
  assert.equal(Object.keys(E.SPECIAL_LOOKS).length, 6);
});

check('정해진 이름이 아니면 null이다(부분 일치·물려받은 이름 포함)', () => {
  for (const name of ['삭비님', '아무개', '', undefined, 3, 'constructor', 'toString', '__proto__']) {
    assert.equal(E.lookFor(name, 0), null, String(name));
  }
});

check('앞뒤 공백과 풀어 쓴 한글(NFD)도 같은 이름으로 본다', () => {
  assert.equal(E.lookFor(' 삭비 ', 0).name, '삭비');
  assert.equal(E.lookFor('삭비'.normalize('NFD'), 0).name, '삭비');
});

check('털색과 표식색은 정해 준 값 그대로다', () => {
  assert.equal(E.lookFor('우주리', 0).fur, '#fedbe0');
  assert.equal(E.lookFor('우주리', 0).mark, '#c2446b');
  assert.equal(E.lookFor('삭비', 0).fur, '#a661c5');
  assert.equal(E.lookFor('삭비', 0).emblem.ink, '#3ccf24');
  assert.equal(E.lookFor('베지', 0).fur, '#2b2b30');
  assert.equal(E.lookFor('베지', 0).emblem.plate, null);
  assert.equal(E.lookFor('단미', 0).fur, '#f8cdd0');
});

check('우주리는 roll 값에 따라 토끼 또는 별이다', () => {
  assert.equal(E.lookFor('우주리', 0).emblem.shape, 'rabbit');
  assert.equal(E.lookFor('우주리', 0.49).emblem.shape, 'rabbit');
  assert.equal(E.lookFor('우주리', 0.5).emblem.shape, 'star');
  assert.equal(E.lookFor('우주리', 0.999).emblem.shape, 'star');
});

check('범위를 벗어난 roll을 넘겨도 무늬가 정해진다', () => {
  for (const r of [1, -1, NaN, '0.2']) {
    assert.ok(['rabbit', 'star'].includes(E.lookFor('우주리', r).emblem.shape), String(r));
  }
});

check('김앗씨는 두 눈이 빨갛고 비니에 로봇 얼굴 패치를 붙인다', () => {
  const look = E.lookFor('김앗씨', 0);
  assert.deepEqual([...look.eyes], ['#e8202f', '#e8202f']);
  assert.equal(look.place, 'beanie');
  assert.equal(look.emblem.shape, 'patchFace');
  assert.equal(E.emblemPixels(look).length, 96 * 96 * 4);
});

check('우주리는 두 눈 색이 다르고 볼 색이 따로 있다', () => {
  assert.deepEqual([...E.lookFor('우주리', 0).eyes], ['#2f7bff', '#2fbf4f']);
  assert.equal(E.lookFor('우주리', 0).blush, '#ff8fa9');
  assert.equal(E.lookFor('삭비', 0).eyes, undefined);
  assert.equal(E.lookFor('단미', 0).blush, undefined);
});

check('rollFor는 같은 id에 같은 값을, 0 이상 1 미만을 돌려준다', () => {
  const a = E.rollFor('peer-abc'), b = E.rollFor('peer-abc');
  assert.equal(a, b);
  for (const id of ['', 'x', 'peer-abc', '우주리']) {
    const r = E.rollFor(id);
    assert.ok(r >= 0 && r < 1, id);
  }
});

check('무늬가 없으면 픽셀도 없다', () => {
  assert.equal(E.emblemPixels(null), null);
  assert.equal(E.emblemPixels({}), null);
});

check('무늬 픽셀은 size×size×4 길이이고 판의 모서리 밖은 투명하다', () => {
  const size = 96;
  for (const name of ['우주리', '삭비', '베지', '단미', '토랴몽']) {
    const pixels = E.emblemPixels(E.lookFor(name, 0), size);
    assert.equal(pixels.length, size * size * 4, name);
    assert.equal(pixelAt(pixels, size, 0, 0)[3], 0, name + ' 모서리');
  }
});

check('무늬 자리: 삭비는 판 없는 머리핀, 단미는 핸드백, 우주리·베지는 판 없는 배', () => {
  const at = name => { const l = E.lookFor(name, 0); return [l.place, l.emblem.plate]; };
  assert.deepEqual(at('삭비'), ['hairpin', null]);
  assert.deepEqual(at('단미'), ['handbag', '#ffffff']);
  assert.deepEqual(at('우주리'), ['belly', null]);
  assert.deepEqual(at('베지'), ['belly', null]);
  assert.deepEqual(at('토랴몽'), ['watermelon', null]);
});

check('우주리의 별은 노란색이고 토끼 무늬는 표식색이다', () => {
  assert.equal(E.lookFor('우주리', 0.9).emblem.ink, '#ffc800');
  assert.equal(E.lookFor('우주리', 0).emblem.ink, '#c2446b');
  assert.equal(E.lookFor('우주리', 0).emblem.outline, undefined);
  const pixels = E.emblemPixels(E.lookFor('우주리', 0.9), 96);
  assert.ok(near(pixelAt(pixels, 96, 47, 47), [0xff, 0xc8, 0, 255], 2), '별 안쪽은 노란색');
  // 가운데 세로줄을 위에서 내려오면 투명 → 외곽선 → 별 순서로 만난다
  const column = Array.from({ length: 48 }, (_, k) => pixelAt(pixels, 96, 47, 95 - k));
  assert.equal(column[0][3], 0, '별 바깥은 투명');
  assert.ok(near(column.find(p => p[3] === 255), [0xc9, 0x8a, 0, 255], 3), '별 둘레는 외곽선 색');
});

check('단미의 스페이드는 속까지 한 색으로 채운다', () => {
  const size = 96;
  const pixels = E.emblemPixels(E.lookFor('단미', 0), size);
  for (const [col, row] of [[47, 50], [30, 60], [47, 40], [65, 55]]) {
    const p = pixelAt(pixels, size, col, row);
    assert.ok(near(p, [0xd9, 0x8a, 0x78, 255], 2), p.join(','));
  }
});

check('없는 무늬 이름을 넘기면 거부한다', () => {
  assert.throws(() => E.emblemPixels({ emblem: { shape: 'nope', ink: '#000000' } }), /모르는 무늬/);
});

console.log(`\n${passed} 항목 통과${process.exitCode ? ' (실패 있음)' : ''}`);
