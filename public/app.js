"use strict";
/* ===== Rialto · клиент ===== */
const $=(s,e=document)=>e.querySelector(s),$$=(s,e=document)=>[...e.querySelectorAll(s)];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const logo=s=>`<svg width="${s}" height="${s}" viewBox="0 0 40 40" aria-hidden="true"><path fill="#fff" d="M18.6 5a15 15 0 000 30z" transform="translate(0 2.6)"/><path fill="#00E5A0" d="M21.4 5a15 15 0 010 30z" transform="translate(0 -2.6)"/></svg>`;
const brand=()=>{const w='<span class="wt">Rialto<small>Private Trading Terminal</small></span>';$("#lg1").innerHTML=logo(40)+w;$("#lg2").innerHTML=logo(28)+w};brand();
const fm=v=>{v=+v;if(!isFinite(v)||v===0)return"—";return v>=100?v.toFixed(2):v>=1?v.toFixed(3):v>=.01?v.toFixed(4):v.toFixed(6)};
const fu=v=>"$"+(+v).toLocaleString("en-US",{maximumFractionDigits:2,minimumFractionDigits:2});
const short=n=>{n=+n;if(!isFinite(n))return"—";const a=Math.abs(n);return a>=1e9?(n/1e9).toFixed(2)+"B":a>=1e6?(n/1e6).toFixed(2)+"M":a>=1e3?(n/1e3).toFixed(1)+"K":a>=1?n.toFixed(2):n.toPrecision(2)};
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pct=v=>(v>=0?"+":"−")+Math.abs(v).toFixed(2)+"%";
const pc2=pct;
const sg=v=>(v>=0?"+":"−")+fu(Math.abs(v));
const ago=t=>{const m=Math.max(0,(Date.now()-t)/6e4|0);return m<1?"только что":m<60?m+" мин назад":m<1440?(m/60|0)+" ч назад":(m/1440|0)+" дн назад"};
const fcd=t=>{const s=Math.max(0,((t||0)-Date.now())/1000|0);return[s/3600|0,s/60%60|0,s%60].map(v=>String(v|0).padStart(2,"0")).join(":")};
const NM={rm:localStorage.rialto_rm=="1"||matchMedia("(prefers-reduced-motion:reduce)").matches?1:0};
const CS=()=>{const s=getComputedStyle(document.body),g=k=>s.getPropertyValue(k).trim();return{u:g("--up"),d:g("--dn"),ur:g("--ur"),dr:g("--dr")}};
if(localStorage.rialto_mono=="1")document.body.classList.remove("cl");

/* ===== состояние ===== */
let ME=null,ST=null,PX={},LIST=[],SP={},KL={},KLT={},KLP={},DEPTH=null,TPX=[],INFO=null,POS=[],ORD=[],HIS=[],bal=0,STB=0,SIG=[],STATS={},LASTSET="",AN=null,NEWS=null,LB=[],EQ=[],ws=null;
let cur="BTC",side="L",lev=10,sigInit=0;
const SEEN=new Set(),HID=new Set(JSON.parse(localStorage.rialto_hid||"[]"));
const BOT={on:1,auto:0,min:5,push:0,ptrade:1,risk:1,maxp:3,daily:5,strat:{tp:1,smc:1,sq:1,rr:1,ls:1,ob:1,bb:1,vx:1,sr:1,dv:1},tf:{"15m":1,"1h":1,"4h":1}};
const STR={tp:"Trend Pullback",smc:"SMC Retest",sq:"Squeeze Breakout",rr:"Range Reversion",ls:"Liquidity Sweep",ob:"OB + FVG",bb:"Breaker Retest",vx:"Squeeze Expansion",sr:"Session Raid",dv:"Divergence + CHoCH"},HTF={"15m":["1h","4h"],"1h":["4h","1D"],"4h":["1D","1D"]};
const px=s=>PX[s]?PX[s].p||0:0,chg=s=>PX[s]?PX[s].c||0:0;
const pnl=p=>p.m*p.l*(px(p.s)/p.e-1)*(p.d=="L"?1:-1);
const live=g=>g.st=="act"||g.st=="tp1",vis=g=>BOT.on&&BOT.strat[g.strat]&&BOT.tf[g.tf]&&!g.hid&&g.score>=BOT.min;

/* ===== API ===== */
async function API(path,body){
  const r=await fetch("/api/"+path,{method:body===undefined?"GET":"POST",headers:body===undefined?{}:{"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),credentials:"same-origin"});
  if(r.status===401&&path!=="login"){if(!API.quiet)go("login");throw new Error("auth")}
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||("Ошибка "+r.status));
  return j}
function toast(t){const b=$("#toasts");while(b.children.length>=3)b.firstChild.remove();const d=document.createElement("div");d.className="toast";d.textContent=t;b.appendChild(d);try{navigator.vibrate&&navigator.vibrate(12)}catch{}setTimeout(()=>d.remove(),4200)}
function toastSig(g){const b=$("#toasts"),L=g.d=="L";while(b.children.length>=3)b.firstChild.remove();const d=document.createElement("div");d.className="toast sgt "+(L?"L":"S");
 d.innerHTML=`<span class="cn">${coin(g.s,32)}<span><b>${L?"LONG":"SHORT"} ${esc(g.s)}</b><small class="mu">${esc(STR[g.strat]||g.strat)} · ${g.tf}</small></span></span><span class="tsc mo">${g.score.toFixed(1)}</span><div class="tl mo">Вход ${fm(g.e)} · SL ${fm(g.sl)} · TP ${fm(g.tp2)}</div>`;
 d.onclick=()=>{d.remove();showSig(g)};b.appendChild(d);try{navigator.vibrate&&navigator.vibrate([10,40,10])}catch{}setTimeout(()=>d.remove(),8000)}

const S=[["Rialto","Private Trading Terminal. Реальные котировки, виртуальный счёт, ни одного настоящего доллара."],["Сигналы с оценкой и планом","Десять стратегий на 15m, 1h и 4h. Каждый сигнал получает оценку из 10, уровни входа, стопа и тейков."],["Анализ в одном месте","Структура рынка, ликвидность, CVD, режим волатильности и торговые сессии, а ещё новости и календарь событий."]];
let si=0;
$("#ic").innerHTML=S.map(s=>`<div class="sl"><h2>${s[0]}</h2><p>${s[1]}</p></div>`).join("")+`<div class="dots">${S.map(()=>"<i></i>").join("")}</div><div class="row"><button id="sk" class="mu">Пропустить</button><div class="sp"></div><button class="pri" id="nx">Далее</button></div>`;
function showS(){$$(".sl").forEach((e,i)=>e.classList.toggle("on",i==si));$$(".dots i").forEach((e,i)=>e.classList.toggle("on",i<=si));$("#nx").textContent=si==S.length-1?"Начать":"Далее";T3.t=0}

/* ===== вход ===== */
const go=id=>{const sp=$("#splash");if(sp)sp.remove();$$(".scr").forEach(e=>e.classList.toggle("on",e.id==id));$("#c3").style.display=id=="app"?"none":"block";if(typeof T3!=="undefined")T3.t=0;if(id=="app")tab(0)};
$("#nx").onclick=()=>si<S.length-1?(si++,showS()):(localStorage.rialto_intro=1,go("login"));
$("#sk").onclick=()=>{localStorage.rialto_intro=1;go("login")};
$("#eye").onclick=()=>{const p=$("#pw"),h=p.type=="password";p.type=h?"text":"password";$("#eye").textContent=h?"Скрыть":"Показать"};
$("#lf").onsubmit=async e=>{e.preventDefault();const u=$("#u").value.trim(),pw=$("#pw").value,f=$("#lf"),b=$("#lbtn");f.classList.remove("shk");
 if(!u||!pw){void f.offsetWidth;f.classList.add("shk");$("#lerr").textContent="Введите логин и пароль";return}
 $("#lerr").textContent="";b.disabled=true;b.classList.add("ld");
 try{await API("login",{login:u,password:pw});$("#pw").value="";await enterApp()}
 catch(err){void f.offsetWidth;f.classList.add("shk");$("#lerr").textContent=err.message}
 b.disabled=false;b.classList.remove("ld")};

/* 3D intro */
const T3={t:0,mx:0,my:0};
try{
const GR=0x2EBD85,RD=0xF6465D,BL=0x4C8DFF,WH=0xF2F2F2;
const rd=new THREE.WebGLRenderer({canvas:$("#c3"),alpha:true,antialias:true}),sc=new THREE.Scene(),cam=new THREE.PerspectiveCamera(42,1,.1,50);cam.position.set(0,0,9);
const O=(g,c=WH,f=.14,o=.95)=>{const h=new THREE.Group();h.add(new THREE.LineSegments(new THREE.EdgesGeometry(g,20),new THREE.LineBasicMaterial({color:c,transparent:true,opacity:o})));if(f)h.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:f,depthWrite:false,side:THREE.DoubleSide})));return h};
const at=(h,x,y,z)=>{h.position.set(x,y,z);return h};
const G=[],I=[];for(let i=0;i<6;i++){const g=new THREE.Group(),n=new THREE.Group();g.add(n);g.visible=false;sc.add(g);G.push(g);I.push(n)}
const nz=n=>{const b=new THREE.Box3().setFromObject(n),c=b.getCenter(new THREE.Vector3()),z=b.getSize(new THREE.Vector3()),k=5.5/Math.max(z.x,z.y,z.z);n.scale.setScalar(k);n.position.copy(c).multiplyScalar(-k)};
// 0 candles
[[-1.8,-1,-2,-.8],[-1,-1.5,-1.8,-.8],[-1.4,-.2,-1.6,0],[-.2,.5,-.4,.8],[.5,.2,-.1,.9],[.2,1.4,0,1.7],[1.4,2.2,1.2,2.5]].forEach((q,i)=>{const col=q[1]>q[0]?GR:RD,top=Math.max(q[0],q[1]),bot=Math.min(q[0],q[1]),x=(i-3)*.85;I[0].add(at(O(new THREE.BoxGeometry(.5,top-bot,.5),col,.35),x,(top+bot)/2,0),at(O(new THREE.BoxGeometry(.05,q[3]-q[2],.05),col,.9),x,(q[2]+q[3])/2,0))});
I[0].add(at(O(new THREE.BoxGeometry(6.4,.1,1.6),WH,.1),0,-2.35,0));
// 1 candles
const CN=[];for(let i=0;i<10;i++)for(let j=0;j<10;j++){const m=at(O(new THREE.BoxGeometry(.3,1,.3).translate(0,.5,0),(i*7+j*3)%5<3?GR:RD,.3),(i-4.5)*.5,-1,(j-4.5)*.5);I[1].add(m);CN.push([m,i,j])}
I[1].rotation.x=.45;
// 2 lever
const bm=new THREE.Group();bm.add(O(new THREE.BoxGeometry(6,.14,.6),WH,.25),at(O(new THREE.BoxGeometry(.5,.5,.5),GR,.4),-2.5,.34,0),at(O(new THREE.BoxGeometry(1.1,1.1,.9),RD,.35),2.35,.62,0));I[2].add(bm,at(O(new THREE.ConeGeometry(.7,1.1,3),BL,.3),0,-.7,0));
// 3 surface
const pg=new THREE.PlaneGeometry(6,6,26,26);pg.rotateX(-Math.PI/2);pg.setAttribute("color",new THREE.BufferAttribute(new Float32Array(27*27*3),3));const sf=new THREE.Mesh(pg,new THREE.MeshBasicMaterial({vertexColors:true,wireframe:true}));I[3].add(sf);I[3].rotation.x=.5;
// 4 layers
[[BL,-1.1],[WH,0],[GR,1.1]].forEach(a=>{const p=O(new THREE.PlaneGeometry(5,3),a[0],.1);p.position.set(0,0,a[1]);p.rotation.x=-.9;I[4].add(p)});
const lp=[];for(let i=0;i<30;i++)lp.push(new THREE.Vector3(-2.3+i*.16,Math.sin(i*.5)*.35+i*.03-.3,0));const ln=new THREE.Line(new THREE.BufferGeometry().setFromPoints(lp),new THREE.LineBasicMaterial({color:GR}));ln.rotation.x=-.9;ln.position.z=1.1;ln.position.y=.5;I[4].add(ln);
[[-1,GR],[.1,RD],[1.2,BL]].forEach(a=>{const z=O(new THREE.BoxGeometry(1,.5,.02),a[1],.35);z.rotation.x=-.9;z.position.set(a[0],.3,0);I[4].add(z)});
// 5 podium
[[-1.7,2.2,BL],[0,3.2,GR],[1.7,1.4,WH]].forEach(a=>{I[5].add(at(O(new THREE.BoxGeometry(1.4,a[1],1.4),a[2],.22),a[0],a[1]/2,0),at(O(new THREE.IcosahedronGeometry(.3,0),a[2],.5),a[0],a[1]+.5,0))});
I.forEach(nz);
const rs=()=>{const w=innerWidth,h=innerHeight;rd.setPixelRatio(Math.min(devicePixelRatio,2));rd.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix()};rs();addEventListener("resize",rs);
addEventListener("pointermove",e=>{T3.mx=e.clientX/innerWidth-.5;T3.my=e.clientY/innerHeight-.5});
const pp=pg.attributes.position,pc=pg.attributes.color,cc=new THREE.Color();let last=performance.now();
(function L(n){requestAnimationFrame(L);const lg=$("#login").classList.contains("on");if(!lg&&!$("#intro").classList.contains("on"))return;const sx=lg?0:si;T3.t+=(n-last)/1000;last=n;const t=n/1000,w=innerWidth,h=innerHeight,asp=w/h,vh=2*9*Math.tan(.3665),ppu=h/vh;let cx,cy,av,ah;
if(lg){if(w>=900){cx=(w-460)/2;cy=h*.42;av=h*.52;ah=w-620}else{const fh=$("#lf").offsetHeight;cx=w/2;cy=Math.max(h*.18,(h-fh)/2+20);av=Math.max(120,h-fh-150);ah=w*.7}}else{const ch=$("#ic").offsetHeight+70;if(asp<1){cx=w/2;cy=(h-ch)/2;av=(h-ch)*.8;ah=w*.92}else{cx=504+(w-504)/2;cy=h*.46;av=h*.78;ah=w-552}}
const e=1-Math.pow(1-Math.min(1,T3.t*1.6),3),z=Math.max(.25,Math.min(1.5,Math.min(ah,av)/(6.2*ppu)))*(.6+.4*e);
G.forEach((g,i)=>g.visible=i==sx);const g=G[sx];g.position.set((cx/w-.5)*vh*asp,(.5-cy/h)*vh,0);g.scale.setScalar(z);g.rotation.y=NM.rm?.5:t*.25+T3.mx*.6;if(![1,3,4].includes(sx))g.rotation.x=T3.my*.3;
CN.forEach(c=>{c[0].scale.y=.25+(Math.sin(t*1.2+c[1]*.6)+Math.cos(t*1.1+c[2]*.5)+2)*.5});bm.rotation.z=Math.sin(t*.9)*.2;
if(sx==3){for(let i=0;i<pp.count;i++){const x=pp.getX(i),y=pp.getZ(i),v=Math.sin(x*1.1+t*.8)*.4+Math.cos(y*.9-t*.6)*.4+Math.sin(Math.hypot(x,y)*1.6-t)*.3;pp.setY(i,v);cc.setHSL(.6-Math.max(0,Math.min(1,(v+1)/2))*.6,.85,.5);pc.setXYZ(i,cc.r,cc.g,cc.b)}pp.needsUpdate=pc.needsUpdate=true}
rd.render(sc,cam)})(last)}catch(e){}

const CO={BTC:["#F7931A",`<text x="12" y="17" text-anchor="middle" font-size="14" font-weight="700" fill="#fff" font-family="Geist,Arial,sans-serif">₿</text>`],
ETH:["#627EEA",`<path fill="#fff" d="M12 4.5l5 7.7-5 2.9-5-2.9z"/><path fill="#fff" fill-opacity=".65" d="M12 19.5l5-7-5 2.9-5-2.9z"/>`],
SOL:["#7A4CE0",`<path fill="#fff" d="M7.4 7h10.4l-1.7 2.4H5.7zM7.4 14.6h10.4l-1.7 2.4H5.7zM5.7 10.8h10.4l1.7 2.4H7.4z"/>`],
BNB:["#E0A91B",`<path fill="#fff" d="M12 5l2.2 2.2L12 9.4 9.8 7.2zM5 12l2.2-2.2L9.4 12l-2.2 2.2zM19 12l-2.2 2.2L14.6 12l2.2-2.2zM12 19l-2.2-2.2L12 14.6l2.2 2.2zM12 10.4l1.6 1.6-1.6 1.6-1.6-1.6z"/>`],
XRP:["#3A4048",`<path fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M6.5 7l5.5 5 5.5-5M6.5 17l5.5-5 5.5 5"/>`],
DOGE:["#C2A633",`<text x="12" y="17" text-anchor="middle" font-size="14" font-weight="700" fill="#fff" font-family="Geist,Arial,sans-serif">Ð</text>`],
AVAX:["#E84142",`<path fill="#fff" d="M12 6l6.5 11.5h-3.5L12 12.2 9 17.5H5.5z"/>`],
LINK:["#2A5ADA",`<path fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" d="M12 5l6 3.5v7L12 19l-6-3.5v-7z"/>`],
TON:["#0098EA",`<path fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" d="M7 7.5h10L12 17.5zM12 7.5v10"/>`],
ARB:["#28A0F0",`<path fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" d="M12 5l6 3.5v7L12 19l-6-3.5v-7zM9.6 15l2.4-6 2.4 6"/>`],
SUI:["#4DA2FF",`<path fill="#fff" d="M12 5.5c3.6 4.2 5 6 5 8.2a5 5 0 01-10 0c0-2.2 1.4-4 5-8.2z"/>`],
INJ:["#0AB6C9",`<path fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" d="M8 7.5h8M12 7.5v9M8 16.5h8"/>`]};
const svgcoin=(s,z=24)=>{const c=CO[s]||["#444",`<text x="12" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${s[0]}</text>`];return`<svg class="coin" width="${z}" height="${z}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="${c[0]}"/>${c[1]}</svg>`};

const LSRC=[s=>`https://bin.bnbstatic.com/static/assets/logos/${s}.png`,s=>`https://assets.coincap.io/assets/icons/${s.toLowerCase()}@2x.png`,s=>`https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color/${s.toLowerCase()}.png`];
const lsrc=s=>{const b=s.replace(/^(1000000|1000|1M)/,"");return LSRC.map(f=>f(b))};
let LFAIL={};try{LFAIL=JSON.parse(localStorage.rialto_lf||"{}")}catch{}
function cerr(im){const w=im.parentNode,s=w.dataset.s,L=lsrc(s),i=+im.dataset.i+1;if(i<L.length){im.dataset.i=i;im.src=L[i]}else{im.remove();LFAIL[s]=1;try{localStorage.rialto_lf=JSON.stringify(LFAIL)}catch{}}}
const coin=(s,z=24)=>{if(CO[s])return svgcoin(s,z);const l=esc((s.replace(/^\d+/,"")[0])||"?");
 return`<span class="coin cim" data-s="${esc(s)}" style="width:${z}px;height:${z}px;font-size:${Math.round(z*.42)}px"><i>${l}</i>${LFAIL[s]?"":`<img alt="" loading="lazy" referrerpolicy="no-referrer" data-i="0" src="${lsrc(s)[0]}" onerror="cerr(this)" onload="this.parentNode.classList.add('ok')">`}</span>`};

