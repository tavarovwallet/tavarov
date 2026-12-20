import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync(new URL('../site/roast.js',import.meta.url),'utf8');
const input={},status={},again={},save={},submit={},link={click(){this.clicked=true}};
const form={querySelector:q=>q==='input'?input:submit};
const g={fillRect(){},fillText(){},save(){},restore(){},rotate(){},translate(){}};
const canvas={getContext:()=>g,setAttribute(k,v){this.label=v},toDataURL:()=> 'data:image/png;base64,dGVzdA=='};
const section={style:{},querySelector:()=>canvas,querySelectorAll:()=>[again,save],scrollIntoView(){}};
const root={querySelector:q=>({'section':section,'form':form,'#status':status})[q]};
let calls=0,fail=false;
const context={document:{getElementById:()=>root,createElement:()=>link},getComputedStyle:()=>({color:'black'}),AbortSignal,
fetch:async(url,opts)=>{
 calls++;
 assert.equal(JSON.parse(opts.body).method,'eth_getTransactionCount');
 return {ok:true,json:async()=>url.includes('bsc-')?{result:'0x10'}:fail?{error:{}}:{result:'0x1'}};
}};
vm.runInNewContext(code,context);
const send=()=>form.onsubmit({preventDefault(){}});
assert.match(canvas.label,/Exit Signal/);
again.onclick();assert.match(canvas.label,/Gas Sponsor/);
input.value='not an address';await send();assert.equal(calls,0);
input.value='0x'+'a'.repeat(40);await send();assert.equal(calls,2);
assert.match(canvas.label,/BNB Chain wins/);assert.ok(!canvas.label.includes(input.value));
again.onclick();assert.match(canvas.label,/Alibi/);
save.onclick();assert.ok(link.clicked&&link.download.endsWith('.png'));
fail=true;await send();assert.match(status.textContent,/demo/);assert.match(canvas.label,/Exit Signal/);
for(const [a,b] of [[0n,0n],[1n,1n],[1024n,1n],[0n,1n]]) assert.equal(context.roasts(a,b).length,3);
console.log('Roast UI, export handler, address validation, nonce cases and RPC failure passed');
