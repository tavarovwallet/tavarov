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

function compare(a,b,match){
 const total=v=>v[0]+v[1];
 const ratio=v=>total(v)?Number(10000n*v[0]/total(v))/100:0;
 const balance=v=>total(v)?100-Math.abs(100-2*ratio(v)):-1;
 const rows=['Ethereum','BNB Chain'].map((name,i)=>[name,String(a[i]),String(b[i])]);
 if(match){
  if(!total(a)||!total(b))throw Error('Both wallets need activity for a match.');
  const score=Math.round(100-Math.abs(ratio(a)-ratio(b)));
  return [score+'% match',score>=85?'Same habits. Same excuses.':score>=50?'You agree on weekends.':'A long-distance relationship.',...rows,['ETH share',ratio(a).toFixed(1)+'%',ratio(b).toFixed(1)+'%']];
 }
 const votes=[a[0]-b[0],a[1]-b[1],Math.round(balance(a)*10)-Math.round(balance(b)*10)];
 const x=votes.filter(v=>v>0).length,y=votes.filter(v=>v<0).length;
 const mix=v=>total(v)?balance(v).toFixed(1)+'%':'—';
 return [x+'  :  '+y,x===y?'Draw. Nobody gets to brag.':x>y?'A wins. B wants a rematch.':'B wins. A has left the chat.',...rows,['Balance of use',mix(a),mix(b)]];
}
function paper(values){
 const [quantity,sold,now]=values.map(Number);
 if(![quantity,sold,now].every(v=>Number.isFinite(v)&&v>0&&v<=1e12))throw Error('Enter positive values up to one trillion.');
 const usd=v=>Math.abs(v)>999999999?'$'+v.toExponential(2):v===0?'$0':Math.abs(v)<.005?'<$0.01':'$'+v.toLocaleString('en-US',{maximumFractionDigits:2});
 const diff=quantity*(now-sold);
 return [usd(Math.abs(diff)),diff>0?'Left on the table. Ouch.':diff<0?'Loss avoided. Nice exit.':'A perfectly timed nothing.', ['Units',String(quantity)],['Sale value',usd(quantity*sold)],['If held',usd(quantity*now)]];
}
function invite(hash){
 const m=/^#battle\/(0|[1-9]\d{0,19})\/(0|[1-9]\d{0,19})$/.exec(hash);
 if(!m)return null;
 const pair=m.slice(1).map(BigInt);
 return pair.every(v=>v<2n**64n)?pair:null;
}
if(typeof document!=='undefined'){
const $=selector=>document.querySelector(selector);
let pet=null,carry=null;
const games={
 dna:['Wallet DNA','Meet the pixel pet behind your address. Save it as an avatar or bring it into a battle.','#c5afff','Reveal my pet','Your address sets the name, species and colors. Different wallets can look alike. Ethereum and BNB Chain account nonces set the level at 0, 1, 10, 50, 200 and 1,000 combined. The more active chain sets affinity. Check back to refresh. No NFT or ownership verification.'],
 battle:['Wallet Battle','Win the most rounds across Ethereum, BNB Chain and balanced use.','#b9a2ff','Battle','One point for each higher account nonce. The third point goes to the more even split across chains. Tied rounds score zero. A challenge shares two editable counts, not proof of ownership.'],
 match:['Wallet Match','Do you two have the same taste in chains?','#ffafca','Check compatibility','100 minus the gap between the two Ethereum shares, in percentage points. Just for fun.'],
 paper:['Paper Hands','Replay a sale. What if you’d held on?','#8de7c2','Calculate','Units × the change in price. Uses your inputs only. Fees and taxes are excluded.']
};
let mode,challenge,version=0,example=0;
const canvas=$('canvas'),ctx=canvas.getContext('2d');
function render(result,label,pets=[]){
 const accent=games[mode][2],bg='#211f2c',ink='#faf9ff',muted='#c6c3d4';
 function box(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
 function text(str,x,y,size,color=ink,align='left',width=940){
  ctx.fillStyle=color;ctx.textAlign=align;ctx.font='bold '+size+'px Arial,sans-serif';ctx.fillText(str,x,y,width);
 }
 function ghost(x,y,color,flip){
  const player=pets[flip?1:0];
  if(player){drawPet(ctx,player,x,313,8);text(player.name,x,461,32,color,'center',260);return}
  ctx.save();ctx.translate(x,y);ctx.scale(flip?-1:1,1);
  ['0011111100','0111111110','1111111111','1111111111','1111111111','1111111111','1111111111','1100110011'].forEach((row,r)=>[...row].forEach((v,j)=>{if(v==='1')box((j-5)*22,r*22,22,22,color)}));
  for(const j of [-42,38]){box(j,62,24,36,bg);if(mode==='battle')box(j-10,52,24,16,bg)}
  box(-13,122,48,12,bg);ctx.restore();
 }
 box(0,0,1080,1350,bg);
 text('N(•)N Wallet',68,101,46);text(games[mode][0].toUpperCase(),1012,99,34,accent,'right');
 box(68,148,944,2,'#514b64');
 if(mode==='paper'){ghost(540,229,accent,false)}
 else{ghost(311,229,accent,false);ghost(769,229,'#f8e8b5',true);text(mode==='match'?'♥':'VS',540,343,66,accent,'center')}
 text(label,540,pets.length?511:485,32,muted,'center');
 text(result[0],540,664,154,accent,'center',920);
 text(result[1],540,755,50,ink,'center',920);
 if(mode!=='paper'){text('A',680,855,36,accent,'right');text('B',1012,855,36,'#f8e8b5','right')}
 result.slice(2).forEach(([name,a,b],i)=>{
  const y=885+i*96;box(68,y,944,2,'#514b64');
  text(name,68,y+63,40,muted,'left',320);
  text(a,b?680:1012,y+63,42,ink,'right',b?270:560);
  if(b)text(b,1012,y+63,42,ink,'right',300);
 });
 text('tavarov.com/games',68,1280,38);text('YOUR TURN ↗',1012,1280,34,accent,'right');
 canvas.setAttribute('aria-label',[games[mode][0],label,...result.flat()].join(' · '));
}
function showPet(address,counts,demo){
 pet=walletPet(address,counts);
 paintDNA(ctx,pet,demo);
 const description=pet.name+' the '+pet.type+' · Level '+pet.level+' · '+pet.title+' · '+pet.affinity+' affinity';
 canvas.setAttribute('aria-label',(demo?'Example · ':'')+description);
 if(!demo){
  $('#pet-actions').hidden=false;
  $('#post-pet').href='https://twitter.com/intent/tweet?text='+encodeURIComponent('My NoN Wallet DNA is '+description+'. Who did you get?')+'&url='+encodeURIComponent('https://tavarov.com/games#dna');
 }
}
function preview(){
 if(mode==='dna'){
  const [digit,counts]=[['9',[251n,50n]],['1',[17n,84n]],['4',[620n,622n]]][example];
  showPet('0x'+digit.repeat(40),counts,true);return;
 }
 const pairs=[[[184n,414n],[301n,95n]],[[12n,9n],[24n,16n]],[[21n,2n],[2n,21n]]];
 render(mode==='paper'?paper([[25,12,65],[8,240,93],[100,5,5]][example]):compare(...pairs[example],mode==='match'),'EXAMPLE');
}
function reset(){
 pet=null;$('#pet-actions').hidden=true;$('#post-pet').removeAttribute('href');
 version++;$('#share').hidden=true;$('#url').value='';$('#message').textContent='';
 $('#play').disabled=$('#challenge').disabled=false;preview();
}
function select(){
 mode=location.hash.split('/')[0].slice(1);
 if(!Object.hasOwn(games,mode))mode='battle';
 challenge=invite(location.hash);
 const [title,intro,color,action,rules]=games[mode];
 document.body.style.setProperty('--accent',color);
 $('h1').textContent=title;
 $('#intro').textContent=challenge?'Beat player A. Shared snapshot · ETH '+challenge[0]+' / BNB '+challenge[1]:intro;
 document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+mode)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 $('#fields').replaceChildren();
 const manual=mode==='paper';
 $('#avatar').hidden=mode!=='dna';
 $('#save').textContent=mode==='dna'?'Card ↓':'Save PNG ↓';
 $('#demo').textContent=mode==='dna'?'Next pet':'Next example';
 const names=mode==='dna'?['Public wallet address']:manual?['Units sold','Sale price per unit ($)','Current price per unit ($)']:challenge?['Your public address (B)']:['Public address A','Public address B'];
 names.forEach((name,i)=>{
  const label=document.createElement('label'),input=document.createElement('input');
  label.textContent=name;input.required=true;
  if(manual){input.type='number';input.step='any';input.min='0';input.placeholder=['25','12','65'][i]}
  else{input.placeholder='0x…';input.spellcheck=false;input.pattern='0x[a-fA-F0-9]{40}';input.autocapitalize='none'}
  label.append(input);$('#fields').append(label);
 });
 if(carry&&carry.mode===mode&&!challenge)$('#fields input').value=carry.address;
 carry=null;
 $('#play').textContent=action;$('#challenge').hidden=mode!=='battle'||!!challenge;
 $('#privacy').textContent=manual?'Manual estimate. Prices stay on this device.':'PublicNode reads account nonces for Ethereum and BNB Chain. No signature. Cards exclude addresses. Never enter a private key.';
 $('#rules').textContent=rules;example=0;reset();
 if(location.hash.startsWith('#battle/')&&!challenge)$('#message').textContent='Invalid challenge. Start a new battle.';
}
async function play(linkOnly){
 const inputs=[...document.querySelectorAll('#fields input')];
 if(linkOnly&&!inputs[0].reportValidity())return;
 const values=inputs.map(el=>el.value.trim());
 reset();
 const token=version;
 if(!linkOnly&&values.length===2&&values[0].toLowerCase()===values[1].toLowerCase()){
  $('#message').textContent='Choose two different addresses.';return;
 }
 $('#play').disabled=$('#challenge').disabled=true;
 try{
  if(mode==='paper')render(paper(values),'YOUR ESTIMATE · USD');
  else{
   $('#message').textContent='Checking both chains…';
   const read=addr=>Promise.all(['ethereum','bsc'].map(chain=>activity(chain,addr)));
   const data=await Promise.all((linkOnly?values.slice(0,1):values).map(read));
   if(version!==token)return;
   if(linkOnly){
    $('#url').value=(location.protocol==='file:'||location.hostname==='127.0.0.1'?location.href.split('#')[0]:'https://tavarov.com/games')+'#battle/'+data[0].join('/');
    $('#share').hidden=false;
    $('#message').textContent='The link shares A’s two counts only. Anyone can edit the snapshot.';
    return;
   }
   const [a,b]=challenge?[challenge,data[0]]:data;
   if(mode==='dna')showPet(values[0],a,false);
   else{
    const pets=data.map((counts,i)=>walletPet(values[i],counts));
    if(challenge)pets.unshift(null);
    render(compare(a,b,mode==='match'),challenge?'SHARED SNAPSHOT × LIVE':'ONCHAIN',pets);
   }
  }
  $('#message').textContent='Your card is ready.';
  canvas.scrollIntoView({block:'nearest'});
 }catch(error){
  if(version===token)$('#message').textContent=mode==='paper'||error.message==='Both wallets need activity for a match.'?error.message:'Couldn’t read both chains. Try again. The card is an example.';
 }finally{if(version===token)$('#play').disabled=$('#challenge').disabled=false}
}
$('form').onsubmit=e=>{e.preventDefault();play(false)};
$('#fields').oninput=reset;
$('#challenge').onclick=()=>play(true);
$('#copy').onclick=async()=>{
 const token=version;
 try{await navigator.clipboard.writeText($('#url').value);if(token===version)$('#message').textContent='Link copied.'}
 catch{if(token===version){$('#url').select();$('#message').textContent='Copy the selected link.'}}
};
for(const [id,target] of [['#duel','battle'],['#pair','match']]){
 $(id).onclick=()=>{
  carry={mode:target,address:$('#fields input').value};
  location.hash=target;
 };
}
$('#avatar').onclick=()=>{
 if(!pet)return;
 const square=document.createElement('canvas');square.width=square.height=1080;
 paintDNA(square.getContext('2d'),pet,false,true);
 const link=document.createElement('a');
 link.download='non-wallet-avatar.png';link.href=square.toDataURL('image/png');link.click();
};
$('#demo').onclick=()=>{example=(example+1)%3;reset()};
$('#save').onclick=()=>{
 const a=document.createElement('a');a.download='non-wallet-'+mode+'.png';a.href=canvas.toDataURL('image/png');a.click();
};
window.addEventListener('hashchange',select);
select();
}
