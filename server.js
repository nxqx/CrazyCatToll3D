// Run:  node server.js        (no npm install needed, Node 18+)     Env: PORT=3000
'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os'),net=require('net'),readline=require('readline');
const SH=require('./shared.js'),{DT,cl,nrm,segPt,SKINS,PHYS,BC}=SH;
const PORT=+process.env.PORT||3000,DIR=__dirname;
const BT=[9,9,6,3,2,2,1,0];            // bots by number of human players (index = humans, 7+ = 0)
const ROUND=180,COUNT=5,OVER=7,VOTE=10; // 3 min rounds, 5 s warm-up, 7 s results, 10 s map vote then 10 s mode vote (2 s once everyone voted)
const BOMB_FUSE=60,BOMB_DEAD=10;        // bomb tag: one bomb, 60 s fuse, the holder is dead for 10 s when it goes off
const SKIN_WINDOW=20;                   // you can still change skin until 20 s after GO
const TAG1=180,TAG2=120,TAG_FRZ=5;      // tag: 3 min to catch everyone, then the prey has to survive 2 min (after the 5 s freeze)
const ZONE_T0=40,ZONE_T1=150,ZONE_MIN=26;
const CHEST_N={snow:8,night:8,back:30},CH_RESPAWN=75,LOOT=.6,TOKEN_ODDS=1750;
const ODDS_SHEEP=1/100,ODDS_CAR=1/200,ODDS_KART=1/50;   // skin drops per chest (only skins you don't have yet)
const ITEMS=['','NITRO','GUN','RPG'],IW=[0,5,3,1.5];
const GUN_SHOTS=10,GUN_GAP=1/12,BUL_SPD=75,BUL_LIFE=.9,BUL_PUSH=1.7*PHYS;
const RKT_SPD=42,RKT_LIFE=2.6,RKT_R=13,RKT_PUSH=15*PHYS,RKT_BREAK=6;   // rockets also smash fences / backrooms walls within 6 m
const MAPS=['snow','night','back'],MAPN={snow:'SNOW',night:'NIGHT',back:'BACKROOMS'};
const MODES=['classic','tag','bomb'],MODEN={classic:'CLASSIC',tag:'TAG',bomb:'BOMB TAG'};
const BOT_SKW=[50,25,10,8,4,3];
const KART=SKINS.findIndex(k=>k.id==='kart');
const allowedModes=mp=>mp==='back'?[0,1]:[0,1,2];             // no bomb tag in the backrooms
const BOTN=['Dolly','Shaun','Lambchop','Woolly','Baaarbara','Ramsey','Fluffy','Mutton','Ewan','Cotton','Ziggy','Nimbus'];
const ZERO=Object.freeze({f:0,s:0,b:0,g:1});
const STORM_MAX=10;
const FREE_CD=[0,6,4,12];
const ADMIN_USER=process.env.ADMIN_USER||'nxqx',ADMIN_PASS=process.env.ADMIN_PASS||'adminpanel';
const safeEq=(a,b)=>{a=Buffer.from(String(a));b=Buffer.from(String(b));return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const SECRET=(()=>{const f=path.join(DIR,'.secret');
  try{const t=fs.readFileSync(f,'utf8').trim();if(t)return t}catch(e){}
  const t=crypto.randomBytes(24).toString('hex');try{fs.writeFileSync(f,t,{mode:0o600})}catch(e){}return t})();
const sign=n=>crypto.createHmac('sha256',SECRET).update('pirateshopaccess:'+n).digest('hex').slice(0,24);
const mkPirate=()=>{const n=crypto.randomBytes(6).toString('hex');return 'pirateshopaccess.'+n+'.'+sign(n)};
function okPirate(t){const p=String(t||'').split('.');return p.length===3&&p[0]==='pirateshopaccess'&&/^[0-9a-f]{12}$/.test(p[1])&&safeEq(p[2],sign(p[1]))}
process.on('uncaughtException',e=>console.error('Error:',e.stack||e));
const cleanName=n=>String(n||'').replace(/[^\w .\-]/g,'').trim().slice(0,12);

// ---------- accounts: unlocked skins, chosen skin and an optional password, saved by player name in accounts.json ----------
// { "<lower-case name>": { n: name, u: [unlocked skin ids], sel: chosen skin, salt, hash } }
const ACF=path.join(DIR,'accounts.json');let ACC={};
try{ACC=JSON.parse(fs.readFileSync(ACF,'utf8'))||{}}catch(e){if(e.code!=='ENOENT')console.error('Could not read accounts.json: '+e.message)}
try{const old=JSON.parse(fs.readFileSync(path.join(DIR,'skins.json'),'utf8'))||{};let n=0;         // move the old skins.json over once
  for(const k in old){const a=ACC[k]||(ACC[k]={n:k,u:[]});for(const i of old[k])if(!a.u.includes(i)){a.u.push(i);n++}}
  if(n)console.log('Moved '+n+' skin unlocks from skins.json into accounts.json')}catch(e){}
function saveAccNow(){try{const t=ACF+'.tmp';fs.writeFileSync(t,JSON.stringify(ACC));fs.renameSync(t,ACF)}catch(e){console.error('Could not save accounts.json: '+e.message)}}
let acT=null;const saveAcc=()=>{clearTimeout(acT);acT=setTimeout(()=>{acT=null;saveAccNow()},300)};
const nkey=n=>String(n||'').toLowerCase();
const acct=(name,make)=>{const k=nkey(name);if(!k)return null;if(!ACC[k]&&make)ACC[k]={n:name,u:[]};return ACC[k]||null};
function unlocked(name,pir){if(pir)return SKINS.map((_,i)=>i);const a=acct(name);return[0,...((a&&a.u)||[]).filter(i=>i>0&&i<SKINS.length)]}
function unlock(name,i){const a=acct(name,true);if(!a)return;if(!a.u.includes(i)){a.u.push(i);saveAcc()}}
function setSel(name,i){const a=acct(name,true);if(a&&a.sel!==i){a.sel=i;saveAcc()}}
const pwHash=(pw,salt)=>crypto.scryptSync(String(pw),salt,32).toString('hex');
function pwOk(a,pw){if(!a||!a.hash)return true;return !!pw&&safeEq(pwHash(pw,a.salt),a.hash)}
const pwFails=new Map();
function pwSet(name,pw){const a=acct(name,true);a.salt=crypto.randomBytes(16).toString('hex');a.hash=pwHash(pw,a.salt);saveAcc()}
console.log(Object.keys(ACC).length+' saved accounts loaded.');

// ---------- http: only these files are ever served ----------
const FILES={'/':'index.html','/index.html':'index.html','/shared.js':'shared.js','/three.min.js':'three.min.js'};
const srv=http.createServer((q,r)=>{
  const u=q.url.split('?')[0];
  if(u==='/status'){r.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});return r.end(JSON.stringify(status()))}
  if(u==='/skins'){const p=new URLSearchParams(q.url.split('?')[1]||'');
    r.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});const nm=cleanName(p.get('n')),ta=acct(nm);return r.end(JSON.stringify({u:unlocked(nm,okPirate(p.get('p'))||!!(ta&&ta.tok))}))}
  const n=FILES[u];if(!n)return r.writeHead(404).end('Not found');
  fs.readFile(path.join(DIR,n),(e,d)=>{
    if(e)return r.writeHead(404,{'Content-Type':'text/plain'}).end('Missing '+n+' (put it next to server.js)');
    r.writeHead(200,{'Content-Type':n.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});r.end(d)});
});

// ---------- minimal WebSocket (RFC 6455) ----------
const clients=new Set();let nextCid=1;
function frame(op,p){let h;
  if(p.length<126)h=Buffer.from([128|op,p.length]);
  else if(p.length<65536){h=Buffer.alloc(4);h[0]=128|op;h[1]=126;h.writeUInt16BE(p.length,2)}
  else{h=Buffer.alloc(10);h[0]=128|op;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2)}
  return Buffer.concat([h,p])}
