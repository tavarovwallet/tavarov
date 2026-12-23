import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { newDB } from '../audit/payment-db.mjs';
import * as store from '../functions/api/_payment-store.js';
import { onRequestGet } from '../functions/api/status.js';

const env={PAYMENTS_DB:newDB()};
const winners=await Promise.all(Array.from({length:16},(_,i)=>store.claimOrder(env,'order',null,'h'+i,5000)));
assert.equal(winners.filter(Boolean).length,1);
const current=await store.orderRecord(env,'order');
await store.markPaid(env,'order',current.h);
assert.equal(await store.claimOrder(env,'order',current.h,'new',5100),false);
for (let i=0;i<510;i++) await store.schedule(env,'retry',String(i),10);
const job=async e=>{if(e.id==='0') throw new Error('RPC unavailable'); return null;};
assert.deepEqual(await store.runJobs(env,'retry',10,510,job),{checked:510,failed:1});
assert.equal((await store.take(env,'retry',11,1)).length,0);
const [old]=await store.take(env,'retry',71,1);
const [fresh]=await store.take(env,'retry',200,1);
await store.finish(env,old);
assert.equal(env.PAYMENTS_DB.sql.prepare('SELECT count(*) AS n FROM pay_jobs').get().n,1);
await store.finish(env,fresh);
await store.advance(env,'base',100);
await store.advance(env,'base',90);
assert.deepEqual(await store.scanWindow(env,'base',1500,400),{from:101,to:501,next:101});
assert.deepEqual(await store.scanWindow(env,'base',450,400),{from:50,to:450,next:101});

const html=readFileSync(new URL('../www/index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('function statusApi()'),html.indexOf('function cancelTicket()'));
const receipt=[], pill={};
let reply={paid:false};
const t={network:'bnb',code:'bnb',currency:'USDT',amountStr:'1',invoice:'one',
  merchants:{evm:'merchant'},baseline:1,ownBaseline:null};
const ctx=vm.createContext({
  ticketInfo:t,ticketInvoice:'one',IS_NATIVE:false,URLSearchParams,lang:'ru',
  withTimeout:x=>x,fetch:async url=>({ok:true,json:async()=>reply}),
  getBalances:async()=>({USDT:100}),document:{getElementById:()=>pill},
  t:x=>x,clearInterval(){},ticketPollTimer:null,chargeState:null,clearTillAmount(){},
  ethers:{utils:{formatUnits:(n,d)=>String(Number(n)/10**d)}},histNote:r=>receipt.push(r),
  refreshBalances(){},loadHistory(){},showGlobalError(e){throw new Error(e)}
});
vm.runInContext(source,ctx);
await ctx.pollForPayment();
assert.match(pill.textContent,/вручную/);
assert.equal(receipt.length,0);
reply={paid:true,direct:true,source:'sale'};
await ctx.pollForPayment();
assert.equal(t.settled,undefined);
reply={paid:true,source:'sale',tx:'transaction',currency:'USDT',toMerchant:'1000000',fee:'0',decimals:6};
await Promise.all([ctx.pollForPayment(),ctx.pollForPayment()]);
await ctx.pollForPayment();
assert.equal(receipt.length,1);
assert.equal(receipt[0].fee,'0');
assert.equal(receipt[0].amt,'1');
ctx.ticketInfo={...t,settled:false,invoice:'next'};
ctx.ticketInvoice='next';
ctx.fetch=async()=>{ctx.ticketInfo=null;return {ok:true,json:async()=>reply};};
await ctx.pollForPayment();
assert.equal(receipt.length,1);
const cors=await onRequestGet({env:{},request:new Request('https://wallet.tavarov.com/api/status',{headers:{Origin:'https://localhost'}})});
assert.equal(cors.headers.get('access-control-allow-origin'),'https://localhost');
console.log('Passed: order reservations, lease recovery, 510 jobs, delayed blocks, till matching, zero fee, stale replies and app CORS');
for(const origin of ['https://tavarov.com','https://www.tavarov.com','https://example.com']){
  const result=await onRequestGet({env:{},request:new Request('https://wallet.tavarov.com/api/status',{headers:{Origin:origin}})});
  assert.equal(result.headers.get('access-control-allow-origin'),origin==='https://example.com'?null:origin);
}
