import assert from 'node:assert/strict';
import { newDB } from '../audit/payment-db.mjs';
import { promoteByHash, promoteSolDonations, kAlert } from '../functions/api/donate.js';

const to='0x'+'11'.repeat(20), buyer='0x'+'22'.repeat(20);
const token='0x55d398326f99059fF775485246999027B3197955';
const word=x=>x.toString(16).replace(/^0x/,'').padStart(64,'0');
const sale='0x'+[to,10n**18n,buyer,0n,token].map(word).join('');
const kv=new Map([[kAlert('bnb',to),JSON.stringify({c:123,l:'en'})]]);
const env={TG_BOT_TOKEN:'test',PAYMENTS_DB:newDB(),TILL:{
  get:async k=>kv.get(k)??null,put:async(k,v)=>kv.set(k,v),delete:async k=>kv.delete(k)
}};
const db=env.PAYMENTS_DB.sql;
let attempts=0;
globalThis.fetch=async url=>{
  if (String(url).startsWith('https://api.telegram.org/')){
    attempts++;
    return attempts===1 ? Response.json({ok:false},{status:503}) : Response.json({ok:true});
  }
  return Response.json({result:sale});
};
const jobs=['a','b'].map(letter=>{
  const h='0x'+letter.repeat(64);
  kv.set('donh:'+h,'1');
  kv.set('donp:bnb:'+to+':'+h,JSON.stringify({h,n:letter,m:'Thanks',ts:Math.floor(Date.now()/1000)}));
  return h;
});
await Promise.all([...jobs,jobs[0]].map(h=>promoteByHash(env,'bnb',to,h)));
assert.equal(db.prepare('SELECT count(*) AS n FROM pay_donations').get().n,2);
assert.equal(attempts,2);
assert.equal(db.prepare("SELECT count(*) AS n FROM pay_jobs WHERE kind='alert'").get().n,1);
db.exec("UPDATE pay_jobs SET due=0 WHERE kind='alert'");
await promoteSolDonations(env);
await promoteSolDonations(env);
assert.equal(attempts,3);
assert.equal(db.prepare('SELECT count(*) AS n FROM pay_jobs').get().n,0);
console.log('Passed: concurrent donations, duplicate event and Telegram retry');
