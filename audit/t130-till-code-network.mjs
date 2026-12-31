/* t130: the buyer scans the code of the till (till/www) and then changes the
   network by hand. 31 December 2026 the owner did exactly this on his iPhone:
   scanned on BNB Chain, chose Aptos, and the wallet only wiped the payment.
   1. the code says which networks the shop takes; the wallet names them;
   2. Aptos is taken: the same code is paid there, to the shop's Aptos address;
   3. a network the shop does not take: said in words, one tap leads back;
   4. another coin of the same network is fine too, another sum is not;
   5. money only on Aptos: the wallet goes there by itself;
   6. a till without an Aptos address, a code of one network: words, not silence;
   7. while a payment is leaving, a change of the network touches nothing.
   Run: node audit/t130-till-code-network.mjs */
import { boot, reporter, answerConfirm } from './boot.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const APT = require('../www/lib/aptcore.js'), nacl = require('../www/lib/nacl-fast.min.js'), C = require('../till/www/core.js'), crypto = require('node:crypto');
const R = reporter(), USDT = C.NETS.aptos.tokens.USDT.a, USDC = C.NETS.aptos.tokens.USDC.a;
const SHOP = '0x5e11e7c0ffee000000000000000000000000beef', SHOPA = '0x' + '5a'.repeat(32);
const { browser, page, errors } = await boot({ role: 'buyer' });
const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });

const st = { sent: [], hold: null };
await page.route(/https:\/\/[a-z.]*aptoslabs\.com\/.*/, async route => {
  const req = route.request(), p = new URL(req.url()).pathname.replace(/^\/v1/, ''), J = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
  if (p === '/graphql') return J({ data: { fungible_asset_activities: [] } });
  if (p === '/view'){ const b = JSON.parse(req.postData()); return J([b.function === '0x1::coin::balance' ? '50000000' : b.arguments[1] === USDT ? '12500000' : b.arguments[1] === USDC ? '3250000' : '50000000']); }
  if (p.startsWith('/accounts/')) return J({ sequence_number: '4', authentication_key: await page.evaluate(() => wallet.aptos.address) });
  if (p === '/estimate_gas_price') return J({ gas_estimate: 100 });
  if (p === '/transactions/simulate') return J([{ success: true, vm_status: 'Executed successfully', gas_used: '180' }]);
  if (p === '/transactions'){ const body = req.postDataBuffer(); if (st.hold) await st.hold; st.sent.push(APT.hex(new Uint8Array(body))); return J({ hash: '0x' + crypto.createHash('sha256').update(body).digest('hex') }, 202); }
  if (p.startsWith('/transactions/by_hash/')) return J({ type: 'user_transaction', success: true, vm_status: 'Executed successfully' });
  return J({ message: p }, 404);
});
const see = () => page.evaluate(() => ({ net: network, to: document.getElementById('sendTo').value, amt: document.getElementById('sendAmount').value, cur: document.getElementById('sendCurrency').value,
  inv: scannedInvoice, box: document.getElementById('scanIntentBox').textContent, hidden: document.getElementById('scanIntentBox').classList.contains('hidden'), btn: !!document.querySelector('#scanIntentBox button'), pend: pendingSend && [pendingSend.to, pendingSend.currency, pendingSend.amount] }));
const go = async n => { await page.evaluate(n => switchNetwork(n), n); await page.waitForTimeout(350); return see(); };
const cache = o => page.evaluate(o => { const all = {}; for (const [n, b] of Object.entries(o)) all[balCacheId(n, addressFor(n, wallet))] = { at: Date.now(), b }; localStorage.setItem('tavarov.balcache.v1', JSON.stringify(all)); }, o);
const scan = async line => { await page.evaluate(() => { tab = 'pay'; setPayMode('buy'); }); await page.waitForTimeout(150); await page.evaluate(l => applyScannedPayment(l), line); await page.waitForTimeout(500); return see(); };
const code = (o = {}) => { const id = C.newId(); return { id, line: C.counterLink({ to: SHOP, apt: SHOPA, id, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'aptos:USDT', 'aptos:USDC'], first: 'bnb:USDT', cents: 10n, name: 'Кофейня', ...o }) }; };

await page.evaluate(() => { lang = 'ru'; });
await cache({ bnb: { USDT: 5 } });
let c = code(), s = await scan(c.line);
R.ok('1. the code opens on BNB Chain, where the money is', s.net === 'bnb' && s.to === SHOP && s.amt === '0.10' && s.cur === 'USDT' && s.inv === c.id, JSON.stringify(s));
R.ok('1. the other networks of the shop are named', /Эту кассу можно оплатить и в сети: Base, Aptos — переключите сеть вверху/.test(s.box), s.box);

s = await go('aptos');
R.ok('2. AFTER THE CHANGE TO APTOS THE SAME CODE IS PAID THERE', s.net === 'aptos' && s.to === SHOPA && s.amt === '0.10' && s.cur === 'USDT' && s.inv === c.id && !s.btn, JSON.stringify(s));
await page.evaluate(() => reviewSend()); await page.waitForTimeout(300);
R.ok('2. the last look shows the network and the sum', /0\.10 USDT · Aptos/.test(await page.evaluate(() => document.getElementById('confirmAmount').textContent)));
page.evaluate(() => doSend()); await answerConfirm(page, 'testpassword1', 5000);
await page.waitForFunction(() => !document.getElementById('sendResult').classList.contains('hidden') && !document.getElementById('confirmSendBtn').disabled, null, { timeout: 40000 }).catch(() => {});
const want = APT.hex(APT.entryFunction(C.NETS.aptos.pay + '::pay::pay', [], [APT.arg.addr(USDT), APT.arg.addr(SHOPA), APT.arg.u64(100000), APT.arg.addr('0x0'), APT.arg.bytes(c.id)])).slice(2);
R.ok('2. one call pay::pay(USDT, shop, 100000, 0x0, the number of the till)', st.sent.length === 1 && st.sent[0].includes(want), st.sent.length + ' ' + (await page.evaluate(() => document.getElementById('sendResult').innerText)).slice(0, 200));