const send=(c,o)=>{if(!c||c.sock.destroyed||!c.sock.writable||c.sock.writableLength>262144)return;c.sock.write(frame(1,Buffer.from(JSON.stringify(o))))};
const bcast=o=>{const b=frame(1,Buffer.from(JSON.stringify(o)));clients.forEach(c=>{if(c.ready&&!c.sock.destroyed&&c.sock.writable&&c.sock.writableLength<=262144)c.sock.write(b)})};
srv.on('upgrade',(req,sock)=>{
  const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+
    crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
  sock.setNoDelay(true);sock.setKeepAlive(true,20000);
  const c={sock,id:nextCid++,name:'',ready:false,pirate:false,admin:false,aw:false,ip:String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim(),
    wins:0,lastBaa:0,sheep:null,started:false,droned:false,q:[],in:ZERO,ack:0,lastIn:0,buf:Buffer.alloc(0),sk:0,vm:-1,vo:-1,skip:0,denied:false};
  clients.add(c);
  sock.on('data',d=>{c.buf=Buffer.concat([c.buf,d]);if(c.buf.length>65536)return sock.destroy();parse(c)});
  sock.on('close',()=>drop(c));sock.on('error',()=>drop(c));
});
function parse(c){
  for(;;){
    const b=c.buf;if(b.length<2)return;
    let len=b[1]&127,off=2;
    if(len===126){if(b.length<4)return;len=b.readUInt16BE(2);off=4}
    else if(len===127){if(b.length<10)return;len=Number(b.readBigUInt64BE(2));off=10}
    const masked=b[1]&128;if(masked)off+=4;
    if(b.length<off+len)return;
    const op=b[0]&15,p=Buffer.from(b.slice(off,off+len));
    if(masked){const m=b.slice(off-4,off);for(let i=0;i<p.length;i++)p[i]^=m[i&3]}
    c.buf=b.slice(off+len);
    if(op===8){c.sock.end();return}
    if(op===9&&!c.sock.destroyed)c.sock.write(frame(10,p));
    if(op===1)try{onMsg(c,JSON.parse(p.toString()))}catch(e){console.error(e)}
  }
}
function drop(c){
  if(!clients.delete(c))return;
  if(c.ready)bcast({t:'e',m:c.name+' left.'});
  if(c.sheep){const s=c.sheep;sheep=sheep.filter(o=>o!==s);if(s.bomb>0)giveBomb(null,s.bomb)}
  c.sheep=null;skipCheck();
}

// ---------- world: map picked by vote, fresh layout every round ----------
let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
let W=null;
let sheep=[],drones=[],projs=[],pid=1,state='idle',stT=0,roundT=0,playEl=0,sid=1,tn=0,rn=0,bn=0,zr=220,stormMsg=false;
let mapId='snow',mode='classic',phase=1,ph2Hold=0;
const r1=x=>Math.round(x*10)/10,r2=x=>Math.round(x*100)/100,r3=x=>Math.round(x*1000)/1000;
function genWorld(mp){
  seed=(rn*7919+104729)%2147483646+1;
  const br=mp==='back',AR=br?5000:220;
  const w=SH.prep({map:mp,R:AR,seed:(rn*7919+1013)%1000003,br,fences:[],chests:[],zones:[],pads:[],ramps:[],bk:[],lock:true,ceil:br?SH.BH-2.1:0});
  const f1=v=>+v.toFixed(1),f2=v=>+v.toFixed(2);
  if(!br){
    for(let i=0;i<45;i++){const a=rnd()*6.283,d=14+rnd()*(AR-34),o=rnd()*3.14,l=7+rnd()*9,cx=Math.cos(a)*d,cz=Math.sin(a)*d,dx=Math.cos(o)*l,dz=Math.sin(o)*l;
      w.fences.push([cx-dx,cz-dz,cx+dx,cz+dz].map(f1).concat(0))}
    const free=(x,z,m)=>!(w.fences.some(f=>{const p=segPt(x,z,f);return Math.hypot(x-p[0],z-p[1])<m})||w.ramps.some(q=>Math.hypot(x-q[0],z-q[1])<m+7));
    for(let k=0;k<10;k++){const a=rnd()*6.283,d=8+rnd()*(AR-40),r=6+rnd()*5;w.zones.push([f1(Math.cos(a)*d),f1(Math.sin(a)*d),f1(r),1])}   // ice only, no mud
    for(let k=0;k<800&&w.ramps.length<10;k++){const a=rnd()*6.283,d=20+rnd()*(AR-45),x=Math.cos(a)*d,z=Math.sin(a)*d;
      if(!free(x,z,10)||w.zones.some(q=>Math.hypot(x-q[0],z-q[1])<q[2]+8))continue;w.ramps.push([f1(x),f1(z),f2(rnd()*6.283),11,5,2.8])}
    for(let k=0;k<800&&w.pads.length<10;k++){const a=rnd()*6.283,d=10+rnd()*(AR-35),x=Math.cos(a)*d,z=Math.sin(a)*d;
      if(!free(x,z,5)||w.pads.some(p=>Math.hypot(x-p[0],z-p[1])<24))continue;w.pads.push([f1(x),f1(z),f2(rnd()*6.283)])}
    for(let k=0;k<800&&w.chests.length<CHEST_N[mp];k++){const a=rnd()*6.283,d=12+rnd()*(AR-30),x=Math.cos(a)*d,z=Math.sin(a)*d;
      if(!free(x,z,4)||w.chests.some(o=>Math.hypot(x-o[0],z-o[1])<30)||w.pads.some(p=>Math.hypot(x-p[0],z-p[1])<7))continue;
      w.chests.push([f1(x),f1(z),0,0])}
  }else{
    const used=new Set(),cell=(maxR,minR)=>{for(let k=0;k<200;k++){const a=rnd()*6.283,d=(minR||0)+rnd()*(maxR-(minR||0)),ix=Math.floor(Math.cos(a)*d/BC),iz=Math.floor(Math.sin(a)*d/BC),key=ix+','+iz;
      if(used.has(key)||(ix>=-2&&ix<2&&iz>=-2&&iz<2))continue;used.add(key);return[(ix+.5)*BC,(iz+.5)*BC]}return null};
    for(let k=0;k<14;k++){const p=cell(600,15);if(p)w.pads.push([p[0],p[1],f2(((rnd()*4)|0)*Math.PI/2)])}
    for(let k=0;k<CHEST_N.back;k++){const p=cell(800,20);if(p)w.chests.push([p[0],p[1],0,0])}
  }
  return w;
}
const wmsg=()=>({t:'w',map:W.map,mode,R:W.R,seed:W.seed,rocks:[],fences:W.fences,chests:W.chests,zones:W.zones,pads:W.pads,ramps:W.ramps,bk:[...W.bk],ceil:W.ceil,n:rn});

const ready=()=>[...clients].filter(c=>c.ready);
const humans=()=>ready().length;
const status=()=>({online:ready().length,players:sheep.filter(s=>s.human).length,bots:sheep.filter(s=>!s.human).length,state,t:Math.ceil(state==='play'?roundT:stT),round:rn,map:mapId,mode});
const rl=()=>sheep.map(s=>[s.id,s.name,+s.hue.toFixed(2),s.human?1:0,s.c?s.c.wins:0,0]),roster=()=>bcast({t:'r',n:rn,l:rl()});
const scores=()=>bcast({t:'sc',l:sheep.filter(o=>o.k).map(o=>[o.id,o.k])});
const canSkin=()=>state!=='play'||playEl<=SKIN_WINDOW;

function spawn(r0){let x=0,z=0;const rad=W.br?40:W.R-40,mn=W.br?0:18;
  for(let k=0;k<60;k++){const a=Math.random()*6.283,d=mn+Math.random()*(rad-mn);x=Math.cos(a)*d;z=Math.sin(a)*d;
    if(SH.segs(W,x,z,4).some(f=>{if(f[4])return false;const p=segPt(x,z,f);return Math.hypot(x-p[0],z-p[1])<(r0||1.5)+2})||SH.gh(W,x,z)>0||
       W.ramps.some(q=>Math.hypot(x-q[0],z-q[1])<q[3])||W.chests.some(c=>Math.hypot(x-c[0],z-c[1])<5)||sheep.some(o=>Math.hypot(x-o.x,z-o.z)<8))continue;break}
  return[x,z]}
function wpick(w){let r=Math.random()*w.reduce((a,b)=>a+b,0);for(let i=0;i<w.length;i++)if((r-=w[i])<0)return i;return 0}
function addSheep(c){
  const id=sid++,sk=W.br?KART:c?c.sk:wpick(BOT_SKW),[x,z]=spawn(SKINS[sk].r);   // backrooms: everyone drives a gokart
  const s={id,c,human:!!c,name:c?c.name:BOTN[bn++%BOTN.length],hue:Math.random(),x,z,y:0,vy:0,air:0,lvy:0,vx:0,vz:0,yaw:Math.atan2(-x,-z)+(Math.random()-.5),sk,gear:1,
    tx:0,tz:0,wx:0,wz:0,run:0,nitro:0,iron:0,heavy:0,inv:[0,0,0,0],fcd:[0,0,0,0],gunN:0,gunT:0,lastW:'',spd:1,frz:0,god:0,k:0,lastBy:0,lastAt:0,hc:0,stT:0,dead:false,in:ZERO,
    role:0,hold:0,mspd:1,macc:1,bomb:0,pcd:0,rcd:0,resp:0};
  if(c){c.sheep=s;c.started=true;c.q=[];c.in=ZERO;send(c,{t:'you',id});sendInv(s)}
  sheep.push(s);return s;
}
const BT_BACK=[2,2,1,0];                // backrooms: 1 player = 2 bots, 2 players = 1 bot, 3+ = none
function fillBots(){sheep=sheep.filter(s=>s.human);const h=sheep.length;for(let i=W.br?BT_BACK[Math.min(h,3)]:BT[Math.min(h,7)];i>0;i--)addSheep(null);if(mode!=='classic')assignRoles();roster()}

