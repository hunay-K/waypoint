const canvas=document.querySelector('canvas'),c=canvas.getContext('2d');
let w,h;
function resize(){
 let rect=canvas.getBoundingClientRect(),res=Math.min(1.6,devicePixelRatio||1);
 w=rect.width;h=rect.height;canvas.width=w*res;canvas.height=h*res;c.setTransform(res,0,0,res,0,0);
}
function polygon(points,color){
 c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=color;c.fill()
}
function disk(x,y,r,color,ry=r){c.fillStyle=color;c.beginPath();c.ellipse(x,y,r,ry,0,0,Math.PI*2);c.fill()}
function fade(y,Y,colors){let g=c.createLinearGradient(0,y,0,Y);colors.forEach((v,n)=>g.addColorStop(n/(colors.length-1),v));return g}
function scenery(f,bio,menu){
 let H=menu?h*.59:h*.43+f.pitch*h*.56, focal=w*.79;
 let seed=43121;function rand(){seed=seed*16807%2147483647;return seed/2147483647}
 const desert=bio===2,ice=bio===1;
 c.fillStyle=fade(0,H,ice?['#365886','#88bdd8','#ffdfcc']:desert?['#354f78','#de9076','#ffe4b4']:['#19456b','#679ec0','#f3ceb7','#ffe1ac']);c.fillRect(0,0,w,h);
 let sunx=w*.81-Math.sin(f.yaw)*w*.63,suny=H-h*.245;
 let glow=c.createRadialGradient(sunx,suny,1,sunx,suny,h*.45);glow.addColorStop(0,'#fffad8');glow.addColorStop(.14,'#ffe4a099');glow.addColorStop(1,'#ffd68900');disk(sunx,suny,h*.45,glow);disk(sunx,suny,h*.037,'#fffde6');
 for(let k=0;k<72;k++){
  let x=rand()*w,y=H-(.05+rand()*.39)*h,a=w*(.008+rand()*.092);
  polygon([[x-a,y],[x-a*.2,y-a*.035],[x,y-a*.032],[x+a,y],[x-a*.48,y+a*.01]],'#fff4dc39')
 }
 for(let l=0;l<4;l++){
  let a=[[0,H+40]],fs=[.14,.105,.08,.052];
  for(let x=0;x<=w+10;x+=6){
   let q=x/w+f.yaw*.6+.13*l+f.x*.00004;
   let y=H-h*fs[l]*(.76+.33*Math.sin(12*q)+.2*Math.sin(q*31)+.11*Math.sin(q*74)+.11*rand())+(l-1)*h*.015;
   a.push([x,y])
  }
  polygon([...a,[w,H+40]],(desert?['#ce9271','#bb7055','#924f44','#673e41']:['#c3a8a0','#998e93','#657785','#40596b'])[l])
 }
 c.fillStyle=fade(H,h,desert?['#ddaa76','#916042']:['#90abac','#3a7289','#113d56']);c.fillRect(0,H,w,h-H);
 for(let k=0;k<340;k++){
  let t=rand(),x=rand()*w,y=H+t*t*(h-H);
  c.fillStyle=Math.abs(x-sunx)<(.02+t*.1)*rand()*w?'#ffe0ac94':'#ffd9bd27';c.fillRect(x,y,rand()*w*(.006+.03*t),.4+t*1.4)
 }
 if(menu){
  for(let n=0;n<3;n++){
   let a=[[0,h]],b=.62+n*.11;
   for(let x=0;x<=w+6;x+=5){let t=x/w;a.push([x,h*(b+.055*Math.sin(t*6+n*1.4)+.02*Math.sin(t*14)+.006*rand()+.28*t)])}
   polygon([...a,[w,h]],['#42616a','#294854','#142f41'][n])
  }
  for(let k=0;k<280;k++){let x=rand()*w*.6,y=(.78+rand()*.23)*h;disk(x,y,rand()*1.6,'#ffe6bc98')}
  return
 }
 let cs=Math.cos(f.yaw),sn=Math.sin(f.yaw),alt=f.y+9;
 function proj(x,y,z){
  let dx=x-f.x,dz=z-f.z,d=dx*sn+dz*cs+26;
  if(d<1)return null;
  return [w/2+focal*(dx*cs-dz*sn)/d,H+focal*(alt-y)/d,d]
 }
 function tile(x,z,X,Z,color){
  let a=[[x,z],[X,z],[X,Z],[x,Z]].map(([a,b])=>[a-f.x,b-f.z]);
  const dep=([a,b])=>a*sn+b*cs+26;
  let out=[];for(let n=0;n<4;n++){let A=a[n],B=a[(n+1)%4],d=dep(A),e=dep(B);if(d>=2)out.push(A);if((d>=2)!==(e>=2))out.push(A.map((v,k)=>v+(B[k]-v)*(2-d)/(e-d)))}
  if(out.length>2)polygon(out.map(([a,b])=>[w/2+focal*(a*cs-b*sn)/dep([a,b]),H+focal*alt/dep([a,b])]),color)
 }
 let cx=Math.floor(f.x/220),cz=Math.floor(f.z/220);
 for(let a=cx-13;a<=cx+13;a++)for(let b=cz-13;b<=cz+13;b++){
  if((a*sn+b*cs-cx*sn-cz*cs)<-2)continue;
  let u=Math.sin(a*.66+b*.37)+Math.cos(b*.74-a*.4);
  if(u>-.32||desert)tile(a*220,b*220,a*220+220,b*220+220,(ice?['#829aa6','#9fb4bd','#c4cacc','#8aabae']:desert?['#af7653','#ba825e','#c79063','#ce9668']:['#607962','#718465','#839068','#46695b'])[Math.abs(a*23+b*7)%4])
 }
 for(let z of [0,f.dist]){
  tile(-260,z-150,260,z+1100,'#687a58');tile(-49,z-40,49,z+960,'#414954');
  for(let k of [-1,1]){tile(46*k,z-40,47*k,z+960,'#e6e0ca');for(let a=0;a<25;a++){let p=proj(k*51,0,z+a*40);if(p)disk(p[0],p[1],clip(380/p[2],.7,4),'#ffea97')}}
  for(let i=0;i<19;i++)tile(-1.3,z+i*50,1.3,z+i*50+26,'#f5f0d9');
  for(let k=-5;k<=5;k++)tile(k*7-2,z+5,k*7+2,z+32,'#fcf7df')
 }
 if(f.free)return;
 for(let k=f.gates.length-1;k>=f.index;k--){let g=f.gates[k],p=proj(g.x,g.y,g.z);if(!p||p[2]<20)continue;
  let r=focal*(f.i<2?70:50)/p[2];
  c.strokeStyle=k===f.index?'#a5fffd':'#e0ffff85';c.lineWidth=clip(r*.07,2,12);c.beginPath();c.arc(...p.slice(0,2),r,0,Math.PI*2);c.stroke();
  if(k===f.index){c.fillStyle='#052739';c.fillRect(p[0]-39,p[1]-r-30,78,24);c.fillStyle='#bcffff';c.font='bold 13px sans-serif';c.textAlign='center';c.fillText(Math.max(0,Math.round(g.z-f.z))+' m',p[0],p[1]-r-13)}
 }
}
// Low-poly aircraft mesh, with a rotating view for the apron.
function plane(i,x,y,size,angle,roll,pitch,gear){
 const accent=jets[i][5],mil=i>1,fighter=i===3||i===5,span=[11,12,15,8,13,9][i],r=[1,1.26,.68,.78,1,.84][i],faces=[];
 function rot([X,Y,Z]){
  let a=X*Math.cos(roll)+Y*Math.sin(roll),b=Y*Math.cos(roll)-X*Math.sin(roll),v=Z*Math.cos(pitch)-b*Math.sin(pitch),u=b*Math.cos(pitch)+Z*Math.sin(pitch);
  let d=v*Math.cos(angle)-a*Math.sin(angle);
  return [(a*Math.cos(angle)+v*Math.sin(angle))*size,-(u*.971+d*.239)*size,d*.971-u*.239]
 }
 function face(P,col,offset=0){let pts=P.map(rot);faces.push([pts.reduce((s,p)=>s+p[2],0)/pts.length+offset,pts,col])}
 function tube(X,Y,S,sections,colors){
  function p([z,rad,dh],a){return [X+rad*Math.cos(a),Y+rad*Math.sin(a)+dh,z+S]}
  for(let m=1;m<sections.length;m++)for(let k=0;k<16;k++){
   let a=k*Math.PI/8,b=(k+1)*Math.PI/8;
   face([p(sections[m-1],a),p(sections[m-1],b),p(sections[m],b),p(sections[m],a)],colors(k,m))
  }
 }
 let shade=['#b1bfc9','#d3e0e5','#f6f5ee','#fff8db','#fff9e9','#edf2ef','#c8d6dc','#91a5b1','#526575','#3f5260','#273747','#202c3b','#203549','#39516a','#577182','#8296a1'];
 let hull=[[-7,.12,.52],[-5,.5,.34],[-3,.86,.11],[-1,1,0],[1,1,0],[3,1,0],[4.7,.92,0],[5.5,.74,-.08],[6.1,.52,-.2],[6.55,.05,-.23]].map(([z,a,b])=>[z,a*r,b]);
 tube(0,0,0,hull,(k,m)=>m===7&&k>=1&&k<=6?'#263d4d':(k===0||k===7)&&m<8?accent:mil&&k<8?['#778997','#8e9aa4','#94a7ae','#b9c6ca','#bbc6c6','#a4b4bd','#738995','#627d92'][k]:shade[k]);
 for(let side of [-1,1]){
  let q=side*span,t=fighter?-4:-2.1;
  face([[0,.04,2],[q,.35,t],[q,.35,t-1.15],[0,.02,-2.3]],mil?'#8296a0':'#e4e9e8');
  face([[0,.04,-2.25],[q,.36,t-1.14],[q,.36,t-.75],[0,.05,-1.36]],'#8ca3b2',-.12);
  face([[q,.35,t],[q,.35,t-1.14],[q*1.02,1.24,t-1.6],[q*1.02,1.25,t-1.25]],accent);
  face([[0,.6,-4.6],[side*3.5,.71,-6.3],[side*3.45,.71,-7.1],[0,.65,-6.5]],'#ccdce1',-.28);
  for(let a of (i===1||i===4?[2.9,5.7]:fighter?[1.02]:[3.65])){
   let b=fighter?-3:0;
   tube(side*a,-.45,b,[[-1.5,.34,0],[-.9,.53,0],[.7,.6,0],[1,.54,0],[1.01,0,0]],(k,m)=>m===4?'#142638':m===3?accent:shade[k])
  }
  if(i===0)for(let k=0;k<9;k++){let z=3.85-k*.7;face([[side*r,.37,z],[side*r,.14,z],[side*r,.14,z-.31],[side*r,.37,z-.31]],'#152b41',-.28)}
  if(gear)for(let a of [1.65]){face([[side*a,0,-1],[side*a+.12,0,-1],[side*a+.12,-1.38,-1],[side*a,-1.38,-1]],'#c6d1d8');tube(side*a,-1.45,-1,[[-.3,0,0],[0,.34,0],[.3,0,0]],()=> '#122436')}
 }
 for(let a of (fighter?[-.54,.54]:[0])){
  face([[a,.45,-3.2],[a*1.8,3.18,-5.65],[a*1.8,3.18,-6.77],[a,.43,-6.55]],accent,-.6);
  face([[a*1.35,1.48,-4.17],[a*1.66,2.44,-6.72],[a*1.49,2.06,-6.7],[a*1.22,1.07,-3.87]],'#fff6e5',-.75)
 }
 c.save();c.translate(x,y);faces.sort((a,b)=>b[0]-a[0]);for(let [,pts,col]of faces){polygon(pts,col);c.strokeStyle=col;c.lineWidth=.62;c.stroke()}c.restore()
}