/* tabs */
const IC=["M3 11l9-7 9 7v9H3z","M4 18l5-6 4 3 7-9","M12 3a9 9 0 100 18 9 9 0 000-18M3 12h18M12 3c3 3 3 15 0 18","M5 4h14v16H5zM8 9h8M8 13h8","M12 8a4 4 0 100 8 4 4 0 000-8M12 2v3M12 19v3M2 12h3M19 12h3","M6 17v-6a6 6 0 0112 0v6l1.5 2h-15zM10 21h4"],TN=["Главная","Торговля","Анализ","Новости","Настройки","Сигналы"],PG=["#p0","#t","#p2","#p3","#p4","#p5"];let ct=0;
$("#tabs").innerHTML=[0,1,5,2,4].map(i=>`<button class="tab" data-i="${i}"><svg viewBox="0 0 24 24"><path d="${IC[i]}"/></svg>${TN[i]}${i==5?'<i class="bdg" id="sbd" style="display:none"></i>':""}</button>`).join("");
function tab(i){ct=i;$$(".tab").forEach(e=>e.classList.toggle("on",+e.dataset.i==i));PG.forEach((s,j)=>$(s).classList.toggle("on",i==j));i==1&&(openT(),sched(),renderBot(),rb(),lsr());i==0&&(renderHome(),loadEq(),loadLB());i==2&&(startG(),anOpen());i==4&&renderSet();i==5&&(SIG.forEach(g=>SEEN.add(g.id)),loadSigs(),renderSig(),bbadge())}
$$(".tab").forEach(e=>e.onclick=()=>tab(+e.dataset.i));
const cv=c=>{const r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;const x=c.getContext("2d");x.scale(d,d);return[x,r.width,r.height]};

/* ===== данные: цены, свечи, WebSocket ===== */
const TFM={"1m":6e4,"5m":3e5,"15m":9e5,"1h":36e5,"4h":144e5,"1D":864e5};
let TF="1h";
const ser=s=>KL[s+"|"+TF]||[];
const ft=ts=>{const d=new Date(ts);return TF=="1D"?d.toLocaleDateString("ru",{day:"numeric",month:"short"}):d.toLocaleTimeString("ru",{hour:"2-digit",minute:"2-digit"})};
const spark=s=>{const a=SP[s];if(!a||a.length<5)return'<svg width="54" height="22"></svg>';const mn=Math.min(...a),mx=Math.max(...a);return`<svg width="54" height="22" viewBox="0 0 54 22"><polyline fill="none" stroke="${chg(s)>=0?CS().u:CS().d}" stroke-width="1.3" points="${a.map((x,i)=>`${(i*54/(a.length-1)).toFixed(1)},${(20-(x-mn)/((mx-mn)||1)*18).toFixed(1)}`).join(" ")}"/></svg>`};
function applySymbols(sy){LIST=sy.list;for(const x of LIST){const e=PX[x.s]||(PX[x.s]={});if(!e.live||Date.now()-e.live>5000){e.p=x.p;e.mk=x.p;e.c=x.c;e.fr=x.fr;e.qv=x.qv}e.ml=x.ml}if(ME)ME.prov=sy.prov}
async function loadK(s,tf){const k=s+"|"+tf;if(KL[k]&&Date.now()-KLT[k]<120000)return;if(KLP[k])return KLP[k];
 KLP[k]=API(`klines?s=${s}&tf=${tf}&limit=500`).then(r=>{KL[k]=r.k.map(x=>({t:x[0],o:x[1],h:x[2],l:x[3],c:x[4],v:x[5],d:x[6]}));KLT[k]=Date.now()}).catch(()=>{}).finally(()=>delete KLP[k]);return KLP[k]}
// живая свеча: последняя цена обновляет текущую свечу, на границе периода открывается новая
function tickK(s,p){const now=Date.now();for(const tf in TFM){const a=KL[s+"|"+tf];if(!a||!a.length)continue;const l=a[a.length-1];if(Math.abs(p/l.c-1)>.06)continue;
 if(now>=l.t+TFM[tf]){const t=l.t+TFM[tf]*Math.floor((now-l.t)/TFM[tf]);a.push({t,o:p,h:p,l:p,c:p,v:0,d:null})}else{l.c=p;if(p>l.h)l.h=p;if(p<l.l)l.l=p}}}
function onPx(d){for(const s in d){const v=d[s],e=PX[s]||(PX[s]={});e.p=v[0];e.mk=v[1];e.c=v[2];e.fr=v[3];e.h=v[4];e.l=v[5];e.qv=v[6];e.nf=v[7];e.live=Date.now();tickK(s,v[0])}uiTick()}
let uq=0;function uiTick(){if(uq)return;uq=requestAnimationFrame(()=>{uq=0;upd();hu();updBot();lsu();sigLive();if(ct==1){rb();calc();sched()}})}
function connectWS(){if(ws&&ws.readyState<2)return;ws=new WebSocket((location.protocol=="https:"?"wss://":"ws://")+location.host+"/ws");
 ws.onopen=sendSub;
 ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}if(m.t=="feed"){toast(m.ok?"Цены биржи снова обновляются":"Нет свежих данных биржи: торговый движок приостановлен до восстановления");return}if(m.t=="px")onPx(m.d);else if(m.t=="acct")applyState(m.d);else if(m.t=="toast")toast(m.m);else if(m.t=="sigs")sigHint()};
 ws.onclose=()=>setTimeout(()=>{if(ME)connectWS()},2000)}
function sendSub(){if(!ws||ws.readyState!=1)return;const set=new Set(document.hidden?[]:LIST.slice(0,100).map(x=>x.s));POS.forEach(p=>set.add(p.s));ORD.forEach(o=>set.add(o.s));set.add(cur);ws.send(JSON.stringify({t:"sub",s:[...set]}))}
document.addEventListener("visibilitychange",()=>{sendSub();if(!document.hidden&&ME){KLT[cur+"|"+TF]=0;loadK(cur,TF).then(sched);loadBase().catch(()=>{});loadSigs()}});
/* ===== состояние счёта ===== */
function applyState(st){ST=st;bal=st.bal;STB=st.startBal;POS=st.pos;ORD=st.ord;HIS=st.his;Object.assign(BOT,st.set);LASTSET=JSON.stringify(BOT);upd();renderBot();if($("#cl"))calc();bsync();sendSub();if(ct==0)renderHome();sched()}
async function loadBase(){const [st,sy,sp]=await Promise.all([API("state"),API("symbols"),API("sparks").catch(()=>({}))]);applySymbols(sy);SP=sp;applyState(st)}
async function enterApp(){
 try{ME=await API("me");$("#who").textContent=ME.name[0].toUpperCase();$("#who").title=ME.name;await loadBase()}
 catch(e){if(e.message=="auth")return;toast(e.message);setTimeout(enterApp,3000);return}
 go("app");hu.c=null;hu();renderSet();connectWS();loadK(cur,TF).then(sched);startPollers();loadSigs();if(!ST.chosen)askBalance();
}
/* ===== опросы ===== */
async function pollMarket(){if(ct!=1||document.hidden)return;const s=cur;try{const [d,t]=await Promise.all([API("depth?s="+s),API("trades?s="+s)]);if(s==cur){DEPTH=d;TPX=t.t;rb()}}catch{}}
async function loadInfo(){const s=cur;try{const i=await API("info?s="+s);if(s==cur){INFO=i;hu()}}catch{}}
function startPollers(){if(startPollers.on)return;startPollers.on=1;
 setInterval(pollMarket,2500);setInterval(()=>{if(ct==1&&!document.hidden)loadInfo()},30000);
 setInterval(()=>API("symbols").then(applySymbols).catch(()=>{}),60000);setInterval(()=>API("sparks").then(x=>{SP=x}).catch(()=>{}),600000);
 setInterval(()=>{if(ct==0&&!document.hidden){loadLB();loadEq()}},60000);setInterval(()=>{if(ct==2&&!document.hidden)anRefresh()},120000);
 setInterval(()=>{cd();if(ME&&!document.hidden)hu()},1000)}
/* ===== действия со счётом (всё считает сервер) ===== */
const closeSheet=()=>{$("#rt").classList.remove("open");$("#bd").classList.remove("on")};
async function submit(){const d=draft(),b=$("#go");b.disabled=true;
 try{const r=await API("order",{s:cur,d:side,type:otype,m:d.m,l:lev,sl:d.sl,tp:d.tp,e:+$("#lp").value||0});applyState(r.state);if(otype=="l")toast(r.msg);$("#sl").value=$("#tp").value="";closeSheet();pmode=otype=="l"?"ord":"pos";renderBot()}
 catch(e){toast(e.message)}b.disabled=false;calc()}
async function closeP(id,f){try{const r=await API("close",{id,f});applyState(r.state)}catch(e){toast(e.message)}}
async function cancelOrd(id){try{const r=await API("cancel",{id});applyState(r.state);toast(r.msg)}catch(e){toast(e.message)}}
async function modPos(id){const p=POS.find(x=>x.id==id);if(!p)return;try{const r=await API("modify",{id,sl:p.sl,tp:p.tp});applyState(r.state)}catch(e){toast(e.message);loadBase()}}
async function openSigAPI(g){try{const r=await API("signals/open",{id:g.id});applyState(r.state);loadSigs()}catch(e){toast(e.message)}}
/* ===== push ===== */
const urlB64=s=>{const p="=".repeat((4-s.length%4)%4),b=(s+p).replace(/-/g,"+").replace(/_/g,"/"),r=atob(b);return Uint8Array.from([...r].map(c=>c.charCodeAt(0)))};
async function pushOn(){
 if(!("serviceWorker" in navigator)||!("PushManager" in window)||!window.Notification)throw new Error("Браузер не поддерживает push. На iPhone и iPad откройте Rialto с экрана «Домой» (Поделиться → На экран «Домой»)");
 const perm=await Notification.requestPermission();
 if(perm!=="granted")throw new Error("Разрешение не выдано. Включите уведомления для Rialto в настройках устройства");
 const k=await API("push/key");if(!k.on)throw new Error("На сервере не заданы VAPID-ключи (VAPID_PUBLIC_KEY и VAPID_PRIVATE_KEY)");
 const reg=await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64(k.key)});
 await API("push/sub",{sub:sub.toJSON()});localStorage.rialto_push=1;pushUI();toast("Уведомления подключены")}
async function pushOff(){try{const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription();if(sub){await API("push/unsub",{endpoint:sub.endpoint});await sub.unsubscribe()}localStorage.rialto_push="";pushUI()}catch{}}
async function askPush(){try{await pushOn()}catch(e){BOT.push=0;bsync();toast(e.message)}}
function pushUI(){const e=$("#pst");if(e)e.textContent=localStorage.rialto_push?"Это устройство подключено":"Устройство не подключено"}
/* ===== сохранение настроек бота ===== */
let svT=0;
function saveSetMaybe(){const j=JSON.stringify(BOT);if(!ST||j===LASTSET)return;const was=JSON.parse(LASTSET||"{}").push;LASTSET=j;clearTimeout(svT);svT=setTimeout(()=>API("settings",BOT).then(r=>{ST=r.state}).catch(e=>toast(e.message)),400);if(was&&!BOT.push)pushOff()}
/* ===== сигналы ===== */
let sgT=0;
const bbadge=()=>{const n=SIG.filter(g=>live(g)&&g.n<=12&&!g.late&&vis(g)&&!SEEN.has(g.id)).length,b=$("#sbd");if(b){b.textContent=n;b.style.display=n&&ct!=5?"grid":"none"}};
async function loadSigs(){try{const r=await API("signals"),old=new Set(SIG.map(g=>g.id));SIG=r.active.concat(r.hist);SIG.forEach(g=>{if(HID.has(g.id))g.hid=1});STATS=r.stats||{};
 if(sigInit)r.active.forEach(g=>{if(!old.has(g.id)&&vis(g)&&ct!=5)toastSig(g)});sigInit=1;if(ct==5)renderSig();bbadge()}catch{}}
function sigHint(){clearTimeout(sgT);sgT=setTimeout(loadSigs,1200)}
function sigLive(){let ch=0;SIG.forEach(g=>{if(!live(g))return;const q=px(g.s);if(!q)return;const L=g.d=="L";g.dR=(L?q-g.e:g.e-q)/Math.abs(g.e-g.sl);if(!g.late&&!g.h1&&(g.dR>.4||g.dR<-.6)){g.late=g.dR>0?"Цена ушла к цели":"Цена у стоп-лосса";ch=1}});
 $$("[data-pxs]").forEach(e=>e.textContent=fm(px(e.dataset.pxs)));$$(".lad .now").forEach(e=>{const l=e.parentNode,lo=+l.dataset.lo,hi=+l.dataset.hi;e.style.left=Math.max(0,Math.min(100,(px(e.dataset.lp)-lo)/((hi-lo)||1)*100))+"%"});$$("[data-ds]").forEach(e=>{const g=SIG.find(x=>x.id==+e.dataset.ds);if(g&&g.dR!=null)e.textContent=(g.dR>=0?"+":"−")+Math.abs(g.dR).toFixed(2)+"R"});if(ch&&ct==5)renderSig()}
const liveCard=()=>{const l=STATS&&STATS.lv&&STATS.lv.all;return`<div class="card"><h3>Живые сигналы · с момента запуска</h3>${l&&l.n?`<div class="kv"><span>Завершено</span><span class="mo">${l.n}</span></div><div class="kv"><span>Винрейт</span><span class="mo">${l.wr.toFixed(0)}%</span></div><div class="kv"><span>Средний результат</span><span class="mo ${l.avg>=0?"up":"dn"}">${l.avg>=0?"+":"−"}${Math.abs(l.avg).toFixed(2)}R</span></div>`:'<p class="mu">Статистика накапливается: сигналы завершаются в течение нескольких часов.</p>'}</div>`};

/* ===== главная ===== */
const ringSVG=(p,c)=>{const R_=22,L=2*Math.PI*R_;return`<svg class="ring" viewBox="0 0 56 56"><circle cx="28" cy="28" r="${R_}" fill="none" stroke="#1b1b1f" stroke-width="6"/><circle cx="28" cy="28" r="${R_}" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${L.toFixed(1)}" stroke-dashoffset="${(L*(1-Math.min(1,p/100))).toFixed(1)}" transform="rotate(-90 28 28)"/></svg>`};
$("#p0").innerHTML=`<div class="hero card"><div class="hl"><span class="lb">Капитал</span><div class="hn mo" id="eqn">—</div><div class="hd2 mo" id="eqd"></div><div class="chs"><span class="chip2">Кошелёк <b class="mo" id="bal"></b></span><span class="chip2">Свободно <b class="mo" id="avl"></b></span><span class="chip2">В марже <b class="mo" id="mrg"></b></span></div></div><div class="hr"><canvas id="eqc" style="height:150px"></canvas></div></div>
<div class="kp"><div class="card kc"><span class="lb">Нереализованный PnL</span><div class="big mo" id="up"></div><span class="mu" id="pc"></span></div>
<div class="card kc"><span class="lb">Реализованный PnL</span><div class="big mo" id="rl"></div><span class="mu" id="rlf"></span></div>
<div class="card kc"><span class="lb">Винрейт</span><div class="wrw"><div id="wring"></div><div><div class="big mo" id="wr"></div><span class="mu" id="wn"></span></div></div></div></div>
<h3 class="sh">Открытые позиции</h3><div id="pt" class="pgrid"></div>
<div class="g g2" style="margin-top:14px"><div class="card"><h3>Последние сделки</h3><div id="rcn"></div></div><div class="card"><h3>Статистика</h3><div id="hst"></div></div></div>
<div class="g g2" style="margin-top:12px"><div class="card"><h3>PnL по дням · 42 дня</h3><div class="cal" id="cal"></div><div class="lg2"><i class="dn"></i>убыток<i class="up"></i>прибыль</div></div><div class="card"><h3>Рейтинг</h3><div id="lbd"></div></div></div>`;
$("#pt").onclick=e=>{const c=e.target.closest(".pc2");if(c){tab(1);selSym(c.dataset.s)}};
function rbPos(p){const L=p.d=="L",sl=p.sl||p.lq,r=Math.abs(p.e-sl)||p.e*.01,tp=p.tp||(L?p.e+r*2:p.e-r*2),lo=Math.min(sl,tp,p.e),hi=Math.max(sl,tp,p.e);return{sl,tp,lo,hi,pos:v=>Math.max(0,Math.min(100,(v-lo)/((hi-lo)||1)*100))}}
function posCard(p){const v=pnl(p),L=p.d=="L",b=rbPos(p),pe=b.pos(p.e),ps=b.pos(b.sl),pt=b.pos(b.tp);
 return`<div class="pc2" data-s="${p.s}"><div class="p1"><span class="cn">${coin(p.s,32)}<span><b>${p.s}/USDT</b><small class="${L?"up":"dn"}">${L?"Long":"Short"} ×${p.l}${p.src?" · "+esc(p.src):""}</small></span></span><span class="pv mo ${v>=0?"up":"dn"}" data-pv="${p.id}"><b>${sg(v)}</b><small>${pct(v/p.m*100)}</small></span></div>
 <div class="rbar" data-lo="${b.lo}" data-hi="${b.hi}"><i class="zr" style="left:${Math.min(ps,pe)}%;width:${Math.abs(ps-pe)}%"></i><i class="zg" style="left:${Math.min(pe,pt)}%;width:${Math.abs(pe-pt)}%"></i><b class="me" style="left:${pe}%"></b><b class="mc" data-pm="${p.id}" data-s="${p.s}" style="left:${b.pos(px(p.s))}%"></b></div>
 <div class="p3"><span><small>Вход</small>${fm(p.e)}</span><span><small>Цена</small><i data-pp="${p.id}" data-s="${p.s}">${fm(px(p.s))}</i></span><span><small>${p.sl?"Stop loss":"Ликвидация"}</small>${fm(p.sl||p.lq)}</span></div></div>`}
function upd(){if(!$("#bal"))return;const u=POS.reduce((a,p)=>a+pnl(p),0),eq=bal+u,mg=POS.reduce((a,p)=>a+p.m,0)+ORD.reduce((a,o)=>a+o.m,0),net=bal-STB,ch=eq-STB;
 $("#eqn").textContent=fu(eq);$("#eqd").innerHTML=`<span class="${ch>=0?"up":"dn"}">${sg(ch)} (${pct(STB?ch/STB*100:0)})</span> <span class="mu">с начала · старт ${fu(STB)}</span>`;
 $("#bal").textContent=fu(bal);$("#avl").textContent=fu(bal-mg);$("#mrg").textContent=fu(mg);$("#eq").textContent=fu(eq);
 $("#up").textContent=sg(u);$("#up").className="big mo "+(u>=0?"up":"dn");$("#pc").textContent="Открытых позиций: "+POS.length;
 $("#rl").textContent=sg(net);$("#rl").className="big mo "+(net>=0?"up":"dn");$("#rlf").textContent=ST?`после комиссий ${fu(ST.fees||0)} и funding ${fu(ST.fund||0)}`:"";
 const key=POS.map(p=>p.id+":"+p.sl+":"+p.tp).join();
 if(upd.k!==key){upd.k=key;$("#pt").innerHTML=POS.length?POS.map(posCard).join(""):'<div class="em card"><b>Нет открытых позиций</b>Откройте сделку на вкладке «Торговля» или по сигналу</div>'}
 else POS.forEach(p=>{const v=pnl(p),a=$(`[data-pv="${p.id}"]`);if(a){a.className="pv mo "+(v>=0?"up":"dn");a.firstChild.textContent=sg(v);a.lastChild.textContent=pct(v/p.m*100)}const b=$(`[data-pp="${p.id}"]`);if(b)b.textContent=fm(px(p.s));const m=$(`[data-pm="${p.id}"]`);if(m){const r=m.parentNode,lo=+r.dataset.lo,hi=+r.dataset.hi;m.style.left=Math.max(0,Math.min(100,(px(p.s)-lo)/((hi-lo)||1)*100))+"%"}})}