// ---------- vote: first the map (10 s), then the mode (10 s). Everyone voted = 2 s left ----------
let vph=1,vMap=0;
function startVote(){
  state='vote';vph=1;stT=VOTE;sheep=[];drones=[];projs=[];
  clients.forEach(c=>{c.vm=-1;c.vo=-1;c.skip=0;c.sheep=null;c.started=false});
  bcast({t:'r',n:rn,l:[]});bcast({t:'e',m:'VOTE THE MAP',big:1});voteSend();
}
function tally(k,n){const v=new Array(n).fill(0);ready().forEach(c=>{if(c[k]>=0&&c[k]<n)v[c[k]]++});return v}
function voteSend(){const vm=tally('vm',3),vo=tally('vo',3),al=allowedModes(MAPS[vMap]);
  ready().forEach(c=>send(c,{t:'vs',ph:vph,map:vMap,al,m:vm,o:vo,s:Math.ceil(stT),vm:c.vm,vo:c.vo}))}
function best(v,ok){const l0=v.map((n,i)=>i).filter(i=>!ok||ok.includes(i)),mx=Math.max(...l0.map(i=>v[i])),l=l0.filter(i=>v[i]===mx);return l[(Math.random()*l.length)|0]}
function voteTick(){
  stT-=DT;
  const h=ready(),k=vph===1?'vm':'vo';if(h.length&&h.every(c=>c[k]>=0)&&stT>2)stT=2;        // everyone voted: 2 s left
  if(tn%15===0)voteSend();
  if(stT>0)return;
  if(vph===1){vMap=best(tally('vm',3));vph=2;stT=VOTE;clients.forEach(c=>c.vo=-1);
    bcast({t:'e',m:MAPN[MAPS[vMap]]+' - NOW VOTE THE MODE',big:1});voteSend()}
  else{const al=allowedModes(MAPS[vMap]);startRound(MAPS[vMap],MODES[best(tally('vo',3),al)])}
}
function startRound(mp,md){
  sheep=[];drones=[];projs=[];sid=1;bn=0;rn++;mapId=mp;mode=md;W=genWorld(mp);zr=mode==='classic'&&W.br?260:W.R;stormMsg=false;phase=1;ph2Hold=0;playEl=0;
  clients.forEach(c=>{c.started=false;c.droned=false;c.sheep=null;c.skip=0;if(c.ready){send(c,wmsg());addSheep(c)}});
  fillBots();state='count';stT=COUNT;roundT=mode==='tag'?TAG1:ROUND;
  bcast({t:'e',m:MAPN[mp]+' - '+MODEN[md],big:1});
}
// ---------- skip vote (V): 1-4 players need 3 yes (or everyone if fewer), more than 4 need players-2 ----------
const skipNeed=h=>h<=4?Math.min(3,h):h-2;
function skipCheck(){
  if(state!=='play'&&state!=='count')return;
  const h=humans(),n=ready().filter(c=>c.skip).length,need=skipNeed(h);
  bcast({t:'sv',n,need});
  if(h&&n>=need){bcast({t:'e',m:'ROUND SKIPPED BY VOTE',big:1});startVote()}
}

// ---------- tag + bomb tag ----------
const hunterN=n=>n<=4?1:Math.ceil((n-2)/2);              // 2-4 sheep: 1 tagger, 5-6: 2, 7-8: 3 ...
const fuse=()=>BOMB_FUSE;
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[a[i],a[j]]=[a[j],a[i]]}return a}
function assignRoles(){
  sheep.forEach(s=>{s.role=0;s.bomb=0;s.mspd=1;s.macc=1;s.hold=0;s.k=0});
  const l=shuffle(sheep.slice()),n=mode==='bomb'?1:hunterN(sheep.length);      // bomb tag: always just one bomb
  for(let i=0;i<n&&i<l.length-1;i++){if(mode==='tag')l[i].role=1;else l[i].bomb=fuse()}
  sheep.forEach(s=>{if(s.c)send(s.c,{t:'e',m:mode==='tag'?(s.role?'YOU ARE IT - CATCH THEM':'RUN!'):(s.bomb?'YOU HAVE THE BOMB - PASS IT':'AVOID THE BOMB'),big:1})});
  scores();
}
function touch(a,b){
  if(state!=='play')return;
  if(mode==='tag'){
    if(phase===1){if(a.role===1&&b.role===0)tagged(b,a);else if(b.role===1&&a.role===0)tagged(a,b)}
    else if(ph2Hold<=0){const p=a.role===3?a:b.role===3?b:null,t=p===a?b:a;if(p&&t.role===1)endRound(t.name+' caught '+p.name+'! TAGGERS WIN',t)}
  }else if(mode==='bomb'){if(!pass(a,b))pass(b,a)}
}
function tagged(v,t){
  v.role=1;t.k++;scores();bcast({t:'e',m:t.name+' caught '+v.name+'.'});bcast({t:'h',x:r2(v.x),z:r2(v.z),p:.6});
  if(v.c)send(v.c,{t:'e',m:'CAUGHT! NOW YOU ARE IT',big:1});
  if(!sheep.some(s=>s.role===0))phase2(t);
}
function phase2(p){                                      // whoever caught the last one becomes the prey
  phase=2;ph2Hold=TAG_FRZ;roundT=TAG2+TAG_FRZ;
  for(const s of sheep){if(s===p){s.role=3;s.mspd=2;s.macc=1.5;s.hold=0}else{s.role=1;s.mspd=.8;s.macc=1.2;s.hold=TAG_FRZ}}
  bcast({t:'e',m:p.name+' IS THE PREY!',big:1});
  sheep.forEach(s=>{if(s.c)send(s.c,{t:'e',m:s===p?'YOU ARE THE PREY - RUN! (2x SPEED)':'CATCH '+p.name+' - FROZEN 5s',big:1})});
}
function pass(a,b){
  if(!(a.bomb>0)||b.bomb>0||a.pcd>0||b.rcd>0)return false;
  b.bomb=a.bomb;a.bomb=0;b.pcd=.8;a.rcd=1.2;
  bcast({t:'e',m:a.name+' passed the bomb to '+b.name+'.'});bcast({t:'h',x:r2(b.x),z:r2(b.z),p:.5});
  if(b.c)send(b.c,{t:'e',m:'YOU HAVE THE BOMB!',big:1});return true;
}
function giveBomb(ex,f){if(mode!=='bomb'||state!=='play'&&state!=='count')return;
  if(sheep.some(s=>s.bomb>0))return;                                         // only ever one bomb
  const l=sheep.filter(s=>!(s.bomb>0)&&s!==ex&&!s.dead);if(!l.length)return;const s=l[(Math.random()*l.length)|0];s.bomb=f||fuse();s.pcd=1;
  bcast({t:'e',m:s.name+' has the bomb.'});
  if(s.c)send(s.c,{t:'e',m:'YOU GOT THE BOMB! PASS IT',big:1})}
function bombStep(){
  for(const s of sheep){s.pcd=Math.max(0,s.pcd-DT);s.rcd=Math.max(0,s.rcd-DT);
    if(s.dead&&s.resp>0&&(s.resp-=DT)<=0)respawn(s);
    if(s.bomb>0&&!s.dead&&(s.bomb-=DT)<=0){s.bomb=0;s.k++;scores();
      bcast({t:'x',x:r2(s.x),z:r2(s.z),k:1});bcast({t:'e',m:s.name+' went BOOM. (+1 boom)'});
      for(const o of sheep){if(o===s)continue;const dx=o.x-s.x,dz=o.z-s.z,l=Math.hypot(dx,dz)||1;if(l<14){const f=1-l/14;o.vx+=dx/l*16*f;o.vz+=dz/l*16*f;o.wx+=dx/l*4*f*SH.tipK(o);o.wz+=dz/l*4*f*SH.tipK(o)}}
      s.dead=true;s.resp=BOMB_DEAD;                                            // the bomb kills you: out for 10 s, then back in
      if(s.c)send(s.c,{t:'resp',s:BOMB_DEAD});
      giveBomb(s)}}
}
function respawn(s){
  const [x,z]=spawn(SKINS[s.sk|0].r);
  Object.assign(s,{dead:false,resp:0,x,z,y:0,vy:0,air:0,lvy:0,vx:0,vz:0,tx:0,tz:0,wx:0,wz:0,run:0,stT:0,hold:0,rcd:1.5,yaw:Math.atan2(-x,-z)});
  if(s.c){send(s.c,{t:'you',id:s.id});send(s.c,{t:'e',m:'BACK IN!',big:1})}
}