c = code(); await page.evaluate(() => switchNetwork('bnb')); await cache({ bnb: { USDT: 5 } }); s = await scan(c.line); s = await go('solana');
R.ok('3. a network the shop does not take: in words, with the way back', s.box.startsWith('В сети Solana по этому коду заплатить нельзя. Можно в сети: BNB Chain, Base, Aptos.') && /Вернуться в BNB Chain/.test(s.box) && s.btn, s.box);
await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); let r = await see();
R.ok('3. nothing goes further, nothing is wiped, no alert', !r.pend && r.amt === '0.10' && dialogs.length === 0, JSON.stringify([r, dialogs]));
await page.click('#scanIntentBox button'); await page.waitForTimeout(400); s = await see();
R.ok('3. one tap leads back and the payment is whole', s.net === 'bnb' && s.to === SHOP && s.amt === '0.10' && s.cur === 'USDT' && s.inv === c.id && !s.btn, JSON.stringify(s));
s = await go('base'); R.ok('3. Base: only USDC there, the coin follows', s.net === 'base' && s.to === SHOP && s.cur === 'USDC' && s.inv === c.id, JSON.stringify(s));
await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await go('aptos');
R.ok('3. a change at the last look closes it and fills the new way in', !s.pend && s.to === SHOPA && s.net === 'aptos' && s.cur === 'USDC' && await page.evaluate(() => document.getElementById('sendConfirm').classList.contains('hidden')), JSON.stringify(s));

await page.selectOption('#sendCurrency', 'USDT'); await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await see();
R.ok('4. the other coin the shop takes here is fine', s.pend && s.pend[1] === 'USDT', JSON.stringify([s.pend, dialogs])); await page.evaluate(() => cancelSend());
await page.selectOption('#sendCurrency', 'native'); await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await see(); R.ok('4. a coin it does not take is stopped', !s.pend && dialogs.length === 1, JSON.stringify(dialogs));
await page.selectOption('#sendCurrency', 'USDT'); await page.fill('#sendAmount', '0.09'); await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await see(); R.ok('4. another sum is stopped', !s.pend && dialogs.length === 2, JSON.stringify(dialogs)); dialogs.length = 0;

await page.evaluate(() => switchNetwork('bnb')); await cache({ bnb: { USDT: 0.05, USDC: 0 }, aptos: { USDT: 0, USDC: 3 } }); s = await scan(code().line);
R.ok('5. money only on Aptos: the wallet goes there by itself', s.net === 'aptos' && s.cur === 'USDC' && s.to === SHOPA && /переключился на Aptos/.test(s.box), JSON.stringify(s));

await cache({ bnb: { USDT: 5 } }); await page.evaluate(() => switchNetwork('bnb')); s = await scan(code({ apt: undefined }).line); s = await go('aptos');
R.ok('6. a till without an Aptos address says so', s.box.startsWith('В сети Aptos по этому коду заплатить нельзя. Можно в сети: BNB Chain, Base.') && s.to === SHOP, s.box);
await page.evaluate(() => switchNetwork('bnb')); s = await scan('tavarov:pay?m=' + SHOP + '&net=bnb&cur=USDT&amt=7&inv=0x' + 'cd'.repeat(32)); s = await go('eth');
R.ok('6. a code of one network too', s.box.startsWith('В сети Ethereum по этому коду заплатить нельзя. Можно в сети: BNB Chain.'), s.box); s = await go('bnb'); R.ok('6. and back again', s.amt === '7' && s.cur === 'USDT' && !s.btn, JSON.stringify(s));
await page.evaluate(() => { document.getElementById('sendTo').value = ''; sendToInput(document.getElementById('sendTo')); }); s = await go('eth'); R.ok('6. the address is wiped by hand: the code is forgotten', s.hidden && !s.btn, JSON.stringify(s));
for (const bad of ['', 'A'.repeat(42), 'A'.repeat(43), '*'.repeat(43)]){ await page.evaluate(() => switchNetwork('bnb')); s = await scan(code().line.replace(/&ap=[\w-]+/, bad && '&ap=' + bad)); s = await go('aptos'); R.ok('6. a spoilt Aptos address is not taken: ' + (bad.slice(0, 3) || 'none'), /В сети Aptos по этому коду заплатить нельзя/.test(s.box), s.box); }

st.sent = []; await page.evaluate(() => switchNetwork('aptos')); c = code(); await scan(c.line); s = await go('aptos'); let free; st.hold = new Promise(ok => { free = ok; });
await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); page.evaluate(() => doSend()); await answerConfirm(page, 'testpassword1', 5000); await page.waitForTimeout(1500);
const busy = await page.evaluate(() => document.getElementById('confirmSendBtn').disabled); s = await go('bnb');
R.ok('7. while it is leaving, nothing is filled in anew', busy && s.to === SHOPA && s.pend && s.pend[0] === SHOPA, JSON.stringify([busy, s])); free(); await page.waitForTimeout(2500);
R.ok('7. it left once, to the right place', st.sent.length === 1 && st.sent[0].includes(APT.hex(APT.arg.addr(SHOPA)).slice(2)), String(st.sent.length)); s = await see(); R.ok('7. afterwards the form is empty', s.to === '' && s.amt === '' && s.inv === '', JSON.stringify(s));

await browser.close();
const pass = R.done(errors.filter(x => !/requestfailed|ERR_|Failed to load resource|net::/.test(x)));
process.exit(pass ? 0 : 1);