function renderHome(){if(!ST)return;const H=HIS,w=H.filter(h=>h.p>0),l=H.filter(h=>h.p<0),wr=H.length?w.length/H.length*100:0;
 $("#wr").textContent=H.length?wr.toFixed(0)+"%":"—";$("#wn").textContent=H.length+" сделок";$("#wring").innerHTML=ringSVG(wr,"#00E5A0");
 const sw=w.reduce((a,h)=>a+h.p,0),sl=-l.reduce((a,h)=>a+h.p,0);let dd=0,pk=0;for(const e of EQ){pk=Math.max(pk,e[1]);if(pk)dd=Math.max(dd,(pk-e[1])/pk)}
 $("#hst").innerHTML=[["Profit factor",sl?(sw/sl).toFixed(2):sw?"∞":"—"],["Макс. просадка",dd?"−"+(dd*100).toFixed(1)+"%":"—"],["Средняя сделка",H.length?sg(H.reduce((a,h)=>a+h.p,0)/H.length):"—"],["Лучшая сделка",w.length?sg(Math.max(...w.map(h=>h.p))):"—"],["Худшая сделка",l.length?sg(Math.min(...l.map(h=>h.p))):"—"],["Комиссии и funding",ST?"−"+fu((ST.fees||0)+(ST.fund||0)):"—"]].map(x=>`<div class="kv"><span class="mu">${x[0]}</span><span class="mo">${x[1]}</span></div>`).join("");
 $("#rcn").innerHTML=H.length?H.slice(0,6).map(h=>`<div class="kv"><span class="cn">${coin(h.s,24)}<span><b>${h.s}</b><small class="mu" style="display:block">${h.d=="L"?"Long":"Short"} ×${h.l} · ${esc(h.why)} · ${ago(h.t)}</small></span></span><span class="mo ${h.p>=0?"up":"dn"}">${sg(h.p)}</span></div>`).join(""):'<div class="mu">Сделок пока нет</div>';
 const days=Array(42).fill(0),d0=new Date();d0.setHours(0,0,0,0);for(const h of H){const k=Math.floor((d0-new Date(new Date(h.t).setHours(0,0,0,0)))/864e5);if(k>=0&&k<42)days[41-k]+=h.p}const mx=Math.max(1,...days.map(Math.abs));
 $("#cal").innerHTML=days.map(v=>`<i title="${sg(v)}" style="${v?`background:rgba(var(${v>0?"--ur":"--dr"}),${(.25+Math.abs(v)/mx*.7).toFixed(2)})`:""}"></i>`).join("");upd();renderLB();drawEq()}
function renderLB(){const el=$("#lbd");if(!el)return;const mx=Math.max(1,...LB.map(x=>Math.abs(x.ret)));el.innerHTML=LB.length?LB.map((x,i)=>`<div class="lbr ${x.name==(ME&&ME.name)?"me":""}"><span class="rk">${i+1}</span><span class="av3">${esc(x.name[0].toUpperCase())}</span><span style="min-width:0"><b>${esc(x.name)}</b><small class="mu" style="display:block">${x.trades} сделок · винрейт ${x.wr.toFixed(0)}%</small></span><span class="mo ${x.ret>=0?"up":"dn"}" style="text-align:right">${pct(x.ret)}<i class="bar2"><b style="width:${Math.abs(x.ret)/mx*100}%;background:${x.ret>=0?"var(--up)":"var(--dn)"}"></b></i></span></div>`).join(""):'<div class="mu">Загрузка…</div>'}
async function loadEq(){try{EQ=(await API("equity")).h;drawEq()}catch{}}
async function loadLB(){try{LB=(await API("leaderboard")).list;renderLB()}catch{}}
function drawEq(){const c=$("#eqc");if(!c||!c.offsetWidth)return;const[x,w,h]=cv(c),eq=bal+POS.reduce((a,p)=>a+pnl(p),0),pts=EQ.concat([[Date.now(),eq]]);
 if(pts.length<2){x.fillStyle="#85858B";x.font="12px Geist,sans-serif";x.fillText("Кривая появится после первых замеров",10,26);return}
 const t0=pts[0][0],t1=pts[pts.length-1][0]||t0+1,a=pts.map(e=>e[1]),mn=Math.min(...a,STB),mx=Math.max(...a,STB),up=a[a.length-1]>=STB,col=up?"#00E5A0":"#FF4D6D",X=t=>(t-t0)/((t1-t0)||1)*w,Y=v=>h-14-(v-mn)/((mx-mn)||1)*(h-28);
 x.setLineDash([3,5]);x.strokeStyle="rgba(255,255,255,.14)";x.beginPath();x.moveTo(0,Y(STB));x.lineTo(w,Y(STB));x.stroke();x.setLineDash([]);
 x.beginPath();pts.forEach((e,i)=>x[i?"lineTo":"moveTo"](X(e[0]),Y(e[1])));x.strokeStyle=col;x.lineWidth=2;x.lineJoin="round";x.stroke();x.lineTo(w,h);x.lineTo(0,h);const g=x.createLinearGradient(0,0,0,h);g.addColorStop(0,up?"rgba(0,229,160,.25)":"rgba(255,77,109,.25)");g.addColorStop(1,"rgba(0,0,0,0)");x.fillStyle=g;x.fill();
 x.beginPath();x.arc(w-3,Y(a[a.length-1]),3.5,0,7);x.fillStyle=col;x.fill()}

let SHOWSIG=null,CTY="c",tool="cur",dg=null,PEND=null,mx=-1,my=-1,otype="m",pmode="pos",rtab="ob",CH_={};
const IND={ema:1,bb:0,vol:1},SM={bos:1,fvg:1,ob:1,liq:0},VW={n:90,off:0},DRW={},TT=$("#t");

const ema=(a,k)=>{let e=a[0].c;return a.map(c=>(e+=(c.c-e)*2/(k+1)))};
const avail=()=>bal-POS.reduce((a,p)=>a+p.m,0)-ORD.reduce((a,o)=>a+o.m,0);
function draft(){const m=+$("#mg").value||0,n=m*lev,p0=px(cur),ent=otype=="l"?(+$("#lp").value||p0):p0,dir=side=="L"?1:-1,slip=otype=="l"?0:.00004*(1+n/2e5),e=ent*(1+dir*slip),fee=n*(otype=="l"?.0002:.0005);return{m,n,e,sl:+$("#sl").value||0,tp:+$("#tp").value||0,fee,lq:e*(1-dir*(1/lev-.005)),qty:n/e,slip:n*slip}}
function calc(){const d=draft(),dir=side=="L"?1:-1,rows=[["Размер позиции",fu(d.n)],["Цена входа",fm(d.e)],["Комиссия",fu(d.fee)],["Проскальзывание",fu(d.slip)],["Цена ликвидации",fm(d.lq)]];let wr="",ls=0;
if(d.sl){ls=d.qty*Math.abs(d.e-d.sl)+d.fee;rows.push(["Убыток по SL",`<span class="dn">−${fu(ls)}</span>`]);if((d.sl-d.e)*dir>=0)wr="Stop loss должен быть "+(dir>0?"ниже":"выше")+" цены входа"}
if(d.tp){const pf=d.qty*Math.abs(d.tp-d.e)-d.fee;rows.push(["Прибыль по TP",`<span class="up">+${fu(pf)}</span>`]);if((d.tp-d.e)*dir<=0)wr="Take profit должен быть "+(dir>0?"выше":"ниже")+" цены входа";if(ls)rows.push(["R:R",(pf/ls).toFixed(2)])}
$("#cl").innerHTML=rows.map(r=>`<div class="kv"><span class="mu">${r[0]}</span><span class="mo">${r[1]}</span></div>`).join("")+(wr?`<div class="wr">${wr}</div>`:"");$("#av").textContent=fu(avail());$("#lv").textContent=lev+"x";
const bd=d.m<=0||d.m>avail()?"Недостаточно маржи":"",g=$("#go");g.textContent=bd||(otype=="l"?"Выставить лимит ":"Открыть ")+(side=="L"?"Long":"Short");g.disabled=!!(bd||wr);g.className="go "+side;
$("#slp").textContent=d.sl?pct((d.sl/d.e-1)*100):"";$("#tpp").textContent=d.tp?pct((d.tp/d.e-1)*100):""}
function lines(C){const L=[];POS.filter(p=>p.s==cur).forEach(p=>{L.push({v:p.e,c:p.d=="L"?C.u:C.d,t:`${p.d=="L"?"Long":"Short"} ${p.l}x  ${sg(pnl(p))}`});if(p.sl)L.push({v:p.sl,c:"#F6465D",t:"SL",dr:["p",p.id,"sl"]});if(p.tp)L.push({v:p.tp,c:"#00E5A0",t:"TP",dr:["p",p.id,"tp"]});L.push({v:p.lq,c:"#F59E0B",t:"Ликвидация"})});
ORD.filter(o=>o.s==cur).forEach(o=>L.push({v:o.e,c:"#4C8DFF",t:"Лимит "+(o.d=="L"?"Long":"Short")}));const d=draft();if(d.sl)L.push({v:d.sl,c:"#F6465D",t:"SL (черновик)",dr:["d","sl"]});if(d.tp)L.push({v:d.tp,c:"#00E5A0",t:"TP (черновик)",dr:["d","tp"]});if(otype=="l"&&+$("#lp").value)L.push({v:+$("#lp").value,c:"#4C8DFF",t:"Лимит (черновик)",dr:["d","lp"]});if(SHOWSIG&&SHOWSIG.s==cur){const g=SHOWSIG;[[g.e,"Вход сигнала","#F2F2F2"],[g.sl,"SL сигнала","#F6465D"],[g.tp1,"TP1","#00E5A0"],[g.tp2,"TP2","#00E5A0"]].forEach(q=>L.push({v:q[0],c:q[2],t:q[1]}))}return L}
function drawC(){const el=$("#cc");if(!el||ct!=1||!el.offsetWidth)return;const a=ser(cur),[x,w,h]=cv(el);if(a.length<30){x.fillStyle="#85858B";x.font="13px Geist,sans-serif";x.fillText("Загрузка графика…",64,40);$("#lgd").textContent="";return}const C=CS(),P=64,B=22,N=a.length;
VW.n=Math.round(Math.max(20,Math.min(240,VW.n)));VW.off=Math.max(0,Math.min(N-VW.n,Math.round(VW.off)));
const n=VW.n,e0=N-VW.off,s0=e0-n,cw=(w-P)/(n+5),X=i=>(i-s0)*cw+cw/2,vis=a.slice(s0,e0);vis.forEach(c=>{c.v=c.v||0});const mv=Math.max(1e-9,...vis.map(c=>c.v));
let hi=Math.max(...vis.map(c=>c.h)),lo=Math.min(...vis.map(c=>c.l));const pd=(hi-lo)*.08;hi+=pd;lo-=pd;
const ch=h-B,vh=IND.vol?ch*.15:0,pb=ch-vh-10,Y=v=>6+(hi-v)/(hi-lo)*(pb-6),PV=y=>hi-(y-6)/(pb-6)*(hi-lo),IX=q=>Math.round((q-cw/2)/cw)+s0;CH_={Y,PV,IX,cw,w,h,P,ch,s0,e0};
x.font="11px Geist,sans-serif";x.lineWidth=1;
for(let i=0;i<=5;i++){const v=lo+(hi-lo)*i/5,y=Y(v);x.strokeStyle="#17171A";x.beginPath();x.moveTo(0,y);x.lineTo(w-P,y);x.stroke();x.fillStyle="#85858B";x.fillText(fm(v),w-P+8,y+4)}
const stp=Math.max(1,Math.ceil(n/7));for(let i=s0+2;i<e0;i+=stp){const xx=X(i);x.strokeStyle="#121214";x.beginPath();x.moveTo(xx,0);x.lineTo(xx,ch);x.stroke();x.fillStyle="#85858B";x.fillText(ft(a[i].t),xx-14,h-6)}
if(IND.vol)vis.forEach((c,i)=>{x.fillStyle=`rgba(${c.c>=c.o?C.ur:C.dr},.3)`;x.fillRect(X(s0+i)-cw*.34,ch-c.v/mv*vh,cw*.68,c.v/mv*vh)});
if(IND.bb){const M=[],U=[],Lw=[];a.forEach((c,i)=>{if(i<19)return;const q=a.slice(i-19,i+1).map(z=>z.c),mu=q.reduce((p,z)=>p+z)/20,sv=Math.sqrt(q.reduce((p,z)=>p+(z-mu)**2,0)/20);M[i]=mu;U[i]=mu+2*sv;Lw[i]=mu-2*sv});[U,Lw,M].forEach((A,k)=>{x.beginPath();let on=0;for(let i=s0;i<e0;i++){if(A[i]==null)continue;x[on?"lineTo":"moveTo"](X(i),Y(A[i]));on=1}x.strokeStyle=k<2?"rgba(76,141,255,.7)":"rgba(76,141,255,.35)";x.lineWidth=1;x.stroke()})}
if(SM.fvg){const at=atrN(a),G=[];for(let i=Math.max(2,s0-60);i<e0;i++){const A=a[i-2],B=a[i],u=B.l>A.h,d=B.h<A.l;if(!u&&!d)continue;let top=u?B.l:A.l,bot=u?A.h:B.h,end=-1;if(top-bot<.6*at[i])continue;for(let k=i+1;k<a.length;k++){if(u){if(a[k].l<top)top=Math.min(top,a[k].l);if(a[k].l<=bot){end=k;break}}else{if(a[k].h>bot)bot=Math.max(bot,a[k].h);if(a[k].h>=top){end=k;break}}}if(end>=0)continue;G.push({i,u,top,bot})}
G.sort((p,q)=>q.i-p.i).slice(0,5).forEach(g=>{const y1=Y(g.top),y2=Y(g.bot),x0=Math.max(0,X(g.i-2));x.fillStyle=`rgba(${g.u?C.ur:C.dr},.13)`;x.fillRect(x0,y1,w-P-x0,Math.max(2,y2-y1));x.fillStyle="rgba(255,255,255,.38)";x.font="9px Geist,sans-serif";x.fillText("FVG",x0+4,y1+10)})}
if(SM.bos||SM.ob)for(let i=Math.max(3,s0);i<e0-3;i++){if(!a.slice(i-3,i+4).every(c=>c.h<=a[i].h))continue;const j=a.findIndex((c,k)=>k>i+3&&c.c>a[i].h);if(j<0||j>=e0)continue;
if(SM.bos){x.strokeStyle="rgba(255,255,255,.6)";x.setLineDash([4,4]);x.beginPath();x.moveTo(X(i),Y(a[i].h));x.lineTo(X(j),Y(a[i].h));x.stroke();x.setLineDash([]);x.fillStyle="rgba(255,255,255,.42)";x.font="10px Geist,sans-serif";x.fillText("BOS",(X(i)+X(j))/2-10,Y(a[i].h)-5)}
if(SM.ob){let k=j-1;while(k>i-8&&a[k].c>a[k].o)k--;if(k>=s0){x.fillStyle="rgba(76,141,255,.08)";x.strokeStyle="rgba(76,141,255,.32)";x.fillRect(X(k)-cw/2,Y(a[k].h),X(j)-X(k)+cw,Y(a[k].l)-Y(a[k].h));x.strokeRect(X(k)-cw/2,Y(a[k].h),X(j)-X(k)+cw,Y(a[k].l)-Y(a[k].h));x.fillStyle="#85858B";x.fillText("OB",X(k)-6,Y(a[k].l)+12)}}}
if(SM.liq){[["BSL",Math.max(...vis.slice(0,-5).map(c=>c.h))],["SSL",Math.min(...vis.slice(0,-5).map(c=>c.l))]].forEach(q=>{x.strokeStyle="rgba(255,255,255,.4)";x.setLineDash([2,4]);x.beginPath();x.moveTo(0,Y(q[1]));x.lineTo(w-P,Y(q[1]));x.stroke();x.setLineDash([]);x.fillStyle="#85858B";x.fillText(q[0],w-P-30,Y(q[1])-4)})}
if(CTY=="c")vis.forEach((c,i)=>{const I=s0+i;x.strokeStyle=x.fillStyle=c.c>=c.o?C.u:C.d;x.lineWidth=1;x.beginPath();x.moveTo(X(I),Y(c.h));x.lineTo(X(I),Y(c.l));x.stroke();x.fillRect(X(I)-cw*.34,Math.min(Y(c.o),Y(c.c)),cw*.68,Math.max(1,Math.abs(Y(c.o)-Y(c.c))))});
else{x.beginPath();vis.forEach((c,i)=>x[i?"lineTo":"moveTo"](X(s0+i),Y(c.c)));x.strokeStyle="#F2F2F2";x.lineWidth=1.6;x.stroke();x.lineTo(X(e0-1),ch-vh);x.lineTo(X(s0),ch-vh);const g=x.createLinearGradient(0,0,0,ch);g.addColorStop(0,"rgba(255,255,255,.14)");g.addColorStop(1,"rgba(255,255,255,0)");x.fillStyle=g;x.fill()}
if(IND.ema)[[20,"#F2F2F2"],[50,"#F59E0B"]].forEach(([k,c])=>{const E=ema(a,k);x.beginPath();for(let i=s0;i<e0;i++)x[i>s0?"lineTo":"moveTo"](X(i),Y(E[i]));x.strokeStyle=c;x.globalAlpha=.8;x.lineWidth=1.2;x.stroke();x.globalAlpha=1});
const dws=(DRW[cur+TF]||[]).slice();if(PEND&&mx>=0)dws.push({k:PEND.k,p:[PEND.p[0],[IX(mx),PV(my)]]});
dws.forEach(d=>{const A=d.p[0],Bp=d.p[1],x1=X(A[0]),y1=Y(A[1]);x.strokeStyle="#4C8DFF";x.fillStyle="#4C8DFF";x.lineWidth=1.5;
if(d.k=="hl"){x.beginPath();x.moveTo(0,y1);x.lineTo(w-P,y1);x.stroke();x.fillText(fm(A[1]),w-P-60,y1-4);return}
const x2=X(Bp[0]),y2=Y(Bp[1]);
if(d.k=="tl"){x.beginPath();x.moveTo(x1,y1);x.lineTo(x2,y2);x.stroke();[[x1,y1],[x2,y2]].forEach(q=>{x.beginPath();x.arc(q[0],q[1],3.5,0,7);x.fill()})}
if(d.k=="rc"){x.fillStyle="rgba(76,141,255,.13)";x.fillRect(x1,y1,x2-x1,y2-y1);x.strokeRect(x1,y1,x2-x1,y2-y1)}
if(d.k=="fb")[0,.236,.382,.5,.618,.786,1].forEach(r=>{const v=A[1]+(Bp[1]-A[1])*r,y=Y(v);x.globalAlpha=.8;x.lineWidth=1;x.beginPath();x.moveTo(Math.min(x1,x2),y);x.lineTo(w-P,y);x.stroke();x.fillText(`${r}  ${fm(v)}`,Math.min(x1,x2)+4,y-3);x.globalAlpha=1})});
lines(C).forEach(l=>{const y=Y(l.v);if(y<0||y>ch)return;x.strokeStyle=l.c;x.setLineDash(l.dr?[6,3]:[3,4]);x.lineWidth=1;x.beginPath();x.moveTo(0,y);x.lineTo(w-P,y);x.stroke();x.setLineDash([]);const tw=x.measureText(l.t).width+14;x.fillStyle=l.c;x.fillRect(48,y-9,tw,18);x.fillRect(w-P,y-9,P,18);x.fillStyle="#08080A";x.fillText(l.t,55,y+4);x.fillText(fm(l.v),w-P+6,y+4)});
if(ZONE&&ZONE.s==cur){const y1=Y(ZONE.hi),y2=Y(ZONE.lo);x.fillStyle="rgba(0,229,160,.10)";x.fillRect(0,y1,w-P,Math.max(2,y2-y1));x.strokeStyle="rgba(0,229,160,.6)";x.strokeRect(0,y1,w-P,Math.max(2,y2-y1));x.fillStyle="#00E5A0";x.font="11px Geist,sans-serif";x.fillText(ZONE.t,60,y1-4)}const l=a[N-1],yl=Y(l.c);if(yl>0&&yl<ch){x.fillStyle="#F2F2F2";x.fillRect(w-P,yl-9,P,18);x.fillStyle="#09090A";x.fillText(fm(l.c),w-P+6,yl+4);x.strokeStyle="rgba(255,255,255,.4)";x.setLineDash([2,3]);x.beginPath();x.moveTo(0,yl);x.lineTo(w-P,yl);x.stroke();x.setLineDash([])}
const inn=mx>=0&&mx<w-P&&my>=0&&my<ch,ii=inn?Math.max(s0,Math.min(e0-1,IX(mx))):e0-1;
if(inn){x.strokeStyle="rgba(255,255,255,.35)";x.setLineDash([3,3]);x.beginPath();x.moveTo(X(ii),0);x.lineTo(X(ii),ch);x.moveTo(0,my);x.lineTo(w-P,my);x.stroke();x.setLineDash([]);x.fillStyle="#2A2A2E";x.fillRect(w-P,my-9,P,18);x.fillRect(X(ii)-30,ch,60,B);x.fillStyle="#F2F2F2";x.fillText(fm(PV(my)),w-P+6,my+4);x.fillText(ft(a[ii].t),X(ii)-24,h-6)}
const k=a[ii];$("#lgd").innerHTML=`<b style="color:var(--tx)">${cur}/USDT · ${TF}</b>&nbsp; <span class="ohl">O ${fm(k.o)} &nbsp;H ${fm(k.h)} &nbsp;L ${fm(k.l)} &nbsp;C ${fm(k.c)} &nbsp;</span><span style="color:${k.c>=k.o?C.u:C.d}">${pct((k.c/k.o-1)*100)}</span>`}
let qf=0;function sched(){if(qf)return;qf=requestAnimationFrame(()=>{qf=0;drawC()})}
const pts={},dist=()=>{const v=Object.values(pts);return Math.hypot(v[0][0]-v[1][0],v[0][1]-v[1][1])||1};
function setLine(l,v){if(l.dr[0]=="d")$("#"+l.dr[1]).value=fm(v);else{const p=POS.find(q=>q.id==l.dr[1]);if(p)p[l.dr[2]]=v}calc()}
function addPt(px_,py){const i=CH_.IX(px_),v=CH_.PV(py),k=cur+TF;(DRW[k]=DRW[k]||[]);if(tool=="hl"){DRW[k].push({k:"hl",p:[[i,v]]});tool="cur"}else if(!PEND)PEND={k:tool,p:[[i,v]]};else{PEND.p.push([i,v]);DRW[k].push(PEND);PEND=null;tool="cur"}updTool();sched()}
function updTool(){$$("#dt button").forEach(b=>b.classList.toggle("on",b.dataset.tool==tool))}
function bindC(){const c=$("#cc"),rc=e=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);const q=rc(e);pts[e.pointerId]=q;if(Object.keys(pts).length==2){dg={k:"pinch",d:dist(),n:VW.n};return}
if(tool!="cur"){addPt(q[0],q[1]);return}const hit=lines(CS()).find(l=>l.dr&&Math.abs(CH_.Y(l.v)-q[1])<9);dg=hit?{k:"line",l:hit}:{k:"pan",x:q[0],o:VW.off}};
c.onpointermove=e=>{const q=rc(e);mx=q[0];my=q[1];if(pts[e.pointerId])pts[e.pointerId]=q;if(dg){if(dg.k=="pan")VW.off=dg.o+Math.round((mx-dg.x)/CH_.cw);else if(dg.k=="pinch"&&Object.keys(pts).length==2)VW.n=dg.n*dg.d/dist();else if(dg.k=="line")setLine(dg.l,CH_.PV(my))}sched()};
c.onpointerup=c.onpointercancel=e=>{delete pts[e.pointerId];if(dg&&dg.k=="line"&&dg.l.dr[0]=="p")modPos(dg.l.dr[1]);dg=null};c.onpointerleave=()=>{mx=-1;sched()};
c.onwheel=e=>{e.preventDefault();VW.n*=e.deltaY>0?1.1:.9;sched()}}