function onMsg(c,m){
  if(m.t==='hello'&&!c.ready&&!c.denied){
    const deny=t=>{c.denied=true;send(c,{t:'deny',m:t});setTimeout(()=>c.sock.end(),150)};
    const name=cleanName(m.name)||'Player'+c.id,pw=String(m.pw||'').slice(0,64);
    if(ready().some(o=>nkey(o.name)===nkey(name)))return deny('"'+name+'" IS ALREADY IN THE GAME. PICK ANOTHER NAME.');
    const a=acct(name),now=Date.now(),f=pwFails.get(c.ip)||{n:0,t:0};
    if(a&&a.hash){
      if(f.t>now)return deny('TOO MANY WRONG PASSWORDS. TRY AGAIN IN '+Math.ceil((f.t-now)/1000)+'s.');
      if(!pwOk(a,pw)){if(++f.n>=5){f.n=0;f.t=now+60000}pwFails.set(c.ip,f);
        return deny(pw?'WRONG PASSWORD FOR "'+name+'".':'"'+name+'" HAS A PASSWORD. TYPE IT IN THE PASSWORD BOX.')}
      pwFails.delete(c.ip)}
    c.name=name;c.ready=true;c.pirate=okPirate(m.p)||!!(a&&a.tok);c.lastIn=Date.now();   // a token found in a chest is saved to the name for good
    if(pw&&!(a&&a.hash)){pwSet(name,pw);send(c,{t:'e',m:'PASSWORD SET - "'+name+'" IS NOW YOURS',big:1})}
    const u=unlocked(c.name,c.pirate),a2=acct(name),want=m.sk!==undefined&&m.sk!==null?m.sk|0:a2&&a2.sel!==undefined?a2.sel:0;
    c.sk=u.includes(want)?want:u.includes(a2&&a2.sel)?a2.sel:0;
    send(c,{t:'cfg',pirate:c.pirate,u,sk:c.sk,acct:!!(acct(name)&&acct(name).hash)});
    send(c,wmsg());
    if(state==='idle'){startVote();return bcast({t:'e',m:c.name+' joined.'})}
    if(state==='count'){addSheep(c);fillBots()}
    else send(c,{t:'r',n:rn,l:rl()});
    if(state==='vote')voteSend();
    bcast({t:'e',m:c.name+' joined.'});
  }else if(m.t==='in'&&c.ready){
    c.q.push({q:m.q|0,f:cl(+m.f||0,-1,1),s:cl(+m.s||0,-1,1),b:m.b?1:0,g:cl(m.g|0,0,6),c:m.c?1:0});if(c.q.length>12)c.q.shift();c.lastIn=Date.now();   // g 0 = reverse
  }else if(m.t==='use'&&c.ready&&c.sheep)useItem(c.sheep,m.i|0);
  else if(m.t==='baa'&&c.ready&&c.sheep&&!c.sheep.dead&&Date.now()-c.lastBaa>900){c.lastBaa=Date.now();bcast({t:'baa',id:c.sheep.id})}
  else if(m.t==='skin'&&c.ready){const i=m.i|0;
    if(!unlocked(c.name,c.pirate).includes(i))return send(c,{t:'e',m:'SKIN LOCKED'});
    c.sk=i;setSel(c.name,i);
    if(W.br&&c.sheep)send(c,{t:'e',m:'BACKROOMS = GOKARTS ONLY. '+SKINS[i].n+' SAVED FOR NEXT ROUND'});
    else if(c.sheep&&!c.sheep.dead){if(canSkin()){c.sheep.sk=i;c.sheep.gear=1;send(c,{t:'e',m:'SKIN: '+SKINS[i].n})}else send(c,{t:'e',m:'SKIN SAVED FOR NEXT ROUND (only in the first '+SKIN_WINDOW+'s)'})}
    else send(c,{t:'e',m:'SKIN: '+SKINS[i].n})}
  else if(m.t==='vote'&&c.ready&&state==='vote'){const o=c.vm+','+c.vo;
    if(vph===1&&m.m>=0&&m.m<3)c.vm=m.m|0;
    if(vph===2&&allowedModes(MAPS[vMap]).includes(m.o|0)&&m.o>=0)c.vo=m.o|0;
    if(o!==c.vm+','+c.vo)voteSend()}
  else if(m.t==='skip'&&c.ready&&(state==='play'||state==='count')){c.skip=c.skip?0:1;skipCheck()}
  else if(m.t==='p')send(c,{t:'q',ts:m.ts});
  else if(m.t==='alogin'&&c.ready)adminLogin(c,m);
  else if(m.t==='aw'&&c.admin)c.aw=!!m.on;
  else if(m.t==='a'&&c.admin)adminOp(c,m);
}

