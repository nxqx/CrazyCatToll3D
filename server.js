// Run:  node server.js        (no npm install needed, Node 18+)     Env: PORT=3000
'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os'),net=require('net'),readline=require('readline');
const SH=require('./shared.js'),{DT,R,cl,nrm,segPt}=SH;
const PORT=+process.env.PORT||3000,DIR=__dirname;
const BT=[9,9,6,3,2,2,1,0];            // bots by number of human players (index = humans, 7+ = 0)
const ROUND=180,COUNT=5,OVER=7;        // 3 min rounds, 5 s warm-up, 7 s results screen
const ZONE_T0=40,ZONE_T1=150,ZONE_MIN=26;          // the storm starts closing at 0:40 and is at its smallest at 2:30
const CHESTS=5,CH_RESPAWN=75,LOOT=.6,TOKEN_ODDS=1750;   // chests per map (rare), seconds until a smashed chest is back, chance a chest holds a boost, 1-in-N PIRATESHOPACCESS token
const ITEMS=['','NITRO','GUN','RPG'],IW=[0,5,3,1.5];   // chest loot weights: NITRO (key 1), GUN (key 2), RPG (key 3)
const GUN_SHOTS=10,GUN_GAP=1/12,BUL_SPD=75,BUL_LIFE=.9,BUL_PUSH=1.7;   // gun: one pickup = a burst of 10 bullets, 12 shots/s
const RKT_SPD=42,RKT_LIFE=2.6,RKT_R=13,RKT_PUSH=15;                      // rpg: one rocket, big blast that shoves and tips everything near it
const THEMES=['snow','night'];                        // both snowy
const BOTN=['Dolly','Shaun','Lambchop','Woolly','Baaarbara','Ramsey','Fluffy','Mutton','Ewan','Cotton','Ziggy','Nimbus'];
const ZERO=Object.freeze({f:0,s:0,b:0});
const STORM_MAX=10;                       // seconds you can sit outside the storm before you tip over for good
const FREE_CD=[0,6,4,12];                 // PIRATESHOPACCESS: nitro, gun and RPG are free, only a cooldown (s)
const ADMIN_USER=process.env.ADMIN_USER||'nxqx',ADMIN_PASS=process.env.ADMIN_PASS||'adminpanel';   // override with env vars ADMIN_USER / ADMIN_PASS
// PIRATESHOPACCESS tokens are signed by the server (secret kept in .secret) so nobody can just type one in
const safeEq=(a,b)=>{a=Buffer.from(String(a));b=Buffer.from(String(b));return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const SECRET=(()=>{const f=path.join(DIR,'.secret');
  try{const t=fs.readFileSync(f,'utf8').trim();if(t)return t}catch(e){}
  const t=crypto.randomBytes(24).toString('hex');try{fs.writeFileSync(f,t,{mode:0o600})}catch(e){}return t})();
const sign=n=>crypto.createHmac('sha256',SECRET).update('pirateshopaccess:'+n).digest('hex').slice(0,24);
const mkPirate=()=>{const n=crypto.randomBytes(6).toString('hex');return 'pirateshopaccess.'+n+'.'+sign(n)};
function okPirate(t){const p=String(t||'').split('.');return p.length===3&&p[0]==='pirateshopaccess'&&/^[0-9a-f]{12}$/.test(p[1])&&safeEq(p[2],sign(p[1]))}
process.on('uncaughtException',e=>console.error('Error:',e.stack||e));

// ---------- http: only these files are ever served ----------
const FILES={'/':'index.html','/index.html':'index.html','/shared.js':'shared.js','/three.min.js':'three.min.js'};
const srv=http.createServer((q,r)=>{
  const u=q.url.split('?')[0];
  if(u==='/status'){r.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});return r.end(JSON.stringify(status()))}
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
const send=(c,o)=>{if(c.sock.destroyed||!c.sock.writable||c.sock.writableLength>262144)return;c.sock.write(frame(1,Buffer.from(JSON.stringify(o))))};
const bcast=o=>clients.forEach(c=>c.ready&&send(c,o));
srv.on('upgrade',(req,sock)=>{
  const key=req.headers['sec-websocket-key'];if(!key)return sock.destroy();
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+
    crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
  sock.setNoDelay(true);sock.setKeepAlive(true,20000);
  const c={sock,id:nextCid++,name:'',ready:false,gold:false,pirate:false,admin:false,aw:false,ip:String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim(),wins:0,lastBaa:0,sheep:null,started:false,droned:false,q:[],in:ZERO,ack:0,lastIn:0,buf:Buffer.alloc(0)};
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
    if(op===9&&!c.sock.destroyed)c.sock.write(frame(10,p));       // answer pings (keeps proxies happy)
    if(op===1)try{onMsg(c,JSON.parse(p.toString()))}catch(e){}
  }
}
function drop(c){
  if(!clients.delete(c))return;
  if(c.ready)bcast({t:'e',m:c.name+' left.'});
  if(c.sheep)sheep=sheep.filter(s=>s!==c.sheep);                 // vanishes silently, no drone for leavers
  c.sheep=null;
}

// ---------- world: a fresh random map + theme every round ----------
let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
let W={rocks:[],fences:[],chests:[],zones:[],pads:[],theme:'snow',lock:true};
let sheep=[],drones=[],mines=[],projs=[],pid=1,state='idle',stT=0,roundT=0,sid=1,mid=1,tn=0,rn=0,bn=0,zr=R,stormMsg=false;
const r1=x=>Math.round(x*10)/10,r2=x=>Math.round(x*100)/100,r3=x=>Math.round(x*1000)/1000;
function genWorld(prev){
  seed=(rn*7919+104729)%2147483646+1;
  const th=THEMES[(rnd()*2)|0];
  const w={rocks:[],fences:[],chests:[],zones:[],pads:[],theme:th,lock:true},f1=v=>+v.toFixed(1);
  // no giant rocks any more: fences only
  for(let i=0;i<20;i++){const a=rnd()*6.283,d=14+rnd()*(R-34),o=rnd()*3.14,l=7+rnd()*9,cx=Math.cos(a)*d,cz=Math.sin(a)*d,dx=Math.cos(o)*l,dz=Math.sin(o)*l;
    w.fences.push([cx-dx,cz-dz,cx+dx,cz+dz].map(f1))}
  const free=(x,z,m)=>!(w.rocks.some(r=>Math.hypot(x-r[0],z-r[1])<r[2]+m)||w.fences.some(f=>{const p=segPt(x,z,f);return Math.hypot(x-p[0],z-p[1])<m}));
  for(let k=0;k<6;k++){const a=rnd()*6.283,d=8+rnd()*(R-40),r=6+rnd()*5;
    const ty=rnd()<.55?1:0;                                                       // 0 slush (slow), 1 ice (slippery)
    w.zones.push([f1(Math.cos(a)*d),f1(Math.sin(a)*d),f1(r),ty])}
  for(let k=0;k<500&&w.pads.length<6;k++){const a=rnd()*6.283,d=10+rnd()*(R-35),x=Math.cos(a)*d,z=Math.sin(a)*d;
    if(!free(x,z,5)||w.pads.some(p=>Math.hypot(x-p[0],z-p[1])<24))continue;w.pads.push([f1(x),f1(z),+(rnd()*6.283).toFixed(2)])}
  for(let k=0;k<500&&w.chests.length<CHESTS;k++){const a=rnd()*6.283,d=12+rnd()*(R-30),x=Math.cos(a)*d,z=Math.sin(a)*d;
    if(!free(x,z,4)||w.chests.some(o=>Math.hypot(x-o[0],z-o[1])<26)||w.pads.some(p=>Math.hypot(x-p[0],z-p[1])<7))continue;
    w.chests.push([f1(x),f1(z),0,0])}                                          // [x,z,open,respawn timer]
  return w;
}
const wmsg=()=>({t:'w',R,theme:W.theme,rocks:W.rocks,fences:W.fences,chests:W.chests,zones:W.zones,pads:W.pads});

const ready=()=>[...clients].filter(c=>c.ready);
const status=()=>({online:ready().length,players:sheep.filter(s=>s.human).length,bots:sheep.filter(s=>!s.human).length,state,t:Math.ceil(state==='play'?roundT:stT),round:rn,theme:W.theme});
const rl=()=>sheep.map(s=>[s.id,s.name,+s.hue.toFixed(2),s.human?1:0,s.c?s.c.wins:0,s.c&&s.c.gold?1:0]),roster=()=>bcast({t:'r',n:rn,l:rl()});
const scores=()=>bcast({t:'sc',l:sheep.filter(o=>o.k).map(o=>[o.id,o.k])});

function spawn(){let x=0,z=0;
  for(let k=0;k<40;k++){const a=Math.random()*6.283,d=18+Math.random()*(R-40);x=Math.cos(a)*d;z=Math.sin(a)*d;
    if(W.rocks.some(r=>Math.hypot(x-r[0],z-r[1])<r[2]+4)||W.fences.some(f=>{const p=segPt(x,z,f);return Math.hypot(x-p[0],z-p[1])<4})||
       W.chests.some(c=>Math.hypot(x-c[0],z-c[1])<5)||sheep.some(o=>Math.hypot(x-o.x,z-o.z)<8))continue;break}
  return[x,z]}
function addSheep(c){
  const id=sid++,[x,z]=spawn();
  const s={id,c,human:!!c,name:c?c.name:BOTN[bn++%BOTN.length],hue:Math.random(),x,z,vx:0,vz:0,yaw:Math.atan2(-x,-z)+(Math.random()-.5),
    tx:0,tz:0,wx:0,wz:0,run:0,nitro:0,iron:0,heavy:0,inv:[0,0,0,0],fcd:[0,0,0,0],gunN:0,gunT:0,lastW:'',spd:1,frz:0,god:0,k:0,lastBy:0,lastAt:0,hc:0,stT:0,dead:false,in:ZERO};
  if(c){c.sheep=s;c.started=true;c.q=[];c.in=ZERO;send(c,{t:'you',id});sendInv(s)}
  sheep.push(s);return s;
}
function fillBots(){sheep=sheep.filter(s=>s.human);for(let i=BT[Math.min(sheep.length,7)];i>0;i--)addSheep(null);roster()}
function startRound(){
  sheep=[];drones=[];mines=[];projs=[];sid=1;bn=0;rn++;W=genWorld(W);zr=R;stormMsg=false;
  clients.forEach(c=>{c.started=false;c.droned=false;c.sheep=null;if(c.ready){send(c,wmsg());addSheep(c)}});
  fillBots();state='count';stT=COUNT;roundT=ROUND;
}
function onMsg(c,m){
  if(m.t==='hello'&&!c.ready){
    c.name=String(m.name||'').replace(/[^\w .\-]/g,'').trim().slice(0,12)||'Player'+c.id;c.ready=true;c.pirate=okPirate(m.p);c.gold=c.pirate;send(c,{t:'cfg',pirate:c.pirate});c.lastIn=Date.now();
    send(c,wmsg());
    if(state==='count'){addSheep(c);fillBots()}                 // joined during warm-up = real player
    else send(c,{t:'r',n:rn,l:rl()});                            // joined mid-round = spectator until next round (c.started stays false)
    bcast({t:'e',m:c.name+' joined.'});
  }else if(m.t==='in'&&c.ready){
    c.q.push({q:m.q|0,f:cl(+m.f||0,-1,1),s:cl(+m.s||0,-1,1),b:m.b?1:0});if(c.q.length>12)c.q.shift();c.lastIn=Date.now();
  }else if(m.t==='use'&&c.ready&&c.sheep)useItem(c.sheep,m.i|0);
  else if(m.t==='baa'&&c.ready&&c.sheep&&!c.sheep.dead&&Date.now()-c.lastBaa>1200){c.lastBaa=Date.now();bcast({t:'baa',id:c.sheep.id})}
  else if(m.t==='p')send(c,{t:'q',ts:m.ts});
  else if(m.t==='alogin'&&c.ready)adminLogin(c,m);
  else if(m.t==='aw'&&c.admin)c.aw=!!m.on;
  else if(m.t==='a'&&c.admin)adminOp(c,m);
}

// ---------- tipping ----------
function tilt(s){const m=Math.hypot(s.tx,s.tz),k=-45*(1-m*m);s.wx+=k*s.tx*DT;s.wz+=k*s.tz*DT;s.wx*=1-2.5*DT;s.wz*=1-2.5*DT;s.tx+=s.wx*DT;s.tz+=s.wz*DT}
// only SIDE hits tip you: front and rear hits do nothing, in between it fades. (sx,sz) points from t towards the attacker a. IRON shrugs hits off, HEAVY hits harder / takes less.
function hit(t,a,nx,nz,sp,sx,sz){
  const f=Math.abs(Math.sin(t.yaw)*sx+Math.cos(t.yaw)*sz);let res=cl((.85-f)/.35,0,1);
  if(t.god)res=0;if(t.iron>0)res*=.06;if(t.heavy>0)res*=.3;if(a.heavy>0)res*=1.5;if(t.stT>0)res*=1.8;   // big sheep are hard to tip, storm makes it easier
  t.wx+=nx*.65*sp*res;t.wz+=nz*.65*sp*res;
  if(sp>2.5&&res>.15){t.lastBy=a.id;t.lastAt=roundT;t.lastW='tipped'}               // whoever tipped you last gets the kill
}
function die(s,why){
  if(s.dead||state!=='play')return;s.dead=true;s.dT=roundT;s.inv=[0,0,0,0];s.gunN=0;
  const k=s.lastBy&&s.lastAt-roundT<6?sheep.find(o=>o.id===s.lastBy&&o!==s):null;
  bcast({t:'x',x:r2(s.x),z:r2(s.z),k:0});
  if(k){k.k++;bcast({t:'e',m:k.name+' '+(s.lastW==='shot'?'shot down':s.lastW==='blasted'?'blasted':'tipped')+' '+s.name+'.'});scores()}
  else bcast({t:'e',m:s.name+(s.stT>.5?' was caught in the storm.':' has been eliminated.')});
  const c=s.c;
  if(s.human&&c){
    sendInv(s);send(c,{t:'e',m:'YOU DIED',big:1});
    // only a player who STARTED this round, only once, and only while another human is still alive
    if(c.started&&!c.droned&&sheep.some(o=>o.human&&!o.dead)){
      c.droned=true;drones.push({id:s.id,c,x:s.x,z:s.z,y:34,yaw:s.yaw,vx:0,vz:0,vy:0,boom:false});
      send(c,{t:'e',m:'YOU ARE A BOMB',big:1});
    }
  }
}
function move(s,play){
  if(s.dead)return;
  s.hc=Math.max(0,s.hc-DT);s.iron=Math.max(0,s.iron-DT);s.heavy=Math.max(0,s.heavy-DT);
  for(let k=1;k<4;k++)s.fcd[k]=Math.max(0,s.fcd[k]-DT);
  if(play&&s.gunN>0&&((s.gunT-=DT)<=0)){s.gunT+=GUN_GAP;s.gunN--;shoot(s)}          // gun burst keeps firing after the key press
  const inp=play?(s.human&&s.c?s.c.in:s.in):ZERO;
  SH.drive(s,inp,DT);SH.terrain(s,W,DT);
  if(play){const r=Math.hypot(s.x,s.z);
    // the storm: not instant death. Outside the circle you tip more easily and steering leans you over (gets worse the longer you stay),
    // you can always drive back out, but after STORM_MAX seconds inside you go over for good. Time drains away again once you are safe.
    if(r>zr&&!s.god){
      s.stT+=DT;
      const g=Math.min(1,.5+s.stT/20),sp=Math.hypot(s.vx,s.vz),F=22*g*(inp.s||0)*Math.min(1,sp/20);
      s.wx+=Math.cos(s.yaw)*F*DT;s.wz-=Math.sin(s.yaw)*F*DT;          // lean towards the outside of the turn
      s.wx+=s.x/r*5*DT;s.wz+=s.z/r*5*DT;                              // gentle wind pushing outwards
      if(s.stT>=STORM_MAX)die(s,'storm');
    }else s.stT=Math.max(0,s.stT-DT)}
  tilt(s);
  if(Math.hypot(s.tx,s.tz)>1.2)die(s);
}
// a sheep smashed chest i open: maybe a boost (chests can be empty), tiny chance of a PIRATESHOPACCESS token for humans
function pickItem(){let r=Math.random()*IW.reduce((a,b)=>a+b,0);for(let i=1;i<IW.length;i++){if((r-=IW[i])<0)return i}return 1}
function sendInv(s){if(s.c)send(s.c,{t:'inv',l:s.inv.slice(1),c:s.fcd.slice(1).map(r1)})}
function openChest(s,i){
  W.chests[i][2]=1;W.chests[i][3]=CH_RESPAWN;bcast({t:'k',i,o:1});
  if(s.ai)s.ai.iu=undefined;
  if(Math.random()<LOOT){const it=pickItem();s.inv[it]=Math.min(3,s.inv[it]+1);if(s.c){sendInv(s);send(s.c,{t:'got',i:it})}}
  else if(s.c)send(s.c,{t:'e',m:'EMPTY CHEST'});
  const c=s.c;
  if(c&&!c.pirate&&crypto.randomInt(TOKEN_ODDS)===0){
    c.pirate=true;c.gold=true;send(c,{t:'cfg',pirate:true});send(c,{t:'tok',v:mkPirate()});
    send(c,{t:'e',m:'PIRATESHOPACCESS TOKEN!!!',big:1});bcast({t:'e',m:s.name+' found the PIRATESHOPACCESS TOKEN!'});
    console.log(new Date().toISOString()+'  PIRATESHOPACCESS token found by '+s.name);
  }
}
// items: NITRO (key 1), GUN (key 2), RPG (key 3). Pirates use all three for free (cooldown only).
function useItem(s,k){
  if(k<1||k>3||s.dead||state!=='play')return;
  if(k===2&&s.gunN>0)return;                                                    // already mid-burst
  if(s.c&&s.c.pirate&&s.fcd[k]<=0)s.fcd[k]=FREE_CD[k];
  else if(s.inv[k]>0)s.inv[k]--;
  else return;
  sendInv(s);
  if(k===1)s.nitro=Math.max(s.nitro,4);                                         // NITRO: +30% speed for 4 s
  else if(k===2){s.gunN=GUN_SHOTS;s.gunT=0}                                     // GUN: 10 bullets, 12 per second
  else fireRocket(s);                                                           // RPG: one rocket
  if(s.human)bcast({t:'e',m:s.name+(k===3?' fired an ':' used ')+ITEMS[k]+'.'});
}
// ---------- projectiles: bullets shove along their flight line, rockets explode and shove + tip everything nearby ----------
function shoot(s){
  if(s.dead)return;const a=s.yaw+(Math.random()-.5)*.05,fx=Math.sin(a),fz=Math.cos(a);
  projs.push({id:pid++,o:s,k:0,x:s.x+fx*1.9,z:s.z+fz*1.9,yaw:a,life:BUL_LIFE,dead:false});
}
function fireRocket(s){
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw);
  projs.push({id:pid++,o:s,k:1,x:s.x+fx*2.2,z:s.z+fz*2.2,yaw:s.yaw,life:RKT_LIFE,dead:false});
}
function shield(t,o){let r=1;if(t.god)return 0;if(t.iron>0)r*=.06;if(t.heavy>0)r*=.4;if(o&&o.heavy>0)r*=1.3;if(t.stT>0)r*=1.5;return r}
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
    const f=1-l/RKT_R,ux=dx/l,uz=dz/l,r=s===o?.25:shield(s,o);    // your own rocket only rattles you (rocket-jump!)
    s.vx+=ux*20*f;s.vz+=uz*20*f;s.wx+=ux*RKT_PUSH*f*r;s.wz+=uz*RKT_PUSH*f*r;
    if(s!==o&&r>.15&&f>.15){s.lastBy=o.id;s.lastAt=roundT;s.lastW='blasted';if(o.c)send(o.c,{t:'hm'})}}
}
function projStep(){
  for(const p of projs){
    p.life-=DT;const sp=p.k?RKT_SPD:BUL_SPD;p.x+=Math.sin(p.yaw)*sp*DT;p.z+=Math.cos(p.yaw)*sp*DT;
    let hit=p.life<=0||Math.hypot(p.x,p.z)>R-1;
    if(!hit)for(const s of sheep){if(s.dead||s===p.o)continue;
      if(Math.hypot(s.x-p.x,s.z-p.z)<(p.k?2.4:1.5)){hit=true;if(!p.k)bulletHit(p,s);break}}
    if(!hit)for(const f of W.fences){const q=segPt(p.x,p.z,f);if(Math.hypot(p.x-q[0],p.z-q[1])<.8){hit=true;break}}
    if(!hit)for(const [rx,rz,rr] of W.rocks)if(Math.hypot(p.x-rx,p.z-rz)<rr){hit=true;break}
    p.dead=hit||p.life<=0;if(hit&&p.k)rocketBoom(p);
  }
  projs=projs.filter(p=>!p.dead);
}
function collide(){
  const A=sheep.filter(s=>!s.dead);
  for(let i=0;i<A.length;i++){const a=A[i];
    for(let j=i+1;j<A.length;j++){const b=A[j],dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
      if(d<2.2&&d>.001){const nx=dx/d,nz=dz/d,o=(2.2-d)/2;a.x-=nx*o;a.z-=nz*o;b.x+=nx*o;b.z+=nz*o;
        const cs=(a.vx-b.vx)*nx+(a.vz-b.vz)*nz;
        if(cs>0){hit(b,a,nx,nz,cs,-nx,-nz);hit(a,b,-nx,-nz,cs,nx,nz);
          const ma=a.heavy>0?2.2:1,mb=b.heavy>0?2.2:1,tot=ma+mb,ka=1.3*cs*mb/tot,kb=1.3*cs*ma/tot;      // heavier sheep get pushed less
          a.vx-=ka*nx;a.vz-=ka*nz;b.vx+=kb*nx;b.vz+=kb*nz;
          if(cs>3){a.run*=.6;b.run*=.6;if(!(a.hc>0)&&!(b.hc>0)){a.hc=b.hc=.2;bcast({t:'h',x:r2((a.x+b.x)/2),z:r2((a.z+b.z)/2),p:r2(Math.min(1,cs/14))})}}}}}
    a.opened=-1;SH.collideStatic(a,W);if(a.opened>=0)openChest(a,a.opened);
  }
}

