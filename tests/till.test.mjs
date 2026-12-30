/* The counter till without a screen (till/www/core.js): the scanned code, the
   money, the address check, and above all when it says "Paid". */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../till/www/core.js');
const EL = require('../www/lib/ethers.umd.min.js'), E = EL.ethers || EL, U = E.utils;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

/* ---------- selectors, topics, addresses ---------- */
eq(C.SEL.saleOf, U.id('saleOf(bytes32)').slice(0, 10)); eq(C.SEL.addressOf, U.id('addressOf(string)').slice(0, 10)); eq(C.SEL.feeBps, U.id('feeBps()').slice(0, 10));
eq(C.TOPIC.Paid, U.id('Paid(address,address,address,uint256,uint256,uint256,bytes32)')); eq(C.TOPIC.Transfer, U.id('Transfer(address,address,uint256)'));
for (let i = 0; i < 40; i++){
  const a = U.getAddress(U.hexlify(U.randomBytes(20)));
  eq(C.checkAddress(a), a); eq(C.checkAddress(a.toLowerCase()), a);
  const j = [...a].findIndex((c, k) => k > 1 && /[a-f]/i.test(c));
  if (j > 0){ const c = a[j], bad = a.slice(0, j) + (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()) + a.slice(j + 1);
    if (/[a-f]/.test(bad.slice(2)) && /[A-F]/.test(bad.slice(2))) eq(C.checkAddress(bad), false, 'typo ' + bad); }
}
eq(C.checkAddress('0x12'), null); eq(C.checkAddress('maria'), null);

/* The same addresses as on the payment page and on the server. */
const pay = fs.readFileSync(new URL('../www/pay.html', import.meta.url), 'utf8').toLowerCase(), status = fs.readFileSync(new URL('../functions/api/status.js', import.meta.url), 'utf8').toLowerCase();
for (const [k, net] of Object.entries(C.NETS)){
  ok(status.includes(net.pay.toLowerCase()), 'contract on ' + k);
  for (const c of Object.keys(net.tokens)){ ok(pay.includes(net.tokens[c].a.toLowerCase()), c + ' on ' + k); ok(status.includes(net.tokens[c].a.toLowerCase())); }
  ok(new Set(net.call.map(C.ownerOf)).size >= 2, 'two owners on ' + k);
}

/* ---------- money ---------- */
eq(C.cents('12.5'), 1250n); eq(C.cents('0.07'), 7n); eq(C.cents('7'), 700n); eq(C.cents('1.'), 100n);
for (const bad of ['', '1.234', '1e3', '-1', '1,5', 'x']) eq(C.cents(bad), null, bad);
eq(C.centsStr(5n), '0.05'); eq(C.centsStr(123456n), '1234.56');
eq(C.toUnits(1250n, 6), 12500000n); eq(C.toUnits(1n, 18), 10n ** 16n);
eq(C.unitsStr(12500000n, 6), '12.50'); eq(C.unitsStr(9999999n, 6), '9.999999'); eq(C.unitsStr(10n ** 18n, 18), '1.00');
/* 250.00 at 42.70: 5.8548… → 5.86. An exact price stays exact. */
eq(C.toDollars(25000n, '42.7', 0), 586n); eq(C.toDollars(10000n, '1', 0), 10000n); eq(C.toDollars(10000n, '1', 150), 10150n); eq(C.toDollars(1n, '18471', 0), 1n);
eq(C.toDollars(100n, '0', 0), null);
for (let i = 0; i < 300; i++){ const p = BigInt(1 + Math.floor(Math.random() * 1e8)), r = (Math.random() * 20000 + 0.01).toFixed(4), d = C.toDollars(p, r, 0);
  ok(Number(d) >= Number(p) / Number(r) - 1e-6 && Number(d) - Number(p) / Number(r) < 1.00001, `${p} at ${r}: ${d}`); }

/* ---------- the scanned code ---------- */
/* Three readers: the payment page, NoN Wallet of today and the oldest NoN
   Wallet on people's phones. Each one is given the same line. */
