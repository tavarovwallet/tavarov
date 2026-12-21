import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const read = path => fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html = read('www/index.html'), dna = read('www/lib/dna.js');
assert.equal(dna,read('site/dna.js'));
assert.ok(read('www/sw.js').includes('./lib/dna.js?v=3'));
for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(match[1]);
const nodes = {};
const element = () => ({
  classList:{contains(){return true},remove(){},add(){},toggle(){}},removeAttribute(){},
  replaceChildren(child){this.child=child},
  getContext(){return {save(){},restore(){},translate(){},scale(){},fillRect(){}}}
});
const first = '0x'+'0'.repeat(36)+'dead',second = '0x'+'0'.repeat(39)+'1';
const calls=[], main={eth:{chainId:1},bnb:{chainId:56}}, make=address=>({evm:{address}});
const storage=new Map();
const c={localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},document:{createElement:element,getElementById:id=>nodes[id]??=element()},
 wallet:make(first), MAINNET:main, NETWORKS:main, lang:'en',
 walletCore:w=>w,walletName:()=> 'Wallet',walletMark:()=> '1',
 getEvmProvider:net=>({getTransactionCount(addr,block){calls.push([net,addr,block]);return net==='eth'?184:414}}),
 withTimeout:p=>p,renderWalletsList:()=>c.renderPetPanel()};
vm.runInNewContext(dna+'\n'+html.slice(html.indexOf('// Wallet DNA.'),html.indexOf('function walletsSay(')),c);
c.renderWalletChip();c.renderPetPanel();
assert.equal(calls.length,0);
const original=nodes.walletChipDot.title;
c.wallet=make(second);c.renderWalletChip();
assert.notEqual(nodes.walletChipDot.title,original);
c.wallet=make(first);
function pay(n,status='0x1',cfg=main.eth,from=first){
 const hash='0x'+n.toString(16).padStart(64,'0');
 c.creditPet(cfg,hash,{from,transactionHash:hash,status});
}
pay(1,'0x0');pay(1,'0x1',{chainId:97});
assert.equal(storage.size,0);
pay(1);pay(1);
assert.equal(c.petJournal(first).size,1);
assert.equal(nodes.dnaLabel.textContent,original+' · Level 1');
for(let n=2;n<=999;n++)pay(n,'0x1',main.bnb);
assert.equal(nodes.dnaProgress.value,999);
assert.match(nodes.dnaLabel.textContent,/Level 5$/);
pay(1000);
assert.match(nodes.dnaLabel.textContent,/Level 6 · Whale/);
pay(1001);assert.equal(c.petJournal(first).size,1000);
c.wallet=make(second);c.renderWalletChip();c.renderPetPanel();
assert.match(nodes.dnaLabel.textContent,/Level 1$/);
assert.equal(nodes.dnaProgress.value,0);
c.clearWalletPet();assert.equal(nodes.walletChipDot.child,undefined);
c.wallet=make(first);c.renderPetPanel();
assert.match(nodes.dnaLabel.textContent,/Whale/);
c.wallet={};c.renderWalletChip();assert.equal(nodes.walletChipDot.textContent,'1');
assert.equal(calls.length,0);
// Exercise the real receipt watcher without network access or signing.
const watcher=html.slice(html.indexOf('async function watchTxLater('),html.indexOf('async function waitTx('));
const hash='0x'+'b'.repeat(64);
c.wallet=make(second);
Object.assign(c,{network:'eth',setTimeout:fn=>fn(),refreshBalances(){},loadHistory(){},histAll:()=>[]});
vm.runInNewContext(watcher,c);
let attempts=0;
c.fetch=async()=>{
 if(++attempts===1)throw Error('offline');
 return {ok:true,json:async()=>({result:{from:second,blockNumber:'0x13',transactionHash:hash,status:'0x1'}})};
};
await c.watchTxLater(hash,'',null,first);
assert.equal(c.petJournal(second).size,0);
await c.watchTxLater(hash,'',null,second);
assert.equal(c.petJournal(second).size,1);