// ---------- drones: dead (started) player = slow falling bomb. Explodes on impact, never kills, then they spectate. ----------
function droneStep(d){
  const i=d.c.in,fx=Math.sin(d.yaw),fz=Math.cos(d.yaw),a=i.f>0?22:i.f<0?-10:0;
  d.yaw-=i.s*1.4*DT;d.vx+=fx*a*DT;d.vz+=fz*a*DT;d.vx-=d.vx*.7*DT;d.vz-=d.vz*.7*DT;
  d.vy=Math.max(-4.5,d.vy-1.8*DT);d.x+=d.vx*DT;d.z+=d.vz*DT;d.y+=d.vy*DT;
  let h=d.y<=.8||Math.hypot(d.x,d.z)>R-1;
  if(!h)for(const s of sheep)if(!s.dead&&d.y<3&&Math.hypot(s.x-d.x,s.z-d.z)<2.4){h=true;break}
  if(!h)for(const [rx,rz,rr] of W.rocks)if(d.y<rr&&Math.hypot(d.x-rx,d.z-rz)<rr+.8){h=true;break}
  if(!h)for(const f of W.fences){const p=segPt(d.x,d.z,f);if(d.y<2&&Math.hypot(d.x-p[0],d.z-p[1])<1){h=true;break}}
  d.boom=h;
}
function explode(d){
  bcast({t:'x',x:r2(d.x),z:r2(d.z),k:1});
  for(const s of sheep){if(s.dead)continue;const dx=s.x-d.x,dz=s.z-d.z,l=Math.hypot(dx,dz)||1;
    if(l<16){const imp=14*(1-l/16);s.vx+=dx/l*imp;s.vz+=dz/l*imp}}   // shoves only: no tipping, no kills
  if(clients.has(d.c))send(d.c,{t:'e',m:'BOOM. Spectating.',big:1});
}