const TO = U.getAddress('0x5e11e7c0ffee000000000000000000000000beef');
const page = fs.readFileSync(new URL('../www/pay.html', import.meta.url), 'utf8'), wallet = fs.readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a > 0 && b > a, from); return src.slice(a, b); };
const onPage = url => new Function('location', "const payloadOf = k => (location.hash.match(new RegExp('[#&]' + k + '=([A-Za-z0-9_-]+)')) || [])[1] || null, KNOWN_NETS = ['bnb','eth','base','xlayer'];"
  + cut(page, 'const K_ROUTES', '/* Из кода кассы') + 'return readCounter();')({ hash: new URL(url).hash });
const cache = {}; let openNet = 'bnb';
const inWallet = url => new Function('wallet', 'addressFor', 'balCacheAll', 'balCacheId', 'network', 'ourLinkHost', 'parseEip681', 'parseSolanaPay', 'parseStickerLink', 'SOL',
  cut(wallet, 'function payLinkFromUrl', '/* Ссылка на страницу донатов автора') + cut(wallet, 'function parsePayLink', '/* ---------- Оплата по ссылке из интернет-магазина') + 'return parsePayLink;')
  ({}, () => '0xme', () => cache, (n, a) => n + ':' + a, openNet, h => h === 'wallet.tavarov.com', () => null, () => null, () => null, { isAddress: () => false })(url);
const inOldApp = require('./released-scanner.cjs');
for (const [routes, cents, name] of [[['bnb:USDT'], 1n, ''], [C.ROUTES, 99999999999n, 'Кофейня на углу и ещё гораздо длиннее'], [['base:USDC', 'xlayer:USDT'], 586n, 'Corner Coffee'],
  [['eth:USDC'], 128n, '☕️ Café'], [['bnb:USDT'], 5n, 'A & B = 100% + C # 5?'], [['bnb:USDC'], 700n, 'Қаҳвахонаи кунҷ'], [['bnb:USDT'], 9n, '%41%zz&m=0x1&amt=9']]){
  const first = routes.at(-1), id = C.newId(), t = 1798600000, url = C.counterLink({ to: TO, id, t, routes, first, cents, name }), [net, cur] = first.split(':'), amt = C.centsStr(cents);
  ok(url.length <= 321 && /^[\x21-\x7e]+$/.test(url), url.length + ' ' + url);
  const p = onPage(url), shown = p.n; ok(name.startsWith(shown.replace(/\u2026$/, '')) && (shown === name || shown.endsWith('\u2026')) && (name === '') === (shown === ''), shown);
  eq({ ...p, routes: p.routes.map(String), first: String(p.first) }, { m: TO.toLowerCase(), h: id, o: id.slice(28, 34).toUpperCase(), routes: C.ROUTES.filter(r => routes.includes(r)).map(r => r.replace(':', ',')), first: net + ',' + cur, a: amt, t, n: shown }, 'the payment page');
  const same = { to: '', net, m: TO.toLowerCase(), cur, amt, item: '', name: shown, inv: id, structured: true };
  openNet = 'solana'; eq(inWallet(url), same, 'NoN Wallet'); eq(inOldApp(url), same, 'NoN Wallet 1.1.0');
}
eq(C.shortName('Кофейня на углу большой площади', 100), 'Кофейня на углу\u2026'); eq(C.shortName('  Corner   Coffee ', 90), 'Corner Coffee'); eq(C.shortName('a\ud800b', 90), 'ab'); eq(C.shortName('Кофе', 3), '');
eq(new URL(C.counterLink({ to: TO, id: C.newId(), routes: ['bnb:USDT', 'base:USDC'], first: 'eth:USDT', cents: 1n })).hash.includes('&net=bnb&cur=USDT&'), true, 'a wish the shop no longer accepts');
/* The customer has a choice, so NoN Wallet takes the way there is money for. */
const asked1 = { to: TO, id: C.newId(), t: 1798600000, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'xlayer:USDT'], first: 'base:USDC', cents: 123456n, name: 'Кофейня' }, line = C.counterLink(asked1), way = () => { const d = inWallet(line); return d.net + ':' + d.cur; };
openNet = 'bnb'; eq(way(), 'bnb:USDT', 'no balances known: the open network'); openNet = 'solana'; eq(way(), 'base:USDC', 'the open network is not taken here: the way the shop likes best');
cache['xlayer:0xme'] = { b: { USDT: '2000.5' } }; eq(way(), 'xlayer:USDT', 'where the money is'); cache['base:0xme'] = { b: { USDC: 1234.56 } }; eq(way(), 'base:USDC', 'enough on both: the shop\'s way first');
eq(inWallet(line.replace(/&w=\d+/, '')).net, 'base', 'no list of ways: exactly what is written'); eq(inWallet(line.replace(/&w=\d+/, '&w=1')).net, 'base', 'a list without the named way is not trusted');
/* The page refuses a spoilt line instead of guessing. */
for (const [a, b] of [[/&w=\d+/, ''], [/&w=\d+/, '&w=0'], [/&w=\d+/, '&w=255'], [/&w=\d+/, '&w=1'], [/amt=[\d.]+/, 'amt=1,5'], [/amt=[\d.]+/, 'amt=0.00'], [/amt=[\d.]+/, 'amt=1e3'], [/m=0x../, 'm=0x'], [/inv=0x../, 'inv=0x'], [/&t=\w+/, ''], [/net=base/, 'net=tron'], [/cur=USDC/, 'cur=DAI'], ['tavarov:pay?', 'other:pay?'], ['%', '%%']])
  { const spoilt = line.replace(a, b); assert.notEqual(spoilt, line, String(a)); eq(onPage(spoilt), null, spoilt.slice(30, 200)); }