const empty=(a,b)=>`<div class="em"><b>${a}</b>${b}</div>`,sd2=d=>d=="L"?"Long":"Short";
const posRow=p=>{const v=pnl(p),r=v/p.m*100;return`<div class="pr"><span class="n"><span class="cn">${coin(p.s,26)}<span><b>${p.s}</b><small class="${p.d=="L"?"up":"dn"}">${sd2(p.d)} ${p.l}x${p.src?" · "+p.src:""}</small></span></span></span><span class="sz mo"><small>Размер</small>${fu(p.m*p.l)}</span><span class="e mo"><small>Вход</small>${fm(p.e)}</span><span class="m mo"><small>Маркет</small><i id="mk${p.id}" style="font-style:normal">${fm(px(p.s))}</i></span><span class="l mo"><small>Ликвидация</small>${fm(p.lq)}</span><span class="s mo"><small>SL / TP</small>${p.sl?fm(p.sl):"—"} / ${p.tp?fm(p.tp):"—"}</span><span class="p mo" id="pn${p.id}"><b class="${v>=0?"up":"dn"}">${sg(v)}</b><small>${pct(r)}</small></span><span class="a"><button data-c="${p.id}" data-f="1">Закрыть</button><button data-c="${p.id}" data-f=".5">50%</button></span></div>`};
const ordRow=o=>`<div class="pq"><span class="cn">${coin(o.s,24)}<span><b>${o.s}</b><small class="${o.d=="L"?"up":"dn"}">Лимит ${sd2(o.d)} ${o.l}x</small></span></span><span class="mo"><small>Цена</small>${fm(o.e)}</span><span class="mo"><small>Размер</small>${fu(o.m*o.l)}</span><span class="mo"><small>Маржа</small>${fu(o.m)}</span><span><button data-x="${o.id}" style="padding:5px 10px;font-size:12px;width:max-content">Отменить</button></span></div>`;
const hisRow=h=>`<div class="pq"><span class="cn">${coin(h.s,24)}<span><b>${h.s}</b><small class="${h.d=="L"?"up":"dn"}">${sd2(h.d)} ${h.l}x</small></span></span><span class="mo"><small>Вход → выход</small>${fm(h.e)} → ${fm(h.x)}</span><span class="mo"><small>Результат</small><b class="${h.p>=0?"up":"dn"}">${sg(h.p)}</b></span><span><small>Причина</small>${h.why}</span><span><small>Когда</small>${ago(h.t)}</span></div>`;
function renderBot(){const b=$("#bb");if(!b)return;$("#n1").textContent=POS.length;$("#n2").textContent=ORD.length;$$("#bts button").forEach(x=>x.classList.toggle("on",x.dataset.b==pmode));
b.innerHTML=pmode=="pos"?(POS.length?POS.map(posRow).join(""):empty("Нет открытых позиций","Откройте сделку на панели «Новая позиция»")):pmode=="ord"?(ORD.length?ORD.map(ordRow).join(""):empty("Нет активных ордеров","Лимитные ордера ждут здесь исполнения")):HIS.slice(0,40).map(hisRow).join("")}
function updBot(){POS.forEach(p=>{const e=$("#pn"+p.id);if(!e)return;const v=pnl(p);e.firstChild.className=v>=0?"up":"dn";e.firstChild.textContent=sg(v);e.lastChild.textContent=pct(v/p.m*100);const m=$("#mk"+p.id);if(m)m.textContent=fm(px(p.s))})}

/* ===== торговля: список, шапка, стакан ===== */
function lsr(){const q=($("#q").value||"").toUpperCase();$("#lsr").innerHTML=LIST.filter(x=>x.s.includes(q)).slice(0,120).map(x=>{const s=x.s;return`<div class="lr ${s==cur?"on":""}" data-s="${s}"><div class="cn">${coin(s,28)}<div><b>${s}</b><small>USDT-перп</small></div></div>${spark(s)}<div style="text-align:right"><span class="mo pv">${fm(px(s))}</span><small class="mo pq2 ${chg(s)>=0?"up":"dn"}">${pct(chg(s))}</small></div></div>`}).join("")||'<div class="em">Ничего не найдено</div>'}
function lsu(){$$(".lr").forEach(r=>{const s=r.dataset.s,a=$(".pv",r);if(!a)return;a.textContent=fm(px(s));const e=$(".pq2",r);e.textContent=pct(chg(s));e.className="mo pq2 "+(chg(s)>=0?"up":"dn")})}
function hu(){const P=PX[cur]||{},c=P.c||0,set=(i,t,cl)=>{const e=$("#"+i);if(e){e.textContent=t;if(cl)e.className="mo "+cl}};
 set("hs",cur+"/USDT");if(hu.c!=cur){hu.c=cur;$("#hcn").innerHTML=coin(cur,34);INFO=null;if(ME)loadInfo()}
 set("hp",fm(P.p));set("hc",pct(c),c>=0?"up":"dn");set("hk",fm(P.mk));set("hh",fm(P.h));set("hl",fm(P.l));set("hv","$"+short(P.qv));
 set("hf",((P.fr||0)>=0?"+":"−")+Math.abs((P.fr||0)*100).toFixed(4)+"% / "+fcd(P.nf));set("ho",INFO&&INFO.oi?"$"+short(INFO.oi):"—")}
function rb(){const el=$("#rb");if(!el||ct!=1)return;$$(".rts button").forEach(x=>x.classList.toggle("on",x.dataset.rt==rtab));
 if(rtab=="ob"){if(!DEPTH){el.innerHTML='<div class="em">Загрузка стакана…</div>';return}
  const mx=Math.max(...DEPTH.a.map(x=>x[1]),...DEPTH.b.map(x=>x[1]),1e-9),row=(x,c)=>`<div class="mo"><b style="width:${x[1]/mx*100}%;background:var(--${c})"></b><span class="${c}">${fm(x[0])}</span><span class="mu">${short(x[1])}</span></div>`,sp=DEPTH.a[0]&&DEPTH.b[0]?(DEPTH.a[0][0]-DEPTH.b[0][0])/DEPTH.b[0][0]*100:0;
  el.innerHTML='<div class="ob">'+DEPTH.a.slice().reverse().map(x=>row(x,"dn")).join("")+`<div class="mid mo">${fm(px(cur))}<span class="mu" style="font-size:11px;font-weight:400">спред ${sp.toFixed(3)}%</span></div>`+DEPTH.b.map(x=>row(x,"up")).join("")+"</div>"}
 else if(rtab=="tr")el.innerHTML=TPX.length?'<div class="ob">'+TPX.map(t=>`<div class="mo"><span class="mu">${new Date(t.t).toLocaleTimeString("ru")}</span><span class="${t.s>0?"up":"dn"}">${fm(t.p)}</span><span>${short(t.q)}</span></div>`).join("")+"</div>":'<div class="em">Загрузка сделок…</div>';
 else{const P=PX[cur]||{},ls=INFO&&INFO.ls;el.innerHTML=[["Mark price",fm(P.mk)],["Funding / через",((P.fr||0)>=0?"+":"−")+Math.abs((P.fr||0)*100).toFixed(4)+"% / "+fcd(P.nf)],["Open interest",INFO&&INFO.oi?"$"+short(INFO.oi):"—"],["Long / short",ls?(ls.long/ls.short).toFixed(2)+" ("+(ls.long*100).toFixed(0)+"% / "+(ls.short*100).toFixed(0)+"%)":"—"],["Объём 24ч","$"+short(P.qv)],["Макс / мин 24ч",fm(P.h)+" / "+fm(P.l)],["Макс. плечо",(P.ml||"—")+"x"]].map(r=>`<div class="kv"><span class="mu">${r[0]}</span><span class="mo">${r[1]}</span></div>`).join("")}}
function selSym(s){cur=s;$("#sl").value=$("#tp").value="";PEND=null;VW.off=0;if(innerWidth<1100)TT.classList.remove("lo");
 const m=(PX[s]||{}).ml||50;$("#lr").max=m;if(lev>m){lev=m;$("#lr").value=m}loadK(s,TF).then(sched);INFO=null;DEPTH=null;TPX=[];lsr();hu();calc();renderBot();sched();sendSub();pollMarket();rb()}
const tgl=()=>innerWidth>=1100?TT.classList.toggle("nl"):TT.classList.toggle("lo");
function openT(){if(!openT.d&&innerWidth<760)TT.classList.add("lo");openT.d=1;loadK(cur,TF).then(sched);pollMarket()}

const TI=[["cur","Курсор","M5 3l13 8-6 2-2 6z"],["tl","Трендовая линия","M4 20L20 4"],["hl","Горизонтальная линия","M3 12h18"],["rc","Прямоугольник","M5 6h14v12H5z"],["fb","Фибоначчи","M4 4h16M4 9h16M4 14h16M4 20h16"],["clr","Очистить","M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"]];
TT.innerHTML=`<div class="lst" id="ls"><div class="sb"><input id="q" placeholder="Поиск монеты" aria-label="Поиск монеты" autocomplete="off"></div><div id="lsr"></div></div>
<div class="hdr"><button class="tg2b" id="lb"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h10"/></svg><span>Монеты</span></button><span id="hcn"></span><div class="sym"><b id="hs"></b><small>Бессрочный · USDT</small></div><div class="pxx"><b class="mo" id="hp"></b><span class="mo" id="hc"></span></div><div class="hst">${[["hk","Mark"],["hh","Макс 24ч"],["hl","Мин 24ч"],["hv","Объём 24ч"],["hf","Funding / через"],["ho","Open interest"]].map(a=>`<div><small>${a[1]}</small><span class="mo" id="${a[0]}"></span></div>`).join("")}</div></div>
<div class="cen"><div class="tb">${["1m","5m","15m","1h","4h","1D"].map(t=>`<button class="tg ${t==TF?"on":""}" data-tf="${t}">${t}</button>`).join("")}<span class="vs"></span><div class="seg2"><button class="on" data-y="c">Свечи</button><button data-y="l">Линия</button></div><span class="vs"></span><button class="tg" data-dd="ind">Индикаторы ▾</button><button class="tg on" data-g="struct">Структура</button><button class="tg on" data-g="zones">Зоны</button><button class="tg" data-g="liq">Ликвидность</button><button class="tg" id="rv">К последней</button></div>
<div class="cw"><canvas id="cc"></canvas><div class="dt" id="dt">${TI.map(t=>`<button data-tool="${t[0]}" title="${t[1]}" aria-label="${t[1]}" class="${t[0]=="cur"?"on":""}"><svg viewBox="0 0 24 24"><path d="${t[2]}"/></svg></button>`).join("")}</div><div class="lgd" id="lgd"></div></div></div>
<div class="bot"><div class="bts" id="bts"><button class="on" data-b="pos">Позиции<em id="n1"></em></button><button data-b="ord">Ордера<em id="n2"></em></button><button data-b="his">История</button></div><div id="bb"></div></div>
<div class="rt" id="rt"><div class="rh"><b>Новая позиция</b><button class="xb" id="xs" aria-label="Закрыть">×</button></div>
<div class="seg" id="ot"><button class="on" data-ot="m">Рынок</button><button data-ot="l">Лимит</button></div>
<div class="seg" id="sdb"><button class="on L" data-sd="L">Long</button><button data-sd="S">Short</button></div>
<div class="kv2"><span class="mu">Доступно</span><b class="mo" id="av"></b></div>
<div class="f" id="lpw" hidden><label>Лимитная цена</label><input id="lp" class="mo" inputmode="decimal"></div>
<div class="f"><label>Маржа, USDT</label><input id="mg" class="mo" value="1000" inputmode="decimal"><div class="chips">${[25,50,75,100].map(v=>`<button data-pc="${v}">${v}%</button>`).join("")}</div></div>
<div class="f"><label>Плечо <b id="lv" class="mo" style="color:var(--tx)"></b></label><input id="lr" type="range" min="1" max="125" value="10" style="padding:0;accent-color:#fff"><div class="chips">${[5,10,25,50,100].map(v=>`<button data-lv="${v}">${v}x</button>`).join("")}</div></div>
<div class="c2"><div class="f"><label>Stop loss <small id="slp" class="mo"></small></label><input id="sl" class="mo" placeholder="Нет" inputmode="decimal"><div class="chips">${[1,2,5].map(v=>`<button data-sp="${v}">${v}%</button>`).join("")}</div></div><div class="f"><label>Take profit <small id="tpp" class="mo"></small></label><input id="tp" class="mo" placeholder="Нет" inputmode="decimal"><div class="chips">${[2,5,10].map(v=>`<button data-tq="${v}">${v}%</button>`).join("")}</div></div></div>
<div id="cl"></div><button class="go L" id="go">Открыть Long</button>
<div class="rts"><button class="on" data-rt="ob">Стакан</button><button data-rt="tr">Сделки</button><button data-rt="dt">Данные</button></div><div id="rb"></div></div>
<div id="bd"></div><div class="mbar"><button class="mb L" data-m="L">Long</button><button class="mb S" data-m="S">Short</button></div>`;
document.body.insertAdjacentHTML("beforeend",`<div class="pop" id="pind">${[["ema","EMA 20 / 50"],["bb","Полосы Боллинджера"],["vol","Объём"]].map(a=>`<label class="ck"><input type="checkbox" data-i="${a[0]}" ${IND[a[0]]?"checked":""}><span>${a[1]}</span></label>`).join("")}</div><div class="pop" id="psmc">${[["bos","BOS / CHoCH"],["fvg","Имбалансы (FVG)"],["ob","Order block"],["liq","Зоны ликвидности"]].map(a=>`<label class="ck"><input type="checkbox" data-m2="${a[0]}" ${SM[a[0]]?"checked":""}><span>${a[1]}</span></label>`).join("")}</div>`);
TT.addEventListener("click",e=>{const b=e.target.closest("button,.lr");if(!b)return;const d=b.dataset,dir=side=="L"?1:-1,sync=()=>{$$("#sdb button").forEach(x=>x.className=x.dataset.sd==side?"on "+side:"")};
if(d.tf){TF=d.tf;VW.off=0;PEND=null;loadK(cur,TF).then(sched);$$("[data-tf]").forEach(x=>x.classList.toggle("on",x==b));sched()}
else if(d.y){CTY=d.y;$$("[data-y]").forEach(x=>x.classList.toggle("on",x==b));sched()}
else if(d.tool){if(d.tool=="clr"){DRW[cur+TF]=[];PEND=null}else{tool=d.tool;PEND=null}updTool();sched()}
else if(b.id=="rv"){VW.n=90;VW.off=0;SHOWSIG=null;sched()}else if(b.id=="lb")tgl();else if(b.id=="xs")closeSheet();else if(b.id=="go")submit();
else if(d.b){pmode=d.b;renderBot()}else if(d.rt){rtab=d.rt;rb()}
else if(d.c){closeP(+d.c,+d.f);renderBot();upd();calc();sched()}
else if(d.x){cancelOrd(+d.x)}
else if(b.classList.contains("lr"))selSym(d.s);
else if(d.ot){otype=d.ot;$$("#ot button").forEach(x=>x.classList.toggle("on",x==b));$("#lpw").hidden=otype!="l";if(otype=="l"&&!$("#lp").value)$("#lp").value=fm(px(cur));calc();sched()}
else if(d.sd){side=d.sd;sync();calc();sched()}
else if(d.m){side=d.m;sync();calc();$("#rt").classList.add("open");$("#bd").classList.add("on")}
else if(d.pc){$("#mg").value=Math.floor(avail()*d.pc/100);calc()}
else if(d.lv){lev=+d.lv;$("#lr").value=lev;calc()}
else if(d.sp){$("#sl").value=fm(px(cur)*(1-dir*d.sp/100));calc();sched()}
else if(d.tq){$("#tp").value=fm(px(cur)*(1+dir*d.tq/100));calc();sched()}});
TT.addEventListener("input",e=>{const i=e.target.id;if(i=="q")lsr();else if(i=="lr"){lev=+e.target.value;calc()}else if(["mg","lp","sl","tp"].includes(i)){calc();sched()}});
$("#bd").onclick=closeSheet;
document.addEventListener("change",e=>{const d=e.target.dataset;if(d.i){IND[d.i]=+e.target.checked;sched()}if(d.m2){SM[d.m2]=+e.target.checked;sched()}});
document.addEventListener("click",e=>{if(e.target.closest(".pop"))return;const b=e.target.closest("[data-dd]"),pp=b&&$("#p"+b.dataset.dd),was=pp&&pp.classList.contains("open");$$(".pop").forEach(q=>q.classList.remove("open"));if(pp&&!was){const r=b.getBoundingClientRect();pp.style.top=r.bottom+6+"px";pp.style.left=Math.max(8,Math.min(r.left,innerWidth-216))+"px";pp.classList.add("open")}});