// ---------- bots: same physics as players, own input. They flank (side hits), face incoming hits, grab chests, use items, flee the storm. ----------
function ai(s){
  const A=s.ai||(s.ai={tid:0,tT:0,err:0,eT:0,stk:0,rev:0,sd:1,sk:.6+Math.random()*.4,fear:0,fo:null,rt:0,ch:-1,iu:undefined});
  const fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),sp=Math.hypot(s.vx,s.vz);
  A.tT-=DT;A.eT-=DT;A.fear-=DT;A.rt-=DT;
  if(A.eT<=0){A.eT=.4+Math.random();A.err=(Math.random()-.5)*.5*(1.4-A.sk)}      // human-ish steering wobble
  let t=sheep.find(o=>o.id===A.tid&&!o.dead&&o!==s);
  if(!t||A.tT<=0){                                                               // pick a victim: near, and showing its side
    A.tT=1.5+Math.random()*2;let best=-1e9;t=null;
    for(const o of sheep){if(o===s||o.dead)continue;
      const dx=o.x-s.x,dz=o.z-s.z,d=Math.hypot(dx,dz)||1,face=Math.abs((Math.sin(o.yaw)*dx+Math.cos(o.yaw)*dz)/d);
      const sc=-d*(.6+Math.random()*.6)+(1-face)*22+(o.human?4:0);if(sc>best){best=sc;t=o}}
    A.tid=t?t.id:0;
    A.ch=-1;if(!s.inv.some(n=>n>0)&&Math.random()<.4){let bd=60;W.chests.forEach((c,i)=>{if(c[2])return;const d=Math.hypot(c[0]-s.x,c[1]-s.z);if(d<bd){bd=d;A.ch=i}})}   // sometimes go for a chest instead
  }
  if(A.ch>=0&&W.chests[A.ch][2])A.ch=-1;
  let gx=0,gz=0;const dtg=t?Math.hypot(t.x-s.x,t.z-s.z):1e9;
  if(A.ch>=0){gx=W.chests[A.ch][0];gz=W.chests[A.ch][1]}
  else if(t){const dx=t.x-s.x,dz=t.z-s.z,d=dtg,ox=Math.sin(t.yaw),oz=Math.cos(t.yaw),sg=(-dx*oz+dz*ox)>0?1:-1,off=2.4*Math.min(1,d/14);
    gx=t.x+t.vx*.4+oz*sg*off;gz=t.z+t.vz*.4-ox*sg*off}                           // lead the target, aim at the flank on my side
  if(Math.hypot(s.x,s.z)>zr-3){gx=0;gz=0;A.ch=-1}                                // outside the storm edge: run for the centre
  if(A.fear<=0&&A.rt<=0)for(const o of sheep){if(o===s||o.dead)continue;          // incoming hit -> turn and face it (front hits are harmless)
    const dx=s.x-o.x,dz=s.z-o.z,d=Math.hypot(dx,dz);
    if(d<14&&d>.1&&(o.vx*dx+o.vz*dz)/d>4.5&&Math.random()<A.sk*.06){A.fear=.8;A.fo=o;A.rt=.5+Math.random();break}}
  const L=4+sp*.7,px=s.x+fx*L,pz=s.z+fz*L;let rx=0,rz=0;                          // look-ahead obstacle avoidance
  const push=(qx,qz,r)=>{const dx=px-qx,dz=pz-qz,h=Math.hypot(dx,dz)||1,d=h-r;if(d<4){const w=(4-d)/4*1.6;rx+=dx/h*w;rz+=dz/h*w}};
  for(const q of W.rocks)push(q[0],q[1],q[2]);
  W.chests.forEach((q,i)=>{if(!q[2]&&i!==A.ch)push(q[0],q[1],1.1)});
  for(const f of W.fences){const p=segPt(px,pz,f);push(p[0],p[1],0)}
  const lim=Math.min(R-12,zr-8),pr=Math.hypot(px,pz);if(pr>lim){rx-=px/pr*(pr-lim)/4;rz-=pz/pr*(pr-lim)/4}
  let dx=gx-s.x,dz=gz-s.z;const dl=Math.hypot(dx,dz)||1;dx=dx/dl+rx*1.4;dz=dz/dl+rz*1.4;
  let want=Math.atan2(dx,dz)+A.err;
  if(A.fear>0&&A.fo&&!A.fo.dead)want=Math.atan2(A.fo.x-s.x,A.fo.z-s.z);
  const da=nrm(want-s.yaw),ad=Math.abs(da);
  let f=ad<.9||sp<3.5?1:0,b=(ad>1.2&&sp>5&&A.sk>.8)?1:0,str=-cl(da*2.4,-1,1);
  if(sp<1.2&&f>0)A.stk+=DT;else A.stk=Math.max(0,A.stk-DT);                       // stuck on something -> reverse out
  if(A.stk>1.1){A.rev=.9;A.stk=0;A.sd=Math.random()<.5?1:-1}
  if(A.rev>0){A.rev-=DT;f=-1;str=A.sd;b=0}
  const bk=s.inv.findIndex((n,i)=>i>0&&n>0);
  if(bk>0){                                                                       // use items after a short think; nitro when something is ahead, guns only with the target lined up
    A.iu=(A.iu===undefined?2+Math.random()*5:A.iu)-DT;
    if(bk===1){if(A.iu<=0&&(dtg<13||A.iu<-6||dtg<30)){useItem(s,bk);A.iu=undefined}}
    else if(t&&A.iu<=0&&dtg<(bk===3?55:40)&&Math.abs(nrm(Math.atan2(t.x-s.x,t.z-s.z)-s.yaw))<(bk===3?.12:.16)){useItem(s,bk);A.iu=undefined}
    else if(A.iu<-25)A.iu=-6}
  s.in={f,s:str,b};
}

