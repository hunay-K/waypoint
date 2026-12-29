const $=q=>document.querySelector(q),money=v=>v.toLocaleString('ko-KR')+' CR',slot='waypoint.pilot.v1',keys=new Set(),dlg=$('dialog');
let p=newPilot(),tab=0,sel=0,area=0,f=null,paused=false,rate=1,frame=0,last=0,lag=0;
try{let q=JSON.parse(localStorage.getItem(slot));if(q&&q.version===1&&Array.isArray(q.owned)&&Array.isArray(q.log)&&Number.isFinite(q.credits))p=q}catch{$('#warning').textContent='저장소에 접근할 수 없습니다. 현재 창에서만 진행됩니다.'}
function save(){try{localStorage.setItem(slot,JSON.stringify(p))}catch{$('#warning').textContent='저장할 수 없습니다. 창을 닫으면 진행 상황이 사라집니다.'}}
const route=(i,r)=>i>1?'오로라 훈련 공역':regions[r][1]+' → '+regions[r][2];
function popup(title,body,buttons){dlg.innerHTML='<h2>'+title+'</h2><p>'+body+'</p><div class="row">'+buttons+'</div>';if(!dlg.open)dlg.showModal()}
function btn(label,fn,primary=false,disabled=false){return '<button '+(primary?'class="primary" ':'')+(disabled?'disabled ':'')+'onclick="'+fn+'">'+label+'</button>'}
function pick(i){sel=i;render()}
function change(n){tab=n;sel=n===1&&p.owned.length?p.owned[0]:0;render()}
function paintMenu(){
 if(f)return;resize();
 scenery({yaw:0,x:0},sel>1?1:regions[area][3],true);
 plane(sel,w*.47,h*.352,Math.min(w*.038,h*.049)*11/jetsSpan(sel),2.34,.07,.06,false)
}
function jetsSpan(i){return [11,12,15,8,13,9][i]}
function render(){
 const j=jobs[sel],a=jets[sel],owned=p.owned.includes(sel),ready=able(p,sel),home=p.base!==null;
 $('nav').innerHTML=['의뢰 게시판','내 격납고','비행 일지'].map((t,k)=>'<button class="'+(k===tab?'on':'')+'" onclick="change('+k+')">'+t+'</button>').join('');
 $('.stats').innerHTML='<b>Lv. '+level(p)+'</b><span>'+p.xp+' XP</span><span>평판 '+p.rep+'</span><span class="money">'+money(p.credits)+'</span>';
 let side='<div class="row"><h2>'+['운항 의뢰','기체 거래소','비행 일지'][tab]+'</h2><small>'+[jobs.filter((j,i)=>able(p,i)).length+' / 6 수락 가능',home?p.owned.length+' / 3 보유':'미보유','최근 20회'][tab]+'</small></div>';
 if(tab===2)side+=p.log.map(l=>'<div class="log">'+jobs[l.i][0]+'　'+(l.ok?money(l.fee):'미완료')+'<small>'+route(l.i,l.r)+'　'+l.secs+'초</small></div>').join('')||'<p class="sub">첫 의뢰를 마치면 여기에 기록됩니다.</p>';
 else jobs.forEach((j,i)=>{
 let can=able(p,i),has=p.owned.includes(i);
 if(i===0||i===2)side+='<div class="hint">'+(i===0?'민간 운항':'가상 훈련')+'</div>';
 side+='<button class="'+(i===sel?'active ':'')+(can?'':'locked')+'" onclick="pick('+i+')"><span>'+(tab?jets[i][0]:j[0])+'<small>'+(can?jets[i][1]:j[1]+' XP 이상  /  평판 '+j[2]+' 이상')+'</small></span><span style="font-size:14px;color:'+(can?'#ffc18e':'#9eb3c8')+'">'+(tab&&has?'보유 중':money(tab?jets[i][2]:j[3]))+'</span></button>'
 });
 side+='<div class="hint">다음 레벨까지 '+(100-p.xp%100)+' XP</div><p class="sub">이 브라우저에 자동 저장됩니다. PC 키보드를 사용하세요.</p>';
 $('aside').innerHTML=side;
 let select='<select aria-label="비행 지역" onchange="area=+this.value;render()">'+regions.map((r,k)=>'<option value="'+k+'" '+(k===area?'selected':'')+'>'+r[0]+'　'+r[1]+'</option>').join('')+'</select>';
 let top='<div class="select"><div><div class="tag">WAYPOINT　/　'+(tab===1?'HANGAR':tab===2?'LOGBOOK':'FLIGHT DESK')+'</div><strong>'+a[0]+'　'+a[1]+'</strong></div>'+((tab===1?!home:tab===0&&sel<2)?select:'')+'</div>';
 let content='';
 if(tab===0){
 let relief=area>5&&sel<2;
 content='<div class="tag">'+(sel>1?'가상 훈련　 /　':relief?'민간 구호　 /　':'민간 운항　 /　')+(owned?'소유 기체':'무상 대여')+'</div><h1>'+route(sel,area)+'</h1><p>'+(relief?(sel?'지역 구호 거점에 보낼 의료 물품을 운송하세요.':'구호 인력을 태우고 지원 거점으로 이동하세요.'):j[6])+'</p><span>'+j[7]+'</span><div class="bar"><div><b>'+money(j[3]+(owned?500:0))+'</b>　+'+j[4]+' XP　평판 +'+j[5]+'<br><small>기본 보상'+(owned?' 및 소유 수당 포함':'')+'　/　우수 운항 +300 CR</small></div>'+btn(ready?'의뢰 수락 후 비행　↗':j[1]+' XP 및 평판 '+j[2]+' 필요','brief(false)',true,!ready)+'</div>'
 }else if(tab===1){
 let cost=home?a[2]:6000;
 content='<div class="tag">'+(home?regions[p.base][1]+' 격납고':'첫 거점 선택')+'</div><h1>'+(home?a[0]:regions[area][1]+' 격납고')+'</h1><p>'+(home?(owned?'소유 기체로 자유롭게 비행하거나 의뢰에서 추가 수당을 받으세요.':'기체를 구매하면 해당 의뢰에서 500 CR을 더 받습니다.'):'기체 3대를 보관할 수 있습니다. 먼저 격납고를 구매한 뒤 기체를 선택하세요.')+'</p><div class="bar">'+(owned?btn('매각　'+money(Math.floor(a[2]*.7)),'trade(false)')+btn('자유비행　↗','brief(true)',true):'<b>'+money(cost)+'</b>'+btn(home&&!ready?'해금 필요':p.credits<cost?money(cost-p.credits)+' 부족':home&&p.owned.length===3?'공간 부족':home?'기체 구매':'격납고 구매','trade(true)',true,p.credits<cost||(home&&(!ready||p.owned.length===3))))+'</div>'
 }else content='<div class="tag">PILOT RECORD</div><h1>누적 비행 '+p.serial+'회</h1><p>최근 '+p.log.length+'회 중 '+p.log.filter(l=>l.ok).length+'회 성공　 /　자유비행 제외</p><div class="bar">'+btn('의뢰 선택','change(0)',true)+btn('진행 초기화','resetAsk()')+'</div>';
 $('#overlay').innerHTML=top+'<div class="details">'+content+'</div>';paintMenu()
}
function resetAsk(){popup('진행 기록을 삭제할까요?','보유한 기체와 격납고, 보상 기록이 모두 사라집니다.',btn('취소','dlg.close()')+btn('초기화','p=newPilot();save();dlg.close();change(0)',true))}
function trade(purchase){
 let hang=p.base===null,price=hang?6000:jets[sel][2];
 popup((hang?regions[area][1]+' 격납고':jets[sel][0])+(purchase?' 구매':' 매각'), '거래 후 잔액은 '+money(p.credits+(purchase?-price:Math.floor(price*.7)))+'입니다.',btn('취소','dlg.close()')+btn('거래 확정','confirmDeal('+purchase+')',true))
}
function confirmDeal(t){if(t)buy(p,p.base===null?-1:sel,area);else sell(p,sel);save();dlg.close();render()}
function brief(free){
 popup(free?'자유비행':jobs[sel][0],(free?'방향 제한 없이 비행합니다. 정지 메뉴에서 격납고로 돌아올 수 있습니다. 보상은 없습니다.':'청색 고리를 차례로 통과한 뒤 활주로에 착륙하세요. '+jobs[sel][7]+'.')+
 '<div class="box">W / S　출력 증가 및 감소<br>↓ / ↑　기수 올리기 및 내리기<br>← / →　좌우 기울이기　 A / D　방향 조절<br>G　착륙 장치　 F　플랩　 Space　지상 제동<br>P　정지　 T　시간 배속'+(free?'':'<br>H　조종 보조 전환')+'</div><p>키보드용 축약 코스입니다. 실제 지형과 비행 절차는 반영하지 않았습니다.</p>',btn('닫기','dlg.close()')+(free?'':btn('직접 조종','start(false,false)'))+btn(free?'자유비행 시작':'보조 조종 시작','start('+free+','+(!free)+')',true))
}
function start(free,aid){
 f=launch(p,sel,free?p.base:sel>1?0:area,free);if(!f)return;f.aid=aid;
 dlg.close();keys.clear();paused=false;rate=1;lag=0;document.body.classList.add('flight');resize();last=performance.now();frame=requestAnimationFrame(loop)
}
function leave(){cancelAnimationFrame(frame);keys.clear();f=null;dlg.close();document.body.classList.remove('flight');render()}
function pause(){
 if(!f||f.done||paused)return;paused=true;keys.clear();cancelAnimationFrame(frame);
 popup('비행 일시 정지',f.free?'자유비행을 끝내면 격납고로 돌아갑니다.':'의뢰를 중단하면 보상과 운항 기록이 남지 않습니다.',btn(f.free?'격납고 복귀':'의뢰 중단','leave()')+btn('계속 비행','resume()',true))
}
function resume(){dlg.close();paused=false;last=performance.now();frame=requestAnimationFrame(loop)}
dlg.oncancel=e=>{if(f){e.preventDefault();if(paused)resume();else if(f.done)leave()}};
function loop(now){
 if(!f||paused||f.done)return;
 let slow=f.i>=4&&!f.free&&f.index<f.gates.length&&Math.abs(target(f).z-f.z)<175;lag+=Math.min(.1,(now-last)/1000)*(slow?.52:rate);last=now;
 while(lag>=1/60&&!f.done){tick(f,keys,1/60);lag-=1/60}
 scenery(f,f.free||f.i<2?regions[f.r][3]:1,false);
 plane(sel,w/2,h*.665,Math.min(w*.019,h*.03)*11/jetsSpan(sel),0,f.roll,f.pitch,f.gear);
 $('.topline').innerHTML=(f.free?'자유비행　'+regions[f.r][1]:jobs[sel][0]+'　 /　'+(f.index===f.gates.length?'착륙까지 '+Math.max(0,Math.round(f.dist-f.z))+' m':'고리 '+f.index+' / '+f.gates.length))+'　 ·　'+(slow?'신호 감속':rate+'×')+'<br><em>'+(f.aid?'조종 보조 켜짐':'직접 조종')+'</em>';
 $('.left').innerHTML='<small>속도 m/s</small><br><b>'+Math.round(f.speed)+'</b><br>출력 '+Math.round(f.throttle*100)+'%';
 $('.right').innerHTML='<small>고도 m</small><br><b>'+Math.round(f.y)+'</b><br>방향 '+((Math.round(f.yaw*180/Math.PI)%360+360)%360)+'°';
 $('.focus').textContent=f.hint||(!f.aid&&!f.air?'W로 출력 증가　↓ 기수 올리기':'');
 $('.instr').innerHTML='착륙 장치 '+(f.gear?'내림':'올림')+'　 플랩 '+(f.flap?'내림':'올림')+'　 '+(f.free?'':'H 조종 보조　')+'T 배속　 P 정지<br><small>W S 출력　 ↑ ↓ 기수　 ← → 기울기　 A D 방향　 G 착륙 장치　 F 플랩</small>';
 if(f.done){
 let old=jobs.map((j,i)=>able(p,i)),b=settle(p,f);save();
 let news=jobs.filter((j,i)=>!old[i]&&able(p,i)).map(j=>j[0]);
 popup(f.ok?'운항 완료':'운항 미완료',f.reason+'<div class="box">+'+money(b.fee)+'　 +'+b.xp+' XP　 평판 +'+b.rep+'<br><small>우수 운항 '+b.bonus+' CR 및 보유 수당 '+b.own+' CR 포함</small><p>잔액 '+money(p.credits)+'</p></div>'+(news.length?'새 의뢰　'+news.join(', '):''),btn('게시판','leave()')+btn('격납고','leave();change(1)')+btn('다시 비행','start(false,true)',true));return
 }
 frame=requestAnimationFrame(loop)
}
addEventListener('keydown',e=>{
 if(!f||f.done)return;
 let k=e.code;if(k==='KeyP'&&!e.repeat){paused?resume():pause();return}if(paused)return;
 if(k.startsWith('Arrow')||k==='Space')e.preventDefault();
 if(e.repeat)return;keys.add(k);
 if(k==='KeyH'&&!f.free)f.aid=!f.aid;
 if(k==='KeyT')rate=rate===1?2:rate===2?4:1;
 if(!f.aid){if(k==='KeyG')f.gear=!f.gear;if(k==='KeyF')f.flap=!f.flap}
});
addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',pause);addEventListener('resize',()=>f?resize():paintMenu());render()
