import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const read = path => fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html = read('www/index.html'), dna = read('www/lib/dna.js');
assert.equal(dna,read('site/dna.js'));
assert.ok(read('www/sw.js').includes('./lib/dna.js'));
for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(match[1]);
const nodes = {};
const element = () => ({
  classList:{remove(){},add(){},toggle(){}},removeAttribute(){},
  replaceChildren(child){this.child=child},
  getContext(){return {save(){},restore(){},translate(){},scale(){},fillRect(){}}}
});
const first = '0x'+'0'.repeat(36)+'dead',second = '0x'+'0'.repeat(39)+'1';
const calls=[], main={}, make=address=>({evm:{address}});
const c={document:{createElement:element,getElementById:id=>nodes[id]??=element()},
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
await c.syncWalletPet();
assert.deepEqual(calls,[['eth',first,'latest'],['bnb',first,'latest']]);
assert.equal(nodes.dnaLabel.textContent,original+' · Level 5');
c.getEvmProvider=()=>{throw Error('offline')};
await c.syncWalletPet();
assert.match(nodes.dnaSync.textContent,/Retry/);
assert.match(nodes.dnaLabel.textContent,/Level 5/);
c.getEvmProvider=()=>({getTransactionCount:async()=>0});
const pending=c.syncWalletPet();
c.wallet=make(second);c.renderWalletChip();c.renderPetPanel();
await pending;
assert.match(nodes.dnaLabel.textContent,/Wallet DNA/);
c.clearWalletPet();assert.equal(nodes.walletChipDot.child,undefined);
c.wallet={};c.renderWalletChip();assert.equal(nodes.walletChipDot.textContent,'1');