// ---------- admin panel (press L in game): its own login, not tied to your in-game name ----------
const loginFails=new Map();
function adminLogin(c,m){
  const now=Date.now(),f=loginFails.get(c.ip)||{n:0,t:0};
  if(f.t>now)return send(c,{t:'aok',ok:0,lock:Math.ceil((f.t-now)/1000)});
  if(safeEq(m.u||'',ADMIN_USER)&safeEq(m.p||'',ADMIN_PASS)){c.admin=true;loginFails.delete(c.ip);send(c,{t:'aok',ok:1});console.log(new Date().toISOString()+'  ADMIN login: '+c.name+' ('+c.ip+')');return}
  if(++f.n>=5){f.n=0;f.t=now+60000}                                   // 5 wrong tries = locked out for 60 s
  loginFails.set(c.ip,f);send(c,{t:'aok',ok:0,lock:f.t>now?60:0});
}
// row: [key, name, human, state(0 dead,1 alive,2 spectating), kills, km/h, frozen, speed x, god, pirate, big sheep, isAdmin]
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
  if(op==='pirate'&&tc){tc.pirate=!!m.v;send(tc,{t:'cfg',pirate:tc.pirate});return}
  if(!s)return;
  if(op==='set'){const v=+m.v;
    if(m.k==='spd')s.spd=cl(v||1,.2,3);                               // speed multiplier
    else if(m.k==='frz')s.frz=v?1:0;                                  // frozen: no W/S, steering only
    else if(m.k==='god')s.god=v?1:0;                                  // can't be tipped, storm ignores them
    else if(m.k==='heavy')s.heavy=v?1e9:0;                            // permanent big sheep
  }else if(op==='give'){const k=m.k|0;if(k>=1&&k<=3){s.inv[k]=Math.min(3,s.inv[k]+1);sendInv(s)}}
  else if(op==='kill')die(s);
  else if(op==='revive'&&s.dead&&state==='play'){
    s.dead=false;s.tx=s.tz=s.wx=s.wz=s.vx=s.vz=0;s.stT=0;drones=drones.filter(d=>d.id!==s.id);
    if(s.c){s.c.droned=false;send(s.c,{t:'e',m:'REVIVED',big:1})}}
  else if(op==='tp'&&!s.dead){s.x=0;s.z=0;s.vx=s.vz=0}
}

