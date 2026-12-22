/* t125: Aptos in NoN Wallet (www/index.html), 17 Dec 2026.
   The wallet runs in a real browser; the Aptos node and indexer are fake
   (page.route on *.aptoslabs.com). Every transaction the wallet submits is
   checked: decoded with lib/aptcore.js, signature verified with TweetNaCl.
   1. a new wallet gets an Aptos address (Petra path), the network is listed;
   2. balances APT / USDT / USDC from the right calls;
   3. receive shows the Aptos address;
   4. send USDT: primary_fungible_store::transfer<Metadata>(USDT, to, 1500000), signed by this key;
   5. send APT: aptos_account::transfer(to, 25000000);
   6. no APT for gas: plain words, nothing submitted;
   7. history: deposits/withdrawals grouped per transaction;
   8. invoice from the payment page: tavarov::pay::pay(USDT, merchant, 2000000, 0x0, invoice);
   9. a wallet made before 17 Dec (no aptos field) gets its Aptos address after unlock.
   Run: cd audit && AUDIT_WWW=$PWD/../www node t125-aptos-wallet.mjs */
import { boot, reporter, answerConfirm } from './boot.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APT = require(path.resolve(HERE, '../www/lib/aptcore.js'));
const nacl = require(path.resolve(HERE, '../www/lib/nacl-fast.min.js'));
const R = reporter();
import fsx from 'node:fs';
R.ok('0. www/lib/aptcore.js is the same file as aptos/aptcore.js', fsx.readFileSync(path.resolve(HERE, '../www/lib/aptcore.js'), 'utf8') === fsx.readFileSync(path.resolve(HERE, '../aptos/aptcore.js'), 'utf8'));
const USDT = '0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b', USDC = '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b';
const MOD = '0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647';

const { browser, page, errors } = await boot({ role: 'buyer' });
const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
const w0 = await page.evaluate(() => ({ a: wallet.aptos && wallet.aptos.address, sk: wallet.aptos && wallet.aptos.secretKey, mn: wallet.mnemonic, nets: ENABLED_NETS }));
// expected address from the mnemonic, independently (Node crypto + aptcore + nacl)
const crypto = await import('node:crypto');
const seed = new Uint8Array(crypto.pbkdf2Sync(w0.mn, 'mnemonic', 2048, 64, 'sha512'));
const kp = nacl.sign.keyPair.fromSeed(await APT.keyFromSeed(seed));
const ME = APT.addressOf(kp.publicKey);
R.ok('1. new wallet: Aptos address from the same phrase (Petra path)', w0.a === ME, w0.a + ' vs ' + ME);
R.ok('1. Aptos is one of the networks', w0.nets.includes('aptos'), w0.nets.join(','));

// ---------- fake Aptos ----------
const st = { apt: 50000000n, fa: { [USDT]: 12500000n, [USDC]: 3250000n }, seq: '4', sent: [], sims: 0, exists: true, acts: [], views: [] };
await page.route(/https:\/\/[a-z.]*aptoslabs\.com\/.*/, async route => {
  const req = route.request(), u = new URL(req.url()), p = u.pathname.replace(/^\/v1/, '');
  const J = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
  if (p === '/graphql') return J({ data: { fungible_asset_activities: st.acts } });
  if (p === '/view'){
    const b = JSON.parse(req.postData()); st.views.push(b.function + ':' + (b.arguments[1] || ''));
    if (b.function === '0x1::coin::balance') return J([String(st.apt)]);
    if (b.function === '0x1::primary_fungible_store::balance') return J([String(b.arguments[1] === '0xa' ? st.apt : (st.fa[b.arguments[1]] || 0n))]);
    return J({ message: 'no' }, 400);
  }
  if (p.startsWith('/accounts/')) return st.exists ? J({ sequence_number: st.seq, authentication_key: ME }) : J({ message: 'not found' }, 404);
  if (p === '/estimate_gas_price') return J({ gas_estimate: 100 });
  if (p === '/transactions/simulate'){ st.sims++; return J([{ success: st.apt > 0n, vm_status: st.apt > 0n ? 'Executed successfully' : 'INSUFFICIENT_BALANCE_FOR_TRANSACTION_FEE', gas_used: '180' }]); }
  if (p === '/transactions' && req.method() === 'POST'){
    const body = req.postDataBuffer(); st.sent.push(new Uint8Array(body));
    return J({ hash: '0x' + crypto.createHash('sha256').update(body).digest('hex') }, 202);
  }
  if (p.startsWith('/transactions/by_hash/')) return J({ type: 'user_transaction', success: true, vm_status: 'Executed successfully', hash: p.split('/').pop() });
  return J({ message: 'unexpected ' + p }, 404);
});
/* decode what we submitted: raw tx + authenticator; verify signature */
function decode(b){
  const sigOff = b.length - 64, pubOff = sigOff - 1 - 32, raw = b.slice(0, pubOff - 2);
  const pub = b.slice(pubOff, pubOff + 32), sig = b.slice(sigOff);
  const okSig = nacl.sign.detached.verify(APT.signingMessage(raw), sig, pub);
  return { raw, pub, okSig, hex: APT.hex(raw) };
}
const expectRaw = (payload, maxGas) => null;

await page.evaluate(() => switchNetwork('aptos'));
await page.waitForTimeout(1500);
const view = await page.evaluate(() => ({ net: network, addr: document.getElementById('dashAddr').textContent, bal: lastBalances }));
R.ok('2. balances: 0.5 APT, 12.5 USDT, 3.25 USDC', view.bal && view.bal.native === 0.5 && view.bal.USDT === 12.5 && view.bal.USDC === 3.25, JSON.stringify(view.bal));
R.ok('2. the dashboard shows the Aptos address', view.addr === ME, view.addr);
R.ok('2. USDT/USDC read from their own metadata', st.views.some(v => v.endsWith(USDT)) && st.views.some(v => v.endsWith(USDC)));

async function sendIt(to, amount, cur){
  await page.evaluate(() => { tab = 'pay'; setPayMode('transfer'); });
  await page.waitForTimeout(250);
  await page.fill('#sendTo', to); await page.fill('#sendAmount', amount);
  await page.selectOption('#sendCurrency', cur);
  await page.evaluate(() => reviewSend()); await page.waitForTimeout(300);
  page.evaluate(() => doSend());
  await answerConfirm(page, 'testpassword1', 5000);
  await page.waitForFunction(() => !document.getElementById('sendResult').classList.contains('hidden')
    && document.getElementById('confirmSendBtn') && !document.getElementById('confirmSendBtn').disabled, null, { timeout: 40000 }).catch(() => {});
  return page.evaluate(() => ({ text: document.getElementById('sendResult').innerText, html: document.getElementById('sendResult').innerHTML }));
}
const TO = '0x' + '22'.repeat(32);
const r1 = await sendIt(TO, '1.5', 'USDT');
const d1 = st.sent[0] && decode(st.sent[0]);
const p1 = APT.entryFunction('0x1::primary_fungible_store::transfer', ['0x1::fungible_asset::Metadata'], [APT.arg.addr(USDT), APT.arg.addr(TO), APT.arg.u64(1500000)]);
R.ok('4. USDT: one transaction, signed by this wallet\'s Aptos key', st.sent.length === 1 && d1.okSig && APT.hex(d1.pub) === APT.hex(kp.publicKey), String(st.sent.length) + ' ' + r1.text.slice(0, 120));
R.ok('4. USDT: primary_fungible_store::transfer<Metadata>(USDT, to, 1500000), sequence 4, chain 1', d1 && d1.hex.includes(APT.hex(p1).slice(2)) && d1.raw[32] === 4 && d1.raw[d1.raw.length - 1] === 1);
R.ok('4. USDT: max gas from the simulation (180 → 370), price 100', d1 && d1.hex.includes(APT.hex(APT.arg.u64(370)).slice(2) + APT.hex(APT.arg.u64(100)).slice(2)));
R.ok('4. USDT: result links to the Aptos explorer', /explorer\.aptoslabs\.com\/txn\/0x[0-9a-f]{64}\?network=mainnet/.test(r1.html), r1.html.slice(0, 200));

