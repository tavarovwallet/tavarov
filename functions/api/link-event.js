import { overLimit } from './_limit.js';
import { statsStart } from './_admin-events.js';

// UX signals only. They never change invoices or verified settlement totals.
export async function onRequestPost({request,env}){
  const wallet='https://wallet.tavarov.com';
  const origin=request.headers.get('Origin');
  const seller=origin==='https://tavarov.com'||origin==='https://www.tavarov.com';
  if(new URL(request.url).origin!==wallet||(!seller&&origin!==wallet))return new Response(null,{status:403});
  const reply=status=>new Response(null,{status,headers:{'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store','Vary':'Origin'}});
  if(!request.body||Number(request.headers.get('content-length'))>64)return reply(400);
  if(await overLimit(request,env,'link-event',80,60))return reply(429);
  const reader=request.body.getReader();
  let body='';
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(body.length+value.length>64){await reader.cancel();return reply(400);}
    body+=String.fromCharCode(...value);
  }
  const match=/^([a-z_]+):([a-f0-9]{32})$/.exec(body);
  const allowed=seller?['view','start','created','copied']:['opened','wallet','success_screen'];
  if(!match||!allowed.includes(match[1]))return reply(400);
  const now=Math.floor(Date.now()/1000);
  const start=statsStart(env);
  if(env.ADMIN_STATS&&start!==null&&now>=start){
    await env.ADMIN_STATS.prepare('INSERT OR IGNORE INTO link_events(kind,token,occurred) VALUES(?,?,?)')
      .bind(match[1],match[2],now).run();
  }
  return reply(204);
}
