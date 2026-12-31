/* t131: the reusable code of the till (till/www, 1 January 2027). It is printed
   once: there is no amount in it and no number of an invoice. The buyer types
   the amount, the wallet makes up the number and ends it in thirty zeros and 01,
   so that the till knows the payment.
   1. the wallet opens where the buyer has most dollars, the amount is his to type;
   2. another network: the same amount, the same number, the shop's address there;
   3. what leaves is a payment through the contract with that number;
   4. the next scan is another payment; the old amount does not stay in the field;
   5. no money anywhere: the network that is open, or the one the shop prefers;
   6. a network the shop does not take: words and the way back, the amount stays;
   7. a reusable code with an amount: the amount cannot be changed;
   8. rubbish instead of a code is not taken.
   Run: node audit/t131-reusable-code.mjs */
import { boot, reporter, answerConfirm } from './boot.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const APT = require('../www/lib/aptcore.js'), C = require('../till/www/core.js'), crypto = require('node:crypto');
const R = reporter(), USDT = C.NETS.aptos.tokens.USDT.a, USDC = C.NETS.aptos.tokens.USDC.a;
const SHOP = '0x5e11e7c0ffee000000000000000000000000beef', SHOPA = '0x' + '5a'.repeat(32);
const { browser, page, errors } = await boot({ role: 'buyer' });
const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
const st = { sent: [], calls: [] };
await page.route(/https:\/\/[a-z.]*aptoslabs\.com\/.*/, async route => {
  const req = route.request(), p = new URL(req.url()).pathname.replace(/^\/v1/, ''), J = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
  if (p === '/graphql') return J({ data: { fungible_asset_activities: [] } });
  if (p === '/view'){ const b = JSON.parse(req.postData()); return J([b.function === '0x1::coin::balance' ? '50000000' : b.arguments[1] === USDT ? '12500000' : b.arguments[1] === USDC ? '3250000' : '50000000']); }
  if (p.startsWith('/accounts/')) return J({ sequence_number: '4', authentication_key: await page.evaluate(() => wallet.aptos.address) });
  if (p === '/estimate_gas_price') return J({ gas_estimate: 100 });
  if (p === '/transactions/simulate') return J([{ success: true, vm_status: 'Executed successfully', gas_used: '180' }]);
  if (p === '/transactions'){ const body = req.postDataBuffer(); st.sent.push(APT.hex(new Uint8Array(body))); return J({ hash: '0x' + crypto.createHash('sha256').update(body).digest('hex') }, 202); }
  if (p.startsWith('/transactions/by_hash/')) return J({ type: 'user_transaction', success: true, vm_status: 'Executed successfully' });
  return J({ message: p }, 404);
});
const see = () => page.evaluate(() => ({ net: network, to: document.getElementById('sendTo').value, amt: document.getElementById('sendAmount').value, cur: document.getElementById('sendCurrency').value,
  inv: scannedInvoice, box: document.getElementById('scanIntentBox').textContent, hidden: document.getElementById('scanIntentBox').classList.contains('hidden'), btn: !!document.querySelector('#scanIntentBox button'),
  pend: pendingSend && [pendingSend.to, pendingSend.currency, pendingSend.amount, pendingSend.invoice, pendingSend.merchant], focus: document.activeElement && document.activeElement.id }));
const go = async n => { await page.evaluate(n => switchNetwork(n), n); await page.waitForTimeout(350); return see(); };
const cache = o => page.evaluate(o => { const all = {}; for (const [n, b] of Object.entries(o)) all[balCacheId(n, addressFor(n, wallet))] = { at: Date.now(), b }; localStorage.setItem('tavarov.balcache.v1', JSON.stringify(all)); }, o);
const scan = async line => { await page.evaluate(() => { tab = 'pay'; setPayMode('buy'); }); await page.waitForTimeout(150); await page.evaluate(l => applyScannedPayment(l), line); await page.waitForTimeout(500); return see(); };
const code = (o = {}) => C.counterLink({ to: SHOP, apt: SHOPA, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'aptos:USDT', 'aptos:USDC'], first: 'bnb:USDT', name: 'Кофейня', ...o });
const marked = id => /^0x[0-9a-f]{32}0{30}01$/.test(id) && C.fromStand(id) && !C.fromTill(id);

await page.evaluate(() => { lang = 'ru'; refreshBalances = async () => {}; balCacheSave = () => {}; });          // the balances are the ones given below
await cache({ bnb: { USDT: 5 }, base: { USDC: 20 }, aptos: { USDT: 7 } });
await page.evaluate(() => { document.getElementById('sendAmount').value = '99'; });
let s = await scan(code()), id = s.inv;
R.ok('1. the code opens where the buyer has most dollars', s.net === 'base' && s.cur === 'USDC' && s.to === SHOP, JSON.stringify(s));
R.ok('1. the amount is empty and waits for him', s.amt === '' && s.focus === 'sendAmount', JSON.stringify([s.amt, s.focus]));
R.ok('1. it says whose shop it is, that he types the amount, and the other networks', /Продавец: Кофейня\. Суммы нет — введите её сами, как скажет продавец\. Эту кассу можно оплатить и в сети: BNB Chain, Aptos — переключите сеть вверху/.test(s.box), s.box);
R.ok('1. the number of the payment is made here and marked', marked(id), id);
R.ok('1. and not a word about a bill that nobody has made', !/Счёт на кассе не выставлен/.test(s.box));
await page.evaluate(() => reviewSend()); await page.waitForTimeout(150); s = await see();
R.ok('1. without an amount nothing goes further', !s.pend && dialogs.length === 1, JSON.stringify(dialogs)); dialogs.length = 0;