const stT={act:"Актуален",tp1:"TP1 взят",tp2:"TP2 достигнут",sl:"Стоп-лосс",be:"Закрыт в безубыток",exp:"Истёк"};
function sigCard(g){const z=g.z||{lev:1,m:0,risk:0},rp=Math.abs(g.e-g.sl)/g.e*100,L=g.d=="L",col=g.score>=8?"#00E5A0":g.score>=6.5?"#4C8DFF":"#F59E0B",C=2*Math.PI*17,mark=v=>v>0?"✓":v==0?"•":"✕";
return`<div class="sg"><div class="sgh"><span class="cn">${coin(g.s,34)}<span><b>${g.s}/USDT</b><small class="mu">${STR[g.strat]} · ${g.tf}</small></span></span><span class="rg" title="Оценка сигнала из 10"><svg width="46" height="46" viewBox="0 0 46 46"><circle cx="23" cy="23" r="17" fill="none" stroke="#232326" stroke-width="4"/><circle cx="23" cy="23" r="17" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C*(1-g.score/10)).toFixed(1)}" transform="rotate(-90 23 23)"/></svg><b class="mo">${g.score.toFixed(1)}</b></span></div>
<div class="sgt"><span class="dir ${g.d}">${L?"LONG":"SHORT"}</span><span class="mu">${stT[g.st]} · ${ago(g.t)}${g.opened?" · открыта":""}</span><span class="mu">${g.tf} ✓ · ${HTF[g.tf][0]} ${mark(g.al[0])}${HTF[g.tf][1]!=HTF[g.tf][0]?` · ${HTF[g.tf][1]} ${mark(g.al[1])}`:""}</span></div>
${ladder(g)}<div class="sgl"><div><small>Вход</small><span class="mo">${fm(g.e)}</span></div><div><small>Stop loss · ${rp.toFixed(2)}%</small><span class="mo dn">${fm(g.sl)}</span></div><div><small>Сейчас · от входа</small><span class="mo"><span data-pxs="${g.s}">${fm(px(g.s))}</span> <span class="mu" data-ds="${g.id}">${(g.dR||0)>=0?"+":"−"}${Math.abs(g.dR||0).toFixed(2)}R</span></span></div><div><small>TP1 · 1.5R</small><span class="mo up">${fm(g.tp1)}</span></div><div><small>TP2 · ${g.rr.toFixed(1)}R</small><span class="mo up">${fm(g.tp2)}</span></div><div><small>Риск/прибыль</small><span class="mo">1 : ${g.rr.toFixed(1)}</span></div></div>
<details><summary>Почему такая оценка</summary>${g.P.map(q=>`<div class="pbr"><span>${q[0]}</span><i><b style="width:${Math.max(0,q[1])/q[2]*100}%;background:${q[1]<0?"#F6465D":q[1]>=q[2]*.7?"#00E5A0":"#85858B"}"></b></i><span class="mo" style="text-align:right">${q[1]>0?"+":""}${q[1]}</span></div>`).join("")}<p class="mu" style="font-size:11px;margin-top:6px">Сумма условий ${g.raw.toFixed(1)} из 10 → оценка ${g.score.toFixed(1)}. Шкала нелинейная: 10 баллов требует почти идеального совпадения. План: 50% позиции закрывается на TP1, стоп переносится в безубыток, остаток идёт к TP2.</p></details>
<div class="mu" style="font-size:12px">${(g.dR||0)>.25?`<span class="wr" style="padding:0">Цена уже прошла ${g.dR.toFixed(2)}R к цели, вход хуже. </span>`:""}Вход актуален, пока цена не ушла дальше 0.4R к цели или 0.6R к стопу.</div><div class="mu" style="font-size:12px">При риске ${BOT.risk}% от счёта: плечо ${z.lev}x · маржа ${fu(z.m)} · риск ${fu(z.risk)}</div>
<div class="sga"><button class="pri" data-so="${g.id}" ${g.opened?"disabled":""}>${g.opened?"Позиция открыта":"Открыть позицию"}</button><button data-sg="${g.id}">На график</button><button data-sx="${g.id}" aria-label="Скрыть сигнал">×</button></div></div>`}
function renderSig(){if(!$("#sgf"))return;const act=SIG.filter(g=>live(g)&&g.n<=12&&!g.hid&&!g.late),sh=act.filter(vis).sort((a,b)=>b.score-a.score||b.t-a.t).slice(0,12),hid=act.filter(g=>!vis(g)).length,S=(STATS&&STATS.bt)||{all:{n:0,wr:0,avg:0,pf:0},st:[],sc:[]};
$("#sst").innerHTML=[["Активных сигналов",sh.length,"скрыто ниже порога: "+hid],["Винрейт · бэктест",S.all.wr.toFixed(0)+"%",S.all.n+" сигналов · бэктест"],["Средний результат",(S.all.avg>=0?"+":"−")+Math.abs(S.all.avg).toFixed(2)+"R","на сделку, без комиссий"],["Profit factor",S.all.pf.toFixed(2),"прибыли / убытки"]].map(a=>`<div class="card"><h3>${a[0]}</h3><div class="big mo">${a[1]}</div><span class="mu">${a[2]}</span></div>`).join("");
$("#sgn").textContent=BOT.on?`Актуальные сигналы · от ${BOT.min.toFixed(1)} из 10`:"Бот выключен";
$("#sgf").innerHTML=!BOT.on?empty("Бот выключен","Включите бота, чтобы получать сигналы"):sh.length?sh.map(sigCard).join(""):empty("Сейчас нет сигналов","Бот проверяет рынок при закрытии каждой свечи. Понизьте порог оценки, чтобы видеть больше.");
const row=(n,x)=>`<div class="kv"><span>${n}<small class="mu" style="display:block">${x.n} сигн. · винрейт ${x.wr.toFixed(0)}%</small></span><span class="mo ${x.avg>=0?"up":"dn"}">${x.avg>=0?"+":"−"}${Math.abs(x.avg).toFixed(2)}R</span></div>`;
$("#sgs").innerHTML=`${liveCard()}<div class="card"><h3>По стратегиям · бэктест</h3>${S.st.map(a=>row(a[0],a[1])).join("")}</div><div class="card"><h3>По оценке сигнала</h3>${S.sc.map(a=>row(a[0],a[1])).join("")}<p class="mu" style="font-size:12px;margin-top:10px">Если высокая оценка не даёт лучший результат, порог нужно пересмотреть. Таблица считается по недавней истории биржи и показывает, какие стратегии и пороги работают сейчас.</p></div>`;
$("#sgh2").innerHTML=SIG.filter(g=>(g.r!=null&&!live(g)||g.late&&live(g))&&vis(g)).slice(0,25).map(g=>`<div class="pq"><span class="cn">${coin(g.s,24)}<span><b>${g.s}</b><small class="${g.d=="L"?"up":"dn"}">${g.d=="L"?"Long":"Short"} · ${g.tf}</small></span></span><span><small>Стратегия</small>${STR[g.strat]}</span><span class="mo"><small>Оценка</small>${g.score.toFixed(1)}</span><span><small>Итог</small>${live(g)&&g.late?"Вход упущен · "+g.late.toLowerCase():stT[g.st]}</span><span class="mo"><small>Результат</small>${g.r==null?"—":`<b class="${g.r>=0?"up":"dn"}">${g.r>=0?"+":"−"}${Math.abs(g.r).toFixed(2)}R</b>`}</span><span><small>Когда</small>${ago(g.t)}</span></div>`).join("")||empty("История пуста","Завершённые сигналы появятся здесь")}
function showSig(g){SHOWSIG=g;TF=g.tf;$$("[data-tf]").forEach(x=>x.classList.toggle("on",x.dataset.tf==TF));tab(1);selSym(g.s)}
const ctl=(k,t)=>`<div class="kv"><span>${t}</span><button class="tg2" data-bt="${k}" aria-label="${t}"></button></div>`,rng=(k,t,mn,mx,st)=>`<div class="f" style="margin-top:10px"><label>${t}<b class="mo" data-bv="${k}" style="color:var(--tx)"></b></label><input type="range" data-bs="${k}" min="${mn}" max="${mx}" step="${st}" style="padding:0;accent-color:#fff"></div>`;
const chips=()=>`<div class="chp">${Object.keys(STR).map(k=>`<button data-cs="${k}">${STR[k]}</button>`).join("")}</div><div class="chp" style="margin-top:8px">${["15m","1h","4h"].map(t=>`<button data-ctf="${t}">${t}</button>`).join("")}</div>`;
$("#p5").innerHTML=`<div class="card bp"><div class="bhd"><span class="pulse"></span><div><b>Бот сигналов</b><small class="mu">10 стратегий · 15m / 1h / 4h · план сделки в каждом сигнале</small></div></div><div class="tgl"><button class="tg2" data-bt="on" aria-label="Бот"></button><b>Включён</b></div><div class="tgl"><button class="tg2" data-bt="auto" aria-label="Авто-открытие"></button><span>Авто-открытие на демо-счёте</span></div><div class="tgl"><button class="tg2" data-bt="push" aria-label="Push"></button><span>Push-уведомления</span></div><div class="stp"><span class="mu">Мин. оценка</span><button data-ms="-.5" aria-label="Меньше">−</button><b class="mo" data-bv="min" style="min-width:36px;text-align:center"></b><button data-ms=".5" aria-label="Больше">+</button></div><div>${chips()}</div></div>
<div class="g g4" id="sst" style="margin-top:12px"></div><p class="mu" style="font-size:12px;margin:10px 2px 14px;max-width:900px">Сигналы — результат работы алгоритмов, а не гарантия прибыли. Оценка показывает, сколько условий стратегии совпало, и не равна вероятности выигрыша. Проверяйте идеи на демо-счёте и следите за статистикой ниже.</p>
<div class="gs"><div><h3 id="sgn"></h3><div class="sgg" id="sgf"></div></div><div class="g" id="sgs" style="align-content:start"></div></div><div class="card" style="margin-top:12px"><h3>История сигналов</h3><div id="sgh2"></div></div>`;
const botCardHTML=()=>(`<div class="card" style="margin-top:12px"><h3>Бот сигналов</h3><div class="g g2" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))"><div>${ctl("on","Бот включён")}${ctl("push","Push-уведомления о сигналах")}${ctl("auto","Авто-открытие позиций на демо-счёте")}${rng("min","Минимальная оценка сигнала",3,10,.5)}</div><div>${rng("risk","Риск на сделку, % от счёта",.25,3,.25)}${rng("maxp","Макс. позиций бота",1,8,1)}${rng("daily","Дневной лимит убытка, %",1,15,1)}<div style="margin-top:14px">${chips()}</div></div></div></div>`);
function bsync(){saveSetMaybe();$$("[data-bt]").forEach(b=>b.classList.toggle("on",!!BOT[b.dataset.bt]));$$("[data-bs]").forEach(i=>i.value=BOT[i.dataset.bs]);$$("[data-bv]").forEach(e=>{const k=e.dataset.bv;e.textContent=k=="min"?BOT.min.toFixed(1):k=="risk"||k=="daily"?" "+BOT[k]+"%":" "+BOT[k]});$$("[data-cs]").forEach(b=>b.classList.toggle("on",!!BOT.strat[b.dataset.cs]));$$("[data-ctf]").forEach(b=>b.classList.toggle("on",!!BOT.tf[b.dataset.ctf]));renderSig();bbadge()}
document.addEventListener("click",e=>{const b=e.target.closest("[data-bt],[data-ms],[data-cs],[data-ctf],[data-so],[data-sg],[data-sx]");if(!b)return;const d=b.dataset;
if(d.bt){BOT[d.bt]=BOT[d.bt]?0:1;if(d.bt=="push"&&BOT.push)askPush();if(d.bt=="auto"&&BOT.auto)toast("Авто-открытие включено: бот открывает позиции на демо-счёте");bsync()}
else if(d.ms){BOT.min=Math.max(3,Math.min(10,BOT.min+ +d.ms));bsync()}else if(d.cs){BOT.strat[d.cs]^=1;bsync()}else if(d.ctf){BOT.tf[d.ctf]^=1;bsync()}
else if(d.so){const g=SIG.find(x=>x.id==+d.so);if(g)openSigAPI(g)}else if(d.sg){const g=SIG.find(x=>x.id==+d.sg);if(g)showSig(g)}
else if(d.sx){const g=SIG.find(x=>x.id==+d.sx);if(g){g.hid=1;HID.add(g.id);localStorage.rialto_hid=JSON.stringify([...HID].slice(-300));renderSig();bbadge()}}});
document.addEventListener("input",e=>{const k=e.target.dataset.bs;if(k){BOT[k]=+e.target.value;bsync()}});

/* ===== анализ ===== */
const sess=[["Токио",35.7,139.7,0,9],["Лондон",51.5,-.1,7,16],["Нью-Йорк",40.7,-74,13,22]];
let V3,A3,so="qv",SC=[];
$("#p2").innerHTML=`<div class="g g2"><div class="card"><h3>Тепловая карта рынка, 24ч</h3><div class="hm" id="hm"></div><div id="hmb"></div></div><div class="card"><h3>Торговые сессии · потяните глобус</h3><canvas id="gl"></canvas><div id="sl2" style="margin-top:8px"></div></div></div>
<div class="g g3" style="margin-top:12px"><div class="card"><h3>Карта ликвидаций BTC · оценка</h3><canvas id="lq" style="height:220px"></canvas><p class="mu" style="font-size:11px;margin-top:6px">Модель по объёму и типичным плечам (10x–100x), не данные биржи.</p></div><div class="card"><h3>Корреляции · 3D ландшафт</h3><canvas id="v3" class="c3d"></canvas></div><div class="card"><h3>Открытый интерес BTC · 7 дней</h3><canvas id="oi" style="height:190px"></canvas><div class="kv" style="margin-top:8px"><span class="mu">Сейчас</span><span class="mo" id="oiv">—</span></div></div></div>
<div class="g g3" style="margin-top:12px"><div class="card"><h3>Профиль объёма BTC</h3><canvas id="vp" style="height:230px"></canvas></div><div class="card"><h3>Long / short ratio</h3><div id="lsb"></div></div><div class="card"><h3>Ликвидации за 24ч</h3><div id="liqc"></div></div></div>
<div class="g g2" style="margin-top:12px"><div class="card"><h3>Скринер · топ-30 по объёму</h3><div class="sr sh"><span>Монета</span><span data-k="c">24ч</span><span data-k="fr">Funding</span><span data-k="rsi">RSI 1ч</span><span data-k="qv">Объём</span></div><div id="sc"></div></div><div class="g" style="align-content:start"><div class="card"><h3>Лидеры и аутсайдеры</h3><div id="ldr"></div></div><div class="card"><h3>Funding rate · топ по объёму</h3><div id="fnd"></div></div></div></div>
<div class="g g3" style="margin-top:12px"><div class="card"><h3>Корреляции</h3><div class="cm" id="cm"></div></div><div class="card"><h3>Fear &amp; Greed</h3><div id="fng"></div></div><div class="card"><h3>Волатильность ATR (1ч), %</h3><div id="atrb"></div></div></div>
<div class="card" style="margin-top:12px"><h3>Сезонность BTC · средняя часовая доходность по часам UTC</h3><div class="sea" id="sea"></div></div>`;

