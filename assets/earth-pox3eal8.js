import{C as e,E as t,S as n,T as r,_ as i,a,b,g,i as c,l,n as u,o,r as f,s,t as m,v as h,w,x,y as ee}from"./index-B7kbRe8v.js";var v=o.levels.at(-1).level,y=3;function d(e,t,n){for(let r of n<=v?[o]:s().map(e=>e.index)){let i=r.levels.find(e=>e.level===n),a=i?f(i,e,t):`0`;if(a!==`0`)return{index:r,code:a,scaleM:i.scaleM}}return null}var _=(e,t,n)=>d(e,t,n)!==null,S=({imagery:e},t,n,r)=>{let i=e.levels.find(e=>e.level===r);return!!i&&f(i,t,n)===`1`},C=[.74,.8,.87],p=[.02,.03,.06],T=60,E=60,D=20,O=5,k=`
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 u_up, u_east, u_north, u_haze;
uniform vec2 u_at, u_drift;
uniform float u_fine, u_altitude, u_base, u_cover, u_visibility, u_top, u_time, u_rain, u_snow, u_light;
in vec2 v_textureCoordinates;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// 단순한 구름은 잔무늬 두 겹을 그 평균값으로 대신해 구름의 양은 같게 둔다.
float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.3) * 0.27 + (u_fine > 0.5 ? noise(p * 4.3 + 3.1) * 0.15 + noise(p * 9.1) * 0.08 : 0.115); }
// 높이 u_top 아래의 연무 속을 지나는 길이. 그 위의 공기는 훨씬 맑다.
float haze(float d, float up) {
  float edge = abs(up) < 1e-4 ? 1e9 : (u_top - u_altitude) / up;
  float inside = u_altitude < u_top ? (up > 0.0 ? min(d, edge) : d) : (up < 0.0 ? max(0.0, d - edge) : 0.0);
  // 하늘의 색은 대기 그림에 이미 들어 있으므로 연무층 위의 거리는 땅과 물체에만 더한다.
  if (d < 200000.0) return 1.0 - exp(-3.912 * (inside / u_visibility + (d - inside) / 150000.0));
  // 지평선 바로 위의 하늘을 땅의 연무와 이어 경계선이 도드라지지 않게 한다.
  return max(1.0 - exp(-3.912 * inside / u_visibility), 0.85 * exp(-12.0 * max(up + 0.02, 0.0)));
}
float drops(vec2 uv, float speed, float width, float len) {
  float sum = 0.0;
  for (int i = 0; i < 3; i++) {
    float k = 1.0 + float(i) * 0.7;
    vec2 p = uv * vec2(70.0, 6.0 / len) * k + float(i) * 17.0;
    float column = floor(p.x);
    p.y += u_time * speed * k + hash(vec2(column, float(i))) * 50.0;
    float on = step(0.72, hash(vec2(column, floor(p.y))));
    sum += on * smoothstep(width, 0.0, abs(fract(p.x) - 0.5)) * smoothstep(0.5, 0.0, abs(fract(p.y) - 0.5)) / k;
  }
  return sum;
}
void main() {
  vec4 color = texture(colorTexture, v_textureCoordinates);
  float depth = czm_readDepth(depthTexture, v_textureCoordinates);
  vec2 xy = 2.0 * v_textureCoordinates - 1.0;
  vec4 near = czm_inverseProjection * vec4(xy, 0.0, 1.0);
  vec3 ray = normalize(near.xyz / near.w);
  float d = 200000.0;
  if (depth < 1.0) { vec4 p = czm_inverseProjection * vec4(xy, depth, 1.0); d = min(d, length(p.xyz / p.w)); }
  float up = dot(ray, u_up);
  vec3 rgb = mix(color.rgb, u_haze, haze(d, up));

  float t = (u_base - u_altitude) / (abs(up) < 1e-4 ? 1e-4 : up);
  if (u_cover > 0.02 && t > 0.0 && t < d) {
    vec2 at = (u_at + vec2(dot(ray, u_east), dot(ray, u_north)) * t) / 2600.0 + u_drift;
    float amount = smoothstep(1.02 - u_cover, 1.3 - u_cover, cloud(at) + 0.22);
    vec3 lit = mix(vec3(0.97), u_altitude < u_base ? vec3(0.58, 0.62, 0.67) : vec3(0.9, 0.92, 0.95), u_cover) * max(0.05, u_light);
    lit *= 0.9 + 0.2 * cloud(at * 3.0);
    float far = 1.0 - exp(-t / 45000.0);
    rgb = mix(rgb, mix(lit, u_haze, max(haze(t, up), far)), amount * (1.0 - far * 0.6));
  }
  // 구름층을 지나는 동안에는 바깥이 하얗게 가린다.
  float within = u_cover * smoothstep(150.0, 0.0, abs(u_altitude - u_base));
  if (d > 4.0) rgb = mix(rgb, u_haze, within * 0.9);

  if (d > 4.0 && u_altitude < u_base) {
    float aspect = czm_viewport.z / czm_viewport.w;
    vec2 uv = vec2(v_textureCoordinates.x * aspect, v_textureCoordinates.y);
    if (u_rain > 0.0) rgb = mix(rgb, vec3(0.8, 0.85, 0.9) * max(0.15, u_light), drops(uv + vec2(v_textureCoordinates.y * 0.05, 0.0), 9.0, 0.06, 0.35) * 0.35);
    if (u_snow > 0.0) rgb = mix(rgb, vec3(0.97) * max(0.2, u_light), min(1.0, drops(uv * 0.8 + 0.02 * sin(u_time + uv.y * 9.0), 1.6, 0.16, 0.06)) * 0.45);
  }
  out_FragColor = vec4(rgb, color.a);
}`;function A(f,v,A,j,M,N){let{scene:P}=A,{globe:F}=P,I=e=>new v.Cartesian3(e[0],e[1],e[2]),L=i(),R=m(),z=new f.GeographicTilingScheme,B=new f.CustomHeightmapTerrainProvider({width:65,height:65,tilingScheme:z,credit:o.source,callback:async(e,t,n)=>{let r=d(e,t,n),g=`${n}/${e}/${t}`;return function(e,t,n,r){let g=a(e),c=new Float32Array(4225),[l,u]=[-180+t*g,90-n*g],o=i().map(e=>e.data.pad).filter(e=>e.west<l+g&&e.east>l&&e.south<u&&e.north>u-g);for(let e=0;e<65;e++)for(let i=0;i<65;i++){let a=e*65+i,l=-180+(t+i/64)*g,u=90-(n+e/64)*g,f=o.some(e=>l>e.west+1e-9&&l<e.east-1e-9&&u>e.south+1e-9&&u<e.north-1e-9);c[a]=(r&&r.kinds[a]!==255?r.heightsM[a]:0)+b(l,u)-(f?y:0)}return c}(n,e,t,r?.code===`1`?await c(g,await u(r.index.id)(g),r.index,r.scaleM):null)}});B.getTileDataAvailable=_,B.errorEvent.addEventListener(()=>{}),A.terrainProvider=B,F.depthTestAgainstTerrain=!0,F.showGroundAtmosphere=!1,F.enableLighting=!0,F.baseColor=v.Color.fromCssColorString(`#26405a`),P.fog.renderable=!1;let V=(e,t)=>{let n=new f.UrlTemplateImageryProvider({url:`/waypoint/world/${e}/image/{z}/{x}/{y}.webp`,tilingScheme:z,tileWidth:256,tileHeight:256,...t});return n.errorEvent.addEventListener(()=>{}),P.imageryLayers.addImageryProvider(n),n};V(o.id,{maximumLevel:O});for(let e of s()){let{credit:t}=e.imagery,n=N?e.imagery.levels.slice(0,-1):e.imagery.levels,r=V(e.index.id,{credit:t,rectangle:v.Rectangle.fromDegrees(...e.index.bounds),minimumLevel:n[0].level,maximumLevel:n.at(-1).level}),i=r.requestImage.bind(r);r.requestImage=(t,n,r,a)=>S(e,t,n,r)?i(t,n,r,a):Promise.reject(Error(`없는 영상`))}P.skyAtmosphere=new f.SkyAtmosphere,P.light=new f.SunLight({intensity:2.2}),P.sun=new f.Sun;let H=P.primitives.add(new f.PointPrimitiveCollection),U=new Set,W=l.medium,G=P.primitives.add(new f.PolylineCollection),K=``,q=(e,t,n)=>{let r=R.sample(t,n);return`missing`in r?e.data.referenceHeightM:r.altitudeM},J=new Set;function Y(e,t,[n,r,i,a]){let b=v.Quaternion.multiply(new v.Quaternion(n,r,i,a),new v.Quaternion(1,0,0,0),new v.Quaternion);return v.Matrix4.multiply(f.Transforms.eastNorthUpToFixedFrame(I(e)),v.Matrix4.fromTranslationQuaternionRotationScale(I(t),b,new v.Cartesian3(1,1,1)),new v.Matrix4)}let X=e=>v.Matrix4.multiplyByPointAsVector(P.camera.viewMatrix,I(e),new v.Cartesian3),Z={frame:n([6378137,0,0]),at:new v.Cartesian2,drift:new v.Cartesian2,altitudeM:0,light:1,time:0,weather:null,haze:new v.Cartesian3(...C)},Q=(e,t=0)=>()=>Z.weather?e(Z.weather):t,$=null;return P.postProcessStages.add(new f.PostProcessStage({fragmentShader:k,uniforms:{u_up:()=>X(Z.frame.up),u_east:()=>X(Z.frame.east),u_north:()=>X(Z.frame.north),u_haze:()=>Z.haze,u_at:()=>Z.at,u_drift:()=>Z.drift,u_fine:()=>Number(W.fineClouds),u_altitude:()=>Z.altitudeM,u_time:()=>Z.time,u_light:()=>Z.light,u_base:Q(e=>e.cloudBaseM,9e3),u_cover:Q(e=>e.cloudCover01),u_visibility:Q(e=>e.visibilityM,6e4),u_top:Q(e=>e.visibilityM<2500&&e.precipitation===`none`?350:Math.min(e.visibilityM<1e4?3e3:1500,e.cloudBaseM),1500),u_rain:Q(e=>Number(e.precipitation===`rain`)),u_snow:Q(e=>Number(e.precipitation===`snow`))}})),{bodyMatrix:Y,get ports(){return[...U].map(e=>e.id)},get daylight(){return Z.light},update(i,a,c){let l=n(i.originM,i.axisM),u=l.toEcef(i.localM),o=e(u);(function(e,t){for(let n of L){let r=g(n.data.reference,[e,t]),i=M[n.id]?.getNode(`BUILDINGS`);if(i&&(i.show=r<W.buildingsKm),U.has(n)||r>(N?D:E))continue;U.add(n);let[a,c]=n.data.reference,{pad:l}=n.data;j(n.id,{modelMatrix:f.Transforms.eastNorthUpToFixedFrame(v.Cartesian3.fromDegrees(a,c,n.data.referenceHeightM+b(a,c))),shadows:f.ShadowMode.RECEIVE_ONLY}),R.request([l.west,l.south,l.east,l.north],1);for(let e of n.runways)for(let t=0;t<=e.lengthM;t+=T)for(let r of[-1,1]){let[i,a]=ee(e,t),b=r*(e.widthM/2+2),g=n.frame.toEcef([i+e.dir[1]*b,a-e.dir[0]*b,h(e,t)+.5]);H.add({position:I(g),pixelSize:5,color:t>e.lengthM-600?v.Color.fromCssColorString(`#ffd27a`):v.Color.WHITE,scaleByDistance:new v.NearFarScalar(200,1,12e3,.35)})}}})(o.lonDeg,o.latDeg),A.clock.currentTime=v.JulianDate.fromDate(new Date(i.simUtcMs)),Z.frame=l,Z.altitudeM=P.camera.positionCartographic.height-b(o.lonDeg,o.latDeg);let[s,m]=l.toLocal($??u);Z.at=new v.Cartesian2(Z.at.x+i.localM[0]-s,Z.at.y+i.localM[1]-m),$=u,Z.time+=c;let y=v.Matrix3.multiplyByVector(f.Transforms.computeTemeToPseudoFixedMatrix(A.clock.currentTime),f.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(A.clock.currentTime),new v.Cartesian3),d=r([y.x,y.y,y.z],l.up)/Math.hypot(y.x,y.y,y.z);Z.light=w((d+.1)/.3,0,1),Z.haze=new v.Cartesian3(...C.map((e,t)=>p[t]+(e-p[t])*Z.light*(1-.25*(a?.weather.cloudCover01??0))));let _=a&&Z.altitudeM<a.weather.cloudBaseM?a.weather.cloudCover01:0;if(P.light.intensity=2.2*(1-.6*_),P.shadowMap.darkness=.3+.6*_,H.show=Z.light<.5||(a?.weather.visibilityM??1e5)<7e3,!a)return;Z.weather=a.weather;let[S,O]=a.weather.windEnuMps;Z.drift=new v.Cartesian2(Z.drift.x-S*c/2600,Z.drift.y-O*c/2600),function(t){let n=t.ops?.guide?t.ops.taxi:null,r=n?`${n.requestId}:${R.waiting}`:``;if(r===K||(K=r,G.removeAll(),!n))return;let i=L.find(e=>e.id===n.portId);G.add({width:7,material:f.Material.fromType(`Color`,{color:v.Color.fromCssColorString(`#5fe08a`).withAlpha(.85)}),positions:n.points.map(([t,n])=>{let{lonDeg:r,latDeg:a}=e(i.frame.toEcef([t,n,0]));return v.Cartesian3.fromDegrees(r,a,q(i,r,a)+.35+b(r,a))})})}(a.state),function(e){for(let t of J){let n=M[t];n&&(n.show=e.some(e=>e.id===t))}for(let r of e){J.has(r.id)||(J.add(r.id),j(`hani12-far`,{key:r.id}));let e=M[r.id];if(!e)continue;let i=L.find(e=>r.id.startsWith(e.id))??L[0];e.modelMatrix=Y(n(x(r.lonDeg,r.latDeg,(r.altitudeM??q(i,r.lonDeg,r.latDeg))+b(r.lonDeg,r.latDeg))).originM,[0,0,1.35],t(r.headingRad,r.pitchRad,0))}}(a.others)},setQuality(e){W=e,F.maximumScreenSpaceError=e.terrainPx*(N?2:1)},dispose(){R.cancel(1)}}}export{A as createEarth};