/* The quantum check (tavarov.com/quantum), offline: every network is played
   here by a stub, so the answers are known in advance. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const read=f=>fs.readFileSync(new URL('../site/'+f,import.meta.url),'utf8');
let calls=[],answer=()=>{throw Error('no answer')};
const ctx=vm.createContext({crypto:webcrypto,AbortSignal,URL,console,
 fetch:async(url,o={})=>{calls.push(url+' '+(o.body||''));const r=answer(url,o.body?JSON.parse(o.body):null);return r&&r.status?{ok:false,status:r.status}:{ok:true,status:200,json:async()=>r}}});
vm.runInContext(read('quantum.js'),ctx);vm.runInContext(read('quantum-words.js'),ctx);
const Q=vm.runInContext('QuantumCheck',ctx),W=vm.runInContext('QUANTUM_WORDS',ctx);
const kind=async s=>(await Q.detect(s)).kind;
let n=0;const is=(a,b,what)=>{assert.deepEqual(JSON.parse(JSON.stringify(a,(k,v)=>typeof v==='bigint'?v+'n':v)),b,what);n++};

// ---- what must never leave the page
const hex='4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318';
for(const s of ['abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
 '1. apple 2. bear 3. cat 4. dog 5. egg 6. fox','abandon,ability,able,about,above,absent','яблоко река стол окно небо лес',
 hex,hex.toUpperCase(),hex+hex,'0x'+hex+hex,'ed25519-priv-0x'+hex,'5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ','KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
 '4wBqpZM9xaSheZzJSMawUKKwhdpChKbZ5eu5ky4Vigw7bLHzGfKPvYLjBDjPKbvhZQ1bdAyfZ3zLqUDnW7TfJgAq','['+Array.from({length:64},(_,i)=>i*3%256)+']',
 'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi'])
 is(await kind(s),'secret',s.slice(0,24));
is(await kind('  '+hex+'\n'),'secret','spaces around a key');
is(await kind('0x'+hex),'ask','0x and 64 characters: ask first');
is(calls,[],'recognising never asks a network');

// ---- addresses
const V='0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
for(const [s,k] of [[V,'evm'],['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq','btc'],['BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ','btc'],
 ['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa','btc'],['3FZbgi29cpjq2GjdwV8eyHuJJnkLtktZc5','btc'],['bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr','taproot'],
 ['TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t','tron'],['9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM','solana'],['',"empty"],['vitalik.eth','name'],['@someone','name'],
 ['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdx','bad'],['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb','bad'],['TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u','bad'],['0x123','bad'],['hello there','bad']])
 is(await kind(s),k,s);
is((await Q.detect('0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f764')).address,'0x0d8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f764','a dropped leading zero is put back');
// on the curve: a wallet; off the curve: an address that a program owns
is(Q.onCurve(Q.unbase58('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM')),true,'wallet');
{let off=0;for(let i=0;i<60;i++){const b=webcrypto.getRandomValues(new Uint8Array(32));if(!Q.onCurve(b))off++}assert.ok(off>12&&off<48,'about half of random bytes are off the curve: '+off);n++}

// ---- EVM: eight networks, one address
const evm=async(map,code='0x')=>{calls=[];answer=(url,b)=>{const m=Object.keys(map).find(k=>url.includes(k));const v=m===undefined?0:map[m];
  if(b.method==='eth_getCode')return code===null?{status:503}:{result:code};if(v==='down')return {status:503};if(v==='odd')return {result:'zero'};if(v==='rpc-error')return {error:{code:-1}};return {result:'0x'+v.toString(16)}};
 return Q.check({kind:'evm',address:V.toLowerCase()})};
is((await evm({})).verdict,'hidden','nothing sent anywhere');
is((await evm({})).rows.length,8,'eight networks');
is((await evm({'ethereum':5,'base':2})).verdict,'open','sent somewhere');is((await evm({'ethereum':5,'base':2})).sent,'7n','and how many');
for(const bad of ['down','odd','rpc-error']){const r=await evm({'xlayer':bad});is([r.verdict,r.silent],['unknown',['X Layer']],'a silent network means no verdict: '+bad)}
is((await evm({'xlayer':'down','ethereum':1})).verdict,'open','one sent transaction is enough, whoever is silent');
is((await evm({'ethereum-rpc':'down'})).verdict,'hidden','the second node answers for the first');
is((await evm({'ethereum':1},'0x6080604052')).verdict,'contract','a contract is not a wallet');
is((await evm({'ethereum':3},'0xef0100'+'ab'.repeat(20))).verdict,'open','a wallet with EIP-7702 is a wallet');
is((await evm({'ethereum':3},null)).verdict,'unknown','contract or wallet is not known: no verdict');

// ---- Bitcoin, TRON, Aptos, Solana
const btc=async(a,b,adr='bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')=>{calls=[];answer=()=>a==='down'?{status:429}:{chain_stats:{spent_txo_count:a},mempool_stats:{spent_txo_count:b}};return Q.check({kind:'btc',address:adr})};
is((await btc(0,0)).verdict,'hidden');is((await btc(1,0)).verdict,'open');is((await btc(0,1)).verdict,'open','a payment still on its way counts');is((await btc('down')).verdict,'unknown');is((await btc('1',0)).verdict,'unknown','an odd answer');
is((await btc(0,0,'1BoatSLRHtKNngkdXEeobR76b53LETtpyT')).old,true,'old address: a word of caution');
{const r=await btc(0,0,'1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa');is([r.verdict,r.early],['always',true],'Satoshi');is(calls,[],'known without asking')}
const tron=async(acc,grid)=>{answer=url=>url.includes('/wallet/')?acc:grid;return (await Q.check({kind:'tron',address:'TH2f18WjXpquy5NuS4cUV2Yh79JJbHvzWY'})).verdict};
is(await tron({},{success:true,data:[]}),'hidden');is(await tron({latest_opration_time:1},{success:true,data:[]}),'open');is(await tron({create_time:1},{success:true,data:[{}]}),'open','the second opinion counts');
is(await tron({type:'Contract'},{}),'contract');is(await tron({create_time:1},{status:429}),'hidden','TronGrid may be busy, the node has answered');is(await tron({status:503},{}),'unknown');
const APT='0x'+'ab'.repeat(32),NEW='0x'+'cd'.repeat(32),ED={type:'ed25519_signature'},SLH={type:'single_sender',public_key:{type:'slh_dsa__sha2_128s'}},CALL='0x1::account::rotate_authentication_key_call';
const apt=async(seq,{any=[],key=APT,sig=ED,fn='0x1::aptos_account::transfer',good=true,idx=true,list=true}={})=>{calls=[];answer=url=>url.includes('graphql')?(idx?{data:{user_transactions:any}}:{status:429}):url.includes('/transactions')?(list?[{signature:sig,success:good,payload:{function:fn}}]:{status:503}):seq===null?{status:500}:{sequence_number:seq,authentication_key:key};return Q.check({kind:'aptos',address:APT})};
const aptv=async(...a)=>(await apt(...a)).verdict;
is(await aptv('0'),'hidden');is(await aptv('4'),'open');is(calls.length,1,'the key is the first one: one question is enough');is(await aptv('0',{any:[{version:5}]}),'open','orderless transactions leave the counter at zero');is(await aptv('0',{idx:false}),'unknown','indexer silent: no verdict');is(await aptv(null),'unknown');
is(await aptv('4',{key:NEW,sig:SLH}),'pq','on a post-quantum key');is(await aptv('4',{key:NEW}),'open','another ordinary key, already used');is(await aptv('4',{key:NEW,list:false}),'unknown','key changed, last transaction not known: no guess');
{const r=await apt('5',{key:NEW,fn:CALL});is([r.verdict,r.changed],['hidden',true],'the key was just changed: nobody has seen the new one')}
is(!!(await apt('5',{key:NEW,fn:CALL,good:false})).changed,false,'a failed change is not a change');is(await aptv('6',{sig:SLH,fn:CALL}),'open','back on the first key: it was shown long ago');
calls=[];is((await Q.check({kind:'solana',address:'x'})).verdict,'always');is((await Q.check({kind:'taproot',address:'x'})).verdict,'always');is((await Q.check({kind:'program',address:'x'})).verdict,'contract');is(calls,[],'Solana and bc1p need no network');

// ---- our own server is never asked, and the site's policy lets every node through
const csp=read('_headers').match(/connect-src ([^;]*)/)[1].split(' ');
for(const h of Q.hosts()){assert.ok(csp.includes(h),'not allowed by _headers: '+h);assert.ok(!/tavarov/.test(h));n++}
for(const line of read('_headers').split('\n'))assert.ok(line.length<2000,'Cloudflare cuts header lines at 2000 characters');

// ---- words, pictures, page
const shape=x=>Array.isArray(x)?x.map(shape):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,shape(v)]).sort(([a],[b])=>a<b?-1:1)):typeof x;
for(const l of Object.keys(W)){assert.deepEqual(shape(W[l]),shape(W.en),'same words in '+l);n++;
 for(const [k,w] of [['hidden','%n'],['unknown','%s']])assert.ok(W[l][k][1].includes(w),l+' '+k+' keeps '+w);
 assert.ok(W[l].sent.includes('%n')&&W[l].nets.includes('%n'),l)}
assert.equal(Object.keys(W).sort().join(),'en,es,id,pt,ru,tg,tr');
const page=read('quantum.html');
assert.ok(!/<input[^>]*\bname=/.test(page),'the field has no name: without scripts the form must send nothing');
for(const l of Object.keys(W))assert.ok(page.includes('value="'+l+'"'),'language in the menu: '+l);
for(const m of page.matchAll(/data-w="(\w+)"/g))assert.ok(typeof W.en[m[1]]==='string',m[1]);
const art=vm.createContext({module:{}});vm.runInContext(read('quantum-art.js'),art);const A=art.module.exports;
for(const [name,rows] of Object.entries({shut:A.boxArt.shut,open:A.boxArt.open,cat:A.catArt,key:A.keyArt})){assert.equal(new Set(rows.map(r=>r.length)).size,1,'even rows: '+name);for(const c of new Set(rows.join('')))assert.ok(c==='.'||A.catInk[c],'colour for '+c);n++}
assert.ok(read('sitemap.xml').includes('https://tavarov.com/quantum<'));assert.ok(fs.statSync(new URL('../site/social/quantum.jpg',import.meta.url)).size>20000);
console.log('Quantum check: '+n+' checks passed');