// ---------- tipping ----------
function tilt(s){const m=Math.hypot(s.tx,s.tz),k=-45*(1-m*m);s.wx+=k*s.tx*DT;s.wz+=k*s.tz*DT;s.wx*=1-2.5*DT;s.wz*=1-2.5*DT;s.tx+=s.wx*DT;s.tz+=s.wz*DT}
function hit(t,a,nx,nz,sp,sx,sz){
  const f=Math.abs(Math.sin(t.yaw)*sx+Math.cos(t.yaw)*sz);let res=cl((.85-f)/.35,0,1)*SH.tipK(t)*PHYS;
  if(t.god)res=0;if(t.iron>0)res*=.06;if(t.heavy>0)res*=.3;if(a.heavy>0)res*=1.5;if(t.stT>0)res*=1.8;
  const ma=SKINS[a.sk|0].m,mt=SKINS[t.sk|0].m;res*=cl(ma/mt,.5,1.6);           // a car hitting a sheep tips it harder
  t.wx+=nx*.65*sp*res;t.wz+=nz*.65*sp*res;
  if(sp>2.5&&res>.15){t.lastBy=a.id;t.lastAt=roundT;t.lastW='tipped'}
}
function die(s){
  if(s.dead||state!=='play')return;s.dead=true;s.dT=roundT;s.inv=[0,0,0,0];s.gunN=0;
  const k=s.lastBy&&s.lastAt-roundT<6?sheep.find(o=>o.id===s.lastBy&&o!==s):null;
  bcast({t:'x',x:r2(s.x),z:r2(s.z),k:0});
  if(k){k.k++;bcast({t:'e',m:k.name+' '+(s.lastW==='shot'?'shot down':s.lastW==='blasted'?'blasted':'tipped')+' '+s.name+'.'});scores()}
  else bcast({t:'e',m:s.name+(s.stT>.5?' was caught in the storm.':' has been eliminated.')});
  const c=s.c;
  if(s.human&&c){
    sendInv(s);send(c,{t:'e',m:'YOU DIED',big:1});
    if(c.started&&!c.droned&&sheep.some(o=>o.human&&!o.dead)){
      c.droned=true;drones.push({id:s.id,c,x:s.x,z:s.z,y:W.br?3.6:34,yaw:s.yaw,vx:0,vz:0,vy:0,boom:false});
      send(c,{t:'e',m:'YOU ARE A BOMB',big:1});
    }
  }
}
function move(s,play){
  if(s.dead)return;
  s.hc=Math.max(0,s.hc-DT);s.iron=Math.max(0,s.iron-DT);s.heavy=Math.max(0,s.heavy-DT);
  for(let k=1;k<4;k++)s.fcd[k]=Math.max(0,s.fcd[k]-DT);
  if(play&&s.gunN>0&&((s.gunT-=DT)<=0)){s.gunT+=GUN_GAP;s.gunN--;shoot(s)}
  const inp=play?(s.human&&s.c?s.c.in:s.in):ZERO;
  SH.drive(s,inp,DT);SH.terrain(s,W,DT);SH.vert(s,W,DT);
  if(s.land>9){const k=(s.land-9)*.25*SH.tipK(s);s.wx+=(Math.random()-.5)*k;s.wz+=(Math.random()-.5)*k}s.land=0;   // hard landing wobbles you
  if(play&&mode==='classic'){const r=W.br?Math.max(Math.abs(s.x),Math.abs(s.z)):Math.hypot(s.x,s.z);
    if(r>zr&&!s.god){
      s.stT+=DT;
      const rr=Math.hypot(s.x,s.z)||1,g=Math.min(1,.5+s.stT/20),sp=Math.hypot(s.vx,s.vz),F=22*g*(inp.s||0)*Math.min(1,sp/20);
      s.wx+=Math.cos(s.yaw)*F*DT;s.wz-=Math.sin(s.yaw)*F*DT;
      s.wx+=s.x/rr*5*DT;s.wz+=s.z/rr*5*DT;
      if(s.stT>=STORM_MAX)die(s);
    }else s.stT=Math.max(0,s.stT-DT)}
  tilt(s);
  if(Math.hypot(s.tx,s.tz)>1.2){
    if(mode==='classic')die(s);
    else{s.tx=s.tz=s.wx=s.wz=0;s.vx*=.2;s.vz*=.2;s.hold=Math.max(s.hold,1);bcast({t:'h',x:r2(s.x),z:r2(s.z),p:.7})}}   // tag modes: nobody dies, you just get back up
}
function pickItem(){let r=Math.random()*IW.reduce((a,b)=>a+b,0);for(let i=1;i<IW.length;i++){if((r-=IW[i])<0)return i}return 1}
function sendInv(s){if(s.c)send(s.c,{t:'inv',l:s.inv.slice(1),c:s.fcd.slice(1).map(r1)})}
function openChest(s,i){
  W.chests[i][2]=1;W.chests[i][3]=CH_RESPAWN;bcast({t:'k',i,o:1});
  if(s.ai)s.ai.iu=undefined;
  if(Math.random()<LOOT){const it=pickItem();s.inv[it]=Math.min(3,s.inv[it]+1);if(s.c){sendInv(s);send(s.c,{t:'got',i:it})}}
  else if(s.c)send(s.c,{t:'e',m:'EMPTY CHEST'});
  const c=s.c;
  if(c&&!c.pirate){                                                          // skins: saved under your name. gokart 1/50, sheep 1/100, car 1/200
    const u=unlocked(c.name,false),lockedOf=t=>SKINS.map((k,i)=>k.t===t&&!u.includes(i)?i:-1).filter(i=>i>=0),pick=l=>l[(Math.random()*l.length)|0];
    let i=-1;
    if(Math.random()<ODDS_CAR&&lockedOf(2).length)i=pick(lockedOf(2));
    else if(Math.random()<ODDS_SHEEP&&lockedOf(0).length)i=pick(lockedOf(0));
    else if(Math.random()<ODDS_KART&&lockedOf(1).length)i=pick(lockedOf(1));
    if(i>0){unlock(c.name,i);send(c,{t:'cfg',pirate:c.pirate,u:unlocked(c.name,false),sk:c.sk});
      send(c,{t:'e',m:'NEW SKIN: '+SKINS[i].n+'! (B)',big:1});bcast({t:'e',m:s.name+' unlocked '+SKINS[i].n+'!'});
      console.log(new Date().toISOString()+'  '+c.name+' unlocked '+SKINS[i].n)}}
  if(c&&!c.pirate&&crypto.randomInt(TOKEN_ODDS)===0){
    c.pirate=true;const ta=acct(c.name,true);if(ta){ta.tok=1;saveAcc()}                   // permanent: saved under the player name
    send(c,{t:'cfg',pirate:true,u:unlocked(c.name,true),sk:c.sk});send(c,{t:'tok',v:mkPirate(),pw:!!(ta&&ta.hash)});bcast({t:'e',m:s.name+' found the PIRATESHOPACCESS TOKEN!'});
    console.log(new Date().toISOString()+'  PIRATESHOPACCESS token found by '+s.name);
  }
}
function useItem(s,k){
  if(k<1||k>3||s.dead||state!=='play')return;
  if(k===2&&s.gunN>0)return;
  if(s.c&&s.c.pirate&&s.fcd[k]<=0)s.fcd[k]=FREE_CD[k];
  else if(s.inv[k]>0)s.inv[k]--;
  else return;
  sendInv(s);
  if(k===1)s.nitro=Math.max(s.nitro,4);
  else if(k===2){s.gunN=GUN_SHOTS;s.gunT=0}
  else fireRocket(s);
  if(s.human)bcast({t:'e',m:s.name+(k===3?' fired an ':' used ')+ITEMS[k]+'.'});
}
// ---------- projectiles ----------
function shoot(s){
  if(s.dead)return;const a=s.yaw+(Math.random()-.5)*.05,fx=Math.sin(a),fz=Math.cos(a),r=SKINS[s.sk|0].r;
  projs.push({id:pid++,o:s,k:0,x:s.x+fx*(r+.8),z:s.z+fz*(r+.8),yaw:a,life:BUL_LIFE,dead:false});
}
function fireRocket(s){
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),r=SKINS[s.sk|0].r;
  projs.push({id:pid++,o:s,k:1,x:s.x+fx*(r+1.1),z:s.z+fz*(r+1.1),yaw:s.yaw,life:RKT_LIFE,dead:false});
}
function shield(t,o){let r=SH.tipK(t)*PHYS;if(t.god)return 0;if(t.iron>0)r*=.06;if(t.heavy>0)r*=.4;if(o&&o.heavy>0)r*=1.3;if(t.stT>0)r*=1.5;return r}
function bulletHit(p,s){
  const o=p.o,dx=Math.sin(p.yaw),dz=Math.cos(p.yaw),r=shield(s,o);
  s.wx+=dx*BUL_PUSH*r;s.wz+=dz*BUL_PUSH*r;s.vx+=dx*.3*r;s.vz+=dz*.3*r;
  if(r>.15){s.lastBy=o.id;s.lastAt=roundT;s.lastW='shot'}
  bcast({t:'h',x:r2(s.x),z:r2(s.z),p:.25});if(o.c)send(o.c,{t:'hm'});
}
function rocketBoom(p){
  const o=p.o;bcast({t:'x',x:r2(p.x),z:r2(p.z),k:2});
  for(const s of sheep){if(s.dead)continue;
    const dx=s.x-p.x,dz=s.z-p.z,l=Math.hypot(dx,dz)||.01;
    if(l>=RKT_R)continue;
    const f=1-l/RKT_R,ux=dx/l,uz=dz/l,r=s===o?.25:shield(s,o);
    s.vx+=ux*20*f*PHYS;s.vz+=uz*20*f*PHYS;s.wx+=ux*RKT_PUSH*f*r;s.wz+=uz*RKT_PUSH*f*r;
    if(s!==o&&r>.15&&f>.15){s.lastBy=o.id;s.lastAt=roundT;s.lastW='blasted';if(o.c)send(o.c,{t:'hm'})}}
  // smash fences (inside ones only) / backrooms walls (not the outer wall)
  if(!W.br)W.fences.forEach((f,i)=>{if(f[4])return;const q=segPt(p.x,p.z,f);if(Math.hypot(p.x-q[0],p.z-q[1])<RKT_BREAK){f[4]=1;bcast({t:'fd',i})}});
  else for(const f of SH.segs(W,p.x,p.z,RKT_BREAK)){if(f[8]!==1)continue;const q=segPt(p.x,p.z,f);
    if(Math.hypot(p.x-q[0],p.z-q[1])<RKT_BREAK*.8){const k=SH.bkey(f[5],f[6],f[7]);W.bk.add(k);bcast({t:'fb',k})}}
}
function projStep(){
  for(const p of projs){
    p.life-=DT;const sp=p.k?RKT_SPD:BUL_SPD;p.x+=Math.sin(p.yaw)*sp*DT;p.z+=Math.cos(p.yaw)*sp*DT;
    let hit=p.life<=0||(W.br?Math.max(Math.abs(p.x),Math.abs(p.z))>W.lim*BC-1:Math.hypot(p.x,p.z)>W.R-1);
    if(!hit)for(const s of sheep){if(s.dead||s===p.o||(s.y||0)>2)continue;
      if(Math.hypot(s.x-p.x,s.z-p.z)<(p.k?2.4:1.5)+SKINS[s.sk|0].r-1.1){hit=true;if(!p.k)bulletHit(p,s);break}}
    if(!hit)for(const f of SH.segs(W,p.x,p.z,1)){if(f[4])continue;const q=segPt(p.x,p.z,f);if(Math.hypot(p.x-q[0],p.z-q[1])<.6){hit=true;break}}
    if(!hit&&SH.gh(W,p.x,p.z)>1.2)hit=true;
    p.dead=hit||p.life<=0;if(hit&&p.k)rocketBoom(p);
  }
  projs=projs.filter(p=>!p.dead);
}
function collide(){
  const A=sheep.filter(s=>!s.dead);
  for(let i=0;i<A.length;i++){const a=A[i],ra=SKINS[a.sk|0].r;
    for(let j=i+1;j<A.length;j++){const b=A[j],rb=SKINS[b.sk|0].r,dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz),m=ra+rb;
      if(Math.abs((a.y||0)-(b.y||0))>1.6)continue;
      if(d<m+.25&&mode!=='classic')touch(a,b);
      if(d<m&&d>.001){const nx=dx/d,nz=dz/d,o=(m-d)/2;a.x-=nx*o;a.z-=nz*o;b.x+=nx*o;b.z+=nz*o;
        const cs=(a.vx-b.vx)*nx+(a.vz-b.vz)*nz;
        if(cs>0){hit(b,a,nx,nz,cs,-nx,-nz);hit(a,b,-nx,-nz,cs,nx,nz);
          const ma=(a.heavy>0?2.2:1)*SKINS[a.sk|0].m,mb=(b.heavy>0?2.2:1)*SKINS[b.sk|0].m,tot=ma+mb,ka=1.3*PHYS*cs*mb/tot,kb=1.3*PHYS*cs*ma/tot;
          a.vx-=ka*nx;a.vz-=ka*nz;b.vx+=kb*nx;b.vz+=kb*nz;
          if(cs>3){a.run*=.6;b.run*=.6;if(!(a.hc>0)&&!(b.hc>0)){a.hc=b.hc=.2;bcast({t:'h',x:r2((a.x+b.x)/2),z:r2((a.z+b.z)/2),p:r2(Math.min(1,cs/14))})}}}}}
    a.opened=-1;SH.collideStatic(a,W);if(a.opened>=0)openChest(a,a.opened);
  }
}

