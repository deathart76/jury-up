import { writeFileSync } from 'node:fs';

const wrap = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>\n`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const circle = (x, y, r, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const ellipse = (x,y,rx,ry,fill,extra='') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;
const group = (x,y,s,inner,attr='') => `<g transform="translate(${x} ${y}) scale(${s})" ${attr}>${inner}</g>`;
const gradient = (id, stops, radial=false, attr='') => {
  const tag = radial ? 'radialGradient' : 'linearGradient';
  return `<${tag} id="${id}" ${attr || (radial?'cx=".32" cy=".22" r=".84"':'x2=".2" y2="1"')}>${stops.map(([offset,color])=>`<stop offset="${offset}" stop-color="${color}"/>`).join('')}</${tag}>`;
};
const grad = (id,...colors) => gradient(id,colors.map((c,i)=>[i/(colors.length-1),c]));
const radial = (id,...colors) => gradient(id,colors.map((c,i)=>[i/(colors.length-1),c]),true);
const url = id=>'url(#'+id+')';
const line = (d,c,width=2,extra='')=>path(d,'none',`stroke="${c}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}`);
const ink = '#633c59';
const shade = (c,w=2) => `stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
let state = 69317;
function random() { state=(Math.imul(state,1664525)+1013904223)>>>0; return state/4294967296; }
const n = (a,b)=>Math.round(a+(b-a)*random());

function sparkle(x,y,r,color='#fffdf0') {
  return group(x,y,r/10,path('M0 -10Q1.2 -1.8 8.5 0Q1.1 1.7 0 10Q-1 2 -8.5 0Q-1 -1.5 0 -10Z',color));
}
function cloud(x,y,s,fill='#fff8ef',bottom='#eabdd2') {
  return group(x,y,s,path('M-78 6Q-85 -5 -77 -12Q-71 -18 -60 -16Q-52 -35 -36 -27Q-27 -56 -4 -49Q10 -44 13 -33Q32 -48 48 -33Q54 -28 55 -22Q73 -23 77 -11Q91 -7 84 3Q78 12 57 12L-51 14Q-70 16 -78 6Z',bottom)
   +path('M-80 0Q-85 -13 -73 -17Q-65 -20 -58 -17Q-50 -37 -35 -29Q-27 -57 -5 -52Q7 -49 14 -34Q31 -50 46 -36Q54 -30 54 -21Q68 -26 74 -15Q88 -12 83 -4Q77 4 61 5Q46 16 29 8Q10 16 -2 10Q-22 17 -35 9Q-63 13 -80 0Z',fill));
}
function tree(x,y,s,c='#87c39b',c2='#b0dfad') {
  return group(x,y,s, path('M-1 0L-2 -13L1 -13L2 0Z','#9a7c8c')
    +path('M0 -47Q3 -46 6 -34L13 -16L9 -17L16 -8Q2 -3 -15 -8L-10 -18L-13 -16L-5 -36Q-2 -46 0 -47Z',c)
    +path('M0 -44L1 -30L-2 -28L1 -27L1 -17L-5 -13L1 -14L2 -6Q-6 -6 -14 -8L-10 -18L-13 -16Z',c2));
}
function sprig(x,y,s,color='#8bcc99') {
  return group(x,y,s,path('M0 0Q-9 -12 -6 -18Q-2 -16 1 -6Q2 -15 9 -16Q10 -10 3 -4Q12 -9 15 -6Q12 -1 0 0Z',color));
}
function flower(x,y,s,p='#fff7d8') {
  const petals=Array.from({length:5},(_,i)=>ellipse(0,-4,2.8,4.2,p,`transform="rotate(${i*72})"`)).join('');
  return group(x,y,s,line('M0 4Q0 12 -2 14','#8abb88',1.5)+petals+circle(0,0,2.7,'#ffca79'));
}
function balloon(x,y,s,color='rose',tilt=0) {
  const colors=color==='rose'?['#f49bb3','#fff1df','#bd788f']:['#89c7c2','#f5efdd','#7caaa8'];
  return group(x,y,s,`<g transform="rotate(${tilt})">`
    +line('M-11 13L-6 29M11 13L6 29M0 14L0 29',colors[2],1.6)
    +path('M-7 28L7 28L5 35Q0 38 -5 35Z','#c89784',shade('#ad7e80',1.2))
    +path('M0 -46C38 -46 35 -12 21 3Q11 14 8 18L-8 18Q-13 12 -21 3C-37 -15 -36 -45 0 -46Z',colors[0],shade(colors[2],1.3))
    +path('M0 -46C-25 -37 -19 -9 -5 17L-9 17C-32 -7 -36 -31 -16 -42Z',colors[1])
    +path('M2 -46C25 -39 24 -9 8 17L4 17C15 -9 19 -32 2 -46Z',colors[1])
    +line('M-10 17Q0 21 10 17',colors[2],2.6)+line('M-24 -22Q-25 -32 -17 -38','#fff8ee',2.9)+'</g>');
}
function island(x,y,s,style='meadow',flora=true) {
  const fairy=style==='rose';
  const top=fairy?'#ffcfdb':'#bcdfab',edge=fairy?'#e99eb8':'#8cbf9a';
  const soil=fairy?'#df9ab7':'#d7a4b5',dark=fairy?'#c980a5':'#b48da9';
  let decorations='';
  if (flora) decorations = tree(-53,-7,.53,fairy?'#dca6bd':'#8bc2a8',fairy?'#f7c6ce':'#b3d6ac')+
    tree(-34,-8,.7,fairy?'#e2a6bc':'#94c3a0',fairy?'#f7c4d2':'#c2dba8')+
    tree(48,-6,.4,fairy?'#dba3bd':'#90b89c',fairy?'#f4c6d2':'#bdd6ad')+sprig(29,0,.42,edge)+flower(-16,0,.4);
  const chips=[[27,22,3],[-47,17,2],[-6,27,3],[38,11,2],[-18,16,2],[13,38,2]].map(([a,b,r])=>path(`M${a-r} ${b}l${r} -${r} l${r*1.4} ${r}l-${r} ${r}Z`,'#f7cfce')).join('');
  return group(x,y,s,path('M-79 4L-70 20L-50 26L-39 35L-23 35L-11 53L3 58L12 46L27 44L42 31L52 31L65 16L78 9L73 1Z',soil)
    +path('M-79 4L-66 19L-48 22L-36 31L-22 30L-8 46L-4 55L3 58L12 46L26 44L36 35L23 39L15 37L6 47L0 36L-8 36L-18 23L-37 24L-48 16L-64 15Z',dark)
    +chips+path('M-80 3C-63 -10 -25 -14 3 -13S64 -11 78 1Q85 8 69 12Q61 20 53 15Q47 24 38 17Q26 24 20 18Q12 27 4 20Q-7 28 -15 18Q-26 24 -34 15Q-43 21 -51 13Q-68 15 -72 10Q-82 10 -80 3Z',edge)
    +path('M-80 1C-63 -10 -23 -16 8 -14S65 -11 79 0Q79 5 65 6Q57 14 47 8Q39 15 31 10Q20 19 12 11Q-2 19 -10 12Q-23 17 -32 10Q-46 15 -53 8Q-65 11 -71 5Q-80 6 -80 1Z',top)
    +path('M-64 -2Q-30 -12 7 -12Q41 -12 58 -7Q29 -10 5 -7Q-31 -7 -51 -1Z',fairy?'#ffe7e8':'#dbedc3')
    +decorations);
}
function planet(x,y,r,body,ring) {
  const track='M-84 2C-83 -9 -47 -15 0 -15C46 -15 83 -9 84 1';
  return group(x,y,r/50,'<g transform="rotate(-19)">'+line(track,ring,5)+circle(0,0,48,body)+
    path('M-39 -23Q5 -1 44 -13Q47 -9 47 -4Q10 9 -43 -11Z','#f6e4ed','opacity=".24"')+
    path('M-46 11Q0 28 40 19Q36 28 31 32Q-5 35 -41 21Z','#9474aa','opacity=".24"')+
    line('M-84 2C-82 14 -40 19 8 17C51 15 85 9 84 1',ring,6)+'</g>');
}
function moon(x,y,r) {
  return group(x,y,r/50,circle(0,0,50,'#fff0d8')+
    ellipse(-19,-16,9,7,'#e6cbd1')+ellipse(-9,-24,3,2.6,'#edd2d3')+
    ellipse(21,12,7,5,'#e8cfd0')+ellipse(-17,24,4,3,'#e8cfd0')+
    path('M18 -47A50 50 0 0 1 -23 44Q36 44 38 -1Q38 -28 18 -47Z','#e9cbd2','opacity=".65"'));
}
const worldDefs='<defs>'+grad('sky','#a99ccc','#e4bbda','#ffd9ce','#f8dfd9')+
  radial('sun','#fff5d6','#fbe2c9','#f3d3cc')+grad('ridge','#e4bcd2','#f6cdd2')+
  grad('cloudSea','#fff3ed','#f3d2dd','#debcd4')+'</defs>';
function world() {
  let stars=''; for(let i=0;i<93;i++) {
    const x=n(8,1590),y=n(12,570),r=n(2,10);
    stars+=i%3?sparkle(x,y,r,'#fff6e6'):circle(x,y,r*.4,'#fff0e2');
  }
  let horizon='';
  for(let i=0;i<11;i++)horizon+=cloud(i*165-12,645+40*Math.sin(i*1.7),1.38,'#f8d9d8','#eac7d4');
  let foreground='';
  for(let i=0;i<12;i++)foreground+=cloud(i*148-24,777+22*Math.cos(i*1.4),1.65,url('cloudSea'),'#dfbed4');
  return wrap(1600,900,worldDefs+path('M0 0H1600V900H0Z',url('sky'))+
    `<g opacity=".71">${moon(752,317,146)}${planet(1044,236,69,'#d7b4db','#f9e5d1')}</g>`+
    `<g opacity=".62">${stars}</g>`+
    `<g opacity=".72">${cloud(80,183,1.4,'#f5dce6','#e3c6d8')}${cloud(376,111,.6,'#f9dde2','#dfc2d7')}${cloud(1282,92,.82,'#f7e1e6','#dfc5dc')}${cloud(1496,203,1.6,'#ffede6','#ead4dd')}${cloud(950,161,.66,'#f6dce0','#e4c7d5')}${cloud(594,287,.46,'#ffe9e1','#f0d2d9')}${cloud(1168,283,.49,'#ffe8e2','#ebcdd5')}</g>`+
    `<g opacity=".71">${balloon(232,223,.52,'mint',-9)}${balloon(1248,174,.56,'rose',8)}${balloon(908,245,.22,'mint')}</g>`+
    `<g opacity=".52">${island(267,432,.57,'rose')}${island(1410,381,.81,'rose')}${island(1138,370,.29,'meadow')}${island(488,351,.28,'meadow')}</g>`+
    path('M0 588Q68 570 114 507Q144 461 170 486Q194 515 219 513Q242 513 282 552Q316 596 369 559Q419 529 458 566Q503 604 553 572Q605 541 651 568Q741 621 819 586Q899 552 948 581Q1005 615 1060 568Q1093 533 1136 549Q1170 556 1201 511Q1244 456 1286 520Q1305 551 1340 512Q1372 472 1401 487Q1447 512 1488 456Q1549 373 1600 451V900H0Z',url('ridge'))+
    horizon+path('M0 646Q295 609 516 654T963 654T1381 625T1600 625V900H0Z','#efd1da')+
    `<g opacity=".87">${island(106,484,1.13)}${island(1548,448,1.25)}${balloon(1425,304,.98,'rose',9)}</g>`+
    cloud(47,550,1.04,'#fff1e9','#ebcfda')+cloud(1572,576,1.55,'#fff3ed','#edcfdc')+
    island(217,648,1.67,'rose')+island(1335,636,1.25)+
    path('M0 749Q90 670 178 710Q264 636 345 694Q422 673 485 723Q523 697 553 710Q619 649 688 697Q763 646 841 709Q939 675 1001 727Q1073 674 1111 699Q1200 634 1291 691Q1363 652 1431 690Q1541 637 1600 702V900H0Z','#fae1df')+
    foreground+path('M0 780Q180 758 347 790T608 779T869 795T1194 793T1485 777T1600 790V900H0Z','#edcfdd')+
    path('M0 819Q57 762 130 794Q194 740 259 798Q327 771 381 823Q468 773 519 817Q610 759 681 824Q747 796 786 826Q873 760 958 822Q1005 798 1056 832Q1135 772 1202 817Q1267 758 1352 803Q1420 757 1488 809Q1561 774 1600 796V900H0Z','#fbeae5'));
}
function orbit() {
  const defs='<defs>'+grad('night','#282647','#494265','#76638c','#a88ca8')+
    gradient('mist',[[0,'#9b7cb3'],[1,'#60517f']],true)+'</defs>';
  let stars='';
  for(let i=0;i<145;i++){
    const x=n(8,1592),y=n(8,888),radius=n(1,3);
    stars+=i%13===0?sparkle(x,y,4,'#ffe7d4'):circle(x,y,radius*.65,'#eee4f4');
  }
  const trail=line('M-126 691C321 509 435 842 888 565S1445 225 1734 337','#e2c6e1',2,'opacity=".18"');
  return wrap(1600,900,defs+path('M0 0H1600V900H0Z',url('night'))+
    path('M-80 490Q167 347 410 434T937 356Q1191 180 1678 259V339Q1291 252 977 449T399 515Q180 449 -80 593Z',url('mist'),'opacity=".25"')+
    `<g opacity=".6">${stars}</g>`+trail+
    `<g opacity=".69">${planet(1187,240,96,'#b793b4','#efd5cf')}${moon(381,365,32)}</g>`+
    path('M-240 1080Q336 624 874 968Q246 950 -240 1190Z','#beacc9','opacity=".48"')+
    line('M-99 986Q316 712 708 892','#e6cbd9',5,'opacity=".42"'));
}
function scarf() {
  return path('M180 181Q143 184 126 163Q130 183 113 187Q147 206 176 194Z','#ea7187',shade('#af657e',2.3))+
   path('M171 190Q138 202 122 190Q124 206 110 206Q146 226 178 202Z','#dd6882',shade('#af657e',2.3))+
   line('M120 188Q141 196 158 191','#ffc0c3',2)+line('M120 207Q141 212 159 202','#f99caa',2);
}
const bunnyDefs='<defs>'+radial('fur','#fffff7','#fff9ed','#f4dedf','#e1c4d2')+radial('ear','#ffd5d4','#f5a6b3','#da839e')+
  radial('blush','#ffaeb4','#ffbec2','#f7dcda')+grad('scarf','#ff9e97','#ef7588','#d35779')+grad('body','#fffef4','#fff7e6','#edced4')+
  radial('iris','#885064','#5a3e58','#392d46')+'</defs>';
function rabbit() {
  // 같은 외곽 실루엣 안에서 광원과 털 방향을 겹쳐 채색한다.
  return scarf()+
    path('M184 204C159 195 145 199 141 211Q132 218 141 224Q139 233 155 232Q172 238 184 225Z',url('fur'),shade('#956d82',2.6))+
    path('M175 241C160 242 147 258 153 263Q169 278 202 251Z',url('fur'),shade('#956d82',2.6))+
    path('M171 196C160 210 161 225 167 240Q180 260 211 256Q229 255 238 237C251 214 234 193 218 188Z',url('body'),shade('#956d82',2.8))+
    path('M201 236Q210 234 223 241Q239 252 251 249Q262 250 259 259Q257 268 238 269Q219 272 201 258',url('fur'),shade('#956d82',2.8))+
    line('M247 265Q250 262 249 258M253 264L255 260','#d9b8c4',2.2)+
    path('M179 141C168 124 165 105 159 84C149 49 149 33 158 30Q172 24 183 45C203 79 206 112 206 135Z',url('fur'),shade('#956d82',2.9))+
    path('M183 126C176 111 172 94 166 76Q151 32 161 36Q172 39 180 60Q194 96 195 123Z',url('ear'))+
    path('M215 132Q211 105 218 79C227 43 242 18 254 14Q266 11 265 29Q266 54 251 88Q239 117 232 140Z',url('fur'),shade('#956d82',2.9))+
    path('M222 124Q220 97 230 71Q245 30 255 24Q262 20 255 48Q247 80 230 122Z',url('ear'))+
    line('M228 99Q239 59 252 39','#ffded7',2.4)+
    path('M175 139Q188 119 208 121Q216 113 222 119L223 123Q230 116 236 119L234 125Q259 127 270 146Q277 153 278 165Q287 168 280 176L276 178Q280 181 273 186Q265 205 238 210Q203 219 176 202Q159 193 159 177L154 175Q150 171 158 168Q150 161 162 160Q162 150 175 139Z',url('fur'),shade('#956d82',2.9))+
    path('M169 172Q166 144 192 134Q173 150 175 161Z','#fffef9')+
    ellipse(188,180,10,5.3,'#f8bfca')+ellipse(263,175,8,4.6,'#f8bfca')+
    line('M181 179l-2 3M185 179l-1 3M259 174l-1 3M263 174l-1 3','#ef9dac',1.5)+
    ellipse(204,161.5,7.4,10.4,url('iris'))+ellipse(255,156,5.6,8.7,url('iris'))+
    circle(206.2,157.5,2.55,'#fffbee')+circle(202,166,1.35,'#d6a4a9')+
    circle(256,153,2,'#fffbee')+circle(253.5,160.2,1,'#d6a4a9')+
    line('M198 148Q204 143 210 145M249 144Q252 140 256 141','#b18a94',2.3)+
    path('M226 171Q229 168 232 170Q235 167 237 170Q237 174 232 176Q228 175 226 171Z','#c8828e')+
    line('M232 175Q231 181 226 180M232 175Q234 180 238 177','#9e7181',1.8)+
    path('M175 192Q191 207 216 206Q230 205 241 200Q242 207 237 211Q218 224 190 216Q179 212 171 201Z',url('scarf'),shade('#b96d80',2.1))+
    line('M180 201Q196 215 219 212','#ffc8bd',2.7)+
    path('M218 216Q222 209 231 204Q240 195 248 197Q257 201 249 211Q239 226 230 227',url('fur'),shade('#a0798b',2.5));
}
function hero() {
  let trail='';
  [[45,225,2],[55,231,3],[67,229,3],[79,216,3],[77,208,2],[65,208,2],[63,220,1.9],[85,226,2.4],[99,224,2.7],[109,218,2.4]].forEach(([x,y,r])=>trail+=circle(x,y,r,'#fff6d4'));
  return wrap(420,380,bunnyDefs+ellipse(220,326,99,13,'#ae85aa','opacity=".14"')+
    `<g opacity=".75">${cloud(63,174,.32,'#fff2e7','#f0cdd8')}${cloud(338,123,.31,'#fff2e7','#e8c6d9')}</g>`+
    sparkle(86,126,8,'#fff4ca')+sparkle(121,148,4,'#fff7db')+sparkle(309,54,10,'#fff2c2')+sparkle(329,66,4,'#fff4da')+sparkle(285,119,5,'#fff4c7')+sparkle(278,215,6,'#fff3c4')+
    line('M57 240Q88 244 111 216','#fff3dc',2.4,'stroke-dasharray="3 8"')+
    trail+island(206,274,1.34,'meadow',false)+
    sprig(124,270,.68)+sprig(270,270,.54)+flower(148,267,.74)+flower(158,269,.44,'#ffacc0')+
    ellipse(207,273,34,4,'#8ab78c','opacity=".5"')+group(0,-4,1,rabbit())+
    flower(264,276,.85,'#fff4ce')+flower(277,273,.54,'#ffbac8')+sprig(252,280,.59)+
    sparkle(106,287,4,'#fff5ce')+sparkle(301,257,6,'#fff5ce'));
}
function logo(){
  return wrap(64,64,'<defs>'+grad('badge','#ad92cb','#e88da9')+'</defs>'+
    path('M8 20Q8 10 19 9Q31 5 46 9Q55 10 57 21L58 43Q57 55 45 57Q31 60 17 55Q6 53 6 41Z',url('badge'),shade('#af607d',2))+
    path('M20 32Q11 17 15 13Q20 10 25 21L29 30Q32 29 35 30Q36 16 43 12Q49 9 46 20L41 32Q50 35 49 44Q47 51 33 52Q18 51 16 43Q15 36 20 32Z','#fffbee',shade('#a16a80',1.8))+
    line('M18 16L24 28M42 16L38 28','#f7aab7',2.7)+circle(26,39,2.1,ink)+circle(40,39,2.1,ink)+
    path('M30.5 43Q33 40 35 43Q33 46 30.5 43Z','#d88b99')+ellipse(21,42,3,1.5,'#ffbec4')+ellipse(45,42,2.7,1.5,'#ffbec4')+
    line('M4 47C4 54 20 55 38 49Q57 43 61 34','#fff1c9',2.6)+sparkle(52,15,4));
}
function winner(){
  let confetti='';const colors=['#fab6ba','#f8d78b','#9bd8c1','#c6afe6'];
  for(let i=0;i<76;i++){const x=n(12,628),y=n(8,157);if(i%4===0)confetti+=sparkle(x,y,n(2,7),colors[i%4]);else confetti+=path(`M${x} ${y}l3 -2l4 8l-3 2Z`,colors[i%4],`transform="rotate(${n(-44,44)} ${x} ${y})"`);}
  return wrap(640,176,confetti+path('M36 57L94 53L90 102L38 106L53 82Z','#d77c99',shade('#bd728f',2))+
    path('M604 57L546 53L550 102L602 106L587 82Z','#d77c99',shade('#bd728f',2))+
    path('M86 48Q316 23 554 48L552 96Q320 71 88 96Z','#ffbfc8',shade('#c47f98',2.7))+
    line('M97 54Q318 31 543 54M99 87Q318 65 541 87','#fff0cf',2)+
    path('M294 49L307 57L320 40L333 57L346 49L339 72H301Z','#ffe59b',shade('#a86c69',2.3))+
    line('M304 67H336','#fff5ce',2.5)+
    line('M283 70Q288 78 320 71Q350 63 356 52','#fff3d8',3)+sparkle(265,58,6,'#fff2cd')+sparkle(375,58,6,'#fff2cd')+
    sparkle(315,16,12,'#f4cd85')+sparkle(340,18,5,'#f4cd85'));
}
function tile(){
  let flecks='';for(let i=0;i<62;i++){const x=n(0,127),y=n(0,127);flecks+=path(`M${x} ${y}l3 -2l3 1l-3 2Z`,i%2?'#ffead8':'#e1aeb5');}
  return wrap(128,128,path('M0 0H128V128H0Z','#f4c8c0')+flecks);
}
export function generateArt(dir) {
  state=69317;
  for(const [file,make] of Object.entries({world,hero,logo,winner,platform:tile,orbit})) writeFileSync(new URL(file+'.svg',dir),make());
}