st.sent = [];
const r2 = await sendIt(TO, '0.25', 'native');
const d2 = st.sent[0] && decode(st.sent[0]);
R.ok('5. APT: aptos_account::transfer(to, 25000000)', d2 && d2.okSig && d2.hex.includes(APT.hex(APT.entryFunction('0x1::aptos_account::transfer', [], [APT.arg.addr(TO), APT.arg.u64(25000000)])).slice(2)), r2.text.slice(0, 120));

st.sent = []; const keepApt = st.apt; st.apt = 0n;
const r3 = await sendIt(TO, '1', 'USDT');
R.ok('6. no APT: honest words, nothing submitted', st.sent.length === 0 && /APT/.test(r3.text), r3.text.slice(0, 160));
st.apt = keepApt;

st.acts = [
  { transaction_version: 900, asset_type: USDT, amount: 2000000, type: '0x1::fungible_asset::Deposit', transaction_timestamp: '2026-12-17T10:00:00' },
  { transaction_version: 800, asset_type: USDT, amount: 990000, type: '0x1::fungible_asset::Withdraw', transaction_timestamp: '2026-12-17T09:00:00' },
  { transaction_version: 800, asset_type: USDT, amount: 10000, type: '0x1::fungible_asset::Withdraw', transaction_timestamp: '2026-12-17T09:00:00' },
  { transaction_version: 700, asset_type: '0x1::aptos_coin::AptosCoin', amount: 10000000, type: '0x1::coin::DepositEvent', transaction_timestamp: '2026-12-17T08:00:00' }];
const hist = await page.evaluate(async () => { const r = await chainHistory(NETWORKS.aptos, wallet.aptos.address); return r.items.map(i => [i.isIn, i.amt, i.sym, i.hash]); });
R.ok('7. history: +2 USDT, −1 USDT (two withdrawals of one payment = one row), +0.1 APT', JSON.stringify(hist) === JSON.stringify([[true,'2','USDT','900'],[false,'1','USDT','800'],[true,'0.1','APT','700']]), JSON.stringify(hist));

// ---------- invoice from the payment page ----------
const MER = '0x' + '4c'.repeat(32), INV = '0x' + 'ab'.repeat(32);
const pageLink = 'https://wallet.tavarov.com/pay#p=' + Buffer.from(JSON.stringify({ m: MER, a: '2', c: 'USDT', h: INV, net: 'aptos', n: 'Shop' })).toString('base64url');
const link = await page.evaluate(u => payLinkFromUrl(u), pageLink);
R.ok('8. the payment page link with net aptos is understood', /^tavarov:pay\?/.test(link || '') && /net=aptos/.test(link), link);
await page.evaluate(() => switchNetwork('bnb')); await page.waitForTimeout(300);
st.sent = [];
await page.evaluate(l => { tab = 'pay'; actionTab = 'send'; renderWalletState(); return applyScannedPayment(l); }, link);
await page.waitForTimeout(600);
const sc = await page.evaluate(() => ({ net: network, to: document.getElementById('sendTo').value, amt: document.getElementById('sendAmount').value, cur: document.getElementById('sendCurrency').value, m: scannedMerchant, inv: scannedInvoice }));
R.ok('8. switched to Aptos, merchant, 2 USDT, invoice filled in', sc.net === 'aptos' && sc.to === MER && sc.amt === '2' && sc.cur === 'USDT' && sc.m === MER && sc.inv === INV, JSON.stringify(sc));
await page.evaluate(() => reviewSend()); await page.waitForTimeout(300);
page.evaluate(() => doSend());
await answerConfirm(page, 'testpassword1', 5000);
await page.waitForFunction(() => !document.getElementById('sendResult').classList.contains('hidden') && !document.getElementById('confirmSendBtn').disabled, null, { timeout: 40000 }).catch(() => {});
const d4 = st.sent[0] && decode(st.sent[0]);
const p4 = APT.entryFunction(MOD + '::pay::pay', [], [APT.arg.addr(USDT), APT.arg.addr(MER), APT.arg.u64(2000000), APT.arg.addr('0x0'), APT.arg.bytes(INV)]);
R.ok('8. invoice: one call tavarov::pay::pay(USDT, merchant, 2000000, 0x0, invoice)', st.sent.length === 1 && d4.okSig && d4.hex.includes(APT.hex(p4).slice(2)), String(st.sent.length));