const lsb=(l,p)=>`<div class="br"><span>${l}</span><i style="display:flex"><b style="width:${p}%;background:var(--up)"></b><b style="width:${100-p}%;background:var(--dn)"></b></i><span class="mo">${(p/(100-p)).toFixed(2)}</span></div>`;
async function anOpen(){startG();agApply();ensureAn();renderAn();await anRefresh();drawA()}
async function anRefresh(){try{AN=await API("analysis");renderAn()}catch(e){if(!AN)$("#fng").innerHTML='<div class="em">'+esc(e.message)+'</div>'}}
function renderAn(){
 const top=LIST.slice(0,12),qs=top.map(x=>x.qv),wmax=qs[0]||1;
 $("#hm").innerHTML=top.map((x,i)=>{const c=x.c,a=Math.min(.7,.16+Math.abs(c)/12),fl=Math.max(1,Math.round(qs[i]/wmax*9));return`<div style="flex:${fl} 1 ${Math.max(70,Math.round(240*qs[i]/wmax))}px;background:rgba(var(${c>=0?"--ur":"--dr"}),${a})"><b class="cn">${coin(x.s,20)}${x.s}</b><span class="mo">${pc2(chg(x.s))}</span></div>`}).join("");
 const up=LIST.filter(x=>x.c>0).length,n=LIST.length||1;$("#hmb").innerHTML=`<div class="br" style="grid-template-columns:90px 1fr 90px;margin-top:10px"><span class="mu">Растут ${up}</span><i style="display:flex"><b style="width:${up/n*100}%;background:var(--up)"></b><b style="flex:1;background:var(--dn)"></b></i><span class="mu">Падают ${n-up}</span></div>`;
 const gn=LIST.slice().sort((a,b)=>b.c-a.c);$("#ldr").innerHTML=gn.slice(0,4).concat(gn.slice(-4)).map(x=>`<div class="kv"><span class="cn">${coin(x.s,20)}${x.s}</span><span class="mo ${x.c>=0?"up":"dn"}">${pc2(x.c)}</span></div>`).join("");
 $("#fnd").innerHTML=LIST.slice(0,8).map(x=>`<div class="kv"><span class="cn">${coin(x.s,20)}${x.s}</span><span class="mo ${x.fr>=0?"up":"dn"}">${x.fr>=0?"+":"−"}${Math.abs(x.fr*100).toFixed(4)}%</span></div>`).join("");
 if(!AN)return;
 $("#fng").innerHTML=(AN.fng?gauge(AN.fng.v):'<div class="em">Нет данных</div>')+`<div class="kv"><span class="mu">BTC dominance</span><span class="mo">${AN.dom?AN.dom.toFixed(1)+"%":"—"}</span></div><div class="kv"><span class="mu">Источник</span><span class="mo">alternative.me</span></div>`;
 $("#lsb").innerHTML=AN.ls&&AN.ls.length?AN.ls.map(x=>`<div class="br"><span class="cn">${coin(x.s,18)}</span><i style="display:flex"><b style="width:${x.long*100}%;background:var(--up)"></b><b style="width:${x.short*100}%;background:var(--dn)"></b></i><span class="mo">${(x.long/x.short).toFixed(2)}</span></div>`).join(""):'<div class="em">Нет данных</div>';
 const lq=AN.liq,t=(lq.L+lq.S)||1;
 $("#liqc").innerHTML=lq.ok?`<div class="br" style="grid-template-columns:76px 1fr 76px"><span class="dn mo">$${short(lq.L)}</span><i style="display:flex"><b style="width:${lq.L/t*100}%;background:var(--dn)"></b><b style="flex:1;background:var(--up)"></b></i><span class="up mo">$${short(lq.S)}</span></div><div class="mu" style="font-size:12px;margin-bottom:6px">Лонги слева, шорты справа · ${lq.n} событий с момента запуска сервера</div>`+(lq.top.map(x=>`<div class="kv"><span class="cn">${coin(x.s,18)}${x.s} <span class="${x.side=="L"?"dn":"up"}">${x.side=="L"?"Long":"Short"}</span></span><span class="mo">$${short(x.usd)}</span></div>`).join("")||'<div class="mu">Событий пока нет</div>'):'<div class="em">Поток ликвидаций доступен только при источнике Binance</div>';
 $("#oiv").textContent=AN.oi&&AN.oi.length?"$"+short(AN.oi[AN.oi.length-1][1]):"—";
 SC=(AN.scr||[]).slice();scr();
 const c=AN.corr;$("#cm").innerHTML=c?c.m.map(r=>r.map(v=>`<div class="mo" style="background:rgba(76,141,255,${Math.max(0,(v-.1)*.9).toFixed(2)})">${v.toFixed(2)}</div>`).join("")).join(""):'<div class="em">Нет данных</div>';
 if(c)$("#cm").style.gridTemplateColumns="repeat("+c.s.length+",1fr)";
 $("#atrb").innerHTML=(AN.atr||[]).map(x=>`<div class="br"><span class="cn">${coin(x.s,18)}</span><i><b style="width:${x.v/(AN.atr[0].v||1)*100}%;background:#4C8DFF"></b></i><span class="mo">${x.v.toFixed(2)}%</span></div>`).join("");
 const S=AN.sea;$("#sea").innerHTML=S?["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map((d,i)=>`<b>${d}</b>`+S.m[i].map((v,h)=>`<i title="${d} ${h}:00 UTC: ${v>=0?"+":""}${v.toFixed(3)}%" style="background:rgba(var(${v>=0?"--ur":"--dr"}),${(Math.abs(v)/S.max*.85).toFixed(2)})"></i>`).join("")).join(""):'<div class="em">Загрузка…</div>';
 drawA()}
function scr(){const k=so;SC.sort((a,b)=>b[k]-a[k]);$("#sc").innerHTML=SC.map(r=>`<div class="sr"><span class="cn">${coin(r.s,26)}<span><b>${r.s}</b><small class="mu mo">${fm(px(r.s)||r.p)}</small></span></span><span class="mo ${r.c>=0?"up":"dn"}">${pc2(r.c)}</span><span class="mo ${r.fr>=0?"up":"dn"}">${(r.fr*100).toFixed(4)}%</span><span class="mo ${r.rsi>70?"dn":r.rsi<30?"up":""}">${r.rsi.toFixed(0)}</span><span class="mo">$${short(r.qv)}</span></div>`).join("")}
document.addEventListener("click",e=>{const k=e.target.closest("#p2 [data-k]");if(k){so=k.dataset.k;scr()}});
/* оценка карт ликвидаций: объём свечи распределяется по типичным плечам; уровень «живёт», пока цена его не пробила */
function liqEst(a){const n=Math.min(120,a.length-61),b=a.slice(-(n+60)),rows=40,lo=Math.min(...b.map(c=>c.l))*.97,hi=Math.max(...b.map(c=>c.h))*1.03,G=Array.from({length:n},()=>Array(rows).fill(0)),LV=[[10,.4],[25,.3],[50,.2],[100,.1]];
 b.forEach((c,j)=>{for(const[l,w]of LV)for(const dr of[1,-1]){const lp=c.c*(1-dr*(1/l-.005));let k=j+1;while(k<b.length&&(dr>0?b[k].l>lp:b[k].h<lp))k++;const r=Math.floor((lp-lo)/(hi-lo)*rows);if(r<0||r>=rows)continue;for(let i=Math.max(j-60,0);i<Math.min(k-60,n);i++)if(i>=0)G[i][r]+=c.v*w}});return{G,lo,hi,rows,n,b}}
function drawA(){
 const a=KL["BTC|1h"];
 if(a&&a.length>200&&$("#lq")&&$("#lq").offsetWidth){const E=liqEst(a),[x,w,h]=cv($("#lq")),cw=w/E.n,rh=h/E.rows;let mx=0;E.G.forEach(c=>c.forEach(v=>{if(v>mx)mx=v}));
  E.G.forEach((c,i)=>c.forEach((v,j)=>{const t=Math.pow(v/(mx||1),.55);if(t<.03)return;x.fillStyle=`hsl(${260-t*215} ${55+t*40}% ${6+t*52}%)`;x.fillRect(i*cw,h-(j+1)*rh,cw+.6,rh+.6)}));
  const pr=E.b.slice(-E.n);x.beginPath();pr.forEach((c,i)=>x[i?"lineTo":"moveTo"](i*cw+cw/2,h-(c.c-E.lo)/(E.hi-E.lo)*h));x.strokeStyle="#fff";x.lineWidth=1.6;x.stroke()}
 if(AN&&AN.oi&&AN.oi.length>2&&$("#oi")&&$("#oi").offsetWidth){const[x,w,h]=cv($("#oi")),o=AN.oi.map(v=>v[1]),mn=Math.min(...o),mx=Math.max(...o);x.beginPath();o.forEach((v,i)=>x[i?"lineTo":"moveTo"](i*w/(o.length-1),h-6-(v-mn)/((mx-mn)||1)*(h-12)));x.strokeStyle="#4C8DFF";x.lineWidth=1.6;x.stroke();x.lineTo(w,h);x.lineTo(0,h);x.fillStyle="rgba(76,141,255,.16)";x.fill();
  if(a&&a.length>170){const p=a.slice(-o.length).map(c=>c.c),pm=Math.min(...p),pM=Math.max(...p);x.beginPath();p.forEach((v,i)=>x[i?"lineTo":"moveTo"](i*w/(p.length-1),h-6-(v-pm)/((pM-pm)||1)*(h-12)));x.strokeStyle="#F2F2F2";x.lineWidth=1.2;x.stroke()}}
 if(AN&&AN.vp&&$("#vp")&&$("#vp").offsetWidth){const[x,w,h]=cv($("#vp")),V=AN.vp,mx=Math.max(...V.bins),N=V.bins.length,p=px("BTC"),pi=Math.floor((p-V.lo)/(V.hi-V.lo)*N);V.bins.forEach((v,i)=>{x.fillStyle=i==V.poc?"#4C8DFF":i<pi?"rgba(0,229,160,.6)":"rgba(246,70,93,.6)";const bh=h/N;x.fillRect(w-v/mx*w*.92,h-(i+1)*bh+1,v/mx*w*.92,bh-2)});x.fillStyle="#85858B";x.font="11px Geist,sans-serif";x.fillText(fm(V.hi),6,12);x.fillText(fm(V.lo),6,h-4)}
 init3()}
const corrH=(x,z,t)=>{const c=AN&&AN.corr;if(!c)return 0;const n=c.m.length,u=(x+3)/6*(n-1),v=(z+3)/6*(n-1),i=Math.min(n-2,Math.max(0,Math.floor(u))),j=Math.min(n-2,Math.max(0,Math.floor(v))),fu_=Math.min(1,Math.max(0,u-i)),fv=Math.min(1,Math.max(0,v-j)),M=c.m,val=M[i][j]*(1-fu_)*(1-fv)+M[i+1][j]*fu_*(1-fv)+M[i][j+1]*(1-fu_)*fv+M[i+1][j+1]*fu_*fv;return Math.max(0,val-.15)*2.1+Math.sin(x*2+t)*.02};

const gauge=v=>{const a=Math.PI*(1-v/100),x=(100+80*Math.cos(a)).toFixed(1),y=(100-80*Math.sin(a)).toFixed(1),col=v>=75?"#00E5A0":v>=55?"#7FD08A":v>=45?"#F2F2F2":v>=25?"#F59E0B":"#F6465D",tx=v>=75?"Сильная жадность":v>=55?"Жадность":v>=45?"Нейтрально":v>=25?"Страх":"Сильный страх";return`<svg viewBox="0 0 200 124" style="width:100%;max-width:250px;display:block;margin:auto"><path d="M20 100A80 80 0 0 1 180 100" fill="none" stroke="#232326" stroke-width="8" stroke-linecap="round"/><path d="M20 100A80 80 0 0 1 ${x} ${y}" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="5.5" fill="#fff"/><text x="100" y="92" text-anchor="middle" fill="#F2F2F2" font-family="Geist" font-weight="600" font-size="38">${v}</text><text x="100" y="114" text-anchor="middle" fill="#85858B" font-size="12">${tx}</text></svg>`};

function init3(){const c=$("#v3");if(!V3){try{const rd=new THREE.WebGLRenderer({canvas:c,antialias:true,alpha:true}),sc=new THREE.Scene(),cam=new THREE.PerspectiveCamera(38,1,.1,50);cam.position.set(0,4.4,8);cam.lookAt(0,0,0);const g=new THREE.PlaneGeometry(6,6,34,34);g.rotateX(-Math.PI/2);g.setAttribute("color",new THREE.BufferAttribute(new Float32Array(35*35*3),3));const m=new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,wireframe:true}));sc.add(m);let ry=.6,v=0,dr=0,lx=0;c.onpointerdown=e=>{dr=1;lx=e.clientX;c.setPointerCapture(e.pointerId)};c.onpointermove=e=>{if(dr){v=(e.clientX-lx)*.01;ry+=v;lx=e.clientX}};c.onpointerup=()=>dr=0;const col=new THREE.Color();
V3={rs(){const r=c.getBoundingClientRect();rd.setPixelRatio(Math.min(devicePixelRatio,2));rd.setSize(r.width,r.height,false);cam.aspect=r.width/r.height;cam.updateProjectionMatrix()},fr(t){const p=g.attributes.position,k=g.attributes.color;for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i),h=corrH(x,z,t);p.setY(i,h);col.setHSL(.62-Math.max(0,Math.min(1,(h+.2)/1.7))*.6,.85,.4+h*.12);k.setXYZ(i,col.r,col.g,col.b)}p.needsUpdate=k.needsUpdate=true;if(!dr){v*=.95;ry+=NM.rm?0:.004+v}m.rotation.y=ry;rd.render(sc,cam)}}}catch(e){return}}
V3.rs();cancelAnimationFrame(A3);(function L(){if(ct!=2)return;V3.fr(performance.now()/1000);A3=requestAnimationFrame(L)})()}

/* globe */
const LD=[[[-168,66],[-140,70],[-95,72],[-80,68],[-62,58],[-55,50],[-67,44],[-76,35],[-81,25],[-97,26],[-97,18],[-87,14],[-80,8],[-84,10],[-92,16],[-105,20],[-110,24],[-118,33],[-125,42],[-125,49],[-135,58],[-150,60],[-165,60]],[[-80,9],[-62,10],[-50,0],[-35,-6],[-40,-22],[-48,-28],[-58,-38],[-66,-46],[-73,-52],[-75,-40],[-71,-20],[-81,-5]],[[-10,36],[-9,43],[-2,48],[5,53],[10,57],[18,60],[25,68],[40,68],[60,70],[100,77],[140,72],[170,68],[160,58],[142,52],[135,43],[127,35],[122,30],[120,23],[108,18],[105,9],[98,10],[100,2],[92,18],[80,8],[73,20],[67,25],[57,25],[50,30],[44,12],[36,28],[35,36],[27,37],[20,40],[15,38],[8,44],[3,42]],[[-17,21],[-10,35],[10,37],[32,31],[43,12],[51,12],[40,-15],[35,-25],[20,-35],[12,-18],[9,4],[-8,5],[-17,14]],[[114,-22],[130,-12],[142,-11],[153,-27],[146,-39],[135,-35],[115,-34]],[[-55,60],[-20,70],[-20,82],[-60,82],[-70,76]],[[130,32],[140,36],[142,44],[137,38]],[[-5,50],[1,52],[-3,58],[-6,56]],[[95,5],[105,-6],[120,-8],[108,-1]]];
const inP=(x,y,p)=>{let c=0;for(let i=0,j=p.length-1;i<p.length;j=i++)if((p[i][1]>y)!=(p[j][1]>y)&&x<(p[j][0]-p[i][0])*(y-p[i][1])/(p[j][1]-p[i][1])+p[i][0])c=!c;return c};
const LAND=[];for(let la=-78;la<=82;la+=3.5)for(let lo=-180;lo<180;lo+=3.5/Math.max(.3,Math.cos(la*Math.PI/180)))if(LD.some(p=>inP(lo,la,p)))LAND.push([la*Math.PI/180,lo*Math.PI/180]);
let rot=-.3,vel=0,drag=0,raf,TL=.38;
const gp=(la,lo)=>{lo+=rot;const x=Math.cos(la)*Math.sin(lo),y=Math.sin(la),z=Math.cos(la)*Math.cos(lo),c=Math.cos(TL),s=Math.sin(TL);return[x,y*c-z*s,y*s+z*c]};
function startG(){cancelAnimationFrame(raf);const c=$("#gl");if(!c.on){c.on=1;let lx=0;c.onpointerdown=e=>{drag=1;lx=e.clientX;c.setPointerCapture(e.pointerId)};c.onpointermove=e=>{if(drag){vel=(e.clientX-lx)*.006;rot+=vel;lx=e.clientX}};c.onpointerup=()=>drag=0}
(function F(){if(ct!=2)return;if(c.offsetWidth<40){raf=requestAnimationFrame(F);return}const[x,w,h]=cv(c),r=Math.min(w,h)/2-10,cx=w/2,cy=h/2,n=new Date(),uh=n.getUTCHours()+n.getUTCMinutes()/60,sl=-(uh-12)*15*Math.PI/180,sla=-.4;
if(!drag){rot+=vel;vel*=.95;if(!NM.rm&&Math.abs(vel)<.002)rot+=.003}
x.strokeStyle="#2A2A2E";x.lineWidth=1;x.beginPath();x.arc(cx,cy,r,0,7);x.stroke();
x.strokeStyle="rgba(255,255,255,.07)";for(let lo=-180;lo<180;lo+=30){x.beginPath();let on=0;for(let la=-90;la<=90;la+=6){const p=gp(la*Math.PI/180,lo*Math.PI/180);if(p[2]>0){x[on?"lineTo":"moveTo"](cx+p[0]*r,cy-p[1]*r);on=1}else on=0}x.stroke()}
for(let la=-60;la<=60;la+=30){x.beginPath();let on=0;for(let lo=-180;lo<=180;lo+=6){const p=gp(la*Math.PI/180,lo*Math.PI/180);if(p[2]>0){x[on?"lineTo":"moveTo"](cx+p[0]*r,cy-p[1]*r);on=1}else on=0}x.stroke()}
LAND.forEach(([la,lo])=>{const p=gp(la,lo);if(p[2]<=0)return;const d=Math.sin(la)*Math.sin(sla)+Math.cos(la)*Math.cos(sla)*Math.cos(lo-sl);x.fillStyle=d>0?`rgba(242,242,242,${.45+p[2]*.45})`:`rgba(133,133,139,${.18+p[2]*.2})`;x.fillRect(cx+p[0]*r-1,cy-p[1]*r-1,2.1,2.1)});
const act=sess.filter(s=>uh>=s[3]&&uh<s[4]);
for(let i=0;i<act.length-1;i++){x.strokeStyle="rgba(255,255,255,.6)";x.beginPath();let on=0;for(let k=0;k<=24;k++){const t=k/24,la=(act[i][1]+(act[i+1][1]-act[i][1])*t)*Math.PI/180,lo=(act[i][2]+(act[i+1][2]-act[i][2])*t)*Math.PI/180,p=gp(la,lo),e=1+Math.sin(t*Math.PI)*.12;if(p[2]>0){x[on?"lineTo":"moveTo"](cx+p[0]*r*e,cy-p[1]*r*e);on=1}else on=0}x.stroke()}
sess.forEach(s=>{const p=gp(s[1]*Math.PI/180,s[2]*Math.PI/180);if(p[2]<=0)return;const on=uh>=s[3]&&uh<s[4],X=cx+p[0]*r,Y=cy-p[1]*r;x.fillStyle=on?"#fff":"#85858B";x.beginPath();x.arc(X,Y,on?4:2.5,0,7);x.fill();if(on){x.strokeStyle=`rgba(255,255,255,${.6-(performance.now()%1800)/3000})`;x.beginPath();x.arc(X,Y,4+(performance.now()%1800)/110,0,7);x.stroke()}x.fillStyle=on?"#F2F2F2":"#85858B";x.font="11px Geist,sans-serif";x.fillText(s[0],X+9,Y+4)});
$("#sl2").innerHTML=sess.map(s=>{const on=uh>=s[3]&&uh<s[4];return`<div class="kv"><span>${s[0]}</span><span class="mo ${on?"up":"mu"}">${on?"открыта":"закрыта"} · ${String(s[3]).padStart(2,"0")}–${s[4]} UTC</span></div>`}).join("");
raf=requestAnimationFrame(F)})()}

