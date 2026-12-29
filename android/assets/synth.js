// 체계 두 가지: tidy(정돈한 음: 일정한 박자, 다듬은 가락)와 texture(질감 중심: 바람·물결·울림이 흐르고 음은 신호일 때만).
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
// 악기 네 가지: partial=[배음비, 크기, 길이비]. 빠르게 이어져도 부딪히지 않게 정수 배음만 쓴다.
const INSTRUMENTS=[
  {name:'칼림바',wave:'triangle',partial:[[1,1,1],[4,.12,.15]],attack:.006},
  {name:'나무건반',wave:'sine',partial:[[1,1,.7],[4,.25,.12]],attack:.005},
  {name:'부드러운 종',wave:'sine',partial:[[1,.8,1.4],[2,.25,.9],[3,.1,.5]],attack:.006},
  {name:'피리',wave:'sine',partial:[[1,.9,1],[2,.1,.8]],attack:.03,vibrato:.004},
];
const PHRASES=[
  [0,1,2,-1,4,2,1,-1],[0,2,4,-1,3,2,0,-1],[4,3,2,-1,1,2,0,-1],
  [2,4,3,-1,2,0,1,-1],[0,-1,2,4,-1,3,2,-1],[0,2,3,2,4,-1,2,-1],
];
const TEXTURES=['바람','물결','나뭇잎','울림','나무결'];
const ALT={'지하':{semi:-5,wet:1,tone:1300},'지상':{semi:0,wet:.3,tone:11000},'산':{semi:5,wet:.65,tone:14000},'빌딩':{semi:7,wet:.55,tone:5000}};

