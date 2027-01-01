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
   8. rubbish instead of a code is not taken;
   9. the till has a sale open: its amount and its number come by themselves,
      the buyer chooses the network; a new amount replaces the old one until he
      looks at the last page; our server silent or talking nonsense: as in 1;
   10. a payment on Solana by the lent amount, and the till knows its own sale in
      the very bytes that the wallet has sent.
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

/* 9. What the till lends to the printed code (functions/api/stand.js). */
const lent = { now: null, n: 0, urls: new Set() }, SOL = require('../till/www/lib/solcore.js'), SHOPS = 'GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB', CH = 'ABCDEFGH23456723';
await page.route(/\/api\/stand\?/, route => { lent.n++; lent.urls.add(new URL(route.request().url()).search); return lent.now === 'down' ? route.abort() : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(lent.now || { empty: true }) }); });
const live = code({ c: CH, sol: SHOPS, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'aptos:USDT', 'solana:USDT', 'solana:USDC'] }), id1 = C.newId(), id2 = C.newId();
await cache({ bnb: { USDT: 5 }, base: { USDC: 20 }, aptos: { USDT: 7 }, solana: { USDC: 30 } });
lent.now = { a: '6.50', i: id1, left: 800 }; s = await scan(live); await page.waitForTimeout(400); s = await see();
R.ok('9. THE AMOUNT OF THE TILL IS THERE, where there is enough money, under the number of the sale', s.amt === '6.50' && s.inv === id1 && s.net === 'base' && s.cur === 'USDC' && s.to === SHOP, JSON.stringify(s));
R.ok('9. and nobody is asked to type it', /Продавец: Кофейня\. Сумма: 6\.50 USDC/.test(s.box) && !/введите её сами/.test(s.box), s.box);
R.ok('9. the question carries the number of the counter and nothing else', [...lent.urls].join() === '?c=' + CH, [...lent.urls].join());
s = await go('solana'); R.ok('9. on Solana: the address of Solana, the same sale', s.net === 'solana' && s.to === SHOPS && s.amt === '6.50' && s.inv === id1 && s.cur === 'USDC', JSON.stringify(s));
await page.fill('#sendAmount', '6.00'); await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await see(); R.ok('9. another amount is stopped', !s.pend && dialogs.length === 1, JSON.stringify(dialogs)); dialogs.length = 0;
lent.now = { a: '7.25', i: id2 }; await page.waitForTimeout(3200); s = await see(); R.ok('9. the cashier corrects himself: the new amount, the network he chose stays', s.amt === '7.25' && s.inv === id2 && s.net === 'solana', JSON.stringify(s));
await page.evaluate(() => reviewSend()); await page.waitForTimeout(200); s = await see(); R.ok('9. the last look', s.pend && s.pend[0] === SHOPS && s.pend[2] === '7.25' && s.pend[3] === id2, JSON.stringify(s.pend));
lent.now = { a: '1.00', i: C.newId() }; await page.waitForTimeout(3200); s = await see(); R.ok('9. nothing changes under his finger there', s.pend && s.pend[2] === '7.25' && s.amt === '7.25' && s.inv === id2, JSON.stringify(s)); await page.evaluate(() => cancelSend());
lent.now = { empty: true }; await page.waitForTimeout(3000); s = await see(); R.ok('9. the sale is over at the till: what he sees stays', s.amt === '7.25' && s.inv === id2, JSON.stringify(s));
await page.evaluate(() => clearScannedPaymentFields()); await page.waitForTimeout(300); const quiet = lent.n; await page.waitForTimeout(3200); R.ok('9. the code is gone, nobody asks any more', lent.n <= quiet + 1, lent.n - quiet);
lent.now = null; s = await scan(live); R.ok('9. no sale yet: empty, his to type', s.amt === '' && marked(s.inv) && /введите её сами/.test(s.box), JSON.stringify(s)); await page.fill('#sendAmount', '3'); lent.now = { a: '9.10', i: id1 }; await page.waitForTimeout(3200); s = await see(); R.ok('9. it comes a little later by itself', s.amt === '9.10' && s.inv === id1, JSON.stringify(s));
for (const bad of ['down', { a: '1e3', i: id1 }, { a: '5.00', i: '0x' + 'ab'.repeat(32) }, { a: '5.00' }, []]){ lent.now = bad; s = await scan(live); await page.waitForTimeout(300); s = await see(); R.ok('9. not taken: ' + JSON.stringify(bad), s.amt === '' && marked(s.inv), JSON.stringify(s)); }
await page.evaluate(() => { tab = 'wallet'; renderWalletState(); }); lent.now = { a: '4.00', i: id2 }; await page.waitForTimeout(3200); s = await see(); R.ok('9. he has left the form: nothing is filled in behind his back', s.amt === '', JSON.stringify(s));
await page.evaluate(() => clearScannedPaymentFields());

