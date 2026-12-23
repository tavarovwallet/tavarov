/* Connecting by wallet address, in a real shop and with the real API code:
     node shops/test/https.mjs &                                         https://ps9.test and others on this machine
     node woocommerce/test/real-api.mjs ps9.test=8901 oc4.test=8904 &    the API with a pretend blockchain
     node shops/test/connect.mjs ps9                                     or ps8, oc3, oc4
   The shop is a clean one: the module is installed, nothing is set.

     node shops/test/connect.mjs ps9 update "command"
   A shop with version 1.0.0 and an API key (tp_live_AAA…, whsec_bbb…): an order
   is placed, the command puts the new files in, then the owner moves to the
   wallet address and the customer pays the link made before the update. */
import { createRequire } from 'module'; import crypto from 'crypto'; import { execSync } from 'child_process'; import fs from 'fs';
let pw; for (const p of ['/home/claude/work/pix/', '/opt/node22/lib/node_modules/', new URL('../../', import.meta.url).pathname]) { try { pw = createRequire(p)('playwright'); break; } catch {} }
const [S, WAY, COMMAND] = process.argv.slice(2), PS = S.startsWith('ps'), V = S.slice(2), B = `https://${S}.test`, M = 'http://127.0.0.1:8898', DB = process.env.DB || (PS ? S : S + 'n');
const st = async () => (await fetch(M + '/_state')).json(), say = (p, o) => fetch(M + p, { method: 'POST', body: JSON.stringify(o || {}) }).then(r => r.text());
const sql = q => execSync(`mysql -N -B ${DB}`, { input: q }).toString().trim(), wait = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const ok = (n, c, i = '') => { if (!c) bad++; console.log(c ? 'OK  ' : 'FAIL', n, c ? '' : JSON.stringify(i)?.slice(0, 700)); };
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k)));
const br = await pw.chromium.launch({ env, args: ['--host-resolver-rules=MAP *.test:443 127.0.0.1:8443,MAP *.test:80 127.0.0.1:8480', '--no-proxy-server'] });
const ctx = () => br.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 1100 } });
const A = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', A2 = '0x' + '5a'.repeat(20), A3 = '0x' + '6b'.repeat(20), SOL = 'GdegE4nrvYZFqdm63wWTQaZwVsfuDkEUPgtMKYdnVpFw', APT = '0x' + '1b'.repeat(31) + '7';

/* As after "Reset" (PrestaShop) or uninstalling the method (OpenCart): the settings are gone, the module's own table stays. */
function reset() { if (PS) execSync(`cd /home/claude/shops/${S} && php -d memory_limit=1G bin/console prestashop:module uninstall tavarovpay && php -d memory_limit=1G bin/console prestashop:module install tavarovpay`);
  else sql("delete from oc_setting where code='payment_tavarov_pay'"); }
if (WAY !== 'update') { sql(PS ? "delete from ps_configuration where name in ('TAVAROV_PAY_SHOPS','TAVAROV_PAY_PROBLEM')" : "delete from oc_tavarov_pay_cache"); reset(); }

/* ---------- the owner ---------- */
const own = await (await ctx()).newPage(); own.setDefaultTimeout(40000); const ownErr = []; own.on('pageerror', e => ownErr.push(e.message)); let page;
if (PS) {
  await own.goto(B + '/admin_t/index.php'); await own.locator('input[name=email]').first().fill('admin@example.com'); await own.locator('input[name=passwd]').fill('Admin-test-1');
  await own.locator('#submit_login').click(); await own.waitForURL(/AdminDashboard/);
  fs.writeFileSync('/tmp/ps-token.php', `<?php chdir($argv[1]); $_SERVER['HTTP_HOST']=$argv[2]; $_SERVER['HTTPS']='on'; $_SERVER['REQUEST_URI']='/'; require 'config/config.inc.php'; $e=(int)Db::getInstance()->getValue('select id_employee from '._DB_PREFIX_.'employee'); echo Tools::getAdminToken('AdminModules'.(int)Tab::getIdFromClassName('AdminModules').$e);`);
  page = `${B}/admin_t/index.php?controller=AdminModules&configure=tavarovpay&token=${execSync(`php /tmp/ps-token.php /home/claude/shops/${S} ${S}.test`)}`;
} else {
  await own.goto(B + '/admin/index.php'); await own.fill('#input-username', 'admin'); await own.fill('#input-password', 'Admin-test-1'); await own.locator('button[type=submit]').first().click(); await own.waitForURL(/user_token=/);
  page = `${B}/admin/index.php?route=extension/${V === '4' ? 'tavarov_pay/' : ''}payment/tavarov_pay&user_token=${new URL(own.url()).searchParams.get('user_token')}`;
}
const field = k => PS ? '#' + k.toUpperCase() : '#tp-' + k;
async function save(o) { // fill the settings, save, and read what the owner sees
  await own.goto(page);
  for (const [k, v] of Object.entries(o)) k === 'mode' ? await own.selectOption(field(k), v) : await own.fill(field(k), v);
  if (PS) { await own.locator('button[name=submitTavarovPay]').click(); await own.waitForLoadState(); }
  else { const done = Promise.race([own.waitForNavigation({ timeout: 25000 }), own.waitForSelector('.alert-danger.alert-dismissible, .alert-danger .btn-close', { timeout: 25000 })]).catch(() => {}); await own.locator('button[form=form-payment]').click(); await done; await wait(600); }
  return (await own.innerText(PS ? '#content' : 'body')).replace(/\s+/g, ' ');
}
const seen = async k => own.locator(field(k)).isVisible();