/* One day, 30 December 2026, the till drew the code as bytes. A till that has not updated yet still does. */
const bytes = 'https://wallet.tavarov.com/pay#k=AV4R58D_7gAAAAAAAAAAAAAAAL7vASNFZ4mrze8BI0VniavN72s0iQATBMDEB9Ca0L7RhNC1', old = onPage(bytes);
eq([old.m, old.a, old.n, old.first.join(':'), old.routes.length], [TO.toLowerCase(), '1234.56', 'Кофе', 'base:USDC', 3], 'the code of one day'); openNet = 'solana'; eq([inWallet(bytes).net, inWallet(bytes).amt], ['base', '1234.56']);

/* ---------- a make-believe network ---------- */
const sales = {}, height = {}, logs = {}, down = new Set(), liar = {}, receipts = {}, asked = [];
const abi = U.defaultAbiCoder, S = ['address', 'uint96', 'address', 'uint96', 'address', 'uint128', 'uint128'];
const empty = abi.encode(S, [C.ZERO, 0, C.ZERO, 0, C.ZERO, 0, 0]);
const netOfUrl = u => Object.keys(C.NETS).find(k => C.NETS[k].call.includes(u) || C.NETS[k].logs.includes(u));
globalThis.fetch = async (url, o) => {
  const { method, params, id } = JSON.parse(o.body), k = netOfUrl(url), owner = C.ownerOf(url);
  assert.ok(C.READ_ONLY.has(method), method); asked.push([k, owner, method]);
  if (down.has(k) || down.has(owner)) throw new Error('offline');
  let result;
  if (method === 'eth_blockNumber') result = '0x' + (height[k] || 1000).toString(16);
  else if (method === 'eth_getLogs'){ const q = params[0], a = parseInt(q.fromBlock, 16), b = parseInt(q.toBlock, 16); assert.ok(b - a < C.NETS[k].step, 'narrow search'); 
    result = (logs[k] || []).filter(l => l.block >= a && l.block <= b && [].concat(q.address).some(x => x.toLowerCase() === l.address.toLowerCase()) && l.topics[0] === q.topics[0]); }
  else if (method === 'eth_getTransactionReceipt') result = receipts[params[0]] || { logs: [] };
  else if (params[0].data.startsWith(C.SEL.saleOf)){ const s = (liar[owner] || sales)[k + '0x' + params[0].data.slice(10)]; result = s ? abi.encode(S, [s.m, s.a, s.b, 0, s.t, 0, 0]) : empty; }
  else if (params[0].data === C.SEL.feeBps) result = abi.encode(['uint16'], [100]);
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id, result }) };
};
const BUYER = '0x' + '77'.repeat(20);
const sale = (o = {}) => ({ id: C.newId(), at: Date.now() - 20000, to: TO, cents: '1000', routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC'], ...o });
const put = (k, s, o = {}) => { sales[k + s.id] = { m: s.to, a: C.toUnits(o.cents || s.cents, C.NETS[k].tokens[o.cur || 'USDT'].d), b: BUYER, t: C.NETS[k].tokens[o.cur || 'USDT'].a, ...o.raw }; };
const seen = (s, l) => { s.seen = { net: l.net, cur: l.cur, owner: l.owner, amount: l.found.amount, buyer: l.found.buyer, at: Date.now() }; return s; };

let s = sale(), l = await C.look(s);
eq([l.online, l.silent, l.net], [true, [], undefined], 'nothing yet');
put('base', s, { cur: 'USDC' }); l = await C.look(s); eq([l.net, l.cur], ['base', 'USDC'], 'found on the second network');

/* Not "Paid" at first sight: depth and a second node first. */
s = sale(); put('bnb', s); height.bnb = 5000; l = await C.look(s); seen(s, l);
let c = await C.confirm(s); eq([c.done, c.have, c.need, c.second], [false, 0, 6, true]);
height.bnb = 5005; c = await C.confirm(s); eq(c.done, false); height.bnb = 5006; c = await C.confirm(s); eq(c.done, true, 'six blocks and two nodes');
/* A big sale waits longer. */
s = sale({ cents: '50000' }); put('bnb', s); seen(s, await C.look(s)); eq((await C.confirm(s)).need, 15);

/* One node lies that a sale is paid: the others do not say so, and neither do we. */
s = sale(); liar['binance.org'] = { ['bnb' + s.id]: { m: TO, a: C.toUnits(1000n, 18), b: BUYER, t: C.NETS.bnb.tokens.USDT.a } };
l = await C.look(s); height.bnb = 6000;
if (l.found){ seen(s, l); await C.confirm(s); height.bnb = 6010; c = await C.confirm(s); ok(!c.done, 'a lying node alone is not enough'); }
delete liar['binance.org'];

/* Nobody else answers: four times the depth instead of a second opinion. */
s = sale(); put('bnb', s); height.bnb = 7000; seen(s, await C.look(s));
for (const u of C.NETS.bnb.call) if (C.ownerOf(u) !== s.seen.owner) down.add(C.ownerOf(u));
await C.confirm(s); height.bnb = 7010; c = await C.confirm(s); eq([c.done, c.second], [false, false]); height.bnb = 7024; eq((await C.confirm(s)).done, true); down.clear();

/* The payment vanished (the chain took it back). */
s = sale(); put('bnb', s); seen(s, await C.look(s)); await C.confirm(s); delete sales['bnb' + s.id]; eq((await C.confirm(s)).gone, true);

/* Somebody paid a cent, or with another coin, or to another shop under our number. */
for (const raw of [{ a: 10n ** 16n }, { t: C.NETS.eth.tokens.USDT.a }, { m: BUYER }]){ s = sale(); put('bnb', s, { raw }); l = await C.look(s); ok(l.found && l.cur === null, 'not our payment'); }
s = sale({ routes: ['bnb:USDC'] }); put('bnb', s); l = await C.look(s); eq(l.cur, null, 'a coin the shop does not take');

/* No network at all, and one silent network of two. */
s = sale(); ['bnb', 'base'].forEach(k => down.add(k)); eq((await C.look(s)).online, false); down.delete('base'); l = await C.look(s); eq([l.online, l.silent], [true, ['bnb']]); down.clear();

/* The split for the receipt: from the event, and by our own arithmetic without it. */
s = sale(); put('bnb', s); height.bnb = 8000; seen(s, await C.look(s)); await C.confirm(s);
eq(await C.paidEvent(s), { tx: null, received: '9.90', fee: '0.10' });
const I = new U.Interface(['event Paid(address indexed merchant, address indexed payer, address indexed token, uint256 amountToMerchant, uint256 fee, uint256 reward, bytes32 invoice)', 'event Transfer(address indexed from, address indexed to, uint256 value)']);
const ev = I.encodeEventLog('Paid', [TO, BUYER, C.NETS.bnb.tokens.USDT.a, C.toUnits(985n, 18), C.toUnits(15n, 18), 0, s.id]);
logs.bnb = [{ address: C.NETS.bnb.pay, block: 7995, topics: ev.topics, data: ev.data, transactionHash: '0x' + 'ab'.repeat(32) }];
eq(await C.paidEvent(s), { tx: '0x' + 'ab'.repeat(32), received: '9.85', fee: '0.15' });

/* Money past the code: only offered to the cashier, never taken by itself. */
const transfer = (k, cur, amount, block, tx) => { const e = I.encodeEventLog('Transfer', [BUYER, TO, C.toUnits(amount, C.NETS[k].tokens[cur].d)]); return { address: C.NETS[k].tokens[cur].a, block, topics: e.topics, data: e.data, transactionHash: tx }; };
s = sale(); height.bnb = 9000; height.base = 100; eq(await C.strangers(s, new Set()), [], 'the first round only marks the place');
logs.bnb = [transfer('bnb', 'USDT', 1000n, 8999, '0x01'), transfer('bnb', 'USDT', 1000n, 9003, '0x02'), transfer('bnb', 'USDT', 500n, 9004, '0x03'), transfer('bnb', 'USDC', 1200n, 9005, '0x04'), transfer('bnb', 'USDT', 1000n, 9006, '0x05')];
receipts['0x05'] = { logs: [{ address: C.NETS.bnb.pay }] }; height.bnb = 9010;
const got = await C.strangers(s, new Set(['0x04']));
eq(got, [{ net: 'bnb', cur: 'USDT', tx: '0x02', from: BUYER, amount: '10.00' }], 'not the old one, not the small one, not the refused one, not a contract payment');
eq(await C.strangers(s, new Set()), [], 'each block once'); eq((await C.look(s)).found, undefined, 'a transfer is not a paid sale');

/* Only reads go out. */
await assert.rejects(C.rpc(C.NETS.bnb, 'eth_sendRawTransaction', ['0x00'])); n++;
for (const f of ['core.js', 'app.js']) if (fs.existsSync(new URL('../till/www/' + f, import.meta.url)))
  ok(!/\bethers\b|privateKey|signMessage|sendTransaction|mnemonic|eth_send|eth_sign/.test(fs.readFileSync(new URL('../till/www/' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')), f);

/* ---------- the book ---------- */
const day = [{ at: Date.parse('2026-12-30T10:05:00'), no: 7, cur: 'USDT', net: 'bnb', amount: '5.86', received: '5.8014', fee: '0.0586', price: { c: 'UAH', a: '250.00', r: '42.7' }, items: [{ n: '=cmd()', q: 2, p: '125.00' }], from: BUYER, to: TO, tx: '0xaa' },
             { at: Date.parse('2026-12-30T11:05:00'), no: 8, cur: 'USDC', net: 'base', amount: '10.00', received: '9.90', fee: '0.10', to: TO, item: 'tea, "big"' }];
eq(C.totals(day), { n: 2, sum: [['USDT', '5.86'], ['USDC', '10.00']], got: [['USDT', '5.8014'], ['USDC', '9.90']], price: [['UAH', '250.00']] });
const table = C.csv(day, ['Date', 'Time']); ok(table.includes("'=cmd() x2")); ok(table.includes('"tea, ""big"""')); eq(table.split('\r\n').length, 4);

/* ---------- PIN ---------- */
const salt = C.newSalt(); eq(await C.pinHash('1234', salt), await C.pinHash('1234', salt)); ok(await C.pinHash('1234', salt) !== await C.pinHash('1235', salt));
console.log('till: ' + n + ' checks, all ok');