await page.fill('#sendAmount', '3.5'); s = await go('aptos');
R.ok('2. AFTER A CHANGE OF THE NETWORK THE AMOUNT AND THE NUMBER STAY', s.net === 'aptos' && s.to === SHOPA && s.amt === '3.5' && s.cur === 'USDT' && s.inv === id && !s.btn, JSON.stringify(s));
await page.selectOption('#sendCurrency', 'USDC'); s = await go('bnb'); R.ok('2. and back: the coin he chose, if there is any of it, or the one he has', s.net === 'bnb' && s.to === SHOP && s.cur === 'USDT' && s.amt === '3.5' && s.inv === id, JSON.stringify(s));
await cache({ bnb: { USDT: 5, USDC: 2 }, aptos: { USDT: 7, USDC: 1 } }); await go('aptos'); await page.selectOption('#sendCurrency', 'USDC'); s = await go('bnb'); R.ok('2. the coin he chose stays when he has it', s.cur === 'USDC', JSON.stringify(s));
await page.selectOption('#sendCurrency', 'USDT'); s = await go('aptos');
await page.evaluate(() => reviewSend()); await page.waitForTimeout(300); s = await see();
R.ok('3. the last look: the shop, the amount, the number', s.pend && s.pend[0] === SHOPA && s.pend[1] === 'USDT' && s.pend[2] === '3.5' && s.pend[3] === id && s.pend[4] === SHOPA && /3\.5 USDT · Aptos/.test(await page.evaluate(() => document.getElementById('confirmAmount').textContent)), JSON.stringify([s, dialogs]));
page.evaluate(() => doSend()); await answerConfirm(page, 'testpassword1', 5000);
await page.waitForFunction(() => !document.getElementById('sendResult').classList.contains('hidden') && !document.getElementById('confirmSendBtn').disabled, null, { timeout: 40000 }).catch(() => {});
const want = APT.hex(APT.entryFunction(C.NETS.aptos.pay + '::pay::pay', [], [APT.arg.addr(USDT), APT.arg.addr(SHOPA), APT.arg.u64(3500000), APT.arg.addr('0x0'), APT.arg.bytes(id)])).slice(2);
R.ok('3. one call pay::pay(USDT, shop, 3500000, 0x0, the marked number)', st.sent.length === 1 && st.sent[0].includes(want), st.sent.length + ' ' + (await page.evaluate(() => document.getElementById('sendResult').innerText)).slice(0, 200));
s = await see(); R.ok('3. afterwards the form is empty', s.to === '' && s.amt === '' && s.inv === '', JSON.stringify(s));

s = await scan(code()); R.ok('4. the next scan is another payment', marked(s.inv) && s.inv !== id && s.amt === '', JSON.stringify(s));
await page.fill('#sendAmount', '77'); const was = s.inv; s = await scan(code()); R.ok('4. the same code again: empty again, a new number', s.amt === '' && marked(s.inv) && s.inv !== was, JSON.stringify(s));
await page.fill('#sendAmount', '77'); s = await scan(code({ id: C.newId(), cents: 10n })); R.ok('4. an ordinary code after it brings its own amount', s.amt === '0.10' && C.fromTill(s.inv), JSON.stringify(s));

await cache({}); await page.evaluate(() => switchNetwork('base')); s = await scan(code()); R.ok('5. no money anywhere: the network that is open', s.net === 'base' && s.cur === 'USDC', JSON.stringify(s));
await page.evaluate(() => switchNetwork('solana')); s = await scan(code()); R.ok('5. the shop does not take it: the one it prefers', s.net === 'bnb' && s.cur === 'USDT', JSON.stringify(s));
await page.fill('#sendAmount', '4.25'); s = await go('eth');
R.ok('6. a network the shop does not take: words and the way back', /В сети Ethereum по этому коду заплатить нельзя\. Можно в сети: BNB Chain, Base, Aptos/.test(s.box) && s.btn && s.amt === '4.25', JSON.stringify(s));
await page.click('#scanIntentBox button'); await page.waitForTimeout(400); s = await see(); R.ok('6. one tap, and the payment is whole', s.net === 'bnb' && s.to === SHOP && s.amt === '4.25' && marked(s.inv) && !s.btn, JSON.stringify(s));

const fixed = code().replace('&w=', '&amt=2.00&w='); s = await scan(fixed);
R.ok('7. a reusable code with an amount: it is filled in, the number is new and marked', s.amt === '2.00' && marked(s.inv) && /Сумма: 2\.00 USDT/.test(s.box), JSON.stringify(s));
await page.fill('#sendAmount', '1.99'); await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await see(); R.ok('7. another amount is stopped', !s.pend && dialogs.length === 1, JSON.stringify(dialogs)); dialogs.length = 0;

for (const [why, bad] of [['no ways to pay', code().replace(/&w=\d+/, '&w=0')], ['a way that is not there', code().replace('cur=USDT', 'cur=DOGE')]]){ s = await scan(bad); R.ok('8. ' + why + ': no marked number, no silent payment', !marked(s.inv), JSON.stringify(s)); await page.evaluate(() => clearScannedPaymentFields()); }

await browser.close();
const pass = R.done(errors.filter(x => !/requestfailed|ERR_|Failed to load resource|net::/.test(x)));
process.exit(pass ? 0 : 1);