/* ===== новости ===== */
$("#p3").innerHTML=`<div class="g g2"><div class="g" id="nl" style="align-content:start"><div class="em">Загрузка новостей…</div></div><div class="card" style="align-self:start"><h3>Экономический календарь · США</h3><div id="cal2"><div class="mu">Загрузка…</div></div></div></div>`;
const TONE={bull:["Бычий фон","up"],bear:["Медвежий фон","dn"],neutral:["Нейтрально","mu"]};
async function newsOpen(){if(NEWS&&Date.now()-NEWS.ts<240000){renderNews();return}try{NEWS=await API("news");NEWS.ts=Date.now();renderNews()}catch(e){$("#nl").innerHTML='<div class="em">'+esc(e.message)+"</div>"}}
function renderNews(){const n=NEWS.news;
 $("#nl").innerHTML=n.length?n.map(x=>{const t=TONE[x.tone]||TONE.neutral;return`<a class="card nw" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer"><div class="ni" ${x.img?`style="background-image:url('${esc(encodeURI(x.img))}');background-size:cover;background-position:center"`:""}>${x.img?"":esc(x.src[0])}</div><div><div class="mu" style="margin-bottom:5px"><span class="${t[1]}">${t[0]}</span> · ${esc(x.src)} · ${ago(x.t)}</div><div style="font:600 19px/1.25 var(--f);letter-spacing:-.02em;margin-bottom:7px">${esc(x.title)}</div><p class="mu" style="margin-bottom:10px">${esc(x.desc)}</p>${x.assets.map(a=>`<span class="chip">${esc(a)}</span>`).join("")}</div></a>`}).join(""):'<div class="em">Новости временно недоступны</div>';
 $("#cal2").innerHTML=NEWS.cal.length?NEWS.cal.map(e=>`<div style="padding:11px 0;border-bottom:1px solid var(--ln)"><div>${esc(e.title)} <span class="chip">${e.impact=="High"?"высокая важность":"средняя"}</span></div><div class="mo" style="font:600 22px var(--f);letter-spacing:-.02em;margin:2px 0" data-t="${e.t}"></div><div class="mu mo" style="font-size:12px">${new Date(e.t).toLocaleString("ru",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})} · прогноз ${esc(e.fc||"—")} · пред. ${esc(e.pv||"—")}</div></div>`).join(""):'<div class="mu">Событий с высокой важностью не найдено</div>';cd()}
function cd(){$$("[data-t]").forEach(e=>{const s=Math.max(0,(+e.dataset.t-Date.now())/1000|0),p=v=>String(v).padStart(2,"0");e.textContent=s>86400?(s/86400|0)+" д "+p(s/3600%24|0)+":"+p(s/60%60|0):`${p(s/3600|0)}:${p(s/60%60|0)}:${p(s%60)}`})}

/* ===== настройки ===== */
const IC2=p=>`<span class="sic"><svg viewBox="0 0 24 24"><path d="${p}"/></svg></span>`;
const RW=(ic,t,sub,ctl)=>`<div class="rw">${IC2(ic)}<span class="rt2"><b>${t}</b>${sub?`<small class="mu">${sub}</small>`:""}</span>${ctl||""}</div>`;
$("#p4").innerHTML=`<div class="prof card"><span class="av2" id="sav"></span><span class="rt2"><b id="sname" style="font-size:18px"></b><small class="mu" id="sprov"></small></span><span class="chip2">Старт <b class="mo" id="sstb"></b></span></div>
<h3 class="sh">Уведомления</h3><div class="card list">
${RW("M6 17v-6a6 6 0 0112 0v6l1.5 2h-15zM10 21h4","Это устройство","Push приходят от самого приложения",'<b id="pst" class="mu" style="text-align:right"></b>')}
${RW("M5 12l5 5 9-10","Подключить и проверить","Разрешение, подписка и тестовое уведомление",'<span class="bt2"><button id="pcon">Подключить</button><button id="ptest">Тест</button></span>')}
${RW("M4 12h16M12 4v16","Уведомления о сделках","TP, SL, ликвидации, исполнение лимитных ордеров",'<button class="tg2" data-bt="ptrade" aria-label="Уведомления о сделках"></button>')}
<div id="pdg" class="pdg"></div></div>
<h3 class="sh">Демо-счёт</h3><div class="card list">
<div class="rw col"><span class="rt2"><b>Стартовый баланс</b><small class="mu">Сброс закроет позиции и ордера и очистит историю</small></span><div class="f" style="width:100%"><label><span></span><b class="mo" id="rbv" style="color:var(--tx)">50 000</b></label><input type="range" id="rbs" min="10000" max="100000" step="5000" value="50000" style="padding:0;accent-color:#00E5A0"></div><button id="rbtn" style="width:100%">Сбросить счёт</button></div></div>
<h3 class="sh">Отображение</h3><div class="card list">
${RW("M4 18l5-6 4 3 7-9","Цветные свечи","Зелёный и красный вместо монохрома",'<button class="tg2 on" id="cl2" aria-label="Цветные свечи"></button>')}
${RW("M13 3L4 14h7l-1 7 9-11h-7z","Экономия ресурсов","Без 3D и анимаций",'<button class="tg2" id="rm" aria-label="Экономия ресурсов"></button>')}</div>
<h3 class="sh">Безопасность</h3><div class="card list"><div class="rw col"><span class="rt2"><b>Сменить пароль</b><small class="mu">Не менее 8 символов</small></span><input type="password" id="op" placeholder="Текущий пароль" autocomplete="current-password"><input type="password" id="np" placeholder="Новый пароль" autocomplete="new-password"><button class="pri" id="pwb" style="width:100%">Сохранить пароль</button></div>
${RW("M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10","Выйти из аккаунта","",'<button id="lout">Выйти</button>')}</div>
<h3 class="sh">Бот сигналов</h3>`;
$("#p4").insertAdjacentHTML("beforeend",botCardHTML());
async function pushDiag(){const el=$("#pdg");if(!el)return;const std=matchMedia("(display-mode: standalone)").matches||navigator.standalone,ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);let sub=false,srv=null;
 try{const reg=await navigator.serviceWorker.getRegistration();sub=!!(reg&&reg.pushManager&&await reg.pushManager.getSubscription())}catch{}try{srv=await API("push/key")}catch{}
 const perm=window.Notification?Notification.permission:"не поддерживается",L=[["Защищённое соединение (HTTPS)",location.protocol=="https:",""],["Установлено на экран «Домой»",std,ios&&!std?"на iPhone и iPad без этого push не работают":""],["Разрешение на уведомления",perm=="granted",perm],["Подписка этого устройства",sub,""],["Ключи push на сервере",!!(srv&&srv.on),""],["Ваших устройств на сервере",!!(srv&&srv.devices>0),srv?String(srv.devices):""]];
 el.innerHTML=L.map(r=>`<div class="dg"><i class="${r[1]?"ok":"no"}"></i><span>${r[0]}</span><small class="mu">${r[2]}</small></div>`).join("");$("#pst").textContent=sub&&perm=="granted"?"подключено":"не подключено"}
function renderSet(){if(!ME||!ST)return;$("#sname").textContent=ME.name;$("#sav").textContent=ME.name[0].toUpperCase();$("#sstb").textContent=fu(STB);$("#sprov").textContent="Источник данных: "+(ME.prov||"—");$("#cl2").classList.toggle("on",document.body.classList.contains("cl"));$("#rm").classList.toggle("on",!!NM.rm);bsync();pushDiag()}
function pushUI(){pushDiag()}
$("#rbs").oninput=e=>{$("#rbv").textContent=(+e.target.value).toLocaleString("ru")};
$("#rbtn").onclick=async()=>{if(!confirm("Сбросить счёт? Позиции, ордера и история будут удалены."))return;try{const r=await API("reset",{balance:+$("#rbs").value});applyState(r.state);toast(r.msg);EQ=[];loadEq()}catch(e){toast(e.message)}};
$("#pwb").onclick=async()=>{try{const r=await API("password",{old:$("#op").value,new:$("#np").value});$("#op").value=$("#np").value="";toast(r.msg)}catch(e){toast(e.message)}};
$("#lout").onclick=async()=>{try{await API("logout",{})}catch{}location.reload()};
$("#pcon").onclick=async()=>{try{await pushOn()}catch(e){toast(e.message);pushDiag()}};
$("#ptest").onclick=async()=>{try{const r=await API("push/test",{});toast(r.sent?`Тест отправлен на ${r.sent} устр. Если ничего не пришло, проверьте разрешения iOS/Android`:"Не отправлено: "+(r.errors[0]||"неизвестная ошибка"));pushDiag()}catch(e){toast(e.message)}};
$("#cl2").onclick=e=>{const o=!document.body.classList.contains("cl");document.body.classList.toggle("cl",o);localStorage.rialto_mono=o?"":"1";e.currentTarget.classList.toggle("on",o);sched();lsr()};
$("#rm").onclick=e=>{NM.rm=NM.rm?0:1;localStorage.rialto_rm=NM.rm?"1":"";e.currentTarget.classList.toggle("on",!!NM.rm)};
function askBalance(){if($("#bm"))return;document.body.insertAdjacentHTML("beforeend",`<div class="modal" id="bm"><div class="box"><h2>Добро пожаловать в Rialto</h2><p class="mu" style="margin:6px 0 16px">Выберите стартовый баланс демо-счёта. Позже его можно изменить в настройках.</p><div class="f"><label>Стартовый баланс, USDT <b class="mo" id="bmv" style="color:var(--tx)">50 000</b></label><input type="range" id="bms" min="10000" max="100000" step="5000" value="50000" style="padding:0;accent-color:#00E5A0"></div><div style="display:flex;gap:8px;margin-top:18px"><button class="pri" id="bmo" style="flex:1">Начать</button></div></div></div>`);
 $("#bms").oninput=e=>{$("#bmv").textContent=(+e.target.value).toLocaleString("ru")};$("#bmo").onclick=async()=>{try{const r=await API("reset",{balance:+$("#bms").value});applyState(r.state);$("#bm").remove();EQ=[];loadEq()}catch(e){toast(e.message)}}}

function indi(a) {
  const n = a.length, c = a.map((x) => x.c), rsi = Array(n).fill(50), atr = Array(n).fill(0), vma = [], sma = [], bw = [], sh = Array(n).fill(0), sl = Array(n).fill(0);
  let ag = 0, al = 0, at = 0;
  for (let i = 1; i < n; i++) {
    const d = c[i] - c[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0), tr = Math.max(a[i].h - a[i].l, Math.abs(a[i].h - c[i - 1]), Math.abs(a[i].l - c[i - 1]));
    if (i <= 14) { ag += g / 14; al += l / 14; at += tr / 14; } else { ag = (ag * 13 + g) / 14; al = (al * 13 + l) / 14; at = (at * 13 + tr) / 14; }
    rsi[i] = al ? 100 - 100 / (1 + ag / al) : 100; atr[i] = at;
  }
  for (let i = 0; i < n; i++) {
    const k = Math.min(20, i + 1); let sm = 0, v = 0;
    for (let j = i - k + 1; j <= i; j++) { sm += c[j]; v += a[j].v; }
    const m = sm / k; let q = 0;
    for (let j = i - k + 1; j <= i; j++) q += (c[j] - m) ** 2;
    sma[i] = m; vma[i] = v / k || 1; bw[i] = 2 * Math.sqrt(q / k);
  }
  for (let i = 3; i < n - 3; i++) { let h = 1, l = 1; for (let j = i - 3; j <= i + 3; j++) { if (a[j].h > a[i].h) h = 0; if (a[j].l < a[i].l) l = 0; } sh[i] = h; sl[i] = l; }
  return { n, e20: ema(a, 20), e50: ema(a, 50), rsi, atr, vma, sma, bw, sh, sl };
}
const trendAt = (I, a, i) => { const e5 = I.e50[i], e2 = I.e20[i], c = a[i].c, k = e5 - I.e50[Math.max(0, i - 5)]; return c > e5 && e2 > e5 && k > 0 ? 1 : c < e5 && e2 < e5 && k < 0 ? -1 : 0; };
function bosFind(a, I, i, L) {
  for (let j = i - 2; j >= Math.max(8, i - 18); j--) {
    let h = -1;
    for (let k = j - 4; k > j - 40 && k > 3; k--) { if (L > 0 ? I.sh[k] : I.sl[k]) { h = k; break; } }
    if (h < 0) continue;
    const lv = L > 0 ? a[h].h : a[h].l;
    if (L > 0 ? a[j].c > lv && a[j - 1].c <= lv : a[j].c < lv && a[j - 1].c >= lv) {
      let k = j - 1; while (k > h && (L > 0 ? a[k].c >= a[k].o : a[k].c <= a[k].o)) k--;
      if (k <= h) return null;
      const rc = a.slice(j - 12, j), ol = a.slice(Math.max(0, j - 30), j - 12);
      const sw = ol.length && (L > 0 ? Math.min(...rc.map((x) => x.l)) < Math.min(...ol.map((x) => x.l)) : Math.max(...rc.map((x) => x.h)) > Math.max(...ol.map((x) => x.h)));
      return { j, k, sw };
    }
  }
  return null;
}


