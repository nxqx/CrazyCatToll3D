#!/usr/bin/env node
// Admin console for the running CrazyCatToll3D server (run it on the same machine).
//   node admin.js            interactive  (type help)
//   node admin.js list       run one command and exit
'use strict';
const net=require('net'),path=require('path'),readline=require('readline');
const SOCK=process.env.ADMIN_SOCK||path.join(__dirname,'.admin.sock');
function run(cmd){return new Promise(res=>{
  const c=net.connect(SOCK);let out='';
  c.on('connect',()=>c.write(cmd+'\n'));c.on('data',d=>out+=d);c.on('end',()=>res(out.trimEnd()));
  c.on('error',e=>res(e.code==='ENOENT'||e.code==='ECONNREFUSED'?'Server is not running (nothing at '+SOCK+').':'Error: '+e.message))})}
const args=process.argv.slice(2);
if(args.length)run(args.join(' ')).then(o=>{console.log(o)});
else{
  const rl=readline.createInterface({input:process.stdin,output:process.stdout,prompt:'admin> '});
  console.log('CrazyCatToll3D admin console. Type help, or exit to leave.');rl.prompt();
  rl.on('line',async l=>{l=l.trim();if(/^(exit|quit)$/i.test(l))return rl.close();if(l)console.log(await run(l));rl.prompt()});
  rl.on('close',()=>process.exit(0));
}