/* 10. Solana from the wallet to the till. */
const node = { sent: [], asked: new Set(), me: await page.evaluate(() => wallet.solana.address) };
await page.route(/solana-rpc\.publicnode\.com|\/api\/solrpc/, route => { const q = JSON.parse(route.request().postData()), val = v => ({ context: { slot: 1 }, value: v }); node.asked.add(q.method);
  const r = { getBalance: () => val(50000000), getLatestBlockhash: () => val({ blockhash: SOL.b58enc(new Uint8Array(32).fill(9)), lastValidBlockHeight: 9 }), getAccountInfo: () => val({ data: q.params[1].encoding === 'jsonParsed' ? { parsed: { info: { mint: C.NETS.solana.tokens.USDC.a, owner: node.me, tokenAmount: { amount: '30000000' } } } } : ['', 'base64'], lamports: 1, owner: 'x' }), getTokenAccountBalance: () => val({ amount: '30000000', decimals: 6, uiAmountString: '30' }),
    getTokenAccountsByOwner: () => val([]), sendTransaction: () => { node.sent.push(Buffer.from(q.params[0], 'base64')); return 'x'; }, getSignatureStatuses: () => val([{ confirmationStatus: 'confirmed', err: null }]), getSignaturesForAddress: () => [], getMultipleAccounts: () => val([]) }[q.method];
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r ? { jsonrpc: '2.0', id: q.id, result: r() } : { jsonrpc: '2.0', id: q.id, error: { code: 1, message: q.method } }) }); });
await page.evaluate(() => { tab = 'pay'; setPayMode('buy'); }); const id3 = C.newId(); lent.now = { a: '6.50', i: id3 }; s = await scan(live); await page.waitForTimeout(400); await go('solana'); await page.selectOption('#sendCurrency', 'USDC'); await page.evaluate(() => reviewSend()); await page.waitForTimeout(300); s = await see();
R.ok('10. ready to pay on Solana', s.pend && s.pend[0] === SHOPS && s.pend[1] === 'USDC' && s.pend[2] === '6.50' && s.pend[3] === id3, JSON.stringify(s.pend));
page.evaluate(() => doSend()); await answerConfirm(page, 'testpassword1', 5000); await page.waitForFunction(() => !document.getElementById('sendResult').classList.contains('hidden') && !document.getElementById('confirmSendBtn').disabled, null, { timeout: 40000 }).catch(() => {});
R.ok('10. one transaction has gone', node.sent.length === 1, [...node.asked].join() + ' ' + (await page.evaluate(() => document.getElementById('sendResult').innerText)).slice(0, 200));
if (node.sent.length){ const raw = node.sent[0], m = raw.subarray(1 + 64 * raw[0]); let i = 3; const len = () => { let v = 0, f = 0; for (;;){ const b = m[i++]; v |= (b & 127) << f; if (!(b & 128)) return v; f += 7; } }, take = n => m.subarray(i, i += n);
  const accountKeys = Array.from({ length: len() }, () => SOL.b58enc(take(32))); take(32); const instructions = Array.from({ length: len() }, () => ({ programIdIndex: m[i++], accounts: [...take(len())], data: SOL.b58enc(take(len())) }));
  const tx = { blockTime: Math.floor(Date.now() / 1000), meta: { err: null, innerInstructions: [] }, transaction: { message: { accountKeys, header: { numRequiredSignatures: m[0] }, instructions } } };
  globalThis.fetch = async (u, o) => { const q = JSON.parse(o.body); return { ok: true, json: async () => ({ jsonrpc: '2.0', id: q.id, result: q.method === 'getTransaction' ? tx : accountKeys.includes(q.params[0]) ? [{ signature: 'sig', err: null, blockTime: tx.blockTime }] : [] }) }; };
  const sale = { id: id3, at: Date.now(), to: SHOP, sol: SHOPS, cents: '650', routes: ['solana:USDT', 'solana:USDC'] }, l = await C.look(sale);
  R.ok('10. THE TILL SEES ITS SALE PAID: the sum, the coin, the fee', l.net === 'solana' && l.cur === 'USDC' && l.found.got === '6435000' && l.found.fee === '65000' && l.found.ours, JSON.stringify(l));
  sale.seen = { ...l.found, net: l.net, cur: l.cur, owner: l.owner, at: Date.now() }; R.ok('10. and says Paid after the second node', (await C.confirm(sale)).done === true, ''); R.ok('10. another sale is not paid by it', !(await C.look({ ...sale, id: C.newId(), scan: undefined, seen: undefined })).found, ''); }

await browser.close();
const pass = R.done(errors.filter(x => !/requestfailed|ERR_|Failed to load resource|net::/.test(x)));
process.exit(pass ? 0 : 1);
