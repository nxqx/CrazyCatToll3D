// Shared by server.js (require) and index.html (<script>): vehicle physics, skins, ramps, backrooms walls.
// Same code on both sides = client prediction matches the server, so it feels instant even at higher ping.
(function(){
const OPEN_V=30/3.6,           // chests open when hit head-on at 30 km/h or more (m/s)
  DT=1/60,R=220,               // physics step, default arena radius (m) (snow / night). Backrooms is 10 km wide.
  VMAX=21.3,                   // sheep top-speed setting (m/s): ~74 km/h after ~5 s of holding W
  CREEP=0.0046,                // after that: +1 km/h per 60 s
  PHYS=1.1,                    // hit / knockback strength (was 1.0 while testing guns + RPG)
  GRAV=20,BC=11,BH=4.2;        // gravity, backrooms cell size (m) = corridor width, backrooms wall height (m)
const cl=(v,a,b)=>Math.max(a,Math.min(b,v)),nrm=a=>Math.atan2(Math.sin(a),Math.cos(a));
function segPt(x,z,f){const ex=f[2]-f[0],ez=f[3]-f[1],t=cl(((x-f[0])*ex+(z-f[1])*ez)/(ex*ex+ez*ez),0,1);return[f[0]+ex*t,f[1]+ez*t]}

// ---------- skins. t: 0 sheep, 1 gokart, 2 car.  res = resistance to tipping (higher = harder), r = hit radius, m = mass ----------
const SKINS=[
  {id:'white',n:'WHITE SHEEP',t:0,spd:1,acc:1,brk:1,res:.6,r:1.1,m:1},
  {id:'black',n:'BLACK SHEEP',t:0,spd:1,acc:1,brk:1,res:.6,r:1.1,m:1},
  {id:'gold', n:'GOLD SHEEP', t:0,spd:1,acc:1,brk:1,res:.6,r:1.1,m:1},
  {id:'kart', n:'GOKART',     t:1,spd:1.5,acc:2,brk:3,res:.72,r:1.3,m:1.3,idle:2200,red:13500,fire:1,vmax:160,ng:3},
  {id:'rc',   n:'RACECAR',    t:2,spd:2.4,acc:2.1,brk:3.3,res:.75,r:1.5,m:1.7,idle:4200,red:15500,fire:5,vmax:400,ng:6},   // open-wheel V10, faster than the 599
  {id:'f599', n:'599XX EVO',  t:2,spd:2,acc:1.7,brk:2.8,res:.7,r:1.5,m:2,idle:1000,red:9000,fire:6,vmax:340,ng:6}];          // V12
const GT=[0,.25,.4,.55,.7,.85,1],GA=[0,1.45,1.25,1.08,.93,.8,.7];   // car gears: top speed share, pull
const GTK=[0,.45,.75,1],GAK=[0,1.4,1.12,.9];                       // gokart: 3 gears
const skOf=s=>SKINS[s.sk|0]||SKINS[0];
const gears=K=>K.t===1?{n:3,T:GTK,A:GAK}:{n:6,T:GT,A:GA};
const tipK=s=>(1-skOf(s).res)/.4;                                 // sheep = 1, car = .75, gokart = .7
function autoGear(s){const K=skOf(s),G=gears(K),v=Math.hypot(s.vx,s.vz),top=VMAX*K.spd*(s.spd||1)*(s.mspd||1);
  for(let g=1;g<G.n;g++)if(v<top*G.T[g]*.9)return g;return G.n}
// clutch in: the engine revs freely with the throttle
function rpmOf(s,g,thr,clutch){const K=skOf(s);if(!K.t)return 0;const G=gears(K),v=Math.hypot(s.vx,s.vz),top=VMAX*K.spd*(s.spd||1)*(s.mspd||1);
  if(clutch)return K.idle+(K.red-K.idle)*cl(thr||0,0,1)*.97;
  const gg=g===undefined?1:g|0;
  return K.idle+(K.red-K.idle)*cl(v/(top*(gg<=0?REV:G.T[cl(gg,1,G.n)])),0,1.03)}
const REV=.22;                                                     // reverse gear: top speed share

// s: {x,z,yaw,vx,vz,run,tx,tz,nitro,spd,frz,sk,mspd,macc,hold,air}   i: {f:-1..1, s:-1..1, b:0|1, g:0..6, c:0|1}
// f=W/S, s=D/A, b=Space handbrake, g=gear (0 = R, cars 1-6, gokart 1-3), c=clutch (no drive while held)
// vehicles: W drives (backwards in R), S only brakes. Sheep: S still walks backwards.
function drive(s,i,dt){
  const K=skOf(s),veh=K.t>0,car=K.t===2,fx=Math.sin(s.yaw),fz=Math.cos(s.yaw),lx=fz,lz=-fx;
  const hold=(s.hold||0)>0,frz=!!s.frz||hold;
  s.hold=Math.max(0,(s.hold||0)-dt);
  if(frz)i={f:0,s:hold?0:i.s,b:0,g:i.g,c:i.c};
  s.nitro=Math.max(0,(s.nitro||0)-dt);
  if(s.air){s.yaw-=i.s*.5*dt;s.x+=s.vx*dt;s.z+=s.vz*dt;s.run=Math.max(0,s.run-.3*dt);return}   // flying off a ramp: no grip
  const m=Math.hypot(s.tx,s.tz),ctl=Math.max(0,1-m/.8),hb=!!i.b&&ctl>.3;
  let vf=s.vx*fx+s.vz*fz,vl=s.vx*lx+s.vz*lz;
  const nk=s.nitro>0?1.3:1,ms=(s.spd||1)*(s.mspd||1)*K.spd,ma=K.acc*(s.macc||1);
  let cap;
  const clutch=veh&&!!i.c;
  if(i.f>0&&ctl>.5&&!clutch)s.run+=dt*(veh?1:ma);else s.run=Math.max(0,s.run-(hb?.6:i.f<0?3:.7)*dt);
  let g=1;
  if(veh){                                                                 // manual gearbox: every gear has its own top speed and pull
    const G=gears(K);g=cl(i.g===undefined?1:i.g|0,0,G.n);s.gear=g;
    if(g===0){cap=VMAX*ms*REV;                                             // R: W drives backwards
      if(i.f>0&&!clutch)vf-=Math.min(7*ma,Math.max(0,cap+vf)*6)*ctl*(hb?.8:1)*dt;
      if(vf<-cap-1.5&&!clutch)vf+=(-cap-vf)*.5*dt}                         // too fast backwards: engine holds it back
    else{cap=VMAX*ms*G.T[g]*nk;
      if(i.f>0&&!clutch){const r=Math.max(0,vf)/Math.max(1,cap),tq=r<.3?.45+r*1.83:1;
        vf+=Math.min(9*nk*ma*G.A[g]*tq,Math.max(0,cap-vf)*6)*ctl*(hb?.8:1)*dt}}
    if(clutch)cap=Math.max(cap,vf);                                        // clutch in: no engine braking, just roll
  }else{
    const u=Math.min(1,s.run/3);cap=(VMAX*u*u*(3-2*u)+CREEP*Math.max(0,s.run-3))*nk*ms;
    if(i.f>0)vf+=Math.min(9*nk*ma,Math.max(0,cap-vf)*6)*ctl*(hb?.8:1)*dt}
  if(i.f<0){if(veh)vf=vf>0?Math.max(0,vf-12*K.brk*dt):Math.min(0,vf+12*K.brk*dt);   // vehicles: S only brakes (reverse is a gear)
    else vf=vf>0?vf-12*K.brk*dt:Math.max(-12,vf-8*Math.min(ma,1.5)*dt)}
  if(vf>cap+1.5&&i.f>=0)vf-=(vf-cap)*(veh?.5:.9)*dt;                      // boosts fade / engine braking after a downshift
  vf-=vf*(hb?.2:.22)*dt;
  if(frz){vf-=vf*6*dt;vl-=vl*6*dt}
  s.sl=hb?1:Math.max(0,(s.sl||0)-.55*dt);
  vl-=vl*Math.min(1,(hb?.35:6-5*s.sl)*dt);
  const sp=Math.hypot(vf,vl);
  s.yaw-=i.s*(1.5+s.sl)*Math.min(1,.2+sp/5)*ctl*(vf<-.5?-1:1)*(veh?1/(1+sp/(car?30:45)):1)*dt;
  s.vx=fx*vf+lx*vl;s.vz=fz*vf+lz*vl;
  s.x+=s.vx*dt;s.z+=s.vz*dt;
}
// ground effects. W.zones=[x,z,r,type] (1 ice = no grip), W.pads=[x,z,yaw] (boost pads)
function terrain(a,W,dt){
  if(a.air)return;
  if(W.zones)for(const z of W.zones){const dx=a.x-z[0],dz=a.z-z[1];
    if(dx*dx+dz*dz<z[2]*z[2])a.sl=Math.max(a.sl||0,.95)}
  if(W.pads)for(const p of W.pads){const dx=a.x-p[0],dz=a.z-p[1];
    if(dx*dx+dz*dz<9){const fx=Math.sin(p[2]),fz=Math.cos(p[2]);
      if(a.vx*fx+a.vz*fz<28){a.vx+=fx*65*dt;a.vz+=fz*65*dt}
      a.run=Math.max(a.run,3)}}
}
// ---------- ramps: W.ramps=[x,z,yaw,len,width,height], rising along yaw ----------
function gh(W,x,z){let h=0;if(W.ramps)for(const q of W.ramps){const dx=x-q[0],dz=z-q[1],c=Math.cos(q[2]),s=Math.sin(q[2]),u=dx*s+dz*c,v=dx*c-dz*s,L=q[3]/2;
  if(u>-L&&u<L&&Math.abs(v)<q[4]/2){const k=q[5]*(u+L)/q[3];if(k>h)h=k}}return h}
function vert(s,W,dt){
  const g=gh(W,s.x,s.z),y=s.y||0;
  if(!s.air){if(g<y-.1&&(s.lvy||0)>1){s.air=1;s.vy=s.lvy}else{s.lvy=Math.max(0,(g-y)/dt);s.y=g}}
  if(s.air){s.vy-=GRAV*dt;s.y+=s.vy*dt;if(W.ceil&&s.y>W.ceil){s.y=W.ceil;if(s.vy>0)s.vy=0}
    if(s.y<=g){s.land=-s.vy;s.y=g;s.air=0;s.vy=0;s.lvy=0}}
}
function bounce(a,nx,nz){const vn=a.vx*nx+a.vz*nz;if(vn<0){if(vn<-4)a.run*=.5;a.vx-=1.25*vn*nx;a.vz-=1.25*vn*nz}}
function rampCol(a,W,r){for(const q of W.ramps){const dx=a.x-q[0],dz=a.z-q[1],c=Math.cos(q[2]),s=Math.sin(q[2]);let u=dx*s+dz*c,v=dx*c-dz*s;const L=q[3]/2,w=q[4]/2;
  if(u<-L||u>L+r||Math.abs(v)>w+r)continue;
  if(q[5]*(cl(u,-L,L)+L)/q[3]<(a.y||0)+.6)continue;                      // low end / already on top: drive over it
  let nu=0,nv=0;if(w+r-Math.abs(v)<L+r-u){nv=v<0?-1:1;v=nv*(w+r)}else{nu=1;u=L+r}
  a.x=q[0]+u*s+v*c;a.z=q[1]+u*c-v*s;bounce(a,nu*s+nv*c,nu*c-nv*s)}}
// ---------- backrooms: endless office maze, generated from a hash so server and every client agree without sending it ----------
function h3(a,b,c,sd){let h=(a|0)*374761393+(b|0)*668265263+(c|0)*1274126177+(sd|0)*2246822519;
  h=(h^(h>>>13))>>>0;h=Math.imul(h,1274126177);h=(h^(h>>>16))>>>0;return h/4294967296}
const bkey=(ix,iz,d)=>((ix+4096)*8192+(iz+4096))*2+d;
function prep(W){W.lim=Math.ceil(W.R/BC);if(!(W.bk instanceof Set))W.bk=new Set(W.bk||[]);if(W.fences)W.fences.forEach(f=>{if(f[4]===undefined)f[4]=0});return W}
// edge d=0: from (ix,iz) to (ix+1,iz)   d=1: from (ix,iz) to (ix,iz+1)   returns 0 none, 1 wall, 2 outer wall (unbreakable)
function bwall(W,ix,iz,d){
  const L=W.lim,S=W.seed|0;
  if(d===0){if(ix<-L||ix>=L||iz<-L||iz>L)return 0;if(iz===-L||iz===L)return 2;if(ix>=-2&&ix<2&&iz>-2&&iz<2)return 0}
  else{if(iz<-L||iz>=L||ix<-L||ix>L)return 0;if(ix===-L||ix===L)return 2;if(iz>=-2&&iz<2&&ix>-2&&ix<2)return 0}
  if(W.bk.size&&W.bk.has(bkey(ix,iz,d)))return 0;
  if(d===0)return h3(Math.floor(ix/5),iz,0,S)<.34&&h3(ix,iz,1,S)>.2?1:0;            // long walls with doorways
  return h3(ix,Math.floor(iz/5),2,S)<.34&&h3(ix,iz,3,S)>.2?1:0}
// wall / fence segments near (x,z): [x1,z1,x2,z2,dead | ix,iz,d,kind]
function segs(W,x,z,rad){
  if(!W.br)return W.fences;
  const o=[],x0=Math.floor((x-rad)/BC),x1=Math.floor((x+rad)/BC),z0=Math.floor((z-rad)/BC),z1=Math.floor((z+rad)/BC);
  for(let ix=x0;ix<=x1+1;ix++)for(let iz=z0;iz<=z1+1;iz++){let k;
    if(ix<=x1&&(k=bwall(W,ix,iz,0)))o.push([ix*BC,iz*BC,(ix+1)*BC,iz*BC,0,ix,iz,0,k]);
    if(iz<=z1&&(k=bwall(W,ix,iz,1)))o.push([ix*BC,iz*BC,ix*BC,(iz+1)*BC,0,ix,iz,1,k])}
  return o}
function collideStatic(a,W){
  const r=skOf(a).r,y=a.y||0;
  if(W.ramps)rampCol(a,W,r);
  for(const f of segs(W,a.x,a.z,r+1)){if(f[4]||(!W.br&&y>1.25))continue;     // jump over fences
    const p=segPt(a.x,a.z,f),dx=a.x-p[0],dz=a.z-p[1],d=Math.hypot(dx,dz),m=r+(W.br?.15:.2);
    if(d<m&&d>.001){const nx=dx/d,nz=dz/d;a.x=p[0]+nx*m;a.z=p[1]+nz*m;bounce(a,nx,nz)}}
  if(W.chests&&y<1)for(let i=0;i<W.chests.length;i++){const c=W.chests[i];if(c[2])continue;          // c=[x,z,open,respawnTimer]
    const dx=a.x-c[0],dz=a.z-c[1],d=Math.hypot(dx,dz),m=r+1.1;
    if(d<m&&d>.001){const nx=dx/d,nz=dz/d;
      if(!W.lock&&-(a.vx*nx+a.vz*nz)>=OPEN_V){c[2]=1;a.opened=i}
      else{a.x=c[0]+nx*m;a.z=c[1]+nz*m;bounce(a,nx,nz)}}}
  if(W.br){const L=W.lim*BC-r-.2;
    if(a.x>L){a.x=L;bounce(a,-1,0)}else if(a.x<-L){a.x=-L;bounce(a,1,0)}
    if(a.z>L){a.z=L;bounce(a,0,-1)}else if(a.z<-L){a.z=-L;bounce(a,0,1)}}
  else{const AR=W.R||R,d=Math.hypot(a.x,a.z);
    if(d>AR-r){const nx=-a.x/d,nz=-a.z/d;a.x=-nx*(AR-r);a.z=-nz*(AR-r);bounce(a,nx,nz)}}
}
const api={OPEN_V,DT,R,VMAX,PHYS,GRAV,BC,BH,SKINS,GT,GA,GTK,GAK,REV,gears,cl,nrm,segPt,skOf,tipK,autoGear,rpmOf,drive,terrain,gh,vert,collideStatic,h3,bkey,prep,bwall,segs};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.SH=api;
})();