// ---------- drones (classic only): dead player = slow falling bomb ----------
function droneStep(d){
  const i=d.c.in,fx=Math.sin(d.yaw),fz=Math.cos(d.yaw),a=i.f>0?22:i.f<0?-10:0;
  d.yaw-=i.s*1.4*DT;d.vx+=fx*a*DT;d.vz+=fz*a*DT;d.vx-=d.vx*.7*DT;d.vz-=d.vz*.7*DT;
  d.vy=Math.max(W.br?-1.2:-4.5,d.vy-1.8*DT);d.x+=d.vx*DT;d.z+=d.vz*DT;d.y+=d.vy*DT;
  let h=d.y<=.8||(W.br?Math.max(Math.abs(d.x),Math.abs(d.z))>W.lim*BC-1:Math.hypot(d.x,d.z)>W.R-1);
  if(!h)for(const s of sheep)if(!s.dead&&d.y<3&&Math.hypot(s.x-d.x,s.z-d.z)<2.4){h=true;break}
  if(!h)for(const f of SH.segs(W,d.x,d.z,1.5)){if(f[4])continue;const p=segPt(d.x,d.z,f);if((W.br||d.y<2)&&Math.hypot(d.x-p[0],d.z-p[1])<1){h=true;break}}
  d.boom=h;
}
function explode(d){
  bcast({t:'x',x:r2(d.x),z:r2(d.z),k:1});
  for(const s of sheep){if(s.dead)continue;const dx=s.x-d.x,dz=s.z-d.z,l=Math.hypot(dx,dz)||1;
    if(l<16){const imp=14*(1-l/16);s.vx+=dx/l*imp;s.vz+=dz/l*imp}}
  if(clients.has(d.c))send(d.c,{t:'e',m:'BOOM. Spectating.',big:1});
}

// ---------- bots ----------
function ai(s){
  const A=s.ai||(s.ai={tid:0,tT:0,err:0,eT:0,stk:0,rev:0,sd:1,sk:.6+Math.random()*.4,fear:0,fo:null,rt:0,ch:-1,iu:undefined,wx:0,wz:0,wT:0});
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),sp=Math.hypot(s.vx,s.vz);
  A.tT-=DT;A.eT-=DT;A.fear-=DT;A.rt-=DT;A.wT-=DT;
  if(A.eT<=0){A.eT=.4+Math.random();A.err=(Math.random()-.5)*.5*(1.4-A.sk)}
  let t=null,gx=0,gz=0,dtg=1e9,chase=false;
  if(mode==='classic'){
    t=sheep.find(o=>o.id===A.tid&&!o.dead&&o!==s);
    if(!t||A.tT<=0){
      A.tT=1.5+Math.random()*2;let best=-1e9;t=null;
      for(const o of sheep){if(o===s||o.dead)continue;
        const dx=o.x-s.x,dz=o.z-s.z,d=Math.hypot(dx,dz)||1,face=Math.abs((Math.sin(o.yaw)*dx+Math.cos(o.yaw)*dz)/d);
        const sc=-d*(.6+Math.random()*.6)+(1-face)*22+(o.human?4:0);if(sc>best){best=sc;t=o}}
      A.tid=t?t.id:0;
      A.ch=-1;if(!s.inv.some(n=>n>0)&&Math.random()<.4){let bd=60;W.chests.forEach((c,i)=>{if(c[2])return;const d=Math.hypot(c[0]-s.x,c[1]-s.z);if(d<bd){bd=d;A.ch=i}})}
    }
    if(A.ch>=0&&W.chests[A.ch][2])A.ch=-1;
    dtg=t?Math.hypot(t.x-s.x,t.z-s.z):1e9;
    if(A.ch>=0){gx=W.chests[A.ch][0];gz=W.chests[A.ch][1]}
    else if(t){const dx=t.x-s.x,dz=t.z-s.z,d=dtg,ox=Math.sin(t.yaw),oz=Math.cos(t.yaw),sg=(-dx*oz+dz*ox)>0?1:-1,off=2.4*Math.min(1,d/14);
      gx=t.x+t.vx*.4+oz*sg*off;gz=t.z+t.vz*.4-ox*sg*off}
    const zz=W.br?Math.max(Math.abs(s.x),Math.abs(s.z)):Math.hypot(s.x,s.z);if(zz>zr-3){gx=0;gz=0;A.ch=-1}
  }else{
    // tag / bomb tag: hunters chase the nearest prey, the rest run away from the nearest hunter
    const hunter=o=>mode==='tag'?o.role===1:o.bomb>0,prey=o=>mode==='tag'?(phase===1?o.role===0:o.role===3):!(o.bomb>0)&&o.rcd<=0;
    if(hunter(s)){let bd=1e9;for(const o of sheep){if(o===s||o.dead||!prey(o))continue;const d=Math.hypot(o.x-s.x,o.z-s.z);if(d<bd){bd=d;t=o}}
      if(t){dtg=bd;chase=true;gx=t.x+t.vx*Math.min(.8,bd/30);gz=t.z+t.vz*Math.min(.8,bd/30)}}
    else{let bd=1e9,h=null;for(const o of sheep){if(o===s||o.dead||!hunter(o))continue;const d=Math.hypot(o.x-s.x,o.z-s.z);if(d<bd){bd=d;h=o}}
      if(h&&bd<70){const dx=s.x-h.x,dz=s.z-h.z,l=bd||1;gx=s.x+dx/l*30+(-dz/l)*A.sd*10;gz=s.z+dz/l*30+(dx/l)*A.sd*10;if(Math.random()<.004)A.sd=-A.sd}
      else{if(A.wT<=0){A.wT=4+Math.random()*4;const a=Math.random()*6.283,d=Math.random()*(W.br?150:W.R*.6);A.wx=Math.cos(a)*d;A.wz=Math.sin(a)*d}gx=A.wx;gz=A.wz}
      const lim=W.br?400:W.R-25,rr=Math.hypot(s.x,s.z);if(rr>lim){gx=gx*.3;gz=gz*.3}}
    if(!t&&!gx&&!gz){gx=0;gz=0}
  }
  if(!chase&&A.fear<=0&&A.rt<=0&&mode==='classic')for(const o of sheep){if(o===s||o.dead)continue;
    const dx=s.x-o.x,dz=s.z-o.z,d=Math.hypot(dx,dz);
    if(d<14&&d>.1&&(o.vx*dx+o.vz*dz)/d>4.5&&Math.random()<A.sk*.06){A.fear=.8;A.fo=o;A.rt=.5+Math.random();break}}
  const L=4+sp*.7,px=s.x+fx*L,pz=s.z+fz*L;let rx=0,rz=0;
  const push=(qx,qz,r)=>{const dx=px-qx,dz=pz-qz,h=Math.hypot(dx,dz)||1,d=h-r;if(d<4){const w=(4-d)/4*1.6;rx+=dx/h*w;rz+=dz/h*w}};
  W.chests.forEach((q,i)=>{if(!q[2]&&i!==A.ch)push(q[0],q[1],1.1)});
  for(const f of SH.segs(W,px,pz,5)){if(f[4])continue;const p=segPt(px,pz,f);push(p[0],p[1],0)}
  for(const q of W.ramps)if(Math.hypot(q[0]-px,q[1]-pz)<q[3]){const c=Math.cos(q[2]),sn=Math.sin(q[2]),u=(px-q[0])*sn+(pz-q[1])*c;if(u>-q[3]/2+1)push(q[0],q[1],q[4]/2)}
  if(!W.br){const lim=Math.min(W.R-12,mode==='classic'?zr-8:W.R-12),pr=Math.hypot(px,pz);if(pr>lim){rx-=px/pr*(pr-lim)/4;rz-=pz/pr*(pr-lim)/4}}
  let dx=gx-s.x,dz=gz-s.z;const dl=Math.hypot(dx,dz)||1;dx=dx/dl+rx*1.4;dz=dz/dl+rz*1.4;
  let want=Math.atan2(dx,dz)+A.err;
  if(A.fear>0&&A.fo&&!A.fo.dead)want=Math.atan2(A.fo.x-s.x,A.fo.z-s.z);
  const da=nrm(want-s.yaw),ad=Math.abs(da);
  let f=ad<.9||sp<3.5?1:0,b=(ad>1.2&&sp>5&&A.sk>.8)?1:0,str=-cl(da*2.4,-1,1);
  if(sp<1.2&&f>0&&!(s.hold>0))A.stk+=DT;else A.stk=Math.max(0,A.stk-DT);
  if(A.stk>1.1){A.rev=.9;A.stk=0;A.sd=Math.random()<.5?1:-1}
  if(A.rev>0){A.rev-=DT;f=-1;str=A.sd;b=0}
  const bk=s.inv.findIndex((n,i)=>i>0&&n>0);
  if(bk>0){
    A.iu=(A.iu===undefined?2+Math.random()*5:A.iu)-DT;
    if(bk===1){if(A.iu<=0&&(dtg<13||A.iu<-6||dtg<30)){useItem(s,bk);A.iu=undefined}}
    else if(t&&A.iu<=0&&dtg<(bk===3?55:40)&&Math.abs(nrm(Math.atan2(t.x-s.x,t.z-s.z)-s.yaw))<(bk===3?.12:.16)){useItem(s,bk);A.iu=undefined}
    else if(A.iu<-25)A.iu=-6}
  const vehB=SKINS[s.sk|0].t>0,back=f<0&&vehB;                                // vehicles back up in R with W (S only brakes)
  s.in={f:back?1:f,s:str,b,g:back?0:SH.autoGear(s)};
}

