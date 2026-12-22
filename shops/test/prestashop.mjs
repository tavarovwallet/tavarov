import {createRequire} from 'module';import fs from 'fs';import crypto from 'crypto';import {execSync} from 'child_process';
let pw;for(const p of ['/home/claude/work/pix/','/opt/node22/lib/node_modules/','/home/claude/wallet-wt/']){try{pw=createRequire(p)('playwright');break}catch{}}
const V=process.argv[2],B='http://localhost:890'+(V=='9'?1:2),DB='ps'+V;const M='http://127.0.0.1:8898';
const st=async()=>(await fetch(M+'/_state')).json();const set=o=>fetch(M+'/_set',{method:'POST',body:JSON.stringify(o)});
const sql=q=>execSync(`mysql -N -B ${DB} -e "${q}"`).toString().trim();
let bad=0;const ok=(n,c,i='')=>{if(!c)bad++;console.log(c?'OK  ':'FAIL',n,c?'':JSON.stringify(i))};
const br=await pw.chromium.launch();
async function shop(){const c=await br.newContext({viewport:{width:1100,height:1200}});const p=await c.newPage();p.setDefaultTimeout(25000);p.errs=[];p.on('pageerror',e=>p.errs.push(e.message));await p.route('https://wallet.tavarov.com/**',r=>r.fulfill({contentType:'text/html',body:'PAY PAGE'}));return p}
async function toPayment(p,mail){
 await p.goto(B+'/index.php?id_product=8&controller=product');
 if(!await p.locator('[data-button-action="add-to-cart"]').first().isEnabled()){await p.goto(B+'/index.php?id_product=6&controller=product')}
 await p.locator('[data-button-action="add-to-cart"]').first().click();await p.waitForTimeout(2500);
 await p.goto(B+'/index.php?controller=order');
 const f=async(s,v)=>{const l=p.locator(s);if(await l.count()&&await l.first().isVisible())await l.first().fill(v)};
 const g='#checkout-personal-information-step ';
 await f(g+'input[name=firstname]','Anna');await f(g+'input[name=lastname]','Test');await f(g+'input[name=email]',mail);
 for(const n of ['psgdpr','customer_privacy']){const l=p.locator(g+`input[name=${n}]`);if(await l.count())await l.first().check({force:true})}
 await p.locator(g+'button[name=continue]').first().click();await p.waitForTimeout(1500);
 const a='#checkout-addresses-step ';await f(a+'input[name=address1]','Street 1');await f(a+'input[name=postcode]','10115');await f(a+'input[name=city]','Berlin');
 const cs=p.locator(a+'select[name=id_country]');if(await cs.count()&&await cs.isVisible()){}
 await p.locator('button[name=confirm-addresses]').first().click();await p.waitForTimeout(1500);
 await p.locator('button[name=confirmDeliveryOption]').first().click();await p.waitForTimeout(1500);
}
async function choose(p,coin,net){const o=p.locator('input[data-module-name=tavarovpay]').first();await o.check({force:true});await p.waitForTimeout(500);const c=p.locator('select[name=tavarov_pay_coin]').first();await c.selectOption(coin);if(net)await p.locator('select[name=tavarov_pay_network]').first().selectOption(net);
 for(const l of await p.locator('input[name^="conditions_to_approve"]').all())await l.check({force:true});await p.waitForTimeout(400)}
