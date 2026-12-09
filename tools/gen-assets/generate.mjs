import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { generateArt } from './art.mjs';
import { generateAudio } from './audio.mjs';

const dir = new URL('../../assets/', import.meta.url);
mkdirSync(dir, {recursive: true});
generateArt(dir);
generateAudio(dir);
const total = readdirSync(dir).reduce((sum,name)=>sum+statSync(new URL(name,dir)).size,0);
if(total>3000000) throw new Error('에셋 합계가 3MB를 초과했습니다.');
console.log(`이미지와 음원 생성 완료 · ${total.toLocaleString('ko-KR')}바이트`);
