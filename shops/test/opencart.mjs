import {createRequire} from 'module';import fs from 'fs';import crypto from 'crypto';import {execSync} from 'child_process';
const pw=createRequire('/home/claude/work/pix/')('playwright');const V=process.argv[2],B='http://localhost:890'+V,DB='oc'+V,M='http://127.0.0.1:8898';const R=V=='4'?'extension/tavarov_pay/payment/tavarov_pay.':'extension/payment/tavarov_pay/';
const st=async()=>(await fetch(M+'/_state')).json();const set=o=>fetch(M+'/_set',{method:'POST',body:JSON.stringify(o)});
const sql=q=>execSync(`mysql -N -B ${DB}`,{input:q}).toString().trim();
let bad=0;const ok=(n,c,i='')=>{if(!c)bad++;console.log(c?'OK  ':'FAIL',n,c?'':JSON.stringify(i)?.slice(0,500))};
const br=await pw.chromium.launch();
async function shop(){const c=await br.newContext({viewport:{width:1100,height:1200}});await c.addCookies([{name:'currency',value:'EUR',url:B}]);const p=await c.newPage();p.setDefaultTimeout(20000);p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));await p.route('https://wallet.tavarov.com/**',r=>r.fulfill({contentType:'text/html',body:'<a id=back href="'+(p.back||'')+'">BACK</a>'}));return p}
async function toPay(p,mail){
 await p.goto(B+'/index.php?route=product/product&product_id=40');await p.click('#button-cart');await p.waitForTimeout(1800);await p.goto(B+'/index.php?route=checkout/checkout');await p.waitForTimeout(1500);
 if(V=='4'){await p.check('#input-guest');await p.waitForTimeout(500);const f=async(s,v)=>{const l=p.locator(s);if(await l.count()&&await l.first().isVisible())await l.first().fill(v)};
  await f('#input-firstname','Anna');await f('#input-lastname','Test');await f('#input-email',mail);await f('#input-shipping-address-1','Street 1');await f('#input-shipping-city','Berlin');await f('#input-shipping-postcode','10115');const c=p.locator('#input-shipping-country');if(await c.count()&&await c.isVisible()){await c.selectOption({label:'Germany'});await p.waitForTimeout(1200);await p.locator('#input-shipping-zone').selectOption({index:1})}
  await p.click('#button-register');await p.waitForTimeout(2500);
  await p.click('#button-payment-methods');await p.waitForTimeout(2000);await p.locator('input[name=payment_method][value="tavarov_pay.tavarov_pay"]').check();await p.click('#button-payment-method');await p.waitForTimeout(2500);
  for(const a of await p.locator('input[name=agree]').all())if(await a.isVisible())await a.check();await p.waitForTimeout(1500);
 }else{await p.locator('input[name=account][value=guest]').check();await p.click('#button-account');await p.waitForTimeout(2000);
  for(const [k,v] of Object.entries({firstname:'Anna',lastname:'Test',email:mail,telephone:'12345678','address-1':'Street 1',city:'Berlin',postcode:'10115'}))await p.fill('#input-payment-'+k,v);
  await p.selectOption('#input-payment-country',{label:'Germany'});await p.waitForTimeout(1200);await p.locator('#input-payment-zone').selectOption({index:1});await p.click('#button-guest');await p.waitForTimeout(2500);
  await p.locator('input[name=payment_method][value=tavarov_pay]').check();await p.locator('#collapse-payment-method input[name=agree]').check();await p.click('#button-payment-method');await p.waitForTimeout(2500)}
 await p.waitForSelector('#tavarov-pay-coin')}