/* ===== v3: внутренние вкладки «Анализа», новые модули, кастомный дашборд ===== */
let ZONE=null,AG="ov",CT="15m",RS=null,RSK=2,clLast=0;
let DASH={hide:[],order:[]};try{DASH=Object.assign(DASH,JSON.parse(localStorage.rialto_dash||"{}"))}catch{}
const kl=(s,tf)=>KL[s+"|"+tf]||[];
const indiC=a=>{const k=a.length+":"+a[a.length-1].c;if(a._k!==k){a._I=indi(a);a._k=k}return a._I};
const GRP=[["ov","Обзор"],["str","Структура"],["liq","Ликвидность"],["vol","Объём"],["reg","Сила и режим"],["ses","Сессии"],["news","Новости"]];
const MAP=[["Тепловая карта","ov"],["Торговые сессии","ov"],["Лидеры","ov"],["Скринер","ov"],["Fear","ov"],["Карта ликвидаций","liq"],["Открытый интерес","liq"],["Long / short","liq"],["Ликвидации за","liq"],["Funding","liq"],["Профиль объёма","vol"],["Корреляции","reg"],["Волатильность ATR","reg"],["Сезонность","ses"]];
const sh2=n=>n>=1e9?(n/1e9).toFixed(2)+"B":n>=1e6?(n/1e6).toFixed(1)+"M":(n/1e3).toFixed(0)+"K";
function regOf(a,I,n){const p=I.atr[n]/a[n].c,arr=[];for(let k=Math.max(20,n-100);k<n;k++)arr.push(I.atr[k]/a[k].c);return{p,q:arr.length?arr.filter(v=>v<p).length/arr.length:.5}}
function regime(I,a,i){const r=regOf(a,I,i).q;return r<.2?"low":r>.9?"exp":r>.7?"high":"normal"}
const RGN={low:"Low Vol",normal:"Normal",high:"High Vol",exp:"Expansion"};
const esc2=t=>String(t).replace(/"/g,"&quot;");
/* --- каркас: все карточки анализа в одной сетке, новости переехали внутрь --- */
(function(){const p=$("#p2"),ag=document.createElement("div");ag.id="ag";
 $$(".card",p).forEach(c=>{const t=$("h3",c).textContent,m=MAP.find(x=>t.indexOf(x[0])>=0);c.dataset.grp=m?m[1]:"ov";c.dataset.blk=t;if(/Скринер|Сезонность/.test(t))c.classList.add("wide");ag.appendChild(c)});
 $$(".g",p).forEach(g=>g.remove());
 const add=(t,g,h,w)=>{const d=document.createElement("div");d.className="card"+(w?" wide":"");d.dataset.grp=g;d.dataset.blk=t;d.innerHTML=`<h3>${t}</h3>${h}`;ag.appendChild(d)};
 add("Multi-Timeframe Structure Map","str",'<div id="mtf"><div class="mu">Загрузка…</div></div><p class="mu" style="font-size:11px;margin-top:8px">Нажмите на зону, чтобы подсветить её на графике.</p>',1);
 add("Confluence Levels","str",'<canvas id="cflc" style="height:300px"></canvas><p class="mu" style="font-size:11px;margin-top:6px">Совпадения HVN, свинг-уровней, Order Block, психологических уровней и кластеров ликвидаций. Чем больше факторов, тем ярче зона.</p>');
 add("Кластеры ликвидности","liq",'<div id="lcl"></div><div class="f" style="margin-top:12px"><label>Алерт при приближении <b class="mo" id="clv" style="color:var(--tx)">0.8%</b></label><input type="range" id="clt" min="0.2" max="3" step="0.1" value="0.8" style="padding:0;accent-color:#00E5A0"></div>');
 add("CVD и дивергенции","vol",'<div class="gt" style="margin-bottom:8px">'+["5m","15m","1h"].map(t=>`<button data-ct="${t}" class="${t==CT?"on":""}">${t}</button>`).join("")+'</div><canvas id="cvdc" style="height:220px"></canvas><div id="cvdr" style="margin-top:8px"></div>');
 add("Сила к BTC","reg",'<div id="rst"><div class="mu">Загрузка…</div></div>',1);
 add("Режим волатильности","reg",'<div id="vrg"><div class="mu">Загрузка…</div></div>');
 add("Session Profiler","ses",'<div id="sps"><div class="mu">Загрузка…</div></div>');
 const nw=document.createElement("div");nw.className="nwrap";nw.dataset.grp="news";nw.dataset.blk="Новости";while($("#p3").firstChild)nw.appendChild($("#p3").firstChild);ag.appendChild(nw);
 const gt=document.createElement("div");gt.className="gt";gt.id="gt";gt.innerHTML=GRP.map(g=>`<button data-g2="${g[0]}">${g[1]}</button>`).join("")+'<span class="sp"></span><button data-dsh="1" style="flex:none">Настроить</button>';
 const dp=document.createElement("div");dp.id="dpn";dp.className="card";dp.hidden=true;dp.style.marginBottom="12px";
 p.prepend(gt);gt.after(dp);dp.after(ag)})();
function agApply(){$$("#ag>[data-blk]").forEach(c=>{const b=c.dataset.blk,i=DASH.order.indexOf(b);c.style.order=i<0?50:i;c.hidden=c.dataset.grp!=AG||DASH.hide.includes(b)});$$("#gt [data-g2]").forEach(b=>b.classList.toggle("on",b.dataset.g2==AG))}
function dRender(){const cs=$$("#ag>[data-blk]").filter(c=>c.dataset.grp==AG).sort((x,y)=>(+x.style.order)-(+y.style.order));
 $("#dpn").innerHTML='<h3>Блоки раздела: включайте и меняйте порядок</h3>'+(cs.map(c=>{const b=c.dataset.blk;return`<div class="kv"><span style="min-width:0">${esc(b)}</span><span style="display:flex;gap:6px;flex:none"><button data-dmv="${esc2(b)}|-1" style="padding:2px 9px">▲</button><button data-dmv="${esc2(b)}|1" style="padding:2px 9px">▼</button><button class="tg2 ${DASH.hide.includes(b)?"":"on"}" data-dhd="${esc2(b)}" aria-label="Показать блок"></button></span></div>`}).join("")||'<div class="mu">В этом разделе нет настраиваемых блоков</div>')}
const dSave=()=>{localStorage.rialto_dash=JSON.stringify(DASH);agApply();dRender();anDraw()};
document.addEventListener("click",e=>{const t=e.target.closest("button");if(!t)return;const d=t.dataset;
 if(d.g2){AG=d.g2;agApply();if(!$("#dpn").hidden)dRender();if(AG=="news")newsOpen();setTimeout(()=>{drawA();anDraw()},40)}
 else if(d.dsh){const p=$("#dpn");p.hidden=!p.hidden;if(!p.hidden)dRender()}
 else if(d.dhd){const b=d.dhd;DASH.hide=DASH.hide.includes(b)?DASH.hide.filter(x=>x!=b):DASH.hide.concat(b);dSave()}
 else if(d.dmv){const[b,k]=d.dmv.split("|"),cs=$$("#ag>[data-blk]").filter(c=>c.dataset.grp==AG).sort((x,y)=>(+x.style.order)-(+y.style.order)).map(c=>c.dataset.blk),i=cs.indexOf(b),j=i+ +k;if(j>=0&&j<cs.length){cs.splice(j,0,cs.splice(i,1)[0]);DASH.order=DASH.order.filter(x=>!cs.includes(x)).concat(cs);dSave()}}
 else if(d.ct){CT=d.ct;$$("[data-ct]").forEach(x=>x.classList.toggle("on",x==t));loadK(cur,CT).then(cvdRender)}
 else if(d.z){const[lo,hi,lb,tf]=d.z.split(",");ZONE={s:cur,lo:+lo,hi:+hi,t:lb};TF=tf;$$("[data-tf]").forEach(x=>x.classList.toggle("on",x.dataset.tf==TF));tab(1);selSym(cur)}
 else if(d.g){const M={struct:["bos"],zones:["ob","fvg"],liq:["liq"]}[d.g],on=!SM[M[0]];M.forEach(k=>SM[k]=on?1:0);t.classList.toggle("on",on);sched()}
 else if(d.rk){RSK=+d.rk;rsRender()}});
document.addEventListener("input",e=>{if(e.target.id=="clt")$("#clv").textContent=(+e.target.value).toFixed(1)+"%"});
/* --- модули --- */
function mtfRender(){const el=$("#mtf");if(!el)return;
 el.innerHTML=["15m","1h","4h","1D"].map(tf=>{const a=kl(cur,tf);if(a.length<100)return`<div class="mt"><b>${tf}</b><span class="mu">Загрузка…</span></div>`;
  const I=indiC(a),n=a.length-2,tr=trendAt(I,a,n),bu=bosFind(a,I,n,1),be=bosFind(a,I,n,-1),last=bu&&be?(bu.j>be.j?"bu":"be"):bu?"bu":be?"be":"",ch=last&&tr!=0&&((last=="bu")!=(tr>0)),Z=[];
  if(bu)Z.push(["OB ↑",a[bu.k].l,a[bu.k].h,last=="be"]);if(be)Z.push(["OB ↓",a[be.k].l,a[be.k].h,last=="bu"]);
  return`<div class="mt"><b>${tf}</b><span class="mb2 ${tr>0?"u":tr<0?"d":""}">${tr>0?"Бычья":tr<0?"Медвежья":"Флэт"}</span><span class="mu">${last?(ch?"CHoCH ":"BOS ")+(last=="bu"?"↑":"↓"):"—"}</span>${Z.map(z=>`<button class="zb" data-z="${z[1]},${z[2]},${z[3]?"Breaker":z[0]} ${tf},${tf}">${z[3]?"Breaker":z[0]} ${fm(z[1])}–${fm(z[2])}</button>`).join("")}</div>`}).join("")}
// оценка кластеров ликвидаций: объём свечи × типичные плечи; уровень «жив», пока цена его не пробила
function clEst(){const a=kl(cur,"1h").slice(-200),p=px(cur);if(a.length<100||!p)return[];const lo=p*.88,hi=p*1.12,R_=60,G=Array(R_).fill(0),LV=[[10,.4],[25,.3],[50,.2],[100,.1]];
 a.forEach((c,j)=>{for(const[l,w]of LV)for(const dr of[1,-1]){const lp=c.c*(1-dr*(1/l-.005));let k=j+1;while(k<a.length&&(dr>0?a[k].l>lp:a[k].h<lp))k++;if(k<a.length)continue;const r=Math.floor((lp-lo)/(hi-lo)*R_);if(r>=0&&r<R_)G[r]+=c.v*w*.08}});
 const mx=Math.max(...G)||1,cl=[];for(let r=1;r<R_-1;r++)if(G[r]>G[r-1]&&G[r]>=G[r+1]&&G[r]>mx*.18)cl.push({p:lo+(r+.5)/R_*(hi-lo),sz:G[r]});
 return cl.sort((x,y)=>Math.abs(x.p-p)-Math.abs(y.p-p)).slice(0,7)}
function clRender(){const el=$("#lcl");if(!el)return;const p=px(cur),cl=clEst(),mx=Math.max(...cl.map(c=>c.sz),1);
 el.innerHTML=cl.length?cl.map(c=>{const d=c.p-p,pc=d/p*100;return`<div class="clr"><div class="kv" style="border:0;padding:0"><span class="mo">${fm(c.p)}</span><span class="mo ${d<0?"up":"dn"}">${d<0?"Лонги":"Шорты"} $${sh2(c.sz)}</span></div><i class="bar"><b style="width:${c.sz/mx*100}%;background:${d<0?"var(--up)":"var(--dn)"}"></b></i><div class="mu mo" style="font-size:11px">${pc>=0?"+":"−"}${Math.abs(pc).toFixed(2)}% · ${d>=0?"+":"−"}$${Math.abs(d).toFixed(d>100?0:d>1?2:4)}</div></div>`}).join(""):'<div class="mu">Загрузка…</div>'}
function clAlert(){if(!ME)return;const cl=clEst(),p=px(cur),thr=+($("#clt")||{value:.8}).value,big=cl.filter(c=>c.sz>.35*Math.max(...cl.map(x=>x.sz),1)).map(c=>({c,d:Math.abs(c.p-p)/p*100})).sort((x,y)=>x.d-y.d)[0];
 if(big&&big.d<thr&&Date.now()-clLast>120000){clLast=Date.now();toast(`${cur}: цена в ${big.d.toFixed(2)}% от кластера ликвидности ≈ $${sh2(big.c.sz)}`)}}
function cvdRender(){const el=$("#cvdc");if(!el||!el.offsetWidth)return;const A=kl(cur,CT);if(A.length<60){return}const a=A.slice(-120),[x,w,h]=cv(el),dl=c=>c.d!=null?c.d:c.v*((c.c-c.o)/((c.h-c.l)||1));let cum=0;
 const C=a.map(c=>(cum+=dl(c))),P=a.map(c=>c.c),n=a.length,ext=(arr,lo)=>{const o=[];for(let i=4;i<n-4;i++){let ok=1;for(let j=i-4;j<=i+4;j++)if(lo?arr[j]<arr[i]:arr[j]>arr[i])ok=0;if(ok)o.push(i)}return o};
 const Pm=Math.min(...P),PM=Math.max(...P),Cm=Math.min(...C),CM=Math.max(...C),yp=v=>6+(PM-v)/((PM-Pm)||1)*(h*.5-12),yc=v=>h*.55+6+(CM-v)/((CM-Cm)||1)*(h*.45-12),X=i=>i*w/(n-1);
 x.lineWidth=1.5;x.beginPath();P.forEach((v,i)=>x[i?"lineTo":"moveTo"](X(i),yp(v)));x.strokeStyle="#F2F2F2";x.stroke();x.beginPath();C.forEach((v,i)=>x[i?"lineTo":"moveTo"](X(i),yc(v)));x.strokeStyle="#00E5A0";x.stroke();
 const lw=ext(P,1),hs=ext(P,0),out=[];if(lw.length>1){const i=lw[lw.length-1],j=lw[lw.length-2];if(P[i]<P[j]&&C[i]>C[j])out.push(["bull",i,j])}if(hs.length>1){const i=hs[hs.length-1],j=hs[hs.length-2];if(P[i]>P[j]&&C[i]<C[j])out.push(["bear",i,j])}
 out.forEach(d=>{x.strokeStyle=d[0]=="bull"?"#00E5A0":"#FF4D6D";x.setLineDash([4,3]);for(const[f,Y]of[[P,yp],[C,yc]]){x.beginPath();x.moveTo(X(d[2]),Y(f[d[2]]));x.lineTo(X(d[1]),Y(f[d[1]]));x.stroke()}x.setLineDash([])});
 $("#cvdr").innerHTML=(out.length?out.map(d=>`<span class="mb2 ${d[0]=="bull"?"u":"d"}">${d[0]=="bull"?"Бычья":"Медвежья"} дивергенция · ${CT}</span>`).join(" "):'<span class="mu">Дивергенций нет</span>')+`<p class="mu" style="font-size:11px;margin-top:6px">Цена белым, CVD зелёным${A[0].d!=null?" · по данным тейкер-объёма биржи":" · оценка по телу свечи"}.</p>`}
async function loadRS(){try{RS=(await API("rs")).rows;rsRender()}catch{}}
function rsRender(){const el=$("#rst");if(!el||!RS)return;const rows=RS.slice().sort((x,y)=>y.v[RSK]-x.v[RSK]);
 el.innerHTML=`<div class="rr rh"><span>Монета · относительно BTC</span>${["1ч","4ч","24ч","7д"].map((t,i)=>`<button data-rk="${i}" style="border:0;padding:0;background:none;color:${i==RSK?"var(--ac)":"var(--mu)"}">${t}</button>`).join("")}</div>`+rows.map((r,i)=>`<div class="rr"><span class="cn">${coin(r.s,20)}<span>${r.s}</span>${i<3?'<em class="mb2 u">лидер</em>':i>=rows.length-3?'<em class="mb2 d">аутсайдер</em>':""}</span>${r.v.map(v=>`<span class="mo" style="color:${v>=0?"var(--up)":"var(--dn)"}">${v>=0?"+":"−"}${Math.abs(v).toFixed(2)}%</span>`).join("")}</div>`).join("")}
function vrgRender(){const el=$("#vrg"),a=kl("BTC","1h");if(!el||a.length<150)return;const I=indiC(a),n=a.length-2,r=regOf(a,I,n),bw=I.bw[n]/I.sma[n],arr=[];for(let k=n-100;k<n;k++)arr.push(I.bw[k]/I.sma[k]);const bq=arr.filter(v=>v<bw).length/arr.length,lr=[];for(let k=n-23;k<=n;k++)lr.push(Math.log(a[k].c/a[k-1].c));const m=lr.reduce((x,y)=>x+y,0)/lr.length,rv=Math.sqrt(lr.reduce((x,y)=>x+(y-m)**2,0)/lr.length)*Math.sqrt(24*365)*100;
 let g=regime(I,a,n);if(g=="high"&&bw>I.bw[n-5]/I.sma[n-5]*1.15)g="exp";const ix=["low","normal","high","exp"].indexOf(g);
 el.innerHTML=`<div class="big" style="font-size:30px">${RGN[g]}</div><div class="rg4">${[0,1,2,3].map(i=>`<i class="${i<=ix?"on":""}"></i>`).join("")}</div>`+[["ATR% · перцентиль 100 свечей",(r.p*100).toFixed(2)+"% · "+(r.q*100).toFixed(0)+"%"],["Ширина Bollinger · перцентиль",(bq*100).toFixed(0)+"%"],["Реализованная волатильность",rv.toFixed(0)+"% годовых"]].map(x=>`<div class="kv"><span class="mu">${x[0]}</span><span class="mo">${x[1]}</span></div>`).join("")+["15m","1h","4h"].map(tf=>{const A=kl("BTC",tf);if(A.length<150)return"";const J=indiC(A);return`<div class="kv"><span class="mu">Режим ${tf}</span><span class="mo">${RGN[regime(J,A,A.length-2)]}</span></div>`}).join("")+'<p class="mu" style="font-size:11px;margin-top:8px">В режиме Low Vol бот вычитает 0.8 балла из оценки каждого сигнала: сигналов меньше, фильтр строже.</p>'}
function cflRender(){const el=$("#cflc"),A=kl(cur,"1h");if(!el||!el.offsetWidth||A.length<220)return;const I=indiC(A),a=A.slice(-200),p=px(cur),lo=p*.9,hi=p*1.1,R_=50,F=Array.from({length:R_},()=>new Set()),bin=v=>Math.floor((v-lo)/(hi-lo)*R_),add=(v,t)=>{const r=bin(v);if(r>=0&&r<R_)F[r].add(t)};
 const V=Array(R_).fill(0);a.forEach(c=>{const r=bin((c.h+c.l)/2);if(r>=0&&r<R_)V[r]+=c.v});const vm=Math.max(...V);V.forEach((v,r)=>{if(v>vm*.6)F[r].add("HVN")});
 for(let k=A.length-200;k<A.length-3;k++){if(I.sh[k])add(A[k].h,"SWG");if(I.sl[k])add(A[k].l,"SWG")}
 [1,-1].forEach(L=>{const b=bosFind(A,I,A.length-2,L);if(b){const o=A[b.k];for(let r=bin(o.l);r<=bin(o.h);r++)if(r>=0&&r<R_)F[r].add("OB")}});
 const st=Math.pow(10,Math.floor(Math.log10(p))-1);for(let v=Math.ceil(lo/st)*st;v<hi;v+=st)add(v,"PSY");clEst().forEach(c=>add(c.p,"LIQ"));
 const[x,w,h]=cv(el),bh=h/R_;x.font="11px Geist,sans-serif";
 F.forEach((f,r)=>{const sc=f.size;if(!sc)return;const y=h-(r+1)*bh;x.fillStyle=`rgba(0,229,160,${Math.min(.95,.1+sc*.19).toFixed(2)})`;x.fillRect(52,y+1,(w-52)*.5*sc/5,bh-2);if(sc>=3){x.fillStyle="#F2F2F2";x.fillText([...f].join(" · "),52+(w-52)*.5*sc/5+8,y+bh-3)}if(r%5==0){x.fillStyle="#74747C";x.fillText(fm(lo+(r+.5)/R_*(hi-lo)),0,y+bh-2)}});
 const py=h-(p-lo)/(hi-lo)*h;x.strokeStyle="rgba(255,255,255,.7)";x.setLineDash([4,3]);x.beginPath();x.moveTo(52,py);x.lineTo(w,py);x.stroke();x.setLineDash([])}
function spsRender(){const el=$("#sps"),a=kl(cur,"1h");if(!el||a.length<120)return;const days={};a.slice(0,-1).forEach(c=>{const d=new Date(c.t),k=d.getUTCFullYear()+"-"+d.getUTCMonth()+"-"+d.getUTCDate(),h=d.getUTCHours(),o=days[k]||(days[k]={as:[],lo:[],ny:[]});(h<7?o.as:h<13?o.lo:h<21?o.ny:[]).push(c)});
 const rg=l=>l.length>=3?{H:Math.max(...l.map(c=>c.h)),L:Math.min(...l.map(c=>c.l)),o:l[0].o}:null,D2=Object.values(days).map(d=>({as:rg(d.as),lo:rg(d.lo),ny:rg(d.ny)})).filter(d=>d.as&&d.lo&&d.ny),avg=k=>D2.reduce((s,d)=>s+(d[k].H-d[k].L)/d[k].o*100,0)/D2.length,sw=(k,b)=>D2.filter(d=>d[k].H>d[b].H||d[k].L<d[b].L).length/D2.length*100;
 if(D2.length<3){el.innerHTML='<div class="mu">Недостаточно данных</div>';return}
 const now=new Date(),hr=now.getUTCHours()+now.getUTCMinutes()/60,act=sess.filter(s=>hr>=s[3]&&hr<s[4]),left=act.length?Math.min(...act.map(s=>s[4]-hr)):0;
 el.innerHTML=`<div class="kv"><span class="mu">Сейчас</span><b>${act.length?act.map(s=>s[0]).join(" + "):"между сессиями"}</b></div><div class="kv"><span class="mu">До закрытия</span><span class="mo">${act.length?Math.floor(left)+"ч "+String(Math.round(left%1*60)).padStart(2,"0")+"м":"—"}</span></div>`+[["Азия 00–07","as",null],["Лондон 07–13","lo","as"],["Нью-Йорк 13–21","ny","lo"]].map(r=>`<div class="kv"><span>${r[0]}<small class="mu" style="display:block">${r[2]?"свип диапазона "+(r[2]=="as"?"Азии":"Лондона")+": "+sw(r[1],r[2]).toFixed(0)+"% дней":"базовая сессия"}</small></span><span class="mo" style="text-align:right">${avg(r[1]).toFixed(2)}%<small class="mu" style="display:block">средний диапазон</small></span></div>`).join("")+`<p class="mu" style="font-size:11px;margin-top:8px">Выборка: ${D2.length} дней, ${cur}.</p>`}
function anDraw(){mtfRender();clRender();cvdRender();rsRender();vrgRender();cflRender();spsRender()}
async function ensureAn(){const n=[[cur,"15m"],[cur,"1h"],[cur,"4h"],[cur,"1D"],["BTC","15m"],["BTC","1h"],["BTC","4h"],[cur,CT]];await Promise.all(n.map(x=>loadK(x[0],x[1])));loadRS();anDraw();drawA()}
setInterval(()=>{if(ct==2&&!document.hidden){mtfRender();clRender();rsRender()}clAlert()},5000);

function ladder(g){const lo=Math.min(g.sl,g.tp2),hi=Math.max(g.sl,g.tp2),pos=v=>Math.max(0,Math.min(100,(v-lo)/((hi-lo)||1)*100)),pe=pos(g.e),ps=pos(g.sl),p2=pos(g.tp2),p1=pos(g.tp1),pn=pos(px(g.s));
 return`<div class="lad" data-lo="${lo}" data-hi="${hi}"><i class="zr" style="left:${Math.min(ps,pe)}%;width:${Math.abs(ps-pe)}%"></i><i class="zg" style="left:${Math.min(pe,p2)}%;width:${Math.abs(pe-p2)}%"></i><b class="mk e" style="left:${pe}%"></b><b class="mk t" style="left:${p1}%"></b><b class="mk now" data-lp="${g.s}" style="left:${pn}%"></b></div>`}
const atrN=a=>{const r=[];let s=0;for(let i=0;i<a.length;i++){const tr=i?Math.max(a[i].h-a[i].l,Math.abs(a[i].h-a[i-1].c),Math.abs(a[i].l-a[i-1].c)):a[i].h-a[i].l;s=i<14?(s*i+tr)/(i+1):(s*13+tr)/14;r.push(s)}return r};

/* ===== запуск ===== */
showS();
$$(".ph").forEach(e=>e.remove());
[["p0","Главная","Сводка по вашему счёту"],["p5","Сигналы","Бот ищет входы на нескольких таймфреймах"],["p2","Анализ","Рынок в разрезе · данные биржи"],["p4","Настройки","Аккаунт, уведомления, отображение"]].forEach(a=>$("#"+a[0]).insertAdjacentHTML("afterbegin",`<div class="ph"><h1>${a[1]}</h1><span class="mu">${a[2]}</span></div>`));
$("#who").onclick=()=>tab(4);
$("#app").insertAdjacentHTML("beforeend",'<div id="navfade"></div>');
addEventListener("resize",()=>tab(ct));
bindC();hu();calc();renderBot();rb();lsr();bsync();
if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
async function boot(){API.quiet=true;
 try{await API("me");API.quiet=false;await enterApp()}
 catch(e){API.quiet=false;if(e.message!="auth"){setTimeout(boot,3000);return}go(localStorage.rialto_intro?"login":"intro")}}
boot();
