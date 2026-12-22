'use strict';

// HTML이 부르는 스크립트와 스타일시트 주소에 파일 내용의 해시(?v=…)를 붙인다.
// 내용이 바뀐 파일은 주소도 바뀌어, 배포 뒤 브라우저가 보관해 둔 이전 파일을 쓰지 않는다.
//   node tools/stamp-version.cjs          주소를 고친다
//   node tools/stamp-version.cjs --check  고치지 않고, 맞지 않으면 실패한다
const {createHash} = require('node:crypto');
const {readFileSync, writeFileSync} = require('node:fs');
const {resolve} = require('node:path');

const root = resolve(__dirname, '..');
const pages = ['index.html', 'guide.html'];
const reference = /((?:src|href)=")((?:core|game|vendor)\/[\w./-]+\.(?:js|css))(?:\?v=[\da-f]*)?(")/g;
const versionOf = file => createHash('sha256').update(readFileSync(resolve(root, file))).digest('hex').slice(0, 10);

const checkOnly = process.argv.includes('--check');
const stale = [];
for (const page of pages) {
  const path = resolve(root, page), before = readFileSync(path, 'utf8');
  const after = before.replace(reference, (whole, open, file, close) => {
    const stamped = open + file + '?v=' + versionOf(file) + close;
    if (stamped !== whole) stale.push(page + ': ' + file);
    return stamped;
  });
  if (!checkOnly && after !== before) writeFileSync(path, after);
}

if (!stale.length) console.log('버전 표시가 모두 파일 내용과 맞습니다.');
else if (!checkOnly) console.log('버전 표시를 고쳤습니다.\n' + stale.join('\n'));
else {
  console.error('버전 표시가 파일 내용과 다릅니다. node tools/stamp-version.cjs를 실행하세요.\n' + stale.join('\n'));
  process.exitCode = 1;
}