/* ---------- the customer ---------- */
async function customer() { const c = await ctx(); if (!PS) await c.addCookies([{ name: 'currency', value: 'EUR', url: B }]); const p = await c.newPage(); p.setDefaultTimeout(25000);
  await p.route('https://wallet.tavarov.com/**', r => r.fulfill({ contentType: 'text/html', body: `<a id=back href="${p.back || ''}">BACK</a>` })); return p; }
const METHOD = PS ? 'input[data-module-name=tavarovpay]' : V === '4' ? 'input[name=payment_method][value="tavarov_pay.tavarov_pay"]' : 'input[name=payment_method][value=tavarov_pay]';
let n = 0;
async function toMethods(p) { // up to the list of payment methods; says whether ours is there
  const mail = `c${Date.now()}${n++}@example.com`, f = async (s, v) => { const l = p.locator(s); if (await l.count() && await l.first().isVisible()) await l.first().fill(v); };
  if (PS) {
    await p.goto(B + '/index.php?id_product=8&controller=product'); if (!await p.locator('[data-button-action="add-to-cart"]').first().isEnabled()) await p.goto(B + '/index.php?id_product=6&controller=product');
    await p.locator('[data-button-action="add-to-cart"]').first().click(); await wait(2500); await p.goto(B + '/index.php?controller=order');
    const g = '#checkout-personal-information-step ', a = '#checkout-addresses-step ';
    await f(g + 'input[name=firstname]', 'Anna'); await f(g + 'input[name=lastname]', 'Test'); await f(g + 'input[name=email]', mail);
    for (const x of ['psgdpr', 'customer_privacy']) { const l = p.locator(g + `input[name=${x}]`); if (await l.count()) await l.first().check({ force: true }); }
    await p.locator(g + 'button[name=continue]').first().click(); await wait(1500);
    await f(a + 'input[name=address1]', 'Street 1'); await f(a + 'input[name=postcode]', '10115'); await f(a + 'input[name=city]', 'Berlin');
    await p.locator('button[name=confirm-addresses]').first().click(); await wait(1500); await p.locator('button[name=confirmDeliveryOption]').first().click(); await wait(2000);
  } else {
    await p.goto(B + '/index.php?route=product/product&product_id=40'); await p.click('#button-cart'); await wait(1800); await p.goto(B + '/index.php?route=checkout/checkout'); await wait(1500);
    if (V === '4') {
      await p.check('#input-guest'); await wait(500); await f('#input-firstname', 'Anna'); await f('#input-lastname', 'Test'); await f('#input-email', mail); await f('#input-shipping-address-1', 'Street 1'); await f('#input-shipping-city', 'Berlin'); await f('#input-shipping-postcode', '10115');
      const c = p.locator('#input-shipping-country'); if (await c.count() && await c.isVisible()) { await c.selectOption({ label: 'Germany' }); await wait(1200); await p.locator('#input-shipping-zone').selectOption({ index: 1 }); }
      await p.click('#button-register'); await wait(2500);
      const sh = p.locator('#button-shipping-methods'); if (await sh.count() && await sh.isVisible()) { await sh.click(); await wait(2000); const r = p.locator('input[name=shipping_method][type=radio]'); if (await r.count()) { await r.first().check(); await p.click('#button-shipping-method'); await wait(2000); } }
      await p.click('#button-payment-methods'); await wait(2500);
    } else {
      await p.locator('input[name=account][value=guest]').check(); await p.click('#button-account'); await wait(2000);
      for (const [k, v] of Object.entries({ firstname: 'Anna', lastname: 'Test', email: mail, telephone: '12345678', 'address-1': 'Street 1', city: 'Berlin', postcode: '10115' })) await p.fill('#input-payment-' + k, v);
      await p.selectOption('#input-payment-country', { label: 'Germany' }); await wait(1200); await p.locator('#input-payment-zone').selectOption({ index: 1 }); await p.click('#button-guest'); await wait(2500);
      const sh = p.locator('#button-shipping-method'); if (await sh.count() && await sh.isVisible()) { await sh.click(); await wait(2500); }
    }
  }
  return await p.locator(METHOD).count() > 0;
}
const COIN = PS ? 'select[name=tavarov_pay_coin]' : '#tavarov-pay-coin', NET = PS ? 'select[name=tavarov_pay_network]' : '#tavarov-pay-network';
async function pick(p) { // choose our method, up to the coin and the network
  await p.locator(METHOD).first().check({ force: true }); await wait(500);
  if (PS) { for (const l of await p.locator('input[name^="conditions_to_approve"]').all()) await l.check({ force: true }); await wait(400); }
  else if (V === '4') { await p.click('#button-payment-method'); await wait(2500); for (const a of await p.locator('input[name=agree]').all()) if (await a.isVisible()) await a.check(); await wait(1500); await p.waitForSelector(COIN); }
  else { await p.locator('#collapse-payment-method input[name=agree]').check(); await p.click('#button-payment-method'); await wait(2500); await p.waitForSelector(COIN); }
}
const nets = p => p.locator(NET).first().locator('option:not([hidden])').evaluateAll(o => o.map(x => x.value));
const choose = async (p, c, x) => { await p.locator(COIN).first().selectOption(c); await p.locator(NET).first().selectOption(x); };
async function place(p) { await (PS && !/controller=result/.test(p.url()) ? p.locator('#payment-confirmation button').first() : PS ? p.locator('form.tavarov-pay button') : p.locator('#button-confirm')).click(); await p.waitForURL(/wallet\.tavarov/, { timeout: 25000 }).catch(() => p.screenshot({ path: `/tmp/${S}-err.png`, fullPage: true })); return (await st()).invoices.pop(); }
const ref = i => i.md.ref, order = i => PS ? sql(`select current_state from ps_orders where id_cart=${ref(i)}`) : sql(`select order_status_id from oc_order where order_id=${ref(i)}`);
const PAID = PS ? sql("select value from ps_configuration where name='PS_OS_PAYMENT'") : '2', NEW = PS ? sql("select value from ps_configuration where name='TAVAROV_PAY_STATE'") : '0';
const settle = async (i, amount) => { await say('/_pay', { id: i.h, ...(amount ? { amount } : {}) }); await say('/_cron'); await wait(500); return (await st()).hooks.filter(h => h.id === i.h).pop(); };
const kept = () => JSON.parse((PS ? sql("select value from ps_configuration where name='TAVAROV_PAY_SHOPS'") : sql("select value from oc_tavarov_pay_cache where name='shops'")).replace(/\\\\/g, '\\') || '[]');

