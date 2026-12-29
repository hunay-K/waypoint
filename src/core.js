// Game units and fictional aircraft only. No real navigation data.
const jets = [
 ['하늬 12','소형 여객기',8000,95,0.78,'#ff7946'],
 ['마루 40','화물 수송기',14000,87,0.67,'#52d7ca'],
 ['루멘 S','고고도 정찰기',21000,121,0.83,'#78adfa'],
 ['벡터 F','훈련 전투기',30000,152,1.15,'#ffc75c'],
 ['아틀라스 B','훈련 폭격기',36000,110,0.62,'#90bb9f'],
 ['그리핀 C','지원 훈련기',42000,115,0.94,'#c08dff']
];
const regions=[
 ['동아시아','김포','제주',0],['유럽','제네바','니스',1],['북미','시애틀','밴쿠버',1],
 ['남미','리마','쿠스코',2],['오세아니아','시드니','멜버른',0],['아프리카','나이로비','몸바사',2],
 ['동유럽 구호','우크라이나 서부','지역 의료 거점',1],['북동아프리카 구호','수단 동부','지역 구호 거점',2],
 ['동지중해 구호','동지중해','가자 구호 거점',0]
];
// title / xp floor / reputation floor / fee / XP / rep / contract / cue / course
const jobs=[
 ['여객 운송',0,0,2700,55,5,'섬과 도시를 오가는 여행객 10명을 태우고 도착지까지 편안하게 운항하세요.','급선회 없이 비행하면 보너스',[[0,90],[0,115]]],
 ['화물 운송',0,0,3300,60,5,'공연 장비를 실은 수송기입니다. 무거운 기체의 반응을 살피며 부드럽게 착륙하세요.','부드러운 착륙 시 보너스',[[0,95],[0,135]]],
 ['고고도 정찰',100,10,4200,70,6,'훈련 공역의 상층 관측 고리 3개를 통과해 가상 기상 자료를 수집하세요.','높은 청색 고리 3개 통과',[[0,195],[0,280],[0,205]]],
 ['제공권 장악',200,15,5100,80,7,'공중 경기에서 가상 점령 고리 4개를 차례로 통과해 팀의 점수를 확보하세요.','좌우로 배치된 점령 고리 통과',[[-48,110],[62,145],[-44,155],[0,100]]],
 ['모의 폭격',300,25,6000,90,8,'가상 채점 구간에서 고리를 통과하고 신호에 맞춰 빛 표식을 남기세요.','고리 안에서 E 키로 표식 기록',[[0,150],[0,180],[0,145]]],
 ['근접항공지원',400,30,6900,100,9,'모의 구조팀이 보낸 신호에 응답해 네 구간의 이동을 지원하세요.','각 신호 구간에서 E 키로 응답',[[35,115],[-40,140],[42,110],[0,100]]]
];
const clip=(x,a,b)=>Math.min(b,Math.max(a,x));
const newPilot=()=>({version:1,credits:3000,xp:0,rep:0,base:null,owned:[],log:[],serial:0});
const level=p=>1+Math.floor(p.xp/100);
const able=(p,i)=>p.xp>=jobs[i][1]&&p.rep>=jobs[i][2];
function buy(p,i,where=0){
 if(i===-1){
  if(p.base!==null||p.credits<6000||!regions[where])return false;
  p.credits-=6000;p.base=where;return true;
 }
 if(!jets[i]||!able(p,i)||p.base===null||p.credits<jets[i][2]||p.owned.length>=3||p.owned.includes(i))return false;
 p.credits-=jets[i][2];p.owned.push(i);return true
}
function launch(p,i,r,free=false){
 if(!jets[i]||!regions[r]||!(free?p.owned.includes(i):able(p,i))||(!free&&i>1&&r!==0))return null;
 const dist=3600+jobs[i][8].length*850;
 return {id:p.serial+1,i,r,free,dist,x:0,y:0,z:0,speed:0,roll:0,pitch:0,yaw:0,throttle:0,gear:true,flap:true,time:0,air:false,aid:true,done:false,paid:false,index:0,comfort:true,smooth:true,
 gates:free?[]:jobs[i][8].map(([x,y],k)=>({x,y,z:1250+k*900})),hint:''}
}
function finish(f,ok,reason){f.done=true;f.ok=ok;f.reason=reason}
function settle(p,f){
 if(!f||!f.done||f.paid||f.id!==p.serial+1)return null;
 f.paid=true;
 if(f.free)return {fee:0,xp:0,rep:0,bonus:0,own:0};
 let j=jobs[f.i],bonus=f.ok&&(f.i===0?f.comfort:f.smooth)?300:0,own=f.ok&&p.owned.includes(f.i)?500:0;
 let fee=f.ok?j[3]+bonus+own:0,xp=f.ok?j[4]:0,rep=f.ok?j[5]:0;
 p.credits+=fee;p.xp+=xp;p.rep+=rep;p.serial++;
 p.log.unshift({id:p.serial,i:f.i,r:f.r,ok:f.ok,fee,xp,rep,secs:Math.round(f.time)});p.log.length=Math.min(20,p.log.length);
 return {fee,xp,rep,bonus,own}
}
function target(f){return f.gates[f.index]||{x:0,y:0,z:f.dist}}
function tick(f,keys,dt){
 if(f.done)return;
 let j=jets[f.i],g=target(f),dz=g.z-f.z,dx=g.x-f.x;
 f.time+=dt;
 const key=k=>keys.has(k)?1:0;
 let bank=key('ArrowRight')-key('ArrowLeft'),elev=key('ArrowDown')-key('ArrowUp'),rudder=key('KeyD')-key('KeyA');
 if(f.aid){
  f.throttle=f.z<f.dist-1150?0.9:f.z<f.dist-400?0.56:0.38;
  f.gear=f.y<65||f.z>f.dist-1200;f.flap=f.gear;
  let desired=Math.atan2(dx,Math.max(180,dz)),err=Math.atan2(Math.sin(desired-f.yaw),Math.cos(desired-f.yaw));
  bank=clip(err*4,-0.8,0.8);rudder=clip(err*1.4,-1,1);
  let slope=(g.y-f.y)/Math.max(135,dz);
  if(f.index===f.gates.length)slope=(Math.max(0,(dz+40)*0.054)-f.y)*0.008-0.05;
  if(dz<15)slope=-0.038;
  elev=clip(slope*4.3+0.04,-0.9,0.92);
 }else f.throttle=clip(f.throttle+(key('KeyW')-key('KeyS'))*dt*.58,0,1);
 let top=j[3],vmin=top*(f.flap?0.285:0.36),drag=(f.gear?.06:0)+(f.flap?.055:0);
 f.speed=clip(f.speed+dt*((f.throttle*top-f.speed*(1+drag))*.42-10*Math.sin(f.pitch)-(key('Space')&&!f.air?38:0)),0,top*1.2);
 f.pitch+=(elev*.29-f.pitch)*dt*2.8*j[4];f.roll+=((f.air?bank:0)*.95-f.roll)*dt*3.1*j[4];
 f.yaw+=dt*(Math.sin(f.roll)*.48+rudder*.21)*j[4]*(f.speed>2?1:0);
 if(Math.abs(f.roll)>.61)f.comfort=false;
 let vz=f.speed*(Math.sin(f.pitch)-.009-.06*(1-Math.cos(f.roll)))-Math.max(0,vmin-f.speed)*.85;
 if(!f.air&&f.speed>vmin&&vz>0.15)f.air=true;
 f.y=clip(f.y+(f.air?vz*dt:0),0,1800);
 f.z+=Math.cos(f.yaw)*Math.cos(f.pitch)*f.speed*dt; f.x+=Math.sin(f.yaw)*Math.cos(f.pitch)*f.speed*dt;
 f.hint='';
 if(!f.free&&f.index<f.gates.length){
  const inside=Math.hypot(f.x-g.x,f.y-g.y)<(f.i<2?70:50)&&Math.abs(f.z-g.z)<(f.i>=4?120:45);
  if(inside&&f.i>=4)f.hint='E 키로 신호 확인';
  if(inside&&(f.i<4||key('KeyE'))){f.index++;keys.delete('KeyE')}
  else if(f.z>g.z+145)return finish(f,false,'고리를 놓쳤습니다. 청색 고리 중앙을 향해 보세요.');
 }
 if(f.air&&f.y<=0){
  f.smooth=vz>=-5;
  if(f.free){f.air=false;f.pitch=0;return}
  if(f.index<f.gates.length||Math.abs(f.x)>47||f.z<f.dist-40||f.z>f.dist+900)return finish(f,false,'활주로를 벗어났습니다. 착륙 보조를 사용해 보세요.');
  if(!f.gear||vz<-10||f.speed>top*.83||Math.abs(f.roll)>.46)return finish(f,false,'착륙 조건을 확인하세요. 기어를 내리고 기체를 수평으로 맞춰 주세요.');
  return finish(f,true,'목적지에 착륙했습니다.')
 }
 if(!f.free&&f.z>f.dist+900)finish(f,false,'도착 활주로를 지나쳤습니다.');
 if(!f.free&&!f.air&&f.z>900)finish(f,false,'이륙하지 못했습니다. 조종 보조를 켜고 재도전하세요.');
}
function sell(p,i){
 if(!p.owned.includes(i))return false;
 p.owned=p.owned.filter(k=>k!==i);p.credits+=Math.floor(jets[i][2]*.7);return true
}