const choose=async(p,c,n)=>{await p.selectOption('#tavarov-pay-coin',c);if(n)await p.selectOption('#tavarov-pay-network',n)};
const place=async p=>{await p.click('#button-confirm');await p.waitForURL(/wallet\.tavarov/,{timeout:20000}).catch(()=>p.screenshot({path:`/tmp/oc${V}err.png`,fullPage:true}))};
const last=async()=>Object.values((await st()).inv).pop();
const key=id=>crypto.createHmac('sha256','tavarov|tp_live_'+'A'.repeat(43)).update('order|'+id).digest('hex').slice(0,40);
const res=id=>`${B}/index.php?route=${R}result&${V=='4'?'language=en-gb&':''}order_id=${id}&key=${key(id)}`;
const hook=async(s,secret='whsec_'+'b'.repeat(30))=>{const raw=JSON.stringify({type:'invoice.paid',livemode:true,data:{id:s.id,metadata:s.metadata}}),t=Math.floor(Date.now()/1000);const r=await fetch(B+'/index.php?route='+R+'webhook',{method:'POST',headers:{'tavarov-signature':`t=${t},v1=`+crypto.createHmac('sha256',secret).update(t+'.'+raw).digest('hex')},body:raw});return [r.status,(await r.text()).slice(0,300)]};
const setp=(s,x)=>set({id:s.id,p:{status:'paid',payment:{amount:s.amount,tx:s.network=='solana'?'5'.repeat(88):'0x'+'ab'.repeat(32)},...x}});
const ord=id=>{const [state,total,cv]=sql(`select order_status_id,total,currency_value from oc_order where order_id=${id}`).split('\t');return {state,total,cv,hist:sql(`select order_status_id,comment from oc_order_history where order_id=${id}`)}};
{const p=await shop();await toPay(p,'a'+Date.now()+'@example.com');const vis=()=>p.$$eval('#tavarov-pay-network option:not([hidden])',o=>o.map(x=>x.value));
 await choose(p,'USDC');ok('USDC with Base',(await vis()).includes('base'),await vis());await choose(p,'USDT');ok('USDT without Base',!(await vis()).includes('base'),await vis());await choose(p,'USDC','base');await p.screenshot({path:`/tmp/oc${V}.png`,fullPage:true});
 await place(p);const s=await last(),id=s?.metadata?.ref,o=ord(id);ok('payment page, Base USDC',p.url().includes('wallet.tavarov.com')&&s.network==='base'&&s.currency==='USDC',[p.url(),s]);
 const eur=Math.round(o.total*o.cv*100)/100,want=Math.ceil(Math.round(eur*1.0842*1e6)/1e4)/100;ok('euro total converted',+s.amount===want,[s.amount,eur,want]);
 p.back=res(id);await p.goto('https://wallet.tavarov.com/x');await p.click('#back');await p.waitForLoadState();await p.waitForTimeout(1500);ok('back unpaid: says so',/have not seen the payment/.test(await p.innerText('body')),(await p.innerText('body')).slice(0,300));await p.screenshot({path:`/tmp/oc${V}res.png`,fullPage:true});
 await p.selectOption('#tavarov-pay-coin','USDT');await p.selectOption('#tavarov-pay-network','solana');await place(p);const s2=await last();ok('switched network, same order',s2.network==='solana'&&s2.metadata.ref===id&&s2.id!==s.id,s2);
 await p.goto(res(id).replace(key(id),'0'.repeat(40)));ok('wrong key: no order shown',!/have not seen/.test(await p.innerText('body')));
 await setp(s);const f=await hook(s,'whsec_wrong');ok('forged webhook refused',f[0]===401&&ord(id).state==='0',f);
 const h=await Promise.all([hook(s),hook(s),hook(s)]);const o2=ord(id);ok('payment on the FIRST link pays the order',h.every(x=>x[0]===200)&&o2.state==='2',[h,o2]);ok('three webhooks at once: once in history, with link',o2.hist.split('\n').length===1&&/basescan\.org/.test(o2.hist),o2.hist);
 await setp(s2);await hook(s2);await hook(s2);const o3=ord(id);ok('second payment: noted once, status kept',(o3.hist.match(/second or outdated/g)||[]).length===1&&o3.state==='2',o3);
 p.back=res(id);await p.goto('https://wallet.tavarov.com/x');await p.click('#back');await p.waitForURL(/checkout\/success/).catch(()=>{});ok('back paid: success page',/checkout\/success/.test(p.url()),p.url());await p.goto(B+'/index.php?route=checkout/cart');ok('cart is empty after payment',/cart is empty/i.test(await p.innerText('body')),(await p.innerText('body')).slice(0,400));console.log('js errors',p.errs.slice(0,3))}
{const p=await shop();await toPay(p,'b'+Date.now()+'@example.com');await choose(p,'USDT','bnb');await set({down:true});await p.click('#button-confirm');await p.waitForTimeout(2500);ok('API silent: message',/Could not start the crypto payment/.test(await p.innerText('body')));await set({down:false});
 const n=Object.keys((await st()).inv).length;const r=await p.evaluate(async u=>(await (await fetch(u,{method:'POST',body:new URLSearchParams({tavarov_pay_coin:'USDT',tavarov_pay_network:'base'})})).json()).error,B+'/index.php?route='+R+'confirm');ok('USDT on Base refused by the server',/not available on this network/.test(r)&&Object.keys((await st()).inv).length===n,r);
 await place(p);const s=await last(),id=s.metadata.ref;await setp(s,{status:'underpaid'});await hook(s);await hook(s);const o=ord(id);ok('underpaid: visible as pending, noted once, not paid',o.state==='1'&&(o.hist.match(/paid less/g)||[]).length===1,o);
 const g=await p.goto(res(id)+'&r=1');ok('customer is told not to pay again',/needs a manual check/.test(await p.innerText('body')));
 await setp(s);await hook(s);ok('then paid in full: completed',ord(id).state==='2',ord(id))}
{const p=await shop();await toPay(p,'c'+Date.now()+'@example.com');await choose(p,'USDT','bnb');await place(p);const s=await last(),id=s.metadata.ref;sql(`update oc_order set total=total+10 where order_id=${id}`);await setp(s);await hook(s);const o=ord(id);ok('order edited after the invoice: not completed, noted',o.state==='1'&&/second or outdated/.test(o.hist),o)}
await br.close();console.log(bad?`--- ${bad} FAILED`:'--- all ok');