if (WAY === 'update') {
  const K = 'tp_live_' + 'A'.repeat(43), W = '0x' + '7c'.repeat(20), hook = PS ? B + '/index.php?fc=module&module=tavarovpay&controller=webhook' : `${B}/index.php?route=extension/${V === '4' ? 'tavarov_pay/payment/tavarov_pay.' : 'payment/tavarov_pay/'}webhook`;
  await say('/_account', { w: W, key: K, secret: 'whsec_' + 'b'.repeat(30), url: hook }); const have = (await st()).shops.length;
  const p = await customer(); await toMethods(p); await pick(p); await choose(p, 'USDT', 'bnb'); const i = await place(p); ok('version 1.0.0: an order by the API key', i.w === W && !i.shop && order(i) === NEW, i);
  const p2 = await customer(); await toMethods(p2); await pick(p2); await choose(p2, 'USDT', 'bnb'); const i2 = await place(p2); console.log(execSync(COMMAND, { shell: '/bin/bash' }).toString().slice(-300));
  let q = await customer(); q.back = i.r; await q.goto('https://wallet.tavarov.com/x'); await q.click('#back'); await wait(3500); ok('updated: a link to an order made before still opens', /have not seen the payment/.test(await q.innerText('body')), [i.r, (await q.innerText('body')).slice(0, 300)]);
  await choose(q, 'USDC', 'base'); const j = await place(q); ok('updated: the shop still works by the key', j.w === W && !j.shop && ref(j) === ref(i), j);
  let h = await settle(j); ok('and gets paid', h?.status === 200 && order(j) === PAID, [h, order(j)]);
  await own.goto(page); let t = (await own.innerText(PS ? '#content' : 'body')).replace(/\s+/g, ' '); ok('settings: the key is in use, its fields are shown', !await seen('evm') && await seen('key') && /At checkout, USDT on/.test(t), t.slice(0, 900)); await own.screenshot({ path: `/tmp/${S}-key.png`, fullPage: true });
  t = await save({}); ok('saved as is: stays on the key', !await seen('evm') && (await st()).shops.length === have, t.slice(0, 600));
  t = await save({ mode: 'address', evm: A }); ok('the owner moves to the address', /Connected/.test(t) && t.includes(A) && (await st()).shops.length === have + 1, t.slice(0, 900));
  h = await settle(i2); ok('a link made before the update is paid: the order is paid', h?.status === 200 && order(i2) === PAID, [h, order(i2)]);
  q = await customer(); await toMethods(q); await pick(q); await choose(q, 'USDT', 'bnb'); const k = await place(q); ok('new orders pay the address', k.w === A.toLowerCase() && !!k.shop, k); h = await settle(k); ok('and get paid', h?.status === 200 && order(k) === PAID, [h, order(k)]);
  t = await save({ mode: 'key' }); q = await customer(); await toMethods(q); await pick(q); await choose(q, 'USDT', 'bnb'); const m = await place(q); ok('back to the key: works too', m.w === W && !m.shop, m);
  await br.close(); console.log(bad ? `--- ${bad} FAILED` : '--- all ok'); process.exit(bad ? 1 : 0);
}
const n0 = (await st()).shops.length, shops = async () => (await st()).shops.slice(n0);
{ let t = await save({});
  ok('nothing is set: one line says what to do', /Paste your wallet address below and save/.test(t) && !/Connected/.test(t), t.slice(0, 600));
  ok('only the address fields are shown', await seen('evm') && !await seen('key') && !await seen('secret'));
  await own.selectOption(field('mode'), 'key'); ok('the key fields appear when a key is chosen', !await seen('evm') && await seen('key') && await seen('secret'));
  t = await save({ evm: A.slice(0, -1) }); ok('too short: refused at once', /does not look like/.test(t), t.slice(0, 600));
  t = await save({ evm: A.slice(0, -1) + '6' }); ok('typo: the owner is told', /Not connected/.test(t) && /There is a typo/.test(t), t.slice(0, 600));
  t = await save({ evm: '0x55d398326f99059fF775485246999027B3197955' }); ok('address of a coin: refused', /smart contract/.test(t), t.slice(0, 600));
  t = await save({ evm: '0x' + '0'.repeat(40) }); ok('nobody\'s address: refused', /Nobody owns/.test(t), t.slice(0, 600));
  await say('/_set', { down: true }); t = await save({ evm: A }); await say('/_set', { down: false }); ok('no answer: says to save again', /did not answer/.test(t), t.slice(0, 600));
  const p = await customer(); ok('not connected: customers do not see the method', !await toMethods(p)); ok('no shop was connected so far', (await shops()).length === 0); }
{ const t = await save({ evm: A }), s = await shops(); await own.screenshot({ path: `/tmp/${S}-connected.png`, fullPage: true });
  ok('right address: connected and shown', /Connected\. Money goes straight/.test(t) && t.includes(A), t.slice(0, 900));
  ok('it says what customers can choose', /USDT on: BNB Chain, Ethereum, X Layer(?! *,)/.test(t) && /USDC on: BNB Chain, Ethereum, Base, X Layer/.test(t), t.slice(0, 900));
  ok('one shop at the API, https webhook', s.length === 1 && s[0].w === A.toLowerCase() && s[0].webhook?.url.startsWith(B + '/') && s[0].app.startsWith(PS ? 'prestashop/1.1.0' : 'opencart/1.1.0 ('), s);
  await save({}); ok('saving again makes no second connection', (await shops()).length === 1); }