// ---------- server-side admin console ----------
// Use it from the shell on the machine that runs the server:   node admin.js        (interactive)
//                                                                node admin.js list  (one command)
// It talks to the running server through a unix socket (.admin.sock, owner-only), so it works even if the server runs in the background
// (systemd, pm2, nohup). If you start the server in a normal terminal you can also just type the commands right there.
const HELP=['Commands (<who> = player/bot name or the key from "list", e.g. Dolly or c1 / s3):',
  '  status                  server + round info',
  '  list                    everyone in the game',
  '  say <text>              big message to all players',
  '  newround                restart with a fresh map',
  '  kick <who>',
  '  kill <who>              tip over        revive <who>',
  '  tp <who>                send to centre',
  '  god <who> [on|off]      cannot be tipped, storm ignores them',
  '  freeze <who> [on|off]   steering only',
  '  big <who> [on|off]      permanent big sheep',
  '  speed <who> <0.2-3>     speed multiplier',
  '  give <who> [nitro|gun|rpg]   add one of that item (default nitro)',
  '  pirate <who> [on|off]   free nitro, gun and RPG + golden fleece (players only)'].join('\n');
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
  if(cmd==='status'){const o=status();return 'state '+o.state+', time '+o.t+'s, round '+o.round+', theme '+o.theme+'\n'+o.online+' online, '+o.players+' players in the round, '+o.bots+' bots'}
  if(cmd==='list'||cmd==='ls'){const rows=adminList();if(!rows.length)return'Nobody is here.';
    return rows.map(r=>(r[0]+'          ').slice(0,6)+(r[1]+'              ').slice(0,14)+(r[2]?'player ':'bot    ')+['dead ','alive','spec '][r[3]]+'  kills '+r[4]+'  '+r[5]+' km/h'+(r[6]?'  FROZEN':'')+(r[8]?'  GOD':'')+(r[10]?'  BIG':'')+(r[9]?'  PIRATE':'')+(r[11]?'  ADMIN':'')+(r[7]!==1?'  x'+r[7]:'')).join('\n')}
  if(cmd==='say'){const t=a.join(' ').slice(0,120);if(!t)return'Usage: say <text>';bcast({t:'e',m:t,big:1});return'Sent.'}
  if(cmd==='newround'){if(!ready().length)return'Nobody is online.';startRound();return'New round started.'}
  if(!['kick','kill','revive','tp','god','freeze','big','speed','give','pirate'].includes(cmd))return'Unknown command "'+cmd+'". Type help.';
  const T=target(a[0]);if(T.err)return T.err;
  const r=T.row,id=r[0],flag=i=>{const v=(a[1]||'').toLowerCase();return v==='on'||v==='1'?1:v==='off'||v==='0'?0:(r[i]?0:1)};
  if(cmd==='kick'){adminOp(null,{id,op:'kick'});return'Kicked '+r[1]+'.'}
  if(cmd==='pirate'){if(!r[2])return r[1]+' is a bot.';const v=flag(9);adminOp(null,{id,op:'pirate',v});return r[1]+' pirate: '+(v?'ON':'OFF')}
  if(r[3]===2)return r[1]+' is only spectating, no sheep this round.';
  if(cmd==='kill'||cmd==='revive'){if(state!=='play')return'Only works while a round is running.';adminOp(null,{id,op:cmd});return(cmd==='kill'?'Tipped ':'Revived ')+r[1]+'.'}
  if(cmd==='tp'){adminOp(null,{id,op:'tp'});return r[1]+' sent to the centre.'}
  if(cmd==='god'||cmd==='freeze'||cmd==='big'){const v=flag(cmd==='god'?8:cmd==='freeze'?6:10);adminOp(null,{id,op:'set',k:cmd==='freeze'?'frz':cmd==='big'?'heavy':'god',v});return r[1]+' '+cmd+': '+(v?'ON':'OFF')}
  if(cmd==='speed'){const v=+a[1];if(!(v>0))return'Usage: speed <who> <0.2-3>';adminOp(null,{id,op:'set',k:'spd',v});return r[1]+' speed x'+cl(v,.2,3)}
  if(cmd==='give'){const w=(a[1]||'nitro').toLowerCase(),k={nitro:1,1:1,gun:2,2:2,rpg:3,3:3}[w];if(!k)return'Items: nitro, gun, rpg.';adminOp(null,{id,op:'give',k});return'Gave '+r[1]+' a '+ITEMS[k]+'.'}
}
const SOCK=process.env.ADMIN_SOCK||path.join(DIR,'.admin.sock');
try{fs.unlinkSync(SOCK)}catch(e){}
const asrv=net.createServer(s=>{let b='';s.on('error',()=>{});
  s.on('data',d=>{b+=d;if(b.length>4096)return s.destroy();const i=b.indexOf('\n');if(i<0)return;
    let out;try{out=consoleCmd(b.slice(0,i))}catch(e){out='Error: '+e.message}s.end((out||'')+'\n')})});
