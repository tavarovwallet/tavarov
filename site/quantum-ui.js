'use strict';
// The page around the quantum check: words, the card to share, the buttons.
(()=>{
const $=s=>document.querySelector(s),W=QUANTUM_WORDS,Q=globalThis.QuantumCheck;
const URL_='https://tavarov.com/quantum',PAPER='https://research.google/blog/safeguarding-cryptocurrency-by-disclosing-quantum-vulnerabilities-responsibly/';
const canvas=$('canvas'),g=canvas.getContext('2d'),input=$('#address'),form=$('form'),box=$('#verdict'),pick=$('#lang');
const TONE={hidden:'#8de7c2',pq:'#8de7c2',open:'#ffb86b',always:'#9ad7ff',stop:'#ff9a90',plain:'#b9a2ff'};
let lang='en',t=W.en,shown=null,run=0;

// ---------- language: the link, then the site's own choice, then the browser ----------
function first(){
 let saved;try{saved=localStorage.getItem('tavarov-site-language')}catch{}
 const wish=[new URLSearchParams(location.search).get('lang'),saved,...(navigator.languages||[]).map(l=>l.slice(0,2).toLowerCase())];
 return wish.find(l=>Object.hasOwn(W,l||''))||'en';
}
function speak(l){
 lang=l;t=W[l];document.documentElement.lang=l;pick.value=l;pick.setAttribute('aria-label',t.lang);document.title=t.title;
 const h=$('h1');h.replaceChildren(t.h1[0]+' ',document.createElement('br'),Object.assign(document.createElement('span'),{textContent:t.h1[1]}));
 document.querySelectorAll('[data-w]').forEach(e=>{e.textContent=t[e.dataset.w]});
 input.placeholder=t.place;
 $('#more').replaceChildren(...t.faq.map(([q,a],i)=>{
  const d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('p');s.textContent=q;p.textContent=a+(i?'':' ');
  if(!i)p.append(link(PAPER,t.src,true));d.append(s,p);return d}),Object.assign(link('https://wallet.tavarov.com/?lang='+l,t.cta),{className:'cta'}));
 render();
}
function link(href,text,out){const a=document.createElement('a');a.href=href;a.textContent=text;if(out){a.target='_blank';a.rel='noopener'}return a}
pick.onchange=()=>{try{localStorage.setItem('tavarov-site-language',pick.value)}catch{}
 const u=new URL(location.href);u.searchParams.set('lang',pick.value);history.replaceState(null,'',u);speak(pick.value)};

// ---------- the verdict in words ----------
const num=n=>n.toLocaleString(lang==='tg'?'ru':lang);
const sentText=v=>v===null?t.none:v===true?t.yes:t.sent.replace('%n',num(v));
function say(head,text,tone,extra=[]){
 box.style.setProperty('--tone',TONE[tone]);
 const h=document.createElement('h2'),p=document.createElement('p');h.textContent=head;p.textContent=text;box.replaceChildren(h,p,...extra);
}
function list(rows){
 const ul=document.createElement('ul');
 for(const r of rows){const li=document.createElement('li'),b=document.createElement('b');b.textContent=r.sent===undefined?'…':sentText(r.sent);
  if(r.sent===true||r.sent>0n)li.className='seen';li.append(r.name,b);ul.append(li)}
 return ul;
}
const small=text=>Object.assign(document.createElement('p'),{className:'note',textContent:text});
const netsOf=r=>r.net||(r.rows.length>1?t.nets.replace('%n',num(r.rows.length)):r.rows[0]?.name||'');
/* shown: null | {note:key} | {ask:address} | {rows} while asking | {res,kind} */
function render(){
 const s=shown;$('#give').hidden=!(s&&s.res&&card(s.res));$('#demo').hidden=!$('#give').hidden;
 if(!s){box.replaceChildren();return paint('hidden')}
 if(s.note)say(t[s.note][0],t[s.note][1],s.note==='secret'?'stop':'plain');
 if(s.ask){
  const row=document.createElement('div'),yes=document.createElement('button'),no=document.createElement('button');
  yes.textContent=t.ask[2];no.textContent=t.ask[3];yes.onclick=()=>go({kind:'aptos',address:s.ask});no.onclick=()=>wipe();
  row.append(yes,no);say(t.ask[0],t.ask[1],'plain',[row]);
 }
 if(s.rows)say(t.busy,'','plain',[list(s.rows)]);
 if(s.res){
  const r=s.res,kind=r.early?'early':r.changed?'changed':r.verdict==='always'?(r.net==='Solana'?'solana':'taproot'):r.verdict,extra=[];
  const words=t[kind],text=words[1].replace('%n',netsOf(r)).replace('%s',(r.silent||[]).join(', '));
  if(kind==='hidden')extra.push(small(t.caveat+(r.old?' '+t.old:'')));
  if(kind==='open'&&r.rows[0]?.name==='Aptos')extra.push(small(t.move));
  if(r.rows.length>1){ // the full list is one tap away, so that the picture stays close
   const d=document.createElement('details'),c=document.createElement('summary');c.textContent=t.nets.replace('%n',num(r.rows.length));
   d.open=kind==='unknown';d.append(c,list(r.rows));extra.push(d);
  }
  say(words[0],text,TONE[r.verdict]?r.verdict:'plain',extra);
  if(card(r))paint(r.verdict,r);else paint('hidden');
 }else paint('hidden');
}
const card=r=>Object.hasOwn(t.card,r.verdict);

// ---------- the picture ----------
function paint(kind,res){
 const w=t.card[kind],tone=TONE[kind],face=lang==='tg'?'Arial,system-ui,sans-serif':'Manrope,Arial,sans-serif';
 const fit=(strs,size,weight,max)=>{for(;size>20;size-=2){g.font=weight+' '+size+'px '+face;if(strs.every(s=>g.measureText(s).width<=max))break}return size};
 const put=(s,x,y,size,color,align='left',weight=800,max=936)=>{fit([s],size,weight,max);g.fillStyle=color;g.textAlign=align;g.fillText(s,x,y)};
 g.fillStyle='#1d192d';g.fillRect(0,0,1080,1350);
 const glow=g.createRadialGradient(540,430,30,540,430,640);glow.addColorStop(0,tone+'48');glow.addColorStop(1,'#1d192d00');
 g.fillStyle=glow;g.fillRect(0,0,1080,1350);
 put('N(•)N Wallet',72,104,44,'#fff');put(t.tag,1008,101,30,tone,'right',800,560);
 g.fillStyle='#ffffff2e';g.fillRect(72,150,936,2);
 drawScene(g,kind==='pq'?'hidden':kind,540,592,kind==='always'?18:16,tone);
 put(w[0],72,692,44,tone);
 const big=fit([w[1],w[2]],120,800,936);g.textAlign='left';
 g.fillStyle='#fff';g.fillText(w[1],68,692+40+big*.72);g.fillStyle=tone;g.fillText(w[2],68,692+40+big*1.76);
 const line=fit([w[3],w[4]],46,500,936),y=692+40+big*1.76+82;g.fillStyle='#dcd7ea';g.fillText(w[3],72,y);g.fillText(w[4],72,y+line*1.26);
 g.fillStyle='#ffffff40';for(let x=72;x<1000;x+=27)g.fillRect(x,1136,15,3);
 const net=res?netsOf(res):t.nets.replace('%n','8');
 const val=kind==='always'?t.same:!res?t.sent.replace('%n','0'):res.sent!==undefined?t.sent.replace('%n',num(res.sent)):kind==='hidden'?t.sent.replace('%n','0'):t.yes;
 put(net,72,1200,34,'#c5bed7','left',500,400);put(val,1008,1202,42,'#fff','right',800,520);
 g.fillStyle='#ffffff2e';g.fillRect(72,1236,936,2);
 put('tavarov.com/quantum',72,1298,36,'#fff');put(t.turn,1008,1297,30,tone,'right',800,430);
 canvas.setAttribute('aria-label',[w[0],w[1]+' '+w[2],w[3]+' '+w[4],net,val].join('. '));
 const text=encodeURIComponent(t.tweet[kind]);$('#post').href='https://twitter.com/intent/tweet?text='+text+'&url='+encodeURIComponent(URL_);
}

// ---------- asking ----------
function wipe(){run++;input.value='';busy(false);shown={note:'secret'};render();input.focus()}
function busy(on){$('#card').classList.toggle('busy',on);form.querySelector('button').disabled=on;box.setAttribute('aria-busy',on)}
function inView(){const r=box.getBoundingClientRect();if(r.top<0||r.top>innerHeight*.72)box.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
async function go(found){
 const me=++run,many=found.kind==='evm';
 const rows=many?Q.networks.map(name=>({name,sent:undefined})):[];
 shown={rows};busy(true);render();inView();
 const res=await Q.check(found,(name,sent)=>{const r=rows.find(x=>x.name===name);if(r&&me===run){r.sent=sent;render()}});
 if(me!==run)return;
 busy(false);shown={res};render();inView();
}
form.onsubmit=async e=>{
 e.preventDefault();
 const me=++run,found=await Q.detect(input.value);if(me!==run)return;
 if(found.kind==='secret')return wipe();
 if(found.kind==='empty')return input.focus();
 if(found.kind==='ask'){shown={ask:found.address};render();return inView()}
 if(found.kind==='bad'||found.kind==='name'){shown={note:found.kind};render();return inView()}
 go(found);
};
// a pasted phrase or key is wiped at once, before any button is pressed
input.oninput=async()=>{
 const v=input.value,found=await Q.detect(v);if(input.value!==v)return;
 if(found.kind==='secret')return wipe();
 if(shown){run++;busy(false);shown=null;render()}
};
const png=()=>new Promise(done=>canvas.toBlob(done,'image/png'));
$('#save').onclick=async()=>{const u=URL.createObjectURL(await png()),a=link(u,'');a.download='non-wallet-quantum-check.png';a.click();setTimeout(()=>URL.revokeObjectURL(u),9000)};
$('#share').onclick=async()=>{try{await navigator.share({files:[new File([await png()],'quantum-check.png',{type:'image/png'})],text:t.tweet[shown.res.verdict]+' '+URL_})}catch{}};
try{$('#share').hidden=!navigator.canShare?.({files:[new File(['x'],'a.png',{type:'image/png'})]})}catch{}

speak(first());
// the card is drawn again once the site's own typeface is here
document.fonts?.load('800 40px Manrope','Aя').then(()=>Promise.all([document.fonts.load('500 40px Manrope','Aяğ'),document.fonts.load('800 40px Manrope','ğ')])).then(render).catch(()=>{});
})();