let first;
{ const p = await customer(); ok('customers see the method', await toMethods(p)); await pick(p); await p.locator(COIN).first().selectOption('USDC'); ok('USDC with Base, no Solana and Aptos', (await nets(p)).join() === 'bnb,ethereum,base,xlayer', await nets(p));
  await choose(p, 'USDC', 'base'); const i = first = await place(p); ok('invoice pays the owner\'s address', i?.w === A.toLowerCase() && i.net === 'base' && i.shop === (await shops())[0].id && order(i) === NEW, i);
  const h = await settle(i); ok('signed webhook, the order is paid', h?.status === 200 && h.url.startsWith(B) && order(i) === PAID, [h, order(i)]);
  const u = (await shops())[0].webhook.url, raw = JSON.stringify({ type: 'invoice.paid', data: { id: i.h } });
  const r = await p.evaluate(async ([u, raw]) => (await fetch(u, { method: 'POST', body: raw })).status, [new URL(u).pathname + new URL(u).search, raw]).catch(() => 0);
  const q = await customer(); await q.goto(B); const r2 = await q.evaluate(async ([u, raw]) => (await fetch(u, { method: 'POST', body: raw })).status, [u, raw]); ok('unsigned webhook is refused', r2 === 401, [r, r2]);
  if (!PS) { const link = k => `${B}/index.php?route=extension/${V === '4' ? 'tavarov_pay/payment/tavarov_pay.' : 'payment/tavarov_pay/'}result&order_id=${ref(i)}&key=${k}&r=1&stay=1`, sig = s => crypto.createHmac('sha256', 'tavarov|' + s).update('order|' + ref(i)).digest('hex').slice(0, 40);
    const see = async k => { await q.goto(link(k)); return /has been received/.test(await q.innerText('body')); };
    ok('the order cannot be opened with a guessed key', !await see(sig('')) && !await see('0'.repeat(40)) && await see(sig(sql("select value from oc_tavarov_pay_cache where name='salt'")))); } }
{ const p = await customer(); await toMethods(p); await pick(p); await choose(p, 'USDT', 'bnb'); const i = await place(p);
  const t = await save({ evm: A2 }); ok('new address: a new connection', /Connected/.test(t) && t.includes(A2) && (await shops()).length === 2 && kept().length === 2, t.slice(0, 700));
  p.back = i.r; await p.goto('https://wallet.tavarov.com/x'); await p.click('#back'); await wait(3500); ok('the customer comes back unpaid', /have not seen the payment/.test(await p.innerText('body')), [i.r, (await p.innerText('body')).slice(0, 300)]);
  await choose(p, 'USDT', 'bnb'); const i2 = await place(p); ok('a new link pays the new address, the old one is not offered again', i2.h !== i.h && i2.w === A2 && ref(i2) === ref(i), [i.h, i2]);
  const h = await settle(i); ok('money sent on the old link still pays the order', h?.status === 200 && order(i) === PAID, [h, order(i)]);
  const h2 = await settle(i2); ok('a second payment does not break it', h2?.status === 200 && order(i) === PAID, h2); }
{ await say('/_set', { down: true }); const t = await save({ evm: A3 }); await say('/_set', { down: false }); const p = await customer();
  ok('address changed while the API is silent: method hidden, no money to the old address', /did not answer/.test(t) && !await toMethods(p), t.slice(0, 600));
  const t2 = await save({}); const q = await customer(); ok('saved again: works', /Connected/.test(t2) && await toMethods(q) && (await shops()).length === 3, t2.slice(0, 600)); }
{ const t = await save({ evm: '', solana: SOL, aptos: APT }); const p = await customer(); ok('no 0x… address: only Solana and Aptos', /Connected/.test(t) && await toMethods(p) && (await pick(p), (await nets(p)).join() === 'solana,aptos'), [t.slice(0, 700)]);
  await choose(p, 'USDC', 'solana'); const i = await place(p); ok('Solana invoice to the owner\'s address', i?.net === 'solana' && JSON.stringify(i).includes(SOL), i);
  const q = await customer(); await toMethods(q); await pick(q); await choose(q, 'USDT', 'aptos'); const j = await place(q); ok('Aptos invoice, address in full form', j.net === 'aptos' && JSON.stringify(j).includes('0x0' + APT.slice(2)), j); }
{ reset(); const t0 = await save({}), n1 = (await shops()).length, t = await save({ evm: A2, solana: '', aptos: '' });
  ok('module reset, the same address pasted: the same connection', /Paste your wallet address/.test(t0) && /Connected/.test(t) && (await shops()).length === n1, [n1, (await shops()).length, t.slice(0, 500)]); }
console.log('owner\'s js errors', ownErr.slice(0, 4)); await br.close(); console.log(bad ? `--- ${bad} FAILED` : '--- all ok');