const place=async p=>{await p.locator('#payment-confirmation button').first().click();await p.waitForURL(/wallet\.tavarov/,{timeout:25000}).catch(async()=>{await p.screenshot({path:`/tmp/ps${V}err.png`,fullPage:true})})};
const last=async()=>Object.values((await st()).inv).pop();
const hook=async(s,secret='whsec_'+'b'.repeat(30))=>{const raw=JSON.stringify({type:'invoice.paid',livemode:true,data:{id:s.id,metadata:s.metadata}}),t=Math.floor(Date.now()/1000);const r=await fetch(B+'/index.php?fc=module&module=tavarovpay&controller=webhook',{method:'POST',headers:{'tavarov-signature':`t=${t},v1=`+crypto.createHmac('sha256',secret).update(t+'.'+raw).digest('hex')},body:raw});return [r.status,(await r.text()).slice(0,200)]};
const paid=(s,extra={})=>set({id:s.id,p:{status:'paid',payment:{amount:s.amount,payer:'x',tx:s.network=='solana'?'5'.repeat(88):'0x'+'ab'.repeat(32)},...extra}});
const order=c=>{const r=sql(`select id_order,current_state,total_paid,total_paid_real,module,secure_key,note from ps_orders where id_cart=${c}`).split('\t');return {id:r[0],state:r[1],total:r[2],real:r[3],module:r[4],key:r[5],note:r[6]}};
const AW=sql("select value from ps_configuration where name='TAVAROV_PAY_STATE'"),PAY=sql("select value from ps_configuration where name='PS_OS_PAYMENT'");
{const p=await shop();await toPayment(p,'a'+Date.now()+'@example.com');
 ok('method is offered',await p.locator('input[data-module-name=tavarovpay]').count()>0);await choose(p,'USDC');
 const vis=()=>p.$$eval('select[name=tavarov_pay_network] option:not([hidden])',o=>o.map(x=>x.value));
 ok('USDC with Base',(await vis()).includes('base'),await vis());await choose(p,'USDT');ok('USDT without Base',!(await vis()).includes('base'),await vis());
 await choose(p,'USDC','base');await p.screenshot({path:`/tmp/ps${V}.png`,fullPage:true});await place(p);const s=await last();
 ok('payment page, Base USDC',p.url().includes('wallet.tavarov.com')&&s?.network==='base'&&s?.currency==='USDC',[p.url(),s]);
 const c=s.metadata.ref,o=order(c);ok('order awaits payment',o.state===AW&&+o.real===0,o);
 const want=Math.ceil(Math.round(+o.total*1.0842*1e6)/1e4)/100;ok('euro total converted',+s.amount===want,[s.amount,o.total,want]);
 const res=B+`/index.php?fc=module&module=tavarovpay&controller=result&id_cart=${c}&key=${o.key}`;
 await p.goto(res);ok('not paid: says so',/have not seen the payment/.test(await p.innerText('body')));await p.screenshot({path:`/tmp/ps${V}res.png`,fullPage:true});
 await p.locator('select[name=tavarov_pay_coin]').selectOption('USDT');await p.locator('select[name=tavarov_pay_network]').selectOption('solana');await p.locator('form.tavarov-pay button').click();await p.waitForURL(/wallet\.tavarov/).catch(()=>{});const s2=await last();
 ok('switched network, same order',s2.network==='solana'&&s2.metadata.ref===c&&s2.id!==s.id,s2);
 const w=await p.goto(res.replace(o.key,'0'.repeat(32)));ok('wrong key: no order shown',!/have not seen/.test(await p.innerText('body')));
 await paid(s);const f=await hook(s,'whsec_wrong');ok('forged webhook refused',f[0]===401&&order(c).state===AW,f);
 const h=await Promise.all([hook(s),hook(s),hook(s)]);const o2=order(c);ok('payment on the FIRST link pays the order',h.every(x=>x[0]===200)&&o2.state===PAY&&Math.abs(o2.real-o2.total)<.001,[h,o2]);
 const n=sql(`select count(*) from ps_order_history where id_order=${o.id} and id_order_state=${PAY}`),pm=sql(`select count(*),max(transaction_id) from ps_order_payment op join ps_orders o on o.reference=op.order_reference where o.id_order=${o.id}`);
 ok('three webhooks at once: paid once, transaction saved',n==='1'&&/^1\t0xabab/.test(pm),[n,pm]);ok('note has the transaction link',/basescan\.org/.test(o2.note),o2.note);
 await paid(s2);await hook(s2);const o3=order(c);ok('second payment: shop is told once',/second or outdated/.test(o3.note)&&o3.state===PAY,o3.note);await hook(s2);ok('and only once',order(c).note===o3.note);
 await p.goto(res);ok('paid: order confirmation page',/order-confirmation/.test(p.url())&&/crypto payment has been received/i.test(await p.innerText('body')),p.url());console.log('js errors',p.errs.slice(0,3))}
{const p=await shop();await toPayment(p,'b'+Date.now()+'@example.com');await choose(p,'USDT','bnb');await set({down:true});await p.locator('#payment-confirmation button').first().click();await p.waitForTimeout(4000);const cart0=sql('select max(id_cart) from ps_cart');
 ok('API silent: message, no order',/Could not start the crypto payment/.test(await p.innerText('body'))&&sql(`select count(*) from ps_orders where id_cart=${cart0}`)==='0',(await p.innerText('body')).slice(0,300));await set({down:false});
 const n0=Object.keys((await st()).inv).length;
 const r=await p.evaluate(async u=>{const r=await fetch(u,{method:'POST',body:new URLSearchParams({tavarov_pay_coin:'USDT',tavarov_pay_network:'base'}),redirect:'follow'});return (await r.text()).includes('not available on this network')},B+'/index.php?fc=module&module=tavarovpay&controller=start');ok('USDT on Base refused by the server',r&&Object.keys((await st()).inv).length===n0,r);
 await p.goto(B+'/index.php?controller=order');await p.waitForTimeout(1500);if(!await p.locator('input[data-module-name=tavarovpay]').first().isVisible().catch(()=>false)){const b=p.locator('button[name=confirmDeliveryOption]').first();if(await b.isVisible().catch(()=>false))await b.click()}
 await p.waitForTimeout(1000);await choose(p,'USDT','bnb');await place(p);const s=await last(),c=s.metadata.ref,o=order(c);
 sql(`update ps_orders set total_paid=total_paid+10,total_paid_tax_incl=total_paid_tax_incl+10 where id_cart=${c}`);await paid(s);await hook(s);const e=order(c);ok('order edited after the invoice: not completed, noted',e.state===AW&&/second or outdated/.test(e.note),e);
}
{const p=await shop();await toPayment(p,'c'+Date.now()+'@example.com');await choose(p,'USDT','bnb');await place(p);const s=await last(),c=s.metadata.ref,o=order(c);const CAN=sql("select value from ps_configuration where name='PS_OS_CANCELED'");sql(`update ps_orders set current_state=${CAN} where id_cart=${c}`);await paid(s);await hook(s);const e=order(c);ok('paid after cancel: stays cancelled, noted',e.state===CAN&&/cancelled order/.test(e.note),e);fs.writeFileSync(`/tmp/ps${V}oid`,o.id)}
await br.close();console.log(bad?`--- ${bad} FAILED`:'--- all ok');
