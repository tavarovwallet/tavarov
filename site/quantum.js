'use strict';
/* "Can a quantum computer see your key?" — the check behind tavarov.com/quantum.

   What it answers: has the PUBLIC KEY of this address been shown yet? An
   address is only a hash of the key. The key itself goes on the blockchain
   with the first transaction the address sends, and stays there for good.
   Solana addresses and Bitcoin bc1p addresses carry the key in the open.

   Rules that must not be loosened:
   - "Hidden" only when every network on the list has answered. One silent
     network, and there is no verdict.
   - Anything that looks like a private key or a seed phrase is wiped from the
     field and never leaves the page. 0x + 64 characters can be an Aptos
     address or a private key: ask the person first, then send.
   - The address goes from the browser straight to public nodes, never to us,
     and never onto the picture. */
(function(root){
const EVM=[
 ['Ethereum','https://ethereum-rpc.publicnode.com','https://eth.drpc.org'],
 ['BNB Chain','https://bsc-rpc.publicnode.com','https://bsc-dataseed.binance.org','https://bsc-dataseed1.bnbchain.org'],
 ['Base','https://base-rpc.publicnode.com','https://mainnet.base.org'],
 ['X Layer','https://rpc.xlayer.tech','https://xlayer.drpc.org'],
 ['Polygon','https://polygon-bor-rpc.publicnode.com','https://polygon.drpc.org'],
 ['Arbitrum','https://arbitrum-one-rpc.publicnode.com','https://arb1.arbitrum.io/rpc'],
 ['Optimism','https://optimism-rpc.publicnode.com','https://mainnet.optimism.io'],
 ['Avalanche','https://avalanche-c-chain-rpc.publicnode.com','https://api.avax.network/ext/bc/C/rpc']
].map(([name,...urls])=>({name,urls}));
const BTC=['https://mempool.space/api','https://blockstream.info/api'];
const TRON=['https://tron-rpc.publicnode.com','https://api.trongrid.io','https://api.tronstack.io'];
const APTOS=['https://api.mainnet.aptoslabs.com/v1','https://fullnode.mainnet.aptoslabs.com/v1'];
/* Every host above must also be in connect-src of site/_headers (tests/quantum.test.mjs checks it). */
const hosts=()=>[...new Set([...EVM.flatMap(n=>n.urls),...BTC,...TRON,...APTOS].map(u=>new URL(u).origin))];

// ---------- what was pasted ----------
const B58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function unbase58(s){
 let n=0n;
 for(const ch of s){const i=B58.indexOf(ch);if(i<0)return null;n=n*58n+BigInt(i)}
 const out=[];while(n>0n){out.unshift(Number(n&255n));n>>=8n}
 for(const ch of s){if(ch!=='1')break;out.unshift(0)}
 return Uint8Array.from(out);
}
async function checked(bytes){ // Base58Check: the last four bytes are a checksum
 const sha=async b=>new Uint8Array(await root.crypto.subtle.digest('SHA-256',b));
 const sum=await sha(await sha(bytes.slice(0,-4)));
 return bytes.slice(-4).every((b,i)=>b===sum[i]);
}
function bech32(s){ // → {version, length} of a correct bc1… address, otherwise null
 if(s!==s.toLowerCase()&&s!==s.toUpperCase())return null;
 const low=s.toLowerCase(),set='qpzry9x8gf2tvdw0s3jn54khce6mua7l';
 const d=[...low.slice(3)].map(c=>set.indexOf(c));
 if(!low.startsWith('bc1')||d.length<8||d.includes(-1))return null;
 let c=1;
 for(const v of [3,3,0,2,3,...d]){const t=c>>>25;c=(c&0x1ffffff)<<5^v;[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3].forEach((g,i)=>{if(t>>>i&1)c^=g})}
 if((c>>>0)!==(d[0]?0x2bc830a3:1))return null;
 return {version:d[0],length:Math.floor((d.length-7)*5/8)};
}
/* Is there a private key behind these 32 bytes at all? A Solana wallet address
   is a point on the curve; the addresses that programs own are not. */
function onCurve(bytes){
 const p=2n**255n-19n,mod=x=>((x%p)+p)%p;
 const pow=(b,e)=>{let r=1n;for(b=mod(b);e>0n;e>>=1n,b=b*b%p)if(e&1n)r=r*b%p;return r};
 let y=0n;for(let i=31;i>=0;i--)y=y<<8n|BigInt(i===31?bytes[i]&127:bytes[i]);
 if(y>=p)return false;
 const yy=y*y%p,d=mod(-121665n*pow(121666n,p-2n));
 const xx=mod((yy-1n)*pow(d*yy+1n,p-2n));
 return xx===0n||pow(xx,(p-1n)/2n)===1n;
}
const short=h=>'0x'+h.slice(2).toLowerCase().padStart(64,'0');
async function detect(raw){
 const s=String(raw??'').trim();
 if(!s)return {kind:'empty'};
 // ---- secrets first: these must never be sent anywhere
 if(s.split(/[\s,;]+/).filter(w=>/\p{L}/u.test(w)).length>=6)return {kind:'secret'};   // a phrase, in any language
 if(/^[0-9a-f]{64}$/i.test(s)||/^[0-9a-f]{128}$/i.test(s)||/^0x[0-9a-f]{128}$/i.test(s))return {kind:'secret'};
 if(/^(ed25519|secp256k1)-priv-/i.test(s)||/^[xyzt]prv[1-9A-HJ-NP-Za-km-z]{20,}$/.test(s)||/^suiprivkey/i.test(s))return {kind:'secret'};
 if(/^\[\s*\d+(\s*,\s*\d+){31,}\s*\]?$/.test(s))return {kind:'secret'};          // Solana key as a list of numbers
 if(/^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(s))return {kind:'secret'};         // Bitcoin WIF
 if(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s))return {kind:'secret'};              // Solana key in base58
 // ---- addresses
 if(/^0x[0-9a-f]{40}$/i.test(s))return {kind:'evm',address:s.toLowerCase()};
 if(/^0x[0-9a-f]{60,64}$/i.test(s))return {kind:'ask',address:short(s)};         // Aptos address or a private key
 if(/^bc1/i.test(s)){const b=bech32(s);if(!b)return {kind:'bad'};
  if(b.version===0&&(b.length===20||b.length===32))return {kind:'btc',address:s.toLowerCase()};
  return b.version===1&&b.length===32?{kind:'taproot',address:s.toLowerCase()}:{kind:'bad'}}
 if(/^[1-9A-HJ-NP-Za-km-z]{26,44}$/.test(s)){const b=unbase58(s);
  if(b&&b.length===25&&await checked(b)){if(b[0]===0x41)return {kind:'tron',address:s};if(b[0]===0||b[0]===5)return {kind:'btc',address:s};return {kind:'bad'}}
  if(b&&b.length===32)return {kind:onCurve(b)?'solana':'program',address:s}}
 if(/^[^\s]+\.[a-z]{2,}$/i.test(s)||/^@/.test(s))return {kind:'name'};
 return {kind:'bad'};
}

// ---------- asking the networks ----------
async function ask(urls,path,body,read){
 let last;
 for(const url of urls)try{
  const r=await root.fetch(url+path,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000),
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('HTTP '+r.status);
  return read(await r.json());
 }catch(e){last=e}
 throw last;
}
const need=(ok,v)=>{if(!ok)throw Error('odd answer');return v};
const rpc=(urls,method,params,re)=>ask(urls,'',{jsonrpc:'2.0',id:1,method,params},j=>need(j&&!j.error&&re.test(j.result),j.result));

async function evm(address,tell){
 const rows=await Promise.all(EVM.map(async n=>{
  let sent=null;
  try{sent=BigInt(await rpc(n.urls,'eth_getTransactionCount',[address,'latest'],/^0x[0-9a-f]{1,16}$/i))}catch{}
  tell&&tell(n.name,sent);
  return {name:n.name,sent};
 }));
 const used=rows.filter(r=>r.sent>0n),silent=rows.filter(r=>r.sent===null).map(r=>r.name);
 if(used.length){
  /* A contract has a counter too, but no key of its own. An ordinary wallet
     that switched on EIP-7702 has code 0xef0100…: still a wallet. */
  let code=null;
  for(const r of used)try{code=await rpc(EVM.find(n=>n.name===r.name).urls,'eth_getCode',[address,'latest'],/^0x[0-9a-f]*$/i);break}catch{}
  if(code===null)return {verdict:'unknown',rows,silent:used.map(r=>r.name)};
  if(code!=='0x'&&!/^0xef0100[0-9a-f]{40}$/i.test(code))return {verdict:'contract',rows};
  return {verdict:'open',rows,sent:used.reduce((a,r)=>a+r.sent,0n)};
 }
 return silent.length?{verdict:'unknown',rows,silent}:{verdict:'hidden',rows,sent:0n};
}
/* The first coins were paid to the public key itself, not to its hash, so these
   addresses have always been open although they never "sent" anything: the
   genesis block, block 9 and the first payment, from Satoshi to Hal Finney. */
const EARLY=['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa','12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S','1Q2TWHE3GMdB6BZKafqwxXtWAWgFt5Jvm3'];
async function btc(address){
 if(EARLY.includes(address))return {verdict:'always',net:'Bitcoin',early:true,rows:[]};
 const n=await ask(BTC,'/address/'+address,null,j=>{const a=j&&j.chain_stats,b=j&&j.mempool_stats;
  return need(a&&b&&Number.isInteger(a.spent_txo_count)&&Number.isInteger(b.spent_txo_count),a.spent_txo_count+b.spent_txo_count)});
 return {verdict:n?'open':'hidden',rows:[{name:'Bitcoin',sent:n?true:0n}],old:address[0]==='1'};
}
/* TRON has no counter. latest_opration_time (the node's own spelling) is set
   only when the account itself sends something; TronGrid is a second opinion. */
async function tron(address){
 const a=await ask(TRON,'/wallet/getaccount',{address,visible:true},j=>need(j&&typeof j==='object'&&!Array.isArray(j)&&!j.Error,j));
 if(a.type==='Contract')return {verdict:'contract',rows:[{name:'TRON',sent:null}]};
 let sent=a.latest_opration_time>0;
 if(!sent)try{sent=await ask(TRON.slice(1,2),'/v1/accounts/'+address+'/transactions?only_from=true&limit=1',null,j=>need(j&&j.success&&Array.isArray(j.data),j.data.length>0))}catch{}
 return {verdict:sent?'open':'hidden',rows:[{name:'TRON',sent:sent?true:0n}]};
}
/* Aptos. The counter gives the answer when it is above zero. "Orderless"
   transactions leave it at zero, so then the indexer is asked too. No order_by
   there: with it the indexer reads the whole chain for an address that never
   sent.
   The key can be changed without changing the address. While the key on the
   account is the one the address was made of, it was shown by the first
   payment. Otherwise the last transaction tells: signed with SLH-DSA, the
   account is on a post-quantum key (possible since December 2026); or it was
   the change itself, which names the new key only by its hash, so nobody has
   seen that one yet. */
async function aptos(address){
 const own='0x'+address.slice(2).toLowerCase().padStart(64,'0');
 const [seq,key]=await ask(APTOS,'/accounts/'+address,null,j=>need(j&&/^\d+$/.test(j.sequence_number),[BigInt(j.sequence_number),String(j.authentication_key||own).toLowerCase()]));
 const say=(verdict,sent,more)=>({verdict,rows:[{name:'Aptos',sent}],sent,...more});
 if(seq>0n){
  if(key===own)return say('open',seq);
  const last=await ask(APTOS,'/accounts/'+address+'/transactions?limit=1',null,j=>need(Array.isArray(j)&&j[0],j[0]));
  if(last.success===true&&last.payload?.function==='0x1::account::rotate_authentication_key_call')return say('hidden',seq,{changed:true});
  return say(/slh_?dsa/i.test(JSON.stringify(last.signature||''))?'pq':'open',seq);
 }
 const any=await ask(APTOS.slice(0,1),'/graphql',{query:'query($a:String!){user_transactions(where:{sender:{_eq:$a}},limit:1){version}}',variables:{a:address}},
  j=>need(j&&j.data&&Array.isArray(j.data.user_transactions),j.data.user_transactions.length>0));
 return any?{verdict:'open',rows:[{name:'Aptos',sent:true}]}:say('hidden',0n);
}
const silentName={btc:'Bitcoin',tron:'TRON',aptos:'Aptos',evm:'Ethereum'};
async function check(found,tell){
 if(found.kind==='solana')return {verdict:'always',net:'Solana',rows:[]};
 if(found.kind==='taproot')return {verdict:'always',net:'Bitcoin',rows:[]};
 if(found.kind==='program')return {verdict:'contract',rows:[]};
 try{return await {evm,btc,tron,aptos}[found.kind](found.address,tell)}
 catch{return {verdict:'unknown',rows:[],silent:[silentName[found.kind]]}}
}
root.QuantumCheck={detect,check,hosts,networks:EVM.map(n=>n.name),unbase58,bech32,onCurve};
})(typeof globalThis!=='undefined'?globalThis:window);
