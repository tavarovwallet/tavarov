import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const context={};
for(const file of ['dna','games']) vm.runInNewContext(fs.readFileSync(new URL('../site/'+file+'.js',import.meta.url),'utf8'),context);
const {walletPet,paintDNA}=context;
const address='0x'+'aB'.repeat(20),base=walletPet(address,[0n,0n]);
assert.deepEqual(base,walletPet(address.toLowerCase(),[0n,0n]));
assert.throws(()=>walletPet('bad',[1n,1n]));
assert.throws(()=>walletPet(address,[-1n,1n]));
assert.notEqual(walletPet('0x'+'f'.repeat(40),[0n,0n]).seed,base.seed);
for(const [count,level] of [[0,1],[9,1],[10,2],[49,2],[50,3],[199,3],[200,4],[499,4],[500,5],[999,5],[1000,6]]){
 const p=walletPet(address,[BigInt(count),0n],count);
 assert.equal(p.type==="Whale",count>=1000);
 assert.equal(p.level,level);
 assert.equal(p.seed,base.seed);
 assert.equal(p.affinity,count?'Ethereum':'Dual');
}
assert.equal(walletPet(address,[1n,2n]).affinity,'BNB Chain');
const labels=[];
const g={fillRect(){},fillText(t){labels.push(t)},save(){},restore(){},translate(){},scale(){},createRadialGradient(){return {addColorStop(){}}}};
paintDNA(g,base,false,true);assert.equal(labels.length,0);
paintDNA(g,base,false);assert.ok(labels.join('').includes(base.name));assert.ok(!labels.join('').includes(address));
console.log('DNA tests passed');
const species = new Set();
for(let i=0;i<512;i++){
 const p=walletPet('0x'+i.toString(16).padStart(40,'0'),[0n,0n]);
 species.add(p.type);
}
assert.equal(species.size,7);
assert.ok(!species.has('Whale'));
assert.notEqual(walletPet(address,[100000n,10000n]).type,'Whale');
species.add('Whale');
const silhouettes=new Set();
for(const type of species){
 for(const seed of [0,256,512,0xffffffff]){
  for(let level=1;level<=6;level++){
   const pixels=new Set();
   context.drawPet({...g,fillRect(x,y,w,h){
    assert.ok(this.fillStyle && x>=-16 && y>=-16 && x+w<=16 && y+h<=16);
    for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++)pixels.add(i*32+j);
   }},{type,level,seed,affinity:'Dual'},16,16,1);
   if(level===1 && !seed)silhouettes.add([...pixels].sort().join(','));
  }
 }
}
assert.equal(silhouettes.size,8);