// 타일 번호에서 음계·악기·가락·결을 정한다. 이웃 타일은 항상 다르다.
function voiceOf(place){
  const p=place||{region:{col:0,row:0},town:{col:0,row:0},alley:{col:0,row:0}};
  const si=mod(p.region.col+3*p.region.row,SCALES.length),ii=mod(p.town.col+2*p.town.row,INSTRUMENTS.length);
  const ti=mod(p.town.col+2*p.town.row,TEXTURES.length),h=hash('a'+p.alley.row+':'+p.alley.col);
  const motif=PHRASES[h%PHRASES.length],shade=((h>>>8)%100)/100;      // shade: 골목마다 결의 색을 조금 바꾼다
  return {scale:SCALES[si],root:ROOTS[si],inst:INSTRUMENTS[ii],ii,motif,ti,texture:TEXTURES[ti],shade};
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

  const white=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
  {const d=white.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=rand()*2-1}
  let v=voiceOf(null),semi=0,now=0,bed=null,far=null,wait={},step=0,mode='',style='tidy',grid={},counts={},side=1;
  const hz=(degree,octave=0)=>{
    const s=v.scale.steps,n=s.length;
    return v.root*Math.pow(2,(s[mod(degree,n)]+12*(Math.floor(degree/n)+octave)+semi)/12);
  };
  const pan=x=>{const p=ctx.createStereoPanner();p.pan.value=x;p.connect(bus);return p};
  // 지역 악기로 한 음. at은 지금부터의 초.
  function note(freq,{at=0,dur=1,level=.15,bend=1,pos=(side=-side)*.3,inst=v.inst,attack}={}){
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
    const set=build({out,osc,lfo,filter,hiss,gain,nodes:n=>nodes.push(n)})||{};
    return {key,out,set,stop(fade=1.2){out.gain.setTargetAtTime(0,now,fade);nodes.forEach(n=>n.stop(now+fade*6))}};
  }
  const swap=(old,key,build)=>{if(old&&old.key===key)return old;old?.stop();return key?sustain(key,build):null};
  const due=(name,dt,gapFn)=>{
    wait[name]=(wait[name]??rand()*.4)-dt;
    if(wait[name]>0)return false;
    wait[name]=gapFn();return true;
  };

  // 일정한 박자: 이름마다 다음 박의 시각을 들고, 곧 올 박을 정확한 시각에 예약한다. 걸음에는 맞추지 않는다.
  function beats(name,period,fn){
    if(grid[name]===undefined||grid[name]<now-.5){grid[name]=now+.1;counts[name]=0}
    while(grid[name]<now+.2){fn(Math.max(0,grid[name]-now-.05),counts[name]++);grid[name]+=period}
  }
  // 마디의 n번째 박에 낼 음. 두 마디마다 마지막 음은 으뜸음으로 맺는다.
  function phrase(n){
    const slot=n%8,d=v.motif[slot];
    if(d<0)return null;
    const last=v.motif.reduce((a,x,i)=>x<0?a:i,0);
    return Math.floor(n/8)%2===1&&slot===last?0:d;
  }
  // ── 결 1: 내 발. 속도에 따라 빠르기 단계만 달라진다.
  function feet(p){
    const k=p.kind,climb=k==='hike'?Math.round(clamp(p.climb/5,0,7)):0;
    const period=k==='run'?(p.speed<9?.34:p.speed<12?.3:.27):k==='hike'?.9:(p.speed<3.5?.72:p.speed<5.5?.6:.5);
    beats('feet',period,(at,n)=>{
      const degree=phrase(n);
      semi+=climb;
      if(n%8===0&&k!=='walk')note(hz(0,-1),{at,dur:k==='run'?period*3:2.4,level:k==='run'?.14:.2,pos:0,inst:INSTRUMENTS[1]});
      if(degree!==null){
        if(k==='run')note(hz(degree,1),{at,dur:period*1.4,level:n%4===0?.24:.17});
        else if(k==='hike'){note(hz(degree,-1),{at,dur:1.8,level:.3});note(hz(degree+2,-1),{at,dur:1.4,level:.09})}
        else note(hz(degree,0),{at,dur:1.1,level:n%4===0?.32:.24});
        answer(p,n,degree,at+period*2,k);
      }
      semi-=climb;
    });
  }
  // 레벨 2: 화답. 마디의 첫 음과 다섯째 음을 두 박 뒤에 한 옥타브 위에서 되받는다.
  function answer(p,n,degree,at,k){
    if(p.level<2||n%4!==0)return;
    note(hz(degree,k==='run'?2:1),{at,dur:1,level:.13,pos:side*.8,inst:INSTRUMENTS[(v.ii+2)%INSTRUMENTS.length]});
  }
  // ── 결 2: 제자리. 같은 두 음이 나아가지 않고 맴돈다.
  function spot(){
    beats('spot',.6,(at,n)=>note(hz(n%2?2:0,0),{at,dur:.7,level:.18,pos:n%2?.3:-.3}));
  }
  // ── 결 3: 탈것. 길게 흐르는 소리.
  function vehicle(p){
    const k=p.kind,sp=clamp(p.speed/80,0,1);
    bed=swap(bed,[k,v.root,v.scale.name,semi].join(),({out,osc,lfo,filter,hiss,gain})=>{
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
          const g=gain(.075);g.connect(p2);const o=osc('triangle',hz(deg,oct),g);lfo(.05+.02*i,3,o.detune);
        });
      }else{                      // 산악도로: 좌우로 흐른다
        const p2=ctx.createStereoPanner();p2.connect(f);lfo(.17,.95,p2.pan);
        for(const [deg,oct] of [[0,0],[3,0],[0,1]]){const g=gain(.11);g.connect(p2);const o=osc('sawtooth',hz(deg,oct),g);lfo(.17,12,o.detune)}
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
    if(p.stopped)return;
    if(k==='mountain'){           // 오르내림을 따라 음이 오르고 내리는 굽이진 가락
      const lift=Math.round(clamp(p.climb/10,0,7));
      beats('lead',.8,(at,n)=>{
        const wave=[0,1,2,3,4,3,2,1][n%8];
        semi+=lift;note(hz(wave,1),{at,dur:1.8,level:.12,pos:Math.sin(n*.8)*.95,attack:.12});semi-=lift;
        answer(p,n,wave,at+1.6,k);
      });
    }else{
      beats('lead',k==='subway'?3:2,(at,n)=>{
        const degree=phrase(n);if(degree===null)return;
        note(hz(degree,k==='subway'?-1:1),{at,dur:k==='subway'?3.5:2.6,level:k==='subway'?.2:.11,attack:.6});
        answer(p,n,degree,at+1,k);
      });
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
    if(style==='tidy'&&due('rest',dt,()=>12))note(hz([0,2,4,2][step++%4],0),{dur:3,level:.07*fade,attack:.05});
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
    if(on&&due('far',dt,()=>7))note(hz(2,2),{dur:4,level:.05,inst:INSTRUMENTS[2]});
  }
  // 레벨 4: 숨은 소리
  function hidden(scale){
    for(let i=0;i<6;i++)note(hz(i,3),{at:i*.11,dur:.9,level:.09*scale,pos:-.9+i*.36,inst:INSTRUMENTS[2]});
    note(hz(0,0),{at:.4,dur:3.5,level:.08*scale,attack:1.4,inst:INSTRUMENTS[3]});
  }

  // ══ 질감 체계: 가락 없이 바람·물결·결이 흐른다. 빠를수록 흐름이 빠르고 거세진다.
  // 짧은 알갱이 하나 (음이 아니라 거른 잡음)
  function grain(freq,{at=0,dur=.08,level=.1,q=4,pos=rand()*1.6-.8,type='bandpass'}={}){
    const t=now+.05+at,src=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain(),out=pan(pos);
    src.buffer=white;f.type=type;f.frequency.value=freq;f.Q.value=q;
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(level,t+Math.min(.02,dur/3));g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    src.connect(f).connect(g).connect(out);src.start(t,rand()*1.5,dur+.05);
  }
  // 흐르는 바탕: 결(ti)마다 색이 다르다. sway는 밀려왔다 빠지는 빠르기.
  function flow(key){
    bed=swap(bed,key,({out,osc,lfo,filter,hiss,gain,nodes})=>{
      const am=gain(.7);am.connect(out);
      const sway=lfo(.2,.3,am.gain);
      const wander=ctx.createStereoPanner();wander.connect(am);const drift=lfo(.07,.6,wander.pan);
      const ti=v.ti,f=filter(ti===2?'highpass':ti===1||ti===4?'lowpass':'bandpass',500,ti===0?2.5:.7,wander);
      const g=gain([3.2,.8,.16,.35,.6][ti]);g.connect(f);
      if(ti===2){const s=ctx.createBufferSource();s.buffer=white;s.loop=true;s.connect(g);s.start(now);nodes(s)}else hiss(g);   // 나뭇잎은 높은 소리가 필요해 흰 잡음
      const rings=[];
      if(ti===3)for(const [deg,oct] of [[0,0],[0,1],[3,0]]){     // 울림: 지역 음계의 바탕음에 맞춘 공명
        const r=filter('bandpass',hz(deg,oct),60,gain(1)),boost=gain(5);const src=gain(1);src.connect(r);hiss(src);
        r.disconnect();r.connect(boost).connect(am);rings.push(r);
      }
      const rumble=gain(0),low=filter('lowpass',120,4,rumble);hiss(low);rumble.connect(out);
      return {f,sway,drift,rumble};
    });
  }
  // 결의 중심 주파수
  const colour=()=>[hz(0,2),350,2200,hz(0,1)*2,220][v.ti]*(.75+.5*v.shade);
  function shape({level,bright,sway,rumble=0,drift=.07}){
    bed.out.gain.setTargetAtTime(level,now,1.2);
    bed.set.f.frequency.setTargetAtTime(colour()*bright,now,1.5);
    bed.set.sway.frequency.setTargetAtTime(sway,now,1.5);
    bed.set.drift.frequency.setTargetAtTime(drift,now,1.5);
    bed.set.rumble.gain.setTargetAtTime(rumble,now,2);
  }
  // 물방울: 음높이가 미끄러져 올라가 가락으로 들리지 않는다
  function drop(freq,at=0,level=.12){
    const t=now+.05+at,o=ctx.createOscillator(),g=ctx.createGain(),out=pan(rand()*1.6-.8);
    o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(freq*1.8,t+.09);
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(level,t+.006);g.gain.exponentialRampToValueAtTime(.0001,t+.16);
    o.connect(g).connect(out);o.start(t);o.stop(t+.2);
  }
  // 레벨 2: 결 사이에 되받는 물방울 같은 알갱이
  const echo=(p,freq)=>{if(p.level>=2&&rand()<.35)drop(clamp(freq,500,2400),.18,.13)};
  const grains=[   // 결마다 알갱이의 높이, 길이, 날카로움
    {f:900,dur:.35,q:3},{f:450,dur:.22,q:6},{f:3800,dur:.05,q:2},{f:1400,dur:.18,q:25},{f:700,dur:.07,q:12}];
  function sprinkle(p,dt,rate,pitch,level){
    if(rate<=0||!due('grain',dt,()=>(.4+1.2*rand())/rate))return;
    const g=grains[v.ti],f=g.f*pitch*(.7+.6*rand());
    grain(f,{dur:g.dur,q:g.q,level:level*[.5,.6,.35,1,.9][v.ti]});echo(p,f);
  }
  function textureFeet(p,dt){
    const k=p.kind,sp=clamp(p.speed/12,0,1),climb=clamp(p.climb/60,0,1);
    flow(['flow',v.ti,v.root,v.scale.name,semi].join());
    if(k==='run'){shape({level:.75+.25*sp,bright:1.8+.5*sp,sway:1.6+sp,drift:.4});sprinkle(p,dt,5+6*sp,1.3,.5)}
    else if(k==='hike'){shape({level:.6,bright:.55+.5*climb,sway:.15,rumble:.55});sprinkle(p,dt,1.2,.55+.3*climb,.7)}
    else{shape({level:.45+.3*sp,bright:.8+.6*sp,sway:.25+.6*sp});sprinkle(p,dt,.8+4*sp,1,.4)}
  }
  function textureSpot(p,dt){          // 맴돎: 좌우로 빙빙 돌기만 한다
    flow(['flow',v.ti,v.root,v.scale.name,semi].join());
    shape({level:.45,bright:1,sway:.9,drift:.9});
  }
  function textureVehicle(p,dt){
    const k=p.kind,sp=clamp(p.speed/80,0,1),still=p.stopped;
    flow(['flow',v.ti,v.root,v.scale.name,semi].join());
    if(k==='subway')shape({level:still?.25:.45,bright:still?.3:.45+.3*sp,sway:still?.3:1.1+1.6*sp,rumble:still?.25:.5+.3*sp});
    else if(k==='car')shape({level:still?.3:.7+.3*sp,bright:still?.6:1+1.4*sp,sway:still?.1:.12,drift:.04,rumble:still?.05:.2*sp});
    else{shape({level:still?.3:.7,bright:.8+sp+clamp(p.climb/80,0,1),sway:.45,drift:.22,rumble:.15});if(!still)sprinkle(p,dt,.6,.8,.35)}
  }
  function textureDistance(p,dt){      // 레벨 3: 멀리서 일렁이는 바람
    if(p.level>=3&&(p.mode==='feet'||p.mode==='vehicle')&&due('swell',dt,()=>6+4*rand()))
      grain(hz(0,1),{dur:4,level:2.5,q:6,pos:side=-side});
  }
  function textureHidden(){            // 레벨 4: 반짝이며 지나가는 알갱이들
    for(let i=0;i<10;i++)drop(900+i*190,i*.08,.09);
  }

  return {
    // p={style:'tidy'|'texture',mode:'feet'|'spot'|'vehicle'|'rest',kind,speed,climb,stopped,restFor,alt,level,place}
    tick(t,dt,p){
      now=t;
      const a=ALT[p.alt]||ALT['지상'];
      semi=a.semi;v=voiceOf(p.place);
      wet.gain.setTargetAtTime(a.wet,now,1.5);air.frequency.setTargetAtTime(a.tone,now,1.5);
      const want=p.style==='texture'?'texture':'tidy';
      if(want!==style){          // 체계를 바꾸면 바로 갈아 끼운다
        style=want;bed?.stop(.25);far?.stop(.25);bed=far=null;wait={};grid={};
      }
      if(p.mode!==mode){
        // 질감 체계는 움직임끼리 같은 바탕을 이어 쓴다
        if(mode==='rest'||p.mode==='rest'||(style==='tidy'&&mode==='vehicle')){bed?.stop();bed=null}
        mode=p.mode;wait={};grid={};
      }
      const moving=p.mode==='feet'||p.mode==='vehicle';
      if(style==='texture'){
        if(p.mode==='feet')textureFeet(p,dt);
        else if(p.mode==='spot')textureSpot(p,dt);
        else if(p.mode==='vehicle')textureVehicle(p,dt);
        else rest(p,dt);
        textureDistance(p,dt);
        if(p.level>=4&&moving&&due('hidden',dt,()=>5+3*rand()))textureHidden();
      }else{
        if(p.mode==='feet')feet(p);
        else if(p.mode==='spot')spot();
        else if(p.mode==='vehicle')vehicle(p);
        else rest(p,dt);
        distance(p,dt);
        if(p.level>=4&&moving&&due('hidden',dt,()=>6))hidden(1);
      }
    },
    // 새 골목: 처음 온 곳은 반짝임
    arrive(t,fresh){now=t;if(mode!=='feet')return;step=0;
      if(fresh)[0,2,4,7].forEach((d,i)=>note(hz(d,2),{at:i*.12,dur:1.4,level:.07}));},
    levelUp(t){now=t;[0,1,2,3,5].forEach((d,i)=>note(hz(d,1),{at:i*.16,dur:1.8,level:.14}));},
  };
}
const api={create,voiceOf,INSTRUMENTS,SCALES,TEXTURES};
if(typeof module!=='undefined')module.exports=api;else window.Synth=api;
})();