asrv.on('error',e=>console.error('Admin console socket unavailable ('+e.message+'). The in-game panel still works.'));
asrv.listen(SOCK,()=>{try{fs.chmodSync(SOCK,0o600)}catch(e){}});
const bye=()=>{try{fs.unlinkSync(SOCK)}catch(e){}};process.on('exit',bye);['SIGINT','SIGTERM'].forEach(g=>process.on(g,()=>process.exit(0)));
if(process.stdin.isTTY){const rl=readline.createInterface({input:process.stdin});rl.on('line',l=>{const o=consoleCmd(l);if(o)console.log(o)})}

// ---------- round flow ----------
function zoneNow(){const e=ROUND-roundT;if(e<=ZONE_T0)return R;return R-(R-ZONE_MIN)*Math.min(1,(e-ZONE_T0)/(ZONE_T1-ZONE_T0))}
function endRound(msg,win){
  state='over';stT=OVER;bcast({t:'e',m:msg,big:1});
  if(win&&win.human&&win.c)win.c.wins++;
  const l=[...sheep].sort((a,b)=>((+a.dead)-(+b.dead))||((a.dT||0)-(b.dT||0)));          // alive first, then whoever lasted longest
  bcast({t:'end',w:win?win.name:'',l:l.slice(0,8).map(s=>[s.name,s.k,s.human?1:0,s.dead?0:1])});
}
function tick(){
  const now=Date.now();
  if(tn%15===0)adminPush();
  for(const c of clients){if(!c.ready)continue;
    let n=c.q.length>3?2:1;while(n--&&c.q.length){const i=c.q.shift();c.in=i;c.ack=i.q}   // one input per tick, catch up if backed up
    if(now-c.lastIn>400)c.in={f:0,s:0,b:0,q:c.ack}}                                   // tab hidden / lagging out: let go of the keys
  const play=state==='play';
  W.lock=!play;                                                                            // chests only open during the round
  if(play)zr=zoneNow();
  for(let i=0;i<W.chests.length;i++){const c=W.chests[i];if(c[2]&&(c[3]-=DT)<=0){c[2]=0;c[3]=0;bcast({t:'k',i,o:0})}}
  if(play)for(const s of sheep)if(!s.dead&&!s.human)ai(s);
  for(const s of sheep)move(s,play);
  collide();projStep();
  drones=drones.filter(d=>clients.has(d.c));drones.forEach(droneStep);
  drones=drones.filter(d=>{if(d.boom)explode(d);return !d.boom});
  if(state==='count'){if((stT-=DT)<=0){state='play';bcast({t:'e',m:'GO!',big:1})}}
  else if(state==='play'){
    roundT-=DT;
    if(!stormMsg&&ROUND-roundT>=ZONE_T0){stormMsg=true;bcast({t:'e',m:'THE STORM IS CLOSING IN',big:1})}
    const al=sheep.filter(s=>!s.dead),ah=al.filter(s=>s.human);
    if(!ah.length)endRound('Round over',null);
    else if(sheep.length>1&&al.length<=1)endRound(ah[0].name+' wins!',ah[0]);
    else if(roundT<=0)endRound("Time's up!",null);
  }else if(state==='over'&&(stT-=DT)<=0)startRound();
}
function snap(){
  const al=sheep.filter(s=>!s.dead);
  const o={t:'s',st:state,c:Math.ceil(state==='play'?roundT:stT),n:al.length,zr:r2(zr),
    s:al.map(s=>[s.id,r2(s.x),r2(s.z),r3(s.yaw),r3(s.tx),r3(s.tz),r2(s.vx),r2(s.vz),r2(s.run),r1(s.nitro),r1(Math.min(99,s.iron)),r1(Math.min(99,s.heavy)),r2(s.spd),s.frz?1:0,r1(s.stT)]),
    d:drones.map(d=>[d.id,r2(d.x),r2(d.y),r2(d.z),r3(d.yaw)]),
    m:mines.map(m=>[m.id,r2(m.x),r2(m.z),m.arm>0?0:1]),
    p:projs.map(p=>[p.id,r2(p.x),r2(p.z),p.k,r3(p.yaw)])};
  for(const c of clients)if(c.ready){o.a=c.ack;send(c,o)}
}
let acc=0,lt=Date.now();
setInterval(()=>{                                               // fixed 60 Hz sim, 30 Hz snapshots
  const n=Date.now();acc=Math.min(acc+(n-lt)/1000,.25);lt=n;
  if(!ready().length){state='idle';sheep=[];drones=[];mines=[];projs=[];acc=0;return}
  if(state==='idle')startRound();
  while(acc>=DT){acc-=DT;tick();if(++tn%2===0)snap()}
},8);

srv.listen(PORT,'0.0.0.0',()=>{
  console.log('CrazyCatToll3D server on port '+PORT+'\n  Local:    http://localhost:'+PORT+'\n  Admin:    node admin.js   (type help)');
  for(const l of Object.values(os.networkInterfaces()))for(const i of l)if(i.family==='IPv4'&&!i.internal)console.log('  Network:  http://'+i.address+':'+PORT);
});
