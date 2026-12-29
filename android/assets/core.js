// 상태 판정, 지역 타일, 레벨. 화면·소리와 무관해서 Node에서도 시험할 수 있다. 시간은 모두 초, 속도는 km/h.
(function(){
class StepEngine {
  constructor() { this.reset(); }

  reset() {
    this.t = null; this.slow = null; this.a = 0; this.b = 0;
    this.y1 = 0; this.y2 = 0; this.t1 = 0;
    this.env = 0;
    this.buf = [];          // 최근 4초의 [시각, 값]
    this.steps = [];        // 최근 걸음 시각
    this.count = 0;
    this.period = 0;        // 걸음 간격
    this.phase = null;      // 예측 박자의 기준 시각
    this.miss = 0;
    this.corr = 0; this.lag = 0; this.lastCorr = 0;
  }

  // 가속도(중력 포함) 한 개를 넣는다. 걸음이 확정되면 {time, detected}, 아니면 null.
  push(t, x, y, z) {
    const mag = Math.hypot(x, y, z);
    if (this.t !== null && t <= this.t) return null;
    if (this.t === null || t - this.t > 0.5) {
      this.reset(); this.t = t; this.slow = mag; return null;
    }
    const dt = t - this.t; this.t = t;
    const k = tau => 1 - Math.exp(-dt / tau);
    this.slow += (mag - this.slow) * k(0.8);
    this.a += (mag - this.slow - this.a) * k(0.03);
    this.b += (this.a - this.b) * k(0.03);
    const v = this.b;
    this.env = Math.max(v, this.env * Math.exp(-dt / 1.5));

    this.buf.push([t, v]);
    while (this.buf[0][0] < t - 4) this.buf.shift();
    if (t - this.lastCorr > 0.3) { this.lastCorr = t; this.correlate(); }

    let step = null;
    const peak = this.y1 > this.y2 && this.y1 >= v;
    const gap = this.steps.length ? this.t1 - this.steps.at(-1) - 0.03 : 9;
    const rest = Math.max(0.24, 0.6 * Math.max(this.period, this.corr > 0.3 ? this.lag : 0));
    if (peak && this.y1 > Math.max(0.6, 0.42 * this.env) && gap > rest) {
      const time = this.t1 - 0.03;            // 필터가 늦춘 만큼 되돌린다
      this.addStep(time);
      step = { time, detected: t };
    }
    this.y2 = this.y1; this.y1 = v; this.t1 = t;
    if (!this.moving(t)) { this.phase = null; this.period = 0; }
    return step;
  }

  // 신호가 스스로를 얼마나 되풀이하는지로 걸음 간격을 구한다.
  correlate() {
    const n = this.buf.length;
    this.corr = 0;
    if (n < 40) return;
    const t0 = this.buf[0][0], span = this.buf[n - 1][0] - t0, h = 0.02;
    if (span < 1.6) return;
    const s = []; let j = 0;
    for (let q = 0; q <= span; q += h) {
      while (j < n - 2 && this.buf[j + 1][0] - t0 < q) j++;
      const [ta, va] = this.buf[j], [tb, vb] = this.buf[j + 1];
      s.push(va + (vb - va) * Math.min(1, Math.max(0, (q + t0 - ta) / (tb - ta))));
    }
    const m = s.reduce((p, c) => p + c, 0) / s.length;
    const lo = 13, hi = 42, r = [];
    for (let L = lo; L <= hi; L++) {
      let ab = 0, aa = 1e-9, bb = 1e-9;
      for (let i = L; i < s.length; i++) {
        const p = s[i] - m, q = s[i - L] - m; ab += p * q; aa += p * p; bb += q * q;
      }
      r[L] = ab / Math.sqrt(aa * bb);
    }
    const tops = [];
    for (let L = lo + 1; L < hi; L++) if (r[L] > r[L - 1] && r[L] >= r[L + 1]) tops.push(L);
    if (!tops.length) return;
    const max = Math.max(...tops.map(L => r[L]));
    const L = tops.find(q => r[q] > 0.6 * max);
    const den = r[L - 1] - 2 * r[L] + r[L + 1];
    this.corr = r[L];
    this.lag = (L + (den ? 0.5 * (r[L - 1] - r[L + 1]) / den : 0)) * h;
  }

  addStep(time) {
    this.count++;
    this.steps.push(time);
    if (this.steps.length > 8) this.steps.shift();
    const g = this.steps.slice(1).map((s, i) => s - this.steps[i]).filter(q => q < 0.95).slice(-4);
    if (g.length < 2) return;
    const med = [...g].sort((p, q) => p - q);
    const mid = (med[(g.length - 1) >> 1] + med[g.length >> 1]) / 2;
    const known = this.buf.at(-1)[0] - this.buf[0][0] > 2.5;   // 되풀이를 판단할 만큼 모였는지
    const steady = med.at(-1) - med[0] < 0.25 * mid && (!known || this.corr > 0.2);
    const agree = this.corr > 0.3 && Math.abs(this.lag - mid) < 0.18 * mid;
    if (!steady && !(this.corr > 0.3)) return;
    this.period = agree ? 0.5 * (this.lag + mid) : steady ? mid : this.lag;

    if (this.phase === null) { this.phase = time; this.miss = 0; return; }
    const beats = Math.round((time - this.phase) / this.period);
    const err = time - this.phase - beats * this.period;
    if (Math.abs(err) < 0.28 * this.period) {
      this.phase += beats * this.period + 0.5 * err; this.miss = 0;
    } else if (++this.miss > 1) { this.phase = time; this.miss = 0; }
  }

  moving(t) {
    return this.steps.length > 2 && t - this.steps.at(-1) < Math.max(0.75, 1.7 * (this.period || 0.5));
  }
  spm() { return this.period ? 60 / this.period : 0; }

  // after보다 늦은 첫 예측 걸음
  next(after) {
    if (this.phase === null || !this.period) return null;
    return this.phase + Math.max(1, Math.ceil((after - this.phase) / this.period)) * this.period;
  }
}

// ── 바꾸기 쉬운 값
const RULE={
  stepShake:.8, stepHold:2, carryShake:1, carryFrom:2.5, carryTo:10, rideSpeed:8, rideFast:21, rideHold:8, leaveWalk:20, leaveStill:600,
  spotAfter:10, runSpm:140, runSpeed:9, hikeClimb:15, hikeKeep:6,
  trem:.3, stopBelow:.058, goAbove:.08, stopHold:6, climbJump:12, climbBlock:60, subwayAfter:40, roadAfter:30, roadMove:15, mountainClimb:25, mountainTurn:270, subwaySpeed:35,
};
// 레벨은 사용자 하나. 앱이 도는 동안은 늘 경험치가 쌓이고, 행동에 따라 빠르기만 다르다 (1분당, 임시 값).
const RATE={rest:.2,spot:3,vehicle:5,walk:10,run:20,hike:10};
const CLIMB_XP=1;                 // 하이킹에서 1m 오를 때마다
const PLACE_XP=5;                 // 내 발로 처음 가는 골목
const TIERS=[1,3,6,10];           // 이 레벨에서 소리가 한 단계씩 열린다
const levelOf=xp=>Math.floor((1+Math.sqrt(1+8*xp/100))/2);   // 다음 레벨까지 지금 레벨×100
const startOf=level=>50*level*(level-1);

const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const meters=(a,b)=>Math.hypot((a.lat-b.lat)*111320,(a.lon-b.lon)*111320*Math.cos(a.lat*Math.PI/180));
const NAMES={walk:'걷기',run:'달리기',hike:'하이킹',subway:'지하철',car:'자동차',mountain:'산악도로',spot:'제자리',rest:'쉼'};

class Classifier{
  constructor(t=0){
    this.engine=new StepEngine();this.samples=[];this.lastData=-1e9;this.began=t;this.shake=0;this.tremor=0;this.stepAt=-1e9;this.stepRun=0;this.gapRun=0;this.spm=0;this.under=false;this.sky=0;
    this.sky2=null;this.walked=0;this.climbs=[];this.footPrev=null;this.offFoot=0;
    this.rawAlts=[];this.liftAt=-1e9;this.shaky=.15;this.quiet=0;this.parked=false;
    this.fixAt=-1e9;this.acc=null;this.gps=0;this.gpsAt=-1e9;this.goodAt=-1e9;this.goodRun=0;this.movedAt=-1e9;
    this.trail=[];this.farPos=null;this.good=null;this.jump=null;this.movingAt=-1e9;this.est=0;this.estAt=-1e9;
    this.riding=false;this.fast=0;this.walkFor=0;this.stillFor=0;this.why='';
    this.alts=[];this.path=[];this.altFix=null;this.altOkAt=t;this.sharp=0;this.altBase=[];this.level='지상';this.cand='';this.candFor=0;
    this.kind=null;this.state='rest';this.restSince=t-60;this.lowFor=0;this.feet='walk';this.feetFor=0;this.prev=t;this.speed=0;
  }
  accel(t,x,y,z){
    this.lastData=t;this.samples.push([t,Math.hypot(x,y,z)]);
    this.engine.push(t,x,y,z);
  }
  fix(t,c){
    const {latitude:lat,longitude:lon,accuracy,speed:v,altitude,altitudeAccuracy}=c;
    const own=typeof v==='number'&&v>=0;
    this.fixAt=t;this.acc=accuracy;
    if(own&&accuracy<=30){this.gps=v*3.6;this.gpsAt=t;if(v>3)this.movingAt=t}
    // 지하철 판별용: 속도가 함께 오는 정확한 위치(goodAt)와, 그중 실제로 달리는 것이 이어진 구간(goodRun~movedAt)
    if(own&&accuracy<=25){
      this.goodAt=t;
      if(v*3.6>=RULE.roadMove){if(t-this.movedAt>10)this.goodRun=t;this.movedAt=t}
    }
    // 드문 위치에서의 속도 추정. 오차만큼 빼서 낮춰 잡는다.
    let far=0;this.trail=this.trail.filter(q=>t-q.t<=120);
    if(accuracy<=1500){
      for(const q of this.trail){
        if(t-q.t<10)continue;
        const sure=meters({lat,lon},q)-Math.max(accuracy,q.accuracy);
        if(!(own&&accuracy<=30)&&sure>100&&sure/(t-q.t)<90)far=Math.max(far,sure/(t-q.t));
      }
      this.trail.push({lat,lon,accuracy,t});
    }
    if(far>5&&!(this.engine.spm()>130&&this.shake>3)){
      if(!this.farPos||t-this.farPos.t>90)this.farPos={lat,lon,t};
      else if(!this.riding&&meters({lat,lon},this.farPos)>150)this.ride(true,'이동 거리');
      this.movingAt=t;this.est=far*3.6;this.estAt=t;
    }
    // 위치가 한 번에 멀리 건너뛰고 연달아 확인되면 그동안 타고 온 것으로 본다
    if(accuracy<=50){
      const d=this.good?meters({lat,lon},this.good):0;
      if(d>400&&t-this.good.t<900&&(this.jump||d/(t-this.good.t)>5)){
        if(!this.jump){this.jump={hits:0,t,speed:d/(t-this.good.t)*3.6,d}}
        else if(t-this.jump.t>=3&&++this.jump.hits>=(this.jump.d>800?1:2)){
          if(!this.riding&&!(this.engine.spm()>80&&this.shake>1.2))this.ride(true,'위치 건너뜀 '+(this.jump.d/1000).toFixed(1)+'km');
          this.movingAt=t;this.est=clamp(this.jump.speed,15,80);this.estAt=t;
          this.good={lat,lon,t};this.jump=null;
          this.trail=[{lat,lon,accuracy,t}];this.farPos=null;   // 건너뛰기 전 위치로 속도를 다시 재지 않는다
        }
      }else{this.good={lat,lon,t};this.jump=null}
    }
    // 방향 (산악도로): 30m 이상 옮길 때마다
    if(accuracy<=25){
      const last=this.path.at(-1);
      if(!last||meters({lat,lon},last)>=30){
        const dir=last?Math.atan2((lon-last.lon)*Math.cos(lat*Math.PI/180),lat-last.lat)*180/Math.PI:null;
        this.path.push({lat,lon,t,dir});
      }
    }
    // 고도. 브라우저·안드로이드 값은 타원체 기준이라 국내에서는 대략 25m 크게 나온다
    const h=typeof altitude==='number'?altitude-25:null;
    this.altFix=h!==null&&(altitudeAccuracy??99)<=30?{h,t,lat,lon}:null;
    // 걸어서는 낼 수 없는 빠르기로 높이가 바뀌면 승강기거나 늦게 따라온 값이다
    if(h!==null&&altitudeAccuracy<=10){
      this.rawAlts=this.rawAlts.filter(q=>t-q.t<=15);
      if(this.rawAlts.some(q=>Math.abs(h-q.h)>RULE.climbJump))this.liftAt=t;
      this.rawAlts.push({h,t});
    }
    if(h!==null&&altitudeAccuracy<=8){
      const last=this.alts.at(-1);
      const smooth=last&&t-last.t<30?last.h+(h-last.h)*.2:h;
      this.alts.push({h:smooth,t});
      if(own&&accuracy<=20&&!this.under)this.sky2={h:smooth,t};
    }
    this.sharp=accuracy<=10?this.sharp+1:0;
    this.sky=own&&accuracy<=15?this.sky+1:0;
    if(this.altFix||this.sharp>=3||(this.level==='지상'&&accuracy<=10)||(h!==null&&altitudeAccuracy<=60&&accuracy<=30))this.altOkAt=t;
  }
  ride(v,why){
    this.riding=v;this.fast=this.walkFor=this.stillFor=this.quiet=0;this.parked=false;this.shaky=.15;this.why=why||'';
    if(v)this.kind=null;
  }
  climb(t){
    this.alts=this.alts.filter(q=>t-q.t<=180);
    if(this.alts.length<2)return 0;
    const hs=this.alts.map(q=>q.h);return Math.max(...hs)-Math.min(...hs);
  }
  // 하이킹용 높이: 하늘이 보이는 곳에서 걷는 동안의 변화만 더한다. 서 있거나 승강기·에스컬레이터로 옮긴 높이는 뺀다.
  walkClimb(t,onFoot){
    const a=this.sky2,p=this.footPrev;
    if(t-this.liftAt<RULE.climbBlock){this.climbs=[];this.footPrev=null;return {rise:0,range:0}}
    if(onFoot&&a&&t-a.t<3){
      if(p&&a.t-p.t<15)this.walked+=a.h-p.h;
      this.footPrev=a;
      this.climbs=this.climbs.filter(q=>t-q.t<=180);
      if(!this.climbs.length||t-this.climbs.at(-1).t>=1)this.climbs.push({h:this.walked,t});
    }else if(!onFoot)this.footPrev=null;
    this.climbs=this.climbs.filter(q=>t-q.t<=180);
    if(!this.climbs.length)return {rise:0,range:0};
    const hs=this.climbs.map(q=>q.h),low=Math.min(...hs);
    return {rise:this.walked-low,range:Math.max(...hs)-low};
  }
  turn(t){
    this.path=this.path.filter(q=>t-q.t<=180);
    let sum=0;
    for(let i=2;i<this.path.length;i++){
      const a=this.path[i-1].dir,b=this.path[i].dir;
      if(a!==null&&b!==null){const d=Math.abs(((b-a+540)%360)-180);if(d<120)sum+=d}
    }
    return sum;
  }
  altitude(t,dt){
    let g='지상';
    const a=this.altFix;
    if(this.acc===null)g='지상';
    else if(this.acc>=300||t-this.fixAt>30)g='지하';
    else if(!a||t-a.t>30)g=t-this.gpsAt<60&&this.gps>14?'지상':t-this.altOkAt>45?'지하':'지상';
    else if(a.h>200)g='산';
    else{
      this.altBase=this.altBase.filter(q=>t-q.t<300);
      if(!this.altBase.length||a.t>this.altBase.at(-1).t+5)this.altBase.push({...a});
      const near=this.altBase.filter(q=>meters(q,a)<60);
      if(!this.riding&&near.length&&a.h-Math.min(...near.map(q=>q.h))>(this.level==='빌딩'?8:15))g='빌딩';
    }
    // 지하철 안과 역에서는 위치 오차와 고도 값이 좋아 보여도 믿지 않는다.
    // 오차 10m 이하가 3번, 또는 GPS 속도가 있는 오차 15m 이하가 5번 이어져야 지상으로 본다.
    if(this.riding&&this.kind==='subway'){g='지하';this.under=true;this.sharp=this.sky=0}
    else if(g==='지하')this.under=true;
    else if(this.under){if(this.sharp>=3||this.sky>=5)this.under=false;else g='지하'}
    if(g!==this.cand){this.cand=g;this.candFor=0}else this.candFor+=dt;
    if(g!==this.level&&this.candFor>8)this.level=g;
  }
  update(t){
    const dt=clamp(t-this.prev,0,1);this.prev=t;
    while(this.samples.length&&this.samples[0][0]<t-2)this.samples.shift();
    const silent=t-Math.max(this.lastData,this.began),lost=silent>4;
    if(this.samples.length>10){
      const m=this.samples.reduce((s,q)=>s+q[1],0)/this.samples.length;
      this.shake=Math.sqrt(this.samples.reduce((s,q)=>s+(q[1]-m)**2,0)/this.samples.length);
    }else if(lost)this.shake=0;
    // 떨림: 바로 앞 값과의 차이. 열차의 잔진동을 보려고 기록에만 남긴다.
    this.tremor=this.samples.length>10?Math.sqrt(this.samples.reduce((s,q,i)=>i?s+(q[1]-this.samples[i-1][1])**2:0,0)/(this.samples.length-1)):0;
    const fresh=t-this.gpsAt<6,gps=fresh?this.gps:null;
    const stepping=!lost&&this.engine.moving(t)&&this.engine.period>0&&this.shake>RULE.stepShake;
    if(stepping){this.stepRun+=dt;this.gapRun=0}
    else if((this.gapRun+=dt)>.6)this.stepRun=0;
    // 이미 걷는 중이면 바로 이어 간다
    if(stepping&&(this.stepRun>=RULE.stepHold||t-this.stepAt<1.5)){this.stepAt=t;this.spm=this.engine.spm()}
    // 이미 걷는 중이면, 걸음이 잠깐 안 잡혀도 GPS가 걷는 속도이고 흔들리는 동안은 걷기를 이어 간다.
    // 새로 걷기를 시작하게 하지는 않고, 멈춰서 흔들림이 줄면 바로 놓는다.
    else if(!lost&&t-this.stepAt<1.5&&this.shake>RULE.carryShake&&gps!==null&&gps>=RULE.carryFrom&&gps<RULE.carryTo&&this.acc<=25)this.stepAt=t;
    const onFoot=t-this.stepAt<1.5;
    const spm=onFoot?this.spm:0;
    // 타기 시작과 내리기
    const fast=gps!==null&&(gps>RULE.rideFast||(gps>=RULE.rideSpeed&&!onFoot));
    this.fast=fast?this.fast+dt:0;
    if(!this.riding&&this.fast>RULE.rideHold)this.ride(true,'GPS 속도 '+Math.round(gps)+'km/h');
    if(this.riding){
      const slow=gps!==null&&gps<8&&this.acc<=20;     // 하늘 아래에서 걷는 속도
      this.walkFor=spm>80&&this.shake>1.2&&(slow||(gps===null&&t-this.movingAt>30))?this.walkFor+dt:0;
      if(this.walkFor>(slow?10:RULE.leaveWalk))this.ride(false,'다시 걷기');
      this.stillFor=!lost&&this.shake<.08&&t-this.movingAt>30?this.stillFor+dt:0;
      if(this.stillFor>RULE.leaveStill)this.ride(false,'오래 멈춤');
    }
    this.altitude(t,dt);
    const climb=this.climb(t),up=this.walkClimb(t,onFoot&&!this.riding);
    this.offFoot=onFoot?0:this.offFoot+dt;
    if(this.offFoot>5){this.feet='walk';this.feetFor=0}      // 멈췄다 다시 걸으면 걷기부터
    let state,kind=null,stopped=false,speed=0,source='없음',why='';
    if(this.riding){
      state='vehicle';
      // 도로: GPS 속도가 달리는 값으로 온다. 서 있는 동안에는 정확한 위치가 이어지면 그대로 둔다.
      const seen=t-this.goodAt<RULE.subwayAfter;
      if(this.kind===null||!['subway','car','mountain'].includes(this.kind))this.kind=t-this.movedAt<RULE.subwayAfter?'car':'subway';
      else if(this.kind==='subway'&&t-this.movedAt<5&&t-this.goodRun>RULE.roadAfter)this.kind='car';
      else if(this.kind!=='subway'&&!seen)this.kind='subway';
      const turn=this.turn(t);
      if(this.kind==='car'&&((climb>=RULE.mountainClimb&&turn>=RULE.mountainTurn)||climb>=60))this.kind='mountain';
      else if(this.kind==='mountain'&&climb<15&&turn<180)this.kind='car';
      kind=this.kind;
      why=kind==='subway'?'정확한 GPS 속도 '+Math.round(Math.min(999,t-this.goodAt))+'초 없음':kind==='car'?'GPS 속도 이어짐':'오르내림 '+Math.round(climb)+'m, 굽이 '+Math.round(turn)+'도';
      if(this.why)why=this.why+', '+why;
      // 달리는지 서 있는지. 센서가 끊기면 달리는 중으로 본다
      // 손에서 폰을 만지는 큰 값은 잘라 내고 몇 초 평균을 본다
      this.shaky+=(Math.min(RULE.trem,lost?RULE.trem:this.tremor)-this.shaky)*(1-Math.exp(-dt/3));
      this.quiet=this.shaky<RULE.stopBelow?this.quiet+dt:0;
      if(this.quiet>RULE.stopHold)this.parked=true;else if(this.shaky>RULE.goAbove)this.parked=false;
      if(kind!=='subway'&&gps!==null){speed=gps;source='GPS';stopped=gps<3}
      else{
        stopped=this.parked;
        speed=stopped?0:t-this.estAt<150?clamp(this.est,15,80):RULE.subwaySpeed;source='추정';
      }
    }else{
      const cadence=spm*(spm>RULE.runSpm?1:.7)*.06;       // 걸음 수로 어림한 속도
      const moving=gps!==null&&gps>=1.5&&gps<RULE.rideFast;
      if(onFoot||(lost&&moving)){
        // 흔들리지만 GPS가 정확하고 한동안 제자리면 제자리
        this.lowFor=gps!==null&&this.acc<=20&&gps<1?this.lowFor+dt:gps===null||gps>2?0:this.lowFor;
        state=this.lowFor>RULE.spotAfter?'spot':'feet';
        if(gps!==null&&gps>=1){speed=gps;source='GPS'}else if(state==='feet'){speed=cadence||3;source='걸음'}
        if(state==='feet'){
          const run=(spm>RULE.runSpm&&(gps===null||gps>=5))||(gps!==null&&gps>RULE.runSpeed);
          const want=run?'run':'walk';
          this.feetFor=want!==this.feet?this.feetFor+dt:0;
          if(this.feetFor>4){this.feet=want;this.feetFor=0}
          kind=this.feet;
          // 오르막으로 시작해야 하이킹이고, 그 뒤 내리막은 이어서 하이킹
          if(kind==='walk'&&(up.rise>=RULE.hikeClimb||(this.kind==='hike'&&up.range>=RULE.hikeKeep)))kind='hike';
          this.kind=kind;
          why=(lost?'센서 끊김, GPS 이동':'걸음 '+Math.round(spm)+'/분')+(kind==='hike'?', 걸어서 오르내림 '+Math.round(up.range)+'m':'');
        }else why='걸음 같은 흔들림, GPS 제자리 '+Math.round(this.lowFor)+'초';
      }else{state='rest';why=lost?'센서 끊김, 이동 없음':'걸음 없음';this.lowFor=0;this.feetFor=0}
    }
    if(state==='rest'&&this.state!=='rest')this.restSince=t;
    if(state!==this.state)this.speed=speed;
    this.state=state;
    this.speed=stopped?0:this.speed+(speed-this.speed)*(1-Math.exp(-dt/(speed<this.speed?1:2.5)));
    return {state,kind,stopped,speed:this.speed,source,why,alt:this.level,climb:kind==='hike'?up.range:climb,shake:this.shake,tremor:this.tremor,spm,
      restFor:state==='rest'?t-this.restSince:0,lost};
  }
}

// ── 지역 타일 세 단계: 20km(음계) · 2km(악기) · 150m(가락)
const SIZES={region:20000,town:2000,alley:150};
class Places{
  constructor(){this.anchor=null;this.now=null}
  fix(c){
    const {latitude:lat,longitude:lon,accuracy}=c;
    if(accuracy>200)return false;
    const p={lat,lon,accuracy};
    if(this.anchor&&meters(p,this.anchor)<Math.max(60,accuracy,this.anchor.accuracy))return false;
    this.anchor=p;
    const x=lon*111320*Math.cos(Math.round(lat)*Math.PI/180),y=lat*111320,now={};
    for(const k in SIZES)now[k]={col:Math.floor(x/SIZES[k]),row:Math.floor(y/SIZES[k])};
    const changed=JSON.stringify(now)!==JSON.stringify(this.now);
    this.now=now;return changed;
  }
}

class Progress{
  constructor(xp=0){this.xp=xp}
  // 0.6까지의 종류별 값(가중치를 곱한 초)을 원래 시간으로 되돌려 경험치로 바꾼다
  static fromOld(sec){
    const weight={walk:1,run:1.5,hike:1.5,subway:.5,car:.5,mountain:.5};
    const rate={walk:RATE.walk,run:RATE.run,hike:RATE.hike,subway:RATE.vehicle,car:RATE.vehicle,mountain:RATE.vehicle};
    return Object.keys(weight).reduce((sum,k)=>sum+(sec[k]||0)/weight[k]/60*rate[k],0);
  }
  rate(status){
    if(status.state==='feet')return RATE[status.kind]??RATE.walk;
    return RATE[status.state];
  }
  gain(n){const before=this.level();this.xp+=n;return this.level()>before}
  add(status,dt){return this.gain(this.rate(status)*dt/60)}
  climbed(m){return this.gain(m*CLIMB_XP)}
  newPlace(){return this.gain(PLACE_XP)}
  level(){return levelOf(this.xp)}
  left(){return startOf(this.level()+1)-this.xp}
  tier(){return TIERS.filter(v=>this.level()>=v).length}
}

// 기록을 시작('버전' 줄)부터 다음 시작 전까지 한 덩어리로 나눈다. 멈춤 없이 끊긴 것도 한 덩어리.
function sessions(lines){
  const starts=[];lines.forEach((l,i)=>{if(/^\S+ 버전 /.test(l))starts.push(i)});
  if(lines.length&&starts[0]!==0)starts.unshift(0);       // 앞부분이 잘려 나간 기록
  const sec=l=>l.slice(0,8).split(':').reduce((a,v)=>a*60+ +v,0);
  return starts.map((from,k)=>{
    const part=lines.slice(from,starts[k+1]),head=part[0];
    const stop=part.findIndex(l=>l.slice(9)==='멈춤');
    const last=part[stop<0?part.length-1:stop];       // 멈춘 뒤의 미리 듣기 줄은 시간에서 뺀다
    let date='';
    const iso=head.match(/(\d{4}-\d\d-\d\d)/),ko=head.match(/(\d+)월 (\d+)일/);
    if(iso)date=iso[1];else if(ko)date=ko[1]+'월 '+ko[2]+'일';
    return {date,start:head.slice(0,5),end:last.slice(0,5),minutes:Math.round(((sec(last)-sec(head)+86400)%86400)/60),
      version:(head.match(/APK ([\d.]+)/)||[])[1]||'',stopped:stop>=0,lines:part};
  });
}
const fileName=s=>'소리탐험_'+(s.date||'날짜모름').replace(/ /g,'')+'_'+(s.start+'-'+s.end).replace(/:/g,'')+(s.version?'_v'+s.version:'')+'.txt';
const api={sessions,fileName,StepEngine,Classifier,Places,Progress,RULE,RATE,TIERS,NAMES};
if(typeof module!=='undefined')module.exports=api;else window.Core=api;
})();
