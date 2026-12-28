// 소리. 결(내 발·제자리·탈것·쉼) → 종류 → 속도(촘촘함) · 고도(음높이·울림) · 지역(음계·악기·가락) · 레벨(들리는 범위).
// tick(now, dt)가 now 시각 기준으로 예약만 하므로 OfflineAudioContext로도 뽑아 볼 수 있다.
(function(){
const hash=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
const mod=(a,n)=>((a%n)+n)%n;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const SCALES=[
  {name:'밝은 5음',steps:[0,2,4,7,9]},{name:'단조 5음',steps:[0,3,5,7,10]},{name:'수(水) 선법',steps:[0,2,5,7,9]},
  {name:'어두운 선법',steps:[0,1,5,7,8]},{name:'맑은 장7',steps:[0,4,5,7,11]},{name:'떠 있는 선법',steps:[0,2,4,6,9]},
];
const ROOTS=[196,220,246.9,174.6,261.6,207.7];
// 악기 일곱 가지: partial=[배음비, 크기, 길이비]
const INSTRUMENTS=[
  {name:'칼림바',wave:'triangle',partial:[[1,1,1],[5.4,.25,.15]],attack:.004},
  {name:'종',wave:'sine',partial:[[1,.8,1.4],[2.76,.45,.9],[5.4,.2,.4]],attack:.004},
  {name:'나무건반',wave:'sine',partial:[[1,1,.5],[4,.4,.12]],attack:.003},
  {name:'피리',wave:'sine',partial:[[1,.9,1],[2,.12,.8]],attack:.05,vibrato:.008},
  {name:'유리',wave:'sine',partial:[[2,.7,1.8],[6.02,.25,1.2]],attack:.01},
  {name:'현',wave:'sawtooth',partial:[[1,.45,1],[1.005,.45,1]],attack:.02,tone:4},
  {name:'오르간',wave:'square',partial:[[1,.3,1],[.5,.3,1]],attack:.02,tone:5},
];
const ALT={'지하':{semi:-5,wet:1,tone:1300},'지상':{semi:0,wet:.3,tone:11000},'산':{semi:5,wet:.65,tone:14000},'빌딩':{semi:7,wet:.55,tone:5000}};

// 타일 번호에서 음계·악기·가락을 정한다. 이웃 타일은 항상 다르다.
function voiceOf(place){
  const p=place||{region:{col:0,row:0},town:{col:0,row:0},alley:{col:0,row:0}};
  const si=mod(p.region.col+3*p.region.row,SCALES.length),ii=mod(p.town.col+2*p.town.row,INSTRUMENTS.length);
  let h=hash('a'+p.alley.row+':'+p.alley.col);
  const r=n=>{const v=h%n;h=Math.floor(h/n)||hash(h+'+'+v);return v};
  const motif=Array.from({length:4+r(3)},()=>r(8));
  return {scale:SCALES[si],root:ROOTS[si],inst:INSTRUMENTS[ii],ii,motif};
}

function create(ctx,rand=Math.random){
  const gain=v=>{const g=ctx.createGain();g.gain.value=v;return g};
  const master=gain(.9),lim=ctx.createDynamicsCompressor(),air=ctx.createBiquadFilter();
  lim.threshold.value=-12;lim.ratio.value=6;air.type='lowpass';air.frequency.value=11000;
  master.connect(air).connect(lim).connect(ctx.destination);
  const ir=ctx.createBuffer(2,ctx.sampleRate*3,ctx.sampleRate);
  for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<d.length;i++)d[i]=(rand()*2-1)*Math.pow(1-i/d.length,3)}
  const rev=ctx.createConvolver();rev.buffer=ir;const wet=gain(.3);wet.connect(rev).connect(master);
  const bus=gain(1);bus.connect(master);bus.connect(wet);
  const noise=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate);
  {const d=noise.getChannelData(0);let b=0;for(let i=0;i<d.length;i++){b=(b+.02*(rand()*2-1))/1.02;d[i]=b*3.5}}

  let v=voiceOf(null),semi=0,now=0,bed=null,far=null,wait={},step=0,arp=0,mode='';
  const hz=(degree,octave=0)=>{
    const s=v.scale.steps,n=s.length;
    return v.root*Math.pow(2,(s[mod(degree,n)]+12*(Math.floor(degree/n)+octave)+semi)/12);
  };
  const pan=x=>{const p=ctx.createStereoPanner();p.pan.value=x;p.connect(bus);return p};
  // 지역 악기로 한 음. at은 지금부터의 초.
  function note(freq,{at=0,dur=1,level=.15,bend=1,pos=rand()*1.4-.7,inst=v.inst,attack}={}){
    const t=now+.05+at,out=pan(pos);
    for(const [ratio,amp,len] of inst.partial){
      const o=ctx.createOscillator(),g=ctx.createGain(),d=Math.max(.06,dur*len),a=Math.min(attack??inst.attack,d*.5);
      o.type=inst.wave;o.frequency.setValueAtTime(freq*ratio,t);
      if(bend!==1)o.frequency.exponentialRampToValueAtTime(freq*ratio*bend,t+d);
      g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(level*amp,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+d);
      let tail=o;
      if(inst.tone){const f=ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=freq*inst.tone;o.connect(f);tail=f}
      tail.connect(g).connect(out);
      if(inst.vibrato){const l=ctx.createOscillator(),depth=gain(freq*inst.vibrato);l.frequency.value=5;l.connect(depth).connect(o.frequency);l.start(t);l.stop(t+d)}
      o.start(t);o.stop(t+d+.05);
    }
  }
  // 이어지는 바탕. key가 같으면 그대로 두고, 바뀌면 몇 초에 걸쳐 갈아 끼운다.
  function sustain(key,build){
    const out=gain(0);out.connect(bus);
    const nodes=[];
    const osc=(type,freq,to)=>{const o=ctx.createOscillator();o.type=type;o.frequency.value=freq;if(to)o.connect(to);o.start(now);nodes.push(o);return o};
    const lfo=(rate,depth,target)=>{const g=gain(depth);g.connect(target);return osc('sine',rate,g)};
    const filter=(type,freq,q,to)=>{const f=ctx.createBiquadFilter();f.type=type;f.frequency.value=freq;f.Q.value=q;f.connect(to);return f};
    const hiss=to=>{const s=ctx.createBufferSource();s.buffer=noise;s.loop=true;s.connect(to);s.start(now);nodes.push(s)};
    const set=build({out,osc,lfo,filter,hiss,gain})||{};
    return {key,out,set,stop(){out.gain.setTargetAtTime(0,now,1.2);nodes.forEach(n=>n.stop(now+8))}};
  }
  const swap=(old,key,build)=>{if(old&&old.key===key)return old;old?.stop();return key?sustain(key,build):null};
  const due=(name,dt,gapFn)=>{
    wait[name]=(wait[name]??rand()*.4)-dt;
    if(wait[name]>0)return false;
    wait[name]=gapFn();return true;
  };

  // ── 결 1: 내 발. 걸음에 맞추지 않고 속도에 따라 촘촘함만 달라진다.
  function feet(p,dt){
    const k=p.kind,rate=clamp(.3*p.speed,.7,4.5)*(k==='run'?1.5:k==='hike'?.55:1);
    const climb=k==='hike'?Math.round(clamp(p.climb/5,0,7)):0;
    if(!due('pluck',dt,()=>(.6+.8*rand())/rate))return;
    const degree=v.motif[step++%v.motif.length];
    if(k==='run'){
      const f=hz(degree,step%2?1:2);
      note(f,{dur:.32,level:.27,bend:1.12,attack:.003});
      if(step%5===0)note(f*1.5,{at:.09,dur:.25,level:.18,bend:1.12});
      answer(p,f,.22,.3);
    }else if(k==='hike'){
      semi+=climb;const f=hz(degree,-1);
      note(f,{dur:2.2,level:.3,attack:.02});note(f*1.5,{dur:1.6,level:.08});
      if(step%3===1)note(hz(0,-2),{dur:.7,level:.3,bend:.6,pos:0,inst:INSTRUMENTS[2]});
      answer(p,f*2,.8,1.6);semi-=climb;
    }else{
      const f=hz(degree,0);
      note(f,{dur:1.3,level:.3});
      answer(p,f,.5,1);
    }
  }
  // 레벨 2: 화답
  function answer(p,f,at,dur){
    if(p.level<2)return;
    const pos=rand()<.5?-.85:.85,inst=INSTRUMENTS[(v.ii+3)%7];
    note(f*2,{at,dur,level:.15,pos,inst});note(f*3,{at:at+.2,dur,level:.09,pos:-pos,inst});
  }
  // ── 결 2: 제자리. 같은 두 음이 나아가지 않고 맴돈다.
  function spot(p,dt){
    if(!due('spot',dt,()=>.55))return;
    const i=step++%2,f=hz(v.motif[i],0);
    note(f,{dur:.7,level:.18,bend:i?1.06:.94,pos:i?.3:-.3});
  }
  // ── 결 3: 탈것. 길게 흐르는 소리.
  function vehicle(p,dt){
    const k=p.kind,sp=clamp(p.speed/80,0,1),run=p.stopped?.4:1;
    bed=swap(bed,[k,v.root,v.scale.name,v.ii,semi].join(),({out,osc,lfo,filter,hiss,gain})=>{
      if(k==='subway'){           // 낮고 깊은 울림과 일정한 맥박
        const am=gain(.55),f=filter('lowpass',260,3,am);am.connect(out);
        const mix=gain(.16);mix.connect(f);for(const r of [.25,.2515,.5])osc('sawtooth',hz(0,0)*r,mix);
        const pulse=lfo(1.3,.45,am.gain),wind=gain(.25);hiss(wind);wind.connect(f);
        return {pulse,f};
      }
      const f=filter('lowpass',900,.7,out);
      if(k==='car'){              // 넓고 매끄럽게
        [[0,0,-.8],[2,0,.8],[4,0,0],[0,1,-.4],[2,1,.4]].forEach(([deg,oct,pos],i)=>{
          const p2=ctx.createStereoPanner();p2.pan.value=pos;p2.connect(f);
          const g=gain(.075);g.connect(p2);const o=osc('triangle',hz(deg,oct),g);lfo(.05+.02*i,4,o.detune);
        });
      }else{                      // 산악도로: 좌우로 흐른다
        const p2=ctx.createStereoPanner();p2.connect(f);lfo(.17,.95,p2.pan);
        for(const [deg,oct] of [[0,0],[3,0],[1,1]]){const g=gain(.11);g.connect(p2);const o=osc('sawtooth',hz(deg,oct),g);lfo(.17,30,o.detune)}
      }
      const wind=gain(0),band=filter('bandpass',700,.8,wind);hiss(band);wind.connect(out);
      return {f,wind,band};
    });
    const level=(k==='subway'?.55:k==='car'?.8:.65)*(p.stopped?.4:1);
    bed.out.gain.setTargetAtTime(level,now,2);
    if(k==='subway'){
      bed.set.pulse.frequency.setTargetAtTime(p.stopped?.45:1.1+1.6*sp,now,2);
      bed.set.f.frequency.setTargetAtTime(p.stopped?150:220+260*sp,now,3);
    }else{
      bed.set.f.frequency.setTargetAtTime(p.stopped?400:700+3600*sp+(k==='mountain'?p.climb*8:0),now,3);
      bed.set.wind.gain.setTargetAtTime(p.stopped?0:.05+.3*sp,now,3);
      bed.set.band.frequency.setTargetAtTime(500+1800*sp,now,3);
    }
    if(k==='mountain'){
      // 오르내림을 따라 음이 오르고 내리는 굽이진 가락
      if(!due('lead',dt,()=>(1.1-.5*sp)/run))return;
      arp++;const wave=[0,1,2,3,4,3,2,1][arp%8],lift=Math.round(clamp(p.climb/10,0,7)),f=hz(wave+v.motif[0],1);
      semi+=lift;note(hz(wave+v.motif[0],1),{dur:1.8,level:.12,bend:wave<3?1.06:.95,pos:Math.sin(arp*.8)*.95,attack:.12});semi-=lift;
      answer(p,f,.6,1.4);
    }else{
      if(!due('lead',dt,()=>(k==='subway'?6.5-2*sp:4-2.2*sp)/run))return;
      const f=hz(v.motif[step++%v.motif.length],k==='subway'?-1:1);
      note(f,{dur:k==='subway'?4:3,level:k==='subway'?.2:.11,attack:.8,bend:k==='car'?hz(v.motif[step%v.motif.length],1)/f:1});
      answer(p,f,1.6,2.5);
    }
  }
  // ── 결 4: 쉼. 10초는 여운만, 그 뒤 긴 음 하나, 5분이면 서서히 무음.
  function rest(p,dt){
    const t=p.restFor,fade=clamp((330-t)/30,0,1);
    bed=swap(bed,t>=10&&fade>0?['rest',v.root,v.ii,semi].join():null,({out,osc,lfo,gain})=>{
      const g=gain(.014);g.connect(out);const o=osc(v.inst.wave==='sine'?'sine':'triangle',hz(0,-1),g);lfo(.08,.008,g.gain);
      osc('sine',hz(0,0)*1.003,g);
    });
    bed?.out.gain.setTargetAtTime(fade,now,3);
    if(t<10||fade<=0)return;
    if(due('rest',dt,()=>9+6*rand()))note(hz(v.motif[step++%v.motif.length],0),{dur:3,level:.07*fade,attack:.05});
    if(p.level>=3&&due('secret',dt,()=>14+8*rand()))hidden(.6*fade);
  }
  // 레벨 3: 먼 배경
  function distance(p,dt){
    const on=p.level>=3&&(p.mode==='feet'||p.mode==='vehicle');
    far=swap(far,on?['far',v.root,v.scale.name,semi].join():null,({out,osc,lfo,filter,gain})=>{
      const f=filter('lowpass',1100,.5,out);
      [0,2,4].forEach((d,i)=>{const g=gain(.035);g.connect(f);const o=osc('triangle',hz(d,1),g);lfo(.06+.025*i,.03,g.gain);lfo(.1,6,o.detune)});
    });
    far?.out.gain.setTargetAtTime(1,now,3);
    if(on&&due('far',dt,()=>5+4*rand()))note(hz(v.motif[1],2),{dur:4,level:.05,inst:INSTRUMENTS[1]});
  }
  // 레벨 4: 숨은 소리
  function hidden(scale){
    const base=v.motif[2];
    for(let i=0;i<6;i++)note(hz(base+i,3),{at:i*.11,dur:.9,level:.11*scale,pos:-.9+i*.36,inst:INSTRUMENTS[4]});
    note(hz(base,0),{at:.4,dur:3.5,level:.08*scale,bend:1.335,attack:1.4,inst:INSTRUMENTS[3]});
  }

  return {
    // p={mode:'feet'|'spot'|'vehicle'|'rest',kind,speed,climb,stopped,restFor,alt,level,place}
    tick(t,dt,p){
      now=t;
      const a=ALT[p.alt]||ALT['지상'];
      semi=a.semi;v=voiceOf(p.place);
      wet.gain.setTargetAtTime(a.wet,now,1.5);air.frequency.setTargetAtTime(a.tone,now,1.5);
      if(p.mode!==mode){
        if(mode==='vehicle'||mode==='rest'){bed?.stop();bed=null}
        mode=p.mode;wait={};
      }
      if(p.mode==='feet')feet(p,dt);
      else if(p.mode==='spot')spot(p,dt);
      else if(p.mode==='vehicle')vehicle(p,dt);
      else rest(p,dt);
      distance(p,dt);
      if(p.level>=4&&(p.mode==='feet'||p.mode==='vehicle')&&due('hidden',dt,()=>4.5+3*rand()))hidden(1);
    },
    // 새 골목: 처음 온 곳은 반짝임
    arrive(t,fresh){now=t;if(mode!=='feet')return;step=0;
      if(fresh)[0,2,4,7].forEach((d,i)=>note(hz(d,2),{at:i*.12,dur:1.4,level:.07}));},
    levelUp(t){now=t;[0,1,2,3,5].forEach((d,i)=>note(hz(d,1),{at:i*.16,dur:1.8,level:.14}));},
  };
}
const api={create,voiceOf,INSTRUMENTS,SCALES};
if(typeof module!=='undefined')module.exports=api;else window.Synth=api;
})();