// ---------- an old wallet without the aptos field ----------
const old = await page.evaluate(async () => {
  const keep = wallet.aptos; const next = Object.assign({}, wallet); delete next.aptos; next.others = (wallet.others || []).map(walletCore);
  await walletsCommit(next); aptEnsured = false;
  const before = !!wallet.aptos;
  await aptosEnsure();
  return { before, after: wallet.aptos && wallet.aptos.address, keep: keep.address };
});
R.ok('9. a wallet from before 17 Dec gets the same Aptos address after unlock', old.before === false && old.after === old.keep, JSON.stringify(old));

// ---------- 10. never an EVM address as an Aptos one ----------
const evmLike = await page.evaluate(() => { switchNetwork('aptos'); return { rec: recipientAddrOk('0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2'), full: recipientAddrOk(wallet.aptos.address) }; });
R.ok('10. a 40-digit EVM address is refused as an Aptos recipient', evmLike.rec === false && evmLike.full === true, JSON.stringify(evmLike));
const evmLink = await page.evaluate(u => payLinkFromUrl(u), 'https://wallet.tavarov.com/pay#p=' + Buffer.from(JSON.stringify({ m: '0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2', a: '1', c: 'USDT', h: INV, net: 'aptos' })).toString('base64url'));
R.ok('10. a payment-page link with an EVM merchant on Aptos is refused', evmLink === null, String(evmLink));

// ---------- 11. the till on Aptos: the merchant is the Aptos address ----------
await page.evaluate(() => { setRole && setRole('seller'); }).catch(() => {});
await page.evaluate(() => { tab = 'pay'; setPayMode('receive'); renderWalletState(); });
await page.waitForTimeout(400);
await page.evaluate(() => { document.getElementById('kassaAmount').value = '0.1'; document.getElementById('kassaItem').value = 'steam key'; document.getElementById('kassaCurrency').value = 'USDT'; });
await page.evaluate(() => createTicket()).catch(e => {});
await page.waitForTimeout(1500);
const till = await page.evaluate(() => ({ link: (document.getElementById('ticketPayLink') || {}).textContent || '', web: (document.getElementById('ticketWebLink') || {}).textContent || '', code: ticketInfo && ticketInfo.code }));
const tp = (till.link.match(/[?#]p=([A-Za-z0-9_-]+)/) || [])[1];
const tj = tp ? JSON.parse(Buffer.from(tp, 'base64url').toString()) : {};
R.ok('11. till QR: the payment page, merchant = this wallet\'s Aptos address, net aptos', tj.m === ME && tj.net === 'aptos' && tj.a === '0.1' && tj.c === 'USDT', till.link.slice(0, 120) + ' ' + JSON.stringify(tj).slice(0, 120));
R.ok('11. till checks the invoice on Aptos', till.code === 'aptos', String(till.code));

await browser.close();
const pass = R.done(errors.filter(x => !/requestfailed|ERR_|Failed to load resource|net::/.test(x)));
process.exit(pass ? 0 : 1);
