import { writeFileSync } from 'node:fs';

const sampleRate = 22050;
const tau = Math.PI*2;
const note = midi => 440*Math.pow(2,(midi-69)/12);
const buffer = duration => new Float32Array(Math.ceil(duration*sampleRate));

function voice(samples,start,duration,frequency,level,kind='bell',slide=0) {
  const first=Math.round(start*sampleRate), length=Math.round(duration*sampleRate);
  for(let i=0;i<length;i++){
    const t=i/sampleRate, p=t/duration;
    const phase=tau*(frequency*t+slide*t*t/(2*duration));
    let sound,envelope;
    if(kind==='pad'){
      envelope=Math.pow(Math.sin(Math.PI*p),1.4);
      sound=(Math.sin(phase)+.29*Math.sin(phase*1.003)+.13*Math.sin(phase*2))/1.42;
    }else if(kind==='pluck'){
      envelope=Math.min(1,t/.009)*Math.exp(-6*p)*(1-p);
      sound=Math.sin(phase)+.26*Math.sin(2*phase);
    }else if(kind==='flute'){
      envelope=Math.min(1,t/.025)*Math.pow(Math.sin(Math.PI*p),.7);
      sound=Math.sin(phase+.25*Math.sin(phase*2));
    }else{
      envelope=Math.min(1,t/.006)*Math.exp(-5*p)*(1-p);
      sound=Math.sin(phase)+.33*Math.exp(-8*p)*Math.sin(2.006*phase)+.08*Math.sin(3*phase);
    }
    // 소절 끝의 잔향을 첫 소절로 연결해 반복 재생 경계를 부드럽게 한다.
    samples[(first+i)%samples.length]+=envelope*sound*level;
  }
}
function music(){
  const beat=60/102, notes=buffer(beat*32);
  const chords=[[60,64,67,71],[57,60,64,67],[53,57,60,64],[55,59,62,69],
    [60,64,67,74],[57,60,64,69],[53,57,60,65],[55,59,62,67]];
  const phrases=[[76,79,null,81,79,null,76,null],[76,null,74,null,72,76,null,null],
    [72,76,null,79,77,null,76,null],[74,null,71,74,67,null,null,null],
    [76,79,null,84,83,null,79,null],[81,null,79,76,74,76,null,null],
    [77,null,76,72,74,77,null,76],[74,71,null,67,71,null,74,null]];
  chords.forEach((chord,bar)=>{
    const start=bar*4*beat;
    chord.forEach((pitch,i)=>voice(notes,start,beat*4,note(pitch-12),i===0?.046:.028,'pad'));
    [0,1.5,2.5].forEach((offset,i)=>voice(notes,start+offset*beat,beat*.78,note(chord[i===0?0:2]-12),.12,'pluck'));
    [0,1,2,3].forEach((offset,i)=>voice(notes,start+(offset+.5)*beat,beat*.8,note(chord[(i+1)%4]),.045,'pluck'));
    phrases[bar].forEach((pitch,i)=>{
      if(!pitch)return;
      voice(notes,start+i*beat/2,beat*1.15,note(pitch),.145);
      voice(notes,start+(i*.5+.35)*beat,beat*.75,note(pitch),.032);
    });
  });
  return notes;
}
const fx = {
  jump:[[0,.15,380,.22,'flute',430],[.06,.19,650,.13,'bell',190]],
  item:[[0,.28,784,.22],[.085,.37,988,.2],[.16,.44,1175,.16]],
  throw:[[0,.25,320,.21,'flute',320],[.16,.14,680,.15,'pluck',-210]],
  stun:[[0,.17,831,.18,'pluck',-130],[.08,.21,587,.13],[.16,.29,440,.15,'flute',-85]],
  out:[[0,.26,659,.21],[.14,.29,554,.20],[.29,.55,440,.17],[.42,.48,659,.09]],
  climax:[[0,.45,392,.17],[.16,.44,494,.16],[.31,.48,587,.19],[.55,.58,784,.21]],
  win:[[0,.35,523,.22],[.11,.36,659,.20],[.22,.37,784,.21],[.34,.67,1046,.23],
    [.76,.37,988,.17],[.93,.72,1046,.25],[.93,.71,659,.12],[1.01,.58,784,.10],[1.1,.55,1318,.09]]
};
function wav(samples){
  const data=Buffer.alloc(44+samples.length*2);
  data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
  data.writeUInt32LE(sampleRate,24);data.writeUInt32LE(sampleRate*2,28);data.writeUInt16LE(2,32);
  data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(samples.length*2,40);
  for(let i=0;i<samples.length;i++)data.writeInt16LE(Math.round(Math.tanh(samples[i]*1.55)*27000),44+i*2);
  return data;
}
export function generateAudio(dir) {
  writeFileSync(new URL('music.wav',dir),wav(music()));
  for(const [name,voices] of Object.entries(fx)){
    const samples=buffer(Math.max(...voices.map(v=>v[0]+v[1]))+.03);
    voices.forEach(v=>voice(samples,...v));writeFileSync(new URL(name+'.wav',dir),wav(samples));
  }
}
