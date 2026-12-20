'use strict';
// Nonces measure account activity, not trades, profit, or incoming transfers.
async function activity(chain,address){
 if(!/^0x[a-fA-F0-9]{40}$/.test(address)||!['ethereum','bsc'].includes(chain)) throw Error();
 const res=await fetch('https://'+chain+'-rpc.publicnode.com',{
  method:'POST',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_getTransactionCount',params:[address,'latest']})
 });
 if(!res.ok)throw Error();
 const data=await res.json();
 if(data.error||typeof data.result!=='string'||!/^0x[0-9a-f]{1,16}$/i.test(data.result))throw Error();
 return BigInt(data.result);
}
function roasts(eth,bnb){
 const hi=eth>=bnb?'Ethereum':'BNB Chain',lo=eth>=bnb?'BNB Chain':'Ethereum';
 const n=eth+bnb, stats=['ETH / BNB NONCES',eth+' / '+bnb];
 const lines=n===0n?[
 ['The Ghost','Two chains.','Zero moves.','Even the loading spinner','has done more laps.'],
 ['The Observer','You came.','You saw.','You closed the tab before','anyone could charge gas.']
 ]:eth===bnb?[
 ['The Diplomat','Perfect tie.','Both chains.','Are you trading or negotiating','a custody agreement?'],
 ['The Accountant','Exactly even.','Suspicious.','Somewhere there’s a spreadsheet','with your name on it.']
 ]:[
 ['The Favorite',hi,'wins again.',lo+' is still waiting','for you to text back.'],
 ['The Alibi','“I use both.”','Sure you do.',lo+' would like','to see you more often.']
 ];
 lines.push(n===0n?['The Minimalist','No gas.','Just vibes.','Your wallet could have been','a bookmark.']:
 n>=1000n?['The Regular','Four digits.','At least.','Your wallet should have','its own parking spot.']:
 ['The Receipt','On-chain','forever.','Your browser history has','a delete button. This doesn’t.']);
 return lines.map(row=>row.concat(stats));
}
if(typeof document!=='undefined'){
(()=>{
const root=document.getElementById('nonroast'),s=root.querySelector('section'),c=s.querySelector('canvas'),g=c.getContext('2d'),[again,save]=s.querySelectorAll('button');
let live=false;let jokes=[
['The Exit Signal','You sold.','It went 12×.','Have you considered selling','a newsletter instead?','$MOON   /   48H AFTER SALE','+1,100%'],
['The Gas Sponsor','You moved $4.','Gas was $19.','Somewhere, a validator has','a photo of you on his desk.','TRANSFER   /   NETWORK FEE','$19.00'],
['The Collector','47 tokens.','One is green.','It’s USDT.','And it’s up a cent.','PORTFOLIO   /   GREEN TOKENS','1 OF 47']
];
let i=0;
function paint(){
const [tag,a,b,d,e,f,h]=jokes[i];
const color=k=>{s.style.color='var(--'+k+')';return getComputedStyle(s).color};
const bg=color('paper'),ink=color('ink'),violet=color('purple'),sub=color('sub');
function box(x,y,w,l,col){g.fillStyle=col;g.fillRect(x,y,w,l)}
function text(t,x,y,size,col=ink,weight=700,mono=false,right=false){
g.font=weight+' '+size+'px '+(mono?'monospace':'Arial, sans-serif');g.textAlign=right?'right':'left';g.fillStyle=col;g.fillText(t,x,y,y===1142?500:928)}
box(0,0,1080,1350,bg);
text('N(•)N Wallet',72,103,47);text('ROAST MY WALLET',1008,99,30,sub,500,true,true);
box(72,149,936,2,sub);
const mask=['00111111111100','01111111111110','11111111111111','11111111111111','11111111111111','11111111111111','11111111111111','11111111111111','11111111111111','11111111111111','11001100110011'];
g.save();g.translate(76,215);g.rotate(-.09);
mask.forEach((r,y)=>[...r].forEach((v,x)=>{if(v==='1')box(x*16,y*16,16,16,violet)}));
for(const x of [44,132]){if(i===0){for(let j=0;j<3;j++){box(x+j*13,50+j*13,14,14,bg);box(x+26-j*13,50+j*13,14,14,bg)}}else box(x+8,47,21,i===1?39:16,bg)}
box(87,107,52,12,bg);box(75,i===2?95:119,12,12,bg);box(139,i===2?95:119,12,12,bg);g.restore();
text((live?'ONCHAIN  /  0':'DEMO  /  0')+(i+1),1008,356,30,sub,500,true,true);
text(tag,72,466,48,violet);
text(a,65,617,129);text(b,65,750,129,violet);
text(d,75,879,61,ink,500);text(e,75,952,61,ink,500);
for(let x=72;x<1000;x+=27)box(x,1050,15,3,sub);
text(f,72,1140,31,sub,500,true);text(h,1008,1142,42,ink,700,true,true);
box(72,1207,936,2,sub);text('tavarov.com/roast',72,1291,37);text('YOUR TURN ↗',1008,1291,32,violet,700,true,true);
c.setAttribute('aria-label',jokes[i].join(' '));}
const form=root.querySelector('form'),input=form.querySelector('input'),status=root.querySelector('#status');
const demo=jokes;
function reset(){
 live=false;jokes=demo;i=0;paint();status.textContent='Demo card · fictional activity';
}
input.oninput=()=>{if(live)reset()};
form.onsubmit=async event=>{
 event.preventDefault();
 const address=input.value;
 if(!/^0x[a-fA-F0-9]{40}$/.test(address))return;
 const controls=[input,form.querySelector('button'),again,save];
 controls.forEach(el=>el.disabled=true);
 status.textContent='Checking both chains…';
 try{
 const [eth,bnb]=await Promise.all(['ethereum','bsc'].map(chain=>activity(chain,address)));
 jokes=roasts(eth,bnb);live=true;i=0;paint();
 status.textContent='Account nonces · Ethereum '+eth+' · BNB Chain '+bnb;
 s.scrollIntoView({block:'nearest'});
 }catch{
 reset();status.textContent='Couldn’t read both chains. Showing a demo. Try again.';
 }finally{controls.forEach(el=>el.disabled=false)}
};
again.onclick=()=>{i=(i+1)%jokes.length;paint()};
save.onclick=()=>{const link=document.createElement('a');link.download='non-wallet-roast-'+(i+1)+'.png';link.href=c.toDataURL('image/png');link.click()};
paint();
})();
}