// ---------- admin panel (press L in game) ----------
const loginFails=new Map();
function adminLogin(c,m){
  const now=Date.now(),f=loginFails.get(c.ip)||{n:0,t:0};
  if(f.t>now)return send(c,{t:'aok',ok:0,lock:Math.ceil((f.t-now)/1000)});
  if(safeEq(m.u||'',ADMIN_USER)&safeEq(m.p||'',ADMIN_PASS)){c.admin=true;loginFails.delete(c.ip);send(c,{t:'aok',ok:1});console.log(new Date().toISOString()+'  ADMIN login: '+c.name+' ('+c.ip+')');return}
  if(++f.n>=5){f.n=0;f.t=now+60000}
  loginFails.set(c.ip,f);send(c,{t:'aok',ok:0,lock:f.t>now?60:0});
}
function adminList(){
  const out=[];
  for(const c of clients){if(!c.ready)continue;const s=c.sheep;
    out.push(['c'+c.id,c.name,1,s?(s.dead?0:1):2,s?s.k:0,s?Math.round(Math.hypot(s.vx,s.vz)*3.6):0,s&&s.frz?1:0,s?s.spd:1,s&&s.god?1:0,c.pirate?1:0,s&&s.heavy>1e6?1:0,c.admin?1:0])}
  for(const s of sheep)if(!s.human)out.push(['s'+s.id,s.name,0,s.dead?0:1,s.k,Math.round(Math.hypot(s.vx,s.vz)*3.6),s.frz?1:0,s.spd,s.god?1:0,0,s.heavy>1e6?1:0,0]);
  return out}
function adminPush(){let l=null;for(const c of clients)if(c.ready&&c.admin&&c.aw)send(c,{t:'al',l:l||(l=adminList())})}
function adminOp(c,m){
  const key=String(m.id||''),id=+key.slice(1),tc=key[0]==='c'?[...clients].find(x=>x.ready&&x.id===id):null;
  const s=key[0]==='c'?(tc&&tc.sheep):key[0]==='s'?sheep.find(o=>!o.human&&o.id===id):null;
  if(!tc&&!s)return;
  const op=m.op;
  if(op==='kick'){
    if(tc){if(tc===c)return;send(tc,{t:'kick'});setTimeout(()=>tc.sock.destroy(),200);bcast({t:'e',m:tc.name+' was kicked.'})}
    else{sheep=sheep.filter(o=>o!==s);bcast({t:'e',m:s.name+' was kicked.'});roster()}
    return}
  if(op==='pirate'&&tc){tc.pirate=!!m.v;send(tc,{t:'cfg',pirate:tc.pirate,u:unlocked(tc.name,tc.pirate),sk:tc.sk});return}
  if(!s)return;
  if(op==='set'){const v=+m.v;
    if(m.k==='spd')s.spd=r1(cl(v||1,.2,3));
    else if(m.k==='frz')s.frz=v?1:0;
    else if(m.k==='god')s.god=v?1:0;
    else if(m.k==='heavy')s.heavy=v?1e9:0;
  }else if(op==='add'&&m.k==='spd')s.spd=r1(cl((s.spd||1)+(+m.v||0),.2,3));      // speed +0.1 / -0.1 from the current value
  else if(op==='give'){const k=m.k|0;if(k>=1&&k<=3){s.inv[k]=Math.min(3,s.inv[k]+1);sendInv(s)}}
  else if(op==='kill')die(s);
  else if(op==='revive'&&s.dead&&state==='play'){
    s.dead=false;s.tx=s.tz=s.wx=s.wz=s.vx=s.vz=0;s.stT=0;drones=drones.filter(d=>d.id!==s.id);
    if(s.c){s.c.droned=false;send(s.c,{t:'e',m:'REVIVED',big:1})}}
  else if(op==='tp'&&!s.dead){s.x=0;s.z=0;s.vx=s.vz=0}
}

// ---------- server-side admin console ----------
const HELP=['Commands (<who> = player/bot name or the key from "list", e.g. Dolly or c1 / s3):',
  '  status                  server + round info',
  '  list                    everyone in the game',
  '  say <text>              big message to all players',
  '  newround                end this round, go to the map/mode vote',
  '  kick <who>',
  '  kill <who>              tip over        revive <who>',
  '  tp <who>                send to centre',
  '  god <who> [on|off]      cannot be tipped, storm ignores them',
  '  freeze <who> [on|off]   steering only',
  '  big <who> [on|off]      permanent big sheep',
  '  speed <who> <x|+d|-d>   speed multiplier: "speed Dolly 1.5" sets it, "speed Dolly +0.1" changes it',
  '  give <who> [nitro|gun|rpg]   add one of that item (default nitro)',
  '  skin <name> <id|all>    unlock a skin for a player name (white black gold kart rc f599)',
  '  resetpw <name>          remove the password of an account (forgot it)',
  '  accounts                how many accounts are saved',
  '  pirate <who> [on|off]   free nitro, gun and RPG + all skins, only until they leave (players only)',
  '  token <name> [off]      give / take the PERMANENT token (saved to the name, like finding it in a chest)'].join('\n');
function target(q){
  if(!q)return{err:'Who? Use a name or a key from "list".'};
  const rows=adminList(),lq=q.toLowerCase();
  let m=rows.filter(r=>r[0]===q);
  if(!m.length)m=rows.filter(r=>r[1].toLowerCase()===lq);
  if(!m.length)m=rows.filter(r=>r[1].toLowerCase().startsWith(lq));
  if(m.length>1)return{err:'More than one match: '+m.map(r=>r[1]+' ('+r[0]+')').join(', ')};
  return m.length?{row:m[0]}:{err:'No player or bot called "'+q+'".'}}
function consoleCmd(line){
  const a=String(line||'').trim().split(/\s+/).filter(Boolean),cmd=(a.shift()||'').toLowerCase();
  if(!cmd||cmd==='help'||cmd==='?')return HELP;
  if(cmd==='status'){const o=status();return 'state '+o.state+', time '+o.t+'s, round '+o.round+', map '+o.map+', mode '+o.mode+'\n'+o.online+' online, '+o.players+' players in the round, '+o.bots+' bots'}
  if(cmd==='list'||cmd==='ls'){const rows=adminList();if(!rows.length)return'Nobody is here.';
    return rows.map(r=>(r[0]+'          ').slice(0,6)+(r[1]+'              ').slice(0,14)+(r[2]?'player ':'bot    ')+['dead ','alive','spec '][r[3]]+'  score '+r[4]+'  '+r[5]+' km/h'+(r[6]?'  FROZEN':'')+(r[8]?'  GOD':'')+(r[10]?'  BIG':'')+(r[9]?'  PIRATE':'')+(r[11]?'  ADMIN':'')+(r[7]!==1?'  x'+r[7]:'')).join('\n')}
  if(cmd==='say'){const t=a.join(' ').slice(0,120);if(!t)return'Usage: say <text>';bcast({t:'e',m:t,big:1});return'Sent.'}
  if(cmd==='newround'){if(!ready().length)return'Nobody is online.';startVote();return'Vote started.'}
  if(cmd==='skin'){const n=cleanName(a[0]),w=(a[1]||'').toLowerCase();if(!n||!w)return'Usage: skin <name> <id|all>';
    const ids=w==='all'?SKINS.map((_,i)=>i).slice(1):[SKINS.findIndex(k=>k.id===w)];if(ids[0]<0)return'Skins: '+SKINS.map(k=>k.id).join(' ');
    ids.forEach(i=>unlock(n,i));clients.forEach(c=>{if(c.ready&&nkey(c.name)===nkey(n))send(c,{t:'cfg',pirate:c.pirate,u:unlocked(c.name,c.pirate),sk:c.sk})});return'Unlocked for '+n+'.'}
  if(cmd==='resetpw'){const ac=acct(cleanName(a[0]||''));if(!ac)return'No account called "'+(a[0]||'')+'".';if(!ac.hash)return ac.n+' has no password.';delete ac.hash;delete ac.salt;saveAcc();return'Password removed for '+ac.n+'.'}
  if(cmd==='accounts'){const l=Object.values(ACC);return l.length+' accounts, '+l.filter(x=>x.hash).length+' with a password, '+l.filter(x=>x.tok).length+' with the token.'}
  if(cmd==='token'){const n=cleanName(a[0]||''),off=/^(off|0)$/i.test(a[1]||'');if(!n)return'Usage: token <name> [off]';
    const ac=acct(n,!off);if(!ac)return'No account called "'+n+'".';if(off)delete ac.tok;else ac.tok=1;saveAcc();
    clients.forEach(c=>{if(c.ready&&nkey(c.name)===nkey(n)){c.pirate=!off;send(c,{t:'cfg',pirate:c.pirate,u:unlocked(c.name,c.pirate),sk:c.sk});if(!off)send(c,{t:'tok',v:mkPirate(),pw:!!ac.hash})}});
    return'Permanent token '+(off?'removed from ':'given to ')+n+'.'}
  if(!['kick','kill','revive','tp','god','freeze','big','speed','give','pirate'].includes(cmd))return'Unknown command "'+cmd+'". Type help.';
  const T=target(a[0]);if(T.err)return T.err;
  const r=T.row,id=r[0],flag=i=>{const v=(a[1]||'').toLowerCase();return v==='on'||v==='1'?1:v==='off'||v==='0'?0:(r[i]?0:1)};
  if(cmd==='kick'){adminOp(null,{id,op:'kick'});return'Kicked '+r[1]+'.'}
  if(cmd==='pirate'){if(!r[2])return r[1]+' is a bot.';const v=flag(9);adminOp(null,{id,op:'pirate',v});return r[1]+' pirate: '+(v?'ON':'OFF')}
  if(r[3]===2)return r[1]+' is only spectating, no sheep this round.';
  if(cmd==='kill'||cmd==='revive'){if(state!=='play')return'Only works while a round is running.';adminOp(null,{id,op:cmd});return(cmd==='kill'?'Tipped ':'Revived ')+r[1]+'.'}
  if(cmd==='tp'){adminOp(null,{id,op:'tp'});return r[1]+' sent to the centre.'}
  if(cmd==='god'||cmd==='freeze'||cmd==='big'){const v=flag(cmd==='god'?8:cmd==='freeze'?6:10);adminOp(null,{id,op:'set',k:cmd==='freeze'?'frz':cmd==='big'?'heavy':'god',v});return r[1]+' '+cmd+': '+(v?'ON':'OFF')}
  if(cmd==='speed'){const t=a[1]||'',v=+t;if(!t||isNaN(v))return'Usage: speed <who> <x|+d|-d>';
    if(/^[+-]/.test(t))adminOp(null,{id,op:'add',k:'spd',v});else adminOp(null,{id,op:'set',k:'spd',v});
    const row=adminList().find(x=>x[0]===id);return r[1]+' speed x'+(row?row[7]:'?')}
  if(cmd==='give'){const w=(a[1]||'nitro').toLowerCase(),k={nitro:1,1:1,gun:2,2:2,rpg:3,3:3}[w];if(!k)return'Items: nitro, gun, rpg.';adminOp(null,{id,op:'give',k});return'Gave '+r[1]+' a '+ITEMS[k]+'.'}
}
const SOCK=process.env.ADMIN_SOCK||path.join(DIR,'.admin.sock');
try{fs.unlinkSync(SOCK)}catch(e){}
const asrv=net.createServer(s=>{let b='';s.on('error',()=>{});
  s.on('data',d=>{b+=d;if(b.length>4096)return s.destroy();const i=b.indexOf('\n');if(i<0)return;
    let out;try{out=consoleCmd(b.slice(0,i))}catch(e){out='Error: '+e.message}s.end((out||'')+'\n')})});
