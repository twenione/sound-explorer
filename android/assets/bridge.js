// 안드로이드 앱에서만 쓰는 연결부. 화면이 잠기면 웹의 센서·위치·타이머가 멈추므로,
// 셋 모두 네이티브 서비스가 받아서 __frame 으로 넣어 준다.
(()=>{
const now=()=>performance.now();
let timers=new Map(),seq=0,onPos=null,offset=null;
const add=(fn,ms,every)=>{timers.set(++seq,{fn,at:now()+(ms||0),every});return seq};
const real=window.setInterval.bind(window);
window.setTimeout=(fn,ms)=>add(fn,ms,0);
window.setInterval=(fn,ms)=>add(fn,ms,ms||50);
window.clearTimeout=window.clearInterval=id=>{timers.delete(id)};
Object.defineProperty(navigator,'geolocation',{value:{
  watchPosition(ok){onPos=ok;offset=null;App.start();return 1},
  clearWatch(){onPos=null;App.stop()}
}});
Object.defineProperty(navigator,'wakeLock',{value:{request:async()=>({release:async()=>{}})}});
Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{App.copy(t)}}});
// samples: [센서 시각(초),x,y,z], fixes: [위도,경도,오차,속도,고도,고도 오차]
const pump=()=>{
  for(const [id,q] of [...timers]){
    if(!timers.has(id)||now()<q.at)continue;
    if(q.every)q.at=Math.max(q.at+q.every,now());else timers.delete(id);
    try{q.fn()}catch(err){window.appNote?.('오류: '+err.message)}
  }
};
real(pump,100);   // 서비스가 멈춰 있을 때의 버튼 글자 되돌리기 등
window.__frame=(samples,fixes)=>{
  for(const [ts,x,y,z] of samples){
    const t=now()/1000;
    if(offset===null||Math.abs(ts+offset-t)>2)offset=t-ts;
    const e=new Event('devicemotion');
    e.accelerationIncludingGravity={x,y,z};e.t=ts+offset;
    dispatchEvent(e);
  }
  for(const [latitude,longitude,accuracy,speed,altitude,altitudeAccuracy] of fixes)
    onPos?.({coords:{latitude,longitude,accuracy,speed,altitude,altitudeAccuracy}});
  pump();
};
let lastAudio=0;
window.__beat=(sensors,fixes,screen,front)=>{
  const a=window.appAudio?.();if(!a)return;
  const [state,time]=a,played=time-lastAudio;lastAudio=time;
  window.appNote('앱 30초: 센서 '+sensors+'회, 위치 '+fixes+'회, 소리 '+(played<0?time:played).toFixed(0)+'초 ('+state+') · 화면 '+(screen?'켜짐':'꺼짐')+', 앱 '+(front?'앞':'뒤'));
};
addEventListener('DOMContentLoaded',()=>{
  const p=document.querySelectorAll('p');
  p[0].textContent='이어폰을 끼고 시작을 누릅니다. 화면을 잠그거나 다른 앱을 써도 계속됩니다. 지하철·버스는 자동으로 바뀌고, 안 바뀌면 아래 버튼을 누릅니다.';
  const s=document.querySelector('small');s.textContent=s.textContent.replace('브라우저','앱');
});
})();