asrv.on('error',e=>console.error('Admin console socket unavailable ('+e.message+'). The in-game panel still works.'));
asrv.listen(SOCK,()=>{try{fs.chmodSync(SOCK,0o600)}catch(e){}});
const bye=()=>{try{fs.unlinkSync(SOCK)}catch(e){}if(acT){clearTimeout(acT);saveAccNow()}};process.on('exit',bye);['SIGINT','SIGTERM'].forEach(g=>process.on(g,()=>process.exit(0)));
if(process.stdin.isTTY){const rli=readline.createInterface({input:process.stdin});rli.on('line',l=>{const o=consoleCmd(l);if(o)console.log(o)})}

// ---------- round flow ----------
function zoneNow(){const e=ROUND-roundT,R0=W.br?260:W.R;if(e<=ZONE_T0)return R0;return R0-(R0-ZONE_MIN)*Math.min(1,(e-ZONE_T0)/(ZONE_T1-ZONE_T0))}
function endRound(msg,win){
  if(state!=='play')return;
  state='over';stT=OVER;bcast({t:'e',m:msg,big:1});
  if(win&&win.human&&win.c)win.c.wins++;
  const l=mode==='classic'?[...sheep].sort((a,b)=>((+a.dead)-(+b.dead))||((a.dT||0)-(b.dT||0))):
    mode==='bomb'?[...sheep].sort((a,b)=>a.k-b.k):[...sheep].sort((a,b)=>(b.role===3)-(a.role===3)||b.k-a.k);
  bcast({t:'end',w:win?win.name:'',md:mode,l:l.slice(0,8).map(s=>[s.name,s.k,s.human?1:0,s.dead?0:1])});
}
function playTick(){
  roundT-=DT;playEl+=DT;
  const al=sheep.filter(s=>!s.dead),ah=sheep.filter(s=>s.human&&(!s.dead||s.resp>0));   // blown up in bomb tag = still in the round
  if(!ah.length)return endRound('Round over',null);
  if(mode==='classic'){
    if(!stormMsg&&ROUND-roundT>=ZONE_T0){stormMsg=true;bcast({t:'e',m:'THE STORM IS CLOSING IN',big:1})}
    if(sheep.length>1&&al.length<=1)endRound(ah[0].name+' wins!',ah[0]);
    else if(roundT<=0)endRound("Time's up!",null);
  }else if(mode==='tag'){
    if(phase===1){
      if(!sheep.some(s=>s.role===1)){const l=sheep.filter(s=>s.role===0);if(l.length){const s=l[(Math.random()*l.length)|0];s.role=1;if(s.c)send(s.c,{t:'e',m:'YOU ARE IT',big:1})}}
      if(roundT<=0)endRound('Time up - RUNNERS WIN',null);
    }else{
      ph2Hold=Math.max(0,ph2Hold-DT);
      const p=sheep.find(s=>s.role===3);
      if(!p)endRound('The prey left',null);
      else if(roundT<=0)endRound(p.name+' survived! PREY WINS',p);
    }
  }else if(mode==='bomb'){
    bombStep();
    if(roundT<=0){const mn=Math.min(...sheep.map(s=>s.k)),l=sheep.filter(s=>s.k===mn),w=l[(Math.random()*l.length)|0];endRound(w.name+' wins (fewest booms)',w)}
  }
}
function tick(){
  const now=Date.now();
  if(tn%15===0)adminPush();
  for(const c of clients){if(!c.ready)continue;
    let n=c.q.length>3?2:1;while(n--&&c.q.length){const i=c.q.shift();c.in=i;c.ack=i.q}
    if(now-c.lastIn>400)c.in={f:0,s:0,b:0,g:c.in.g===undefined?1:c.in.g,q:c.ack}}
  if(state==='vote')return voteTick();
  const play=state==='play';
  W.lock=!play;
  if(play&&mode==='classic')zr=zoneNow();
  for(let i=0;i<W.chests.length;i++){const c=W.chests[i];if(c[2]&&(c[3]-=DT)<=0){c[2]=0;c[3]=0;bcast({t:'k',i,o:0})}}
  if(play)for(const s of sheep)if(!s.dead&&!s.human)ai(s);
  for(const s of sheep)move(s,play);
  collide();projStep();
  drones=drones.filter(d=>clients.has(d.c));drones.forEach(droneStep);
  drones=drones.filter(d=>{if(d.boom)explode(d);return !d.boom});
  if(state==='count'){if((stT-=DT)<=0){state='play';playEl=0;bcast({t:'e',m:'GO!',big:1})}}
  else if(state==='play')playTick();
  else if(state==='over'&&(stT-=DT)<=0)startVote();
}
function snap(){
  const al=sheep.filter(s=>!s.dead);
  const o={t:'s',st:state,c:Math.ceil(state==='play'?roundT:stT),n:al.length,zr:r2(zr),md:mode,ph:phase,el:r1(playEl),
    s:al.map(s=>[s.id,r2(s.x),r2(s.z),r3(s.yaw),r3(s.tx),r3(s.tz),r2(s.vx),r2(s.vz),r2(s.run),r1(s.nitro),r1(Math.min(99,s.iron)),r1(Math.min(99,s.heavy)),r2(s.spd),s.frz?1:0,r1(s.stT),
      r2(s.y||0),r2(s.vy||0),s.air?1:0,r2(s.lvy||0),s.gear||1,s.bomb>0?2:s.role,r1(s.hold||0),s.mspd,s.macc,r1(s.bomb||0),s.sk|0]),
    d:drones.map(d=>[d.id,r2(d.x),r2(d.y),r2(d.z),r3(d.yaw)]),
    m:[],
    p:projs.map(p=>[p.id,r2(p.x),r2(p.z),p.k,r3(p.yaw)])};
  for(const c of clients)if(c.ready){o.a=c.ack;send(c,o)}
}
W=genWorld('snow');
let acc=0,lt=Date.now();
setInterval(()=>{
  const n=Date.now();acc=Math.min(acc+(n-lt)/1000,.25);lt=n;
  if(!ready().length){state='idle';sheep=[];drones=[];projs=[];acc=0;return}
  if(state==='idle')startVote();
  while(acc>=DT){acc-=DT;tick();if(++tn%2===0&&state!=='vote')snap()}
},8);

srv.listen(PORT,'0.0.0.0',()=>{
  console.log('CrazyCatToll3D server on port '+PORT+'\n  Local:    http://localhost:'+PORT+'\n  Admin:    node admin.js   (type help)');
  for(const l of Object.values(os.networkInterfaces()))for(const i of l)if(i.family==='IPv4'&&!i.internal)console.log('  Network:  http://'+i.address+':'+PORT);
});
