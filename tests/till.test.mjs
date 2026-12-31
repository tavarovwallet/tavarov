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
const pay = fs.readFileSync(new URL('../www/pay.html', import.meta.url), 'utf8').toLowerCase(), status = ['status.js', '_apt.js'].map(f => fs.readFileSync(new URL('../functions/api/' + f, import.meta.url), 'utf8')).join('').toLowerCase();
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
const APT = require('../www/lib/aptcore.js'), SHOPA = '0x181928ce8f281ba32482613798d9633d902fcde0db09a1cce46cde90b670bd7d', EVM = C.ROUTES.filter(r => !r.startsWith('aptos:'));
const onPage = url => new Function('location', "const payloadOf = k => (location.hash.match(new RegExp('[#&]' + k + '=([A-Za-z0-9_-]+)')) || [])[1] || null, KNOWN_NETS = ['bnb','eth','base','xlayer','aptos'];"
  + cut(page, 'const aptAddr =', '/* Монета, которой сеть') + cut(page, 'const K_ROUTES', '/* Из кода кассы') + 'return readCounter();')({ hash: new URL(url).hash });
const cache = {}; let openNet = 'bnb';
const inWallet = (url, pick) => new Function('ENABLED_NETS', 'APT', 'wallet', 'addressFor', 'balCacheAll', 'balCacheId', 'network', 'ourLinkHost', 'parseEip681', 'parseSolanaPay', 'parseStickerLink', 'SOL',
  cut(wallet, 'function payLinkFromUrl', '/* Ссылка на страницу донатов автора') + cut(wallet, 'function parsePayLink', '/* ---------- Оплата по ссылке из интернет-магазина') + 'return parsePayLink;')
  (['bnb', 'eth', 'base', 'xlayer', 'solana', 'aptos'], APT, {}, () => '0xme', () => cache, (n, a) => n + ':' + a, openNet, h => h === 'wallet.tavarov.com', () => null, () => null, () => null, { isAddress: () => false })(url, pick);
const inOldApp = require('./released-scanner.cjs');
for (const [routes, cents, name] of [[['bnb:USDT'], 1n, ''], [EVM, 99999999999n, 'Кофейня на углу и ещё гораздо длиннее'], [C.ROUTES, 99999999999n, 'Кофейня на углу и ещё гораздо длиннее'], [['bnb:USDT', 'aptos:USDC'], 10n, 'nonwallet'], [['base:USDC', 'xlayer:USDT'], 586n, 'Corner Coffee'],
  [['eth:USDC'], 128n, '☕️ Café'], [['bnb:USDT'], 5n, 'A & B = 100% + C # 5?'], [['bnb:USDC'], 700n, 'Қаҳвахонаи кунҷ'], [['bnb:USDT'], 9n, '%41%zz&m=0x1&amt=9']]){
  const first = routes.filter(r => EVM.includes(r)).at(-1), apt = routes.length > routes.filter(r => EVM.includes(r)).length ? SHOPA : undefined;
  const id = C.newId(), t = 1798600000, url = C.counterLink({ to: TO, apt, id, t, routes, first, cents, name }), [net, cur] = first.split(':'), amt = C.centsStr(cents);
  ok(C.qrBits(url) <= C.LINK_BITS && /^[\x21-\x7e]+$/.test(url), C.qrBits(url) + ' ' + url); eq(C.qrParts(url).map(x => x.text).join(''), url, 'cut into pieces without a loss');
  const p = onPage(url), shown = p.n; ok(name.startsWith(shown.replace(/\u2026$/, '')) && (shown === name || shown.endsWith('\u2026')) && (name === '') === (shown === ''), shown);
  eq({ ...p, routes: p.routes.map(String), first: String(p.first) }, { m: TO.toLowerCase(), apt: apt || null, h: id, o: id.slice(28, 34).toUpperCase(), routes: C.ROUTES.filter(r => routes.includes(r)).map(r => r.replace(':', ',')), first: net + ',' + cur, a: amt, t, n: shown }, 'the payment page');
  const same = { to: '', net, m: TO.toLowerCase(), cur, amt, item: '', name: shown, inv: id, structured: true };
  const low = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, /^0x/i.test(v) ? v.toLowerCase() : v]));
  openNet = 'solana'; const { ways, open, ...now } = inWallet(url); eq(now, same, 'NoN Wallet'); eq(open, false, 'one sale, one code'); eq(ways.map(r => r.join(':')), C.ROUTES.filter(r => routes.includes(r)), 'its list of ways'); eq(low(inOldApp(url)), same, 'NoN Wallet 1.1.0');
  if (apt){ openNet = 'aptos'; const a = inWallet(url); eq([a.net, a.m, a.cur, a.inv], ['aptos', SHOPA, routes.includes('aptos:USDT') ? 'USDT' : 'USDC', id], 'on Aptos the address is the one for Aptos'); }
}
/* The reusable code: the same line, but no amount, no number and no end. The page and
   the wallet of today number such a payment themselves; the oldest app leaves the
   amount to the buyer and makes up a number too. */
for (const [routes, name] of [[['bnb:USDT'], ''], [EVM, 'Кофейня на углу и ещё гораздо длиннее'], [C.ROUTES, 'Кофейня на углу'], [['bnb:USDT', 'base:USDC'], 'A & B = 100% + C # 5?'], [['eth:USDC'], '☕️ Café']]){
  const first = routes.filter(r => EVM.includes(r)).at(-1), apt = routes.some(r => !EVM.includes(r)) ? SHOPA : undefined, url = C.counterLink({ to: TO, apt, routes, first, name }), [net, cur] = first.split(':');
  ok(!/[&?](amt|inv|t)=/.test(url) && C.qrBits(url) <= C.LINK_BITS, url); const p = onPage(url), shown = p.n; ok(name === shown || (shown.endsWith('\u2026') && name.startsWith(shown.slice(0, -1))), shown);
  eq([p.open, p.a, p.h, p.t, p.m, p.apt, p.routes.map(String).join(), String(p.first), p.line], [true, '', undefined, undefined, TO.toLowerCase(), apt || null, C.ROUTES.filter(r => routes.includes(r)).map(r => r.replace(':', ',')).join(), net + ',' + cur, new URL(url).hash.slice(1)], 'the payment page');
  openNet = 'solana'; const { ways, open, ...now } = inWallet(url), same = { to: '', net, m: TO.toLowerCase(), cur, amt: '', item: '', name: shown, inv: '', structured: true }; eq(now, same); eq([open, ways.length], [true, routes.length], 'NoN Wallet');
  eq(Object.fromEntries(Object.entries(inOldApp(url)).map(([k, v]) => [k, /^0x/i.test(v) ? v.toLowerCase() : v])), same, 'NoN Wallet 1.1.0'); }
{ const url = C.counterLink({ to: TO, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'xlayer:USDT'], first: 'bnb:USDT', name: 'x' }), way = p => { const d = inWallet(url, p); return d.net + ':' + d.cur; };
  openNet = 'xlayer'; eq(way(), 'xlayer:USDT', 'no money known: the open network'); cache['bnb:0xme'] = { b: { USDT: '0.29', USDC: 3 } }; cache['base:0xme'] = { b: { USDC: 7.5 } };
  eq([way(), way(['bnb', 'USDT']), way(['bnb', 'x']), way(['xlayer', 'USDT']), way(['eth', 'USDT'])], ['base:USDC', 'bnb:USDT', 'bnb:USDC', 'xlayer:USDT', 'base:USDC'], 'where there is most; the network he chose; the coin he has');
  for (const k in cache) delete cache[k]; cache['bnb:0xme'] = { b: { USDT: '0.29' } }; openNet = 'solana'; const d = inWallet(C.counterLink({ to: TO, id: C.newId(), routes: ['base:USDC', 'bnb:USDT'], first: 'base:USDC', cents: 29n, name: '' })); eq(d.net, 'bnb', '0.29 is enough for 0.29'); delete cache['bnb:0xme'];
  eq([C.fromStand('0x' + 'ab'.repeat(16) + '0'.repeat(30) + '01'), C.fromStand(C.newId()), C.fromTill('0x' + 'ab'.repeat(16) + '0'.repeat(30) + '01'), C.fromStand('0x' + 'ab'.repeat(32))], [true, false, false, false], 'whose number it is');
  for (const [src, from, to] of [[page, 'openId', 'function startPick'], [wallet, 'standId', 'function payLinkFromCounter']]) ok(C.fromStand(new Function('ethers', cut(src, 'function ' + from, to) + 'return ' + from + '();')(E)), from); }
const room = k => s => [...s].length <= k;
eq(C.shortName('Кофейня на углу большой площади', room(18)), 'Кофейня на углу\u2026'); eq(C.shortName('  Corner   Coffee ', room(90)), 'Corner Coffee'); eq(C.shortName('a\ud800b', room(90)), 'ab'); eq(C.shortName('Кофе', room(1)), '');
eq(C.counterLink({ to: TO, id: C.newId(), routes: ['bnb:USDT', 'aptos:USDT'], first: 'aptos:USDT', cents: 1n }).match(/&net=.*?&w=\d+/)[0].replace(/&amt.*&w/, '&w'), '&net=bnb&cur=USDT&w=1', 'no Aptos address, no Aptos in the code; never the first way');
eq(new URL(C.counterLink({ to: TO, id: C.newId(), routes: ['bnb:USDT', 'base:USDC'], first: 'eth:USDT', cents: 1n })).hash.includes('&net=bnb&cur=USDT&'), true, 'a wish the shop no longer accepts');
/* The customer has a choice, so NoN Wallet takes the way there is money for. */
const asked1 = { to: TO, id: C.newId(), t: 1798600000, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'xlayer:USDT'], first: 'base:USDC', cents: 123456n, name: 'Кофейня' }, line = C.counterLink(asked1), way = () => { const d = inWallet(line); return d.net + ':' + d.cur; };
openNet = 'bnb'; eq(way(), 'bnb:USDT', 'no balances known: the open network'); openNet = 'solana'; eq(way(), 'base:USDC', 'the open network is not taken here: the way the shop likes best');
cache['xlayer:0xme'] = { b: { USDT: '2000.5' } }; eq(way(), 'xlayer:USDT', 'where the money is'); cache['base:0xme'] = { b: { USDC: 1234.56 } }; eq(way(), 'base:USDC', 'enough on both: the shop\'s way first');
const pick = (net, cur) => { const d = inWallet(line, [net, cur]); return d.net + ':' + d.cur; };
eq([pick('bnb', 'USDT'), pick('bnb', 'USDC'), pick('xlayer', 'USDC'), pick('base', 'USDT')], ['bnb:USDT', 'bnb:USDC', 'xlayer:USDT', 'base:USDC'], 'the buyer has chosen the network: stay there'); eq(pick('eth', 'USDT'), 'base:USDC', 'not taken there: as if nothing was chosen');
eq(inWallet(line.replace(/&w=\d+/, '')).net, 'base', 'no list of ways: exactly what is written'); eq(inWallet(line.replace(/&w=\d+/, '&w=1')).net, 'base', 'a list without the named way is not trusted');
/* The page refuses a spoilt line instead of guessing. */
for (const [a, b] of [[/&w=\d+/, ''], [/&w=\d+/, '&w=0'], [/&w=\d+/, '&w=999'], [/&w=\d+/, '&w=1'], [/amt=[\d.]+/, 'amt=1,5'], [/amt=[\d.]+/, 'amt=0.00'], [/amt=[\d.]+/, 'amt=1e3'], [/m=0x../, 'm=0x'], [/inv=0x../, 'inv=0x'], [/&t=\w+/, ''], [/net=base/, 'net=tron'], [/cur=USDC/, 'cur=DAI'], ['tavarov:pay?', 'other:pay?'], ['%', '%%']])
  { const spoilt = line.replace(a, b); assert.notEqual(spoilt, line, String(a)); eq(onPage(spoilt), null, spoilt.slice(30, 200)); }
/* One day, 30 December 2026, the till drew the code as bytes. A till that has not updated yet still does. */
const bytes = 'https://wallet.tavarov.com/pay#k=AV4R58D_7gAAAAAAAAAAAAAAAL7vASNFZ4mrze8BI0VniavN72s0iQATBMDEB9Ca0L7RhNC1', old = onPage(bytes);
eq([old.m, old.a, old.n, old.first.join(':'), old.routes.length], [TO.toLowerCase(), '1234.56', 'Кофе', 'base:USDC', 3], 'the code of one day'); openNet = 'solana'; eq([inWallet(bytes).net, inWallet(bytes).amt], ['base', '1234.56']);

/* ---------- a make-believe network ---------- */
const sales = {}, height = {}, logs = {}, down = new Set(), liar = {}, receipts = {}, asked = [];
const abi = U.defaultAbiCoder, S = ['address', 'uint96', 'address', 'uint96', 'address', 'uint128', 'uint128'];
const empty = abi.encode(S, [C.ZERO, 0, C.ZERO, 0, C.ZERO, 0, 0]);
const netOfUrl = u => Object.keys(C.NETS).find(k => C.NETS[k].call.includes(u) || C.NETS[k].logs.includes(u));
/* Aptos: marks of paid invoices, records of transactions, a search that knows what came to an address. */
const apt = { high: 8700000000, done: new Set(), tx: {}, came: [], paths: [], late: false };
const aptFetch = async (url, o) => {
  const path = url.split('/v1')[1], owner = C.ownerOf(url), J = (status, d) => ({ ok: status < 300, status, json: async () => d }); apt.paths.push([owner, path]);
  if (down.has('aptos') || down.has(owner)) throw new Error('offline');
  const b = o.body && JSON.parse(o.body);
  if (path === '/') return J(200, { ledger_version: String(apt.high) });
  if (path.endsWith('/item')) return apt.done.has(b.key.merchant + b.key.invoice) ? J(200, true) : J(404, { error_code: 'table_item_not_found' });
  if (path === '/graphql'){ const v = b.variables, l = apt.late ? [] : apt.came.filter(x => x.to === v.a && (!v.v || x.v >= v.v) && (!v.f || x.by === v.f)).sort((x, y) => y.v - x.v);
    return J(200, { data: { fungible_asset_activities: l.map(x => ({ transaction_version: x.v, transaction_timestamp: '2026-12-31T19:00:00.5', asset_type: x.token, amount: x.amount, entry_function_id_str: x.by })) } }); }
  const tx = (liar[owner] || {})[path] || apt.tx[path.split('/').pop()]; return tx ? J(200, tx) : J(404, { error_code: 'version_not_found' });
};
globalThis.fetch = async (url, o) => {
  if (/aptos/.test(url)) return aptFetch(url, o);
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
/* However long it lies. */
s = sale(); const lie = { m: TO, a: C.toUnits(1000n, 18), b: BUYER, t: C.NETS.bnb.tokens.USDT.a }; for (const u of C.NETS.bnb.call) if (C.ownerOf(u) === 'binance.org') liar['binance.org'] = { ['bnb' + s.id]: lie };
s.seen = { net: 'bnb', cur: 'USDT', owner: 'binance.org', at: Date.now() }; const honest = C.NETS.bnb.call.filter(u => C.ownerOf(u) !== 'binance.org'), told = async () => { for (const h of [0, 40, 200, 900, 4000]){ height.bnb = 6100 + h; for (let i = 0; i < 5; i++){ c = await C.confirm(s); ok(c.gone || !c.done, 'never paid on the word of one'); if (c.gone) return; } } };
await told(); for (const u of honest.slice(1)) down.add(C.ownerOf(u)); await told(); down.clear(); delete liar['binance.org'];
/* A node that lags does not hold the sale up: the next one is asked. */
s = sale(); put('bnb', s); height.bnb = 6900; liar['publicnode.com'] = { ['bnb' + s.id]: null }; s.seen = { net: 'bnb', cur: 'USDT', owner: 'binance.org', at: Date.now() }; await C.confirm(s); await C.confirm(s); height.bnb = 6910; await C.confirm(s); c = await C.confirm(s); eq([c.done, c.second], [true, true], 'the third one saw it'); delete liar['publicnode.com'];
/* A payment by the reusable code: the till has not seen it by its number, so the first owner is not known yet. */
s = sale({ id: '0x' + 'ab'.repeat(16) + '0'.repeat(30) + '01', routes: C.ROUTES }); put('bnb', s); height.bnb = 6950; s.seen = { net: 'bnb', cur: 'USDT' }; c = await C.confirm(s); ok(s.seen.owner && s.seen.second && s.seen.owner !== s.seen.second, 'two different owners'); eq(c.done, false); height.bnb = 6956; eq((await C.confirm(s)).done, true); delete sales['bnb' + s.id]; eq((await C.confirm(s)).gone, true);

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

/* ---------- Aptos ----------
   A real transaction of 17 December 2026 (0xf1e2…53d7) is the pattern. */
const PAID = C.NETS.aptos.pay + '::pay::Paid', real = JSON.parse(fs.readFileSync(new URL('./fixtures/aptos-paid.json', import.meta.url), 'utf8')); apt.tx[real.version] = real;
const rec = (await C.aptRecords(real.version)).list; eq(rec.length, 1); eq([rec[0].merchant, rec[0].amount, rec[0].got, rec[0].fee, rec[0].tx], ['0xd544d7d70077b5e816beb23e2ef0742b3a2a3f292f5148d2510e46eaf790c051', '100000', '99000', '1000', real.hash], 'a real payment is read');
const aSale = (o = {}) => sale({ apt: SHOPA, routes: ['bnb:USDT', 'aptos:USDT', 'aptos:USDC'], ...o });
const aPut = (s, o = {}) => { const v = ++apt.high, amount = String(C.toUnits(o.cents || s.cents, 6)), token = o.token || C.NETS.aptos.tokens[o.cur || 'USDT'].a, fee = BigInt(amount) / 100n;
  apt.tx[v] = { type: 'user_transaction', success: o.success !== false, version: String(v), hash: '0x' + String(v).padStart(64, '0'), timestamp: '1798743600000000', events: [{ type: o.type || PAID, data: { amount, asset: token, fee: String(fee), invoice: o.id || s.id, merchant: o.to || SHOPA, payer: '0x' + '9'.repeat(64), to_merchant: String(BigInt(amount) - fee), to_partner: '0' } }] };
  apt.came.push({ v, to: SHOPA, token, amount: 1, by: C.NETS.aptos.pay + '::pay::pay' }); apt.done.add(SHOPA + s.id); return v; };
s = aSale(); l = await C.look(s); eq([l.online, l.coming, l.net], [true, false, undefined], 'nothing on Aptos yet'); ok(s.scan.apt > 0 && s.scan.apt < apt.high);
let v = aPut(s); l = await C.look(s); eq([l.net, l.cur, l.found.amount, l.found.tx], ['aptos', 'USDT', '10000000', apt.tx[v].hash], 'found'); s.seen = { ...l.found, net: l.net, cur: l.cur, owner: l.owner, at: Date.now() };
const before = apt.paths.length; c = await C.confirm(s); eq([c.done, c.second], [true, true], 'final at once, once a second node agrees'); ok(apt.paths.slice(before).every(([who]) => who !== s.seen.owner), 'the second node is of other hands');
eq(await C.paidEvent(s), { tx: apt.tx[v].hash, received: '9.90', fee: '0.10' }); eq(await C.givenBack({ net: 'aptos', id: s.id, cur: 'USDT' }), null);
/* Paid, but the search has not caught up: "coming", never "paid" on a word. */
s = aSale(); await C.look(s); aPut(s); apt.late = true; l = await C.look(s); eq([l.coming, l.found], [true, undefined], 'the mark alone is not a payment'); apt.late = false; eq((await C.look(s)).net, 'aptos');
/* The first node lies, or nobody else answers. */
s = aSale(); await C.look(s); v = aPut(s); l = await C.look(s); s.seen = { ...l.found, net: l.net, cur: l.cur, owner: l.owner, at: Date.now() }; const other = C.NETS.aptos.call.map(C.ownerOf).find(x => x !== l.owner); liar[other] = { ['/transactions/by_version/' + v]: { ...apt.tx[v], events: [] } };
for (let i = 0; i < 20; i++) eq((await C.confirm(s)).done, false, 'two nodes disagree: not paid, however long'); delete liar[other]; down.add(other); s.seen.tries = 0; for (let i = 0; i < 5; i++) eq((await C.confirm(s)).done, false); eq((await C.confirm(s)).done, true, 'nobody else: the first one again after a while'); down.clear();
/* Under our number: a cent, a coin of nobody, another shop, a failed transaction, somebody else's module. */
for (const [o, why] of [[{ cents: '1' }, 'a cent'], [{ token: '0x' + 'ee'.repeat(32) }, 'a coin of nobody']]){ s = aSale(); await C.look(s); aPut(s, o); l = await C.look(s); ok(l.found && l.cur === null, why); }
for (const [o, why] of [[{ to: '0x' + 'dd'.repeat(32) }, 'another shop'], [{ success: false }, 'failed'], [{ type: '0x' + 'ab'.repeat(32) + '::pay::Paid' }, 'a module of somebody else'], [{ id: C.newId() }, 'another number']]){ s = aSale(); await C.look(s); aPut(s, o); eq((await C.look(s)).found, undefined, why); }
s = aSale({ routes: ['bnb:USDT', 'aptos:USDC'] }); await C.look(s); aPut(s); eq((await C.look(s)).cur, null, 'a coin the shop does not take');
/* Past the code: asked about; a payment through the module and a small one are not. */
s = aSale(); await C.look(s); await C.strangers(s, new Set()); const x0 = ++apt.high; apt.came.push({ v: x0, to: SHOPA, token: C.NETS.aptos.tokens.USDT.a.replace(/^0x0*/, '0x'), amount: 10000000, by: '0x1::primary_fungible_store::transfer' }, { v: ++apt.high, to: SHOPA, token: C.NETS.aptos.tokens.USDT.a, amount: 9000000, by: null }, { v: ++apt.high, to: SHOPA, token: '0xa', amount: 99999999, by: null });
eq(await C.strangers(s, new Set()), [{ net: 'aptos', cur: 'USDT', tx: 'v' + x0, from: '', amount: '10.00' }]); eq(await C.strangers(s, new Set(['v' + x0])), [], 'refused once');
eq([C.aptAddress('0x' + 'A1'.repeat(32)), C.aptAddress('0x' + 'a'.repeat(63)), C.aptAddress(TO), C.aptAddress('0x' + '0'.repeat(62) + '0a'), C.aptAddress('kofeinya')], ['0x' + 'a1'.repeat(32), '0x0' + 'a'.repeat(63), null, null, null]);
for (const path of ['/transactions', '/transactions/simulate', '/transactions/encode_submission', '/view', '/accounts/' + SHOPA, '/tables/0x1/item']){ await assert.rejects(C.aptGet(path, {}), /not a read/, path); n++; }

/* What came in the last minutes, with everything needed to check it. */
{ const id = '0x' + 'cd'.repeat(16) + '0'.repeat(30) + '01', x = aSale({ id }); await C.look(x); const v = aPut(x), rows = (await C.aptFresh(SHOPA, {})).filter(r => r.id === id); eq([rows.length, rows[0].version, rows[0].amount, !!rows[0].owner], [1, String(v), '10.00', true]);
  const y = { id, to: TO, apt: SHOPA, routes: C.ROUTES, cents: '1000', at: Date.now(), seen: { net: 'aptos', cur: rows[0].cur, version: rows[0].version, owner: rows[0].owner } }; eq((await C.confirm(y)).done, true); ok(y.seen.second !== rows[0].owner, 'two owners on Aptos'); }

/* Only reads go out. */
await assert.rejects(C.rpc(C.NETS.bnb, 'eth_sendRawTransaction', ['0x00'])); n++;
for (const f of ['core.js', 'app.js']) if (fs.existsSync(new URL('../till/www/' + f, import.meta.url)))
  ok(!/\bethers\b|privateKey|signMessage|sendTransaction|mnemonic|eth_send|eth_sign/.test(fs.readFileSync(new URL('../till/www/' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')), f);

/* ---------- the book ---------- */
const day = [{ at: Date.parse('2026-12-30T10:05:00'), no: 7, cur: 'USDT', net: 'bnb', amount: '5.86', received: '5.8014', fee: '0.0586', price: { c: 'UAH', a: '250.00', r: '42.7' }, items: [{ n: '=cmd()', q: 2, p: '125.00' }], from: BUYER, to: TO, tx: '0xaa' },
             { at: Date.parse('2026-12-30T11:05:00'), no: 8, cur: 'USDC', net: 'base', amount: '10.00', received: '9.90', fee: '0.10', to: TO, item: 'tea, "big"' }];
eq(C.totals(day), { n: 2, sum: [['USDT', '5.86'], ['USDC', '10.00']], got: [['USDT', '5.8014'], ['USDC', '9.90']], price: [['UAH', '250.00']] });
const table = C.csv(day, ['Date', 'Time']); ok(table.includes("'=cmd() x2")); ok(table.includes('"tea, ""big"""')); eq(table.split('\r\n').length, 4);

/* ---------- words ---------- */
const { ROWS, WORDS, LANGS } = require('../till/www/words.js'), app = fs.readFileSync(new URL('../till/www/app.js', import.meta.url), 'utf8');
for (const r of ROWS){ eq([r.length, r.every(x => typeof x === 'string' && x.trim() === x && x !== '')], [1 + Object.keys(LANGS).length, true], r[0]); const marks = x => [...new Set(x.match(/%[a-z]/g) || [])].sort().join(); for (const x of r.slice(2)) eq(marks(x), marks(r[1]), r[0] + ': ' + x); }
eq(new Set(ROWS.map(r => r[0])).size, ROWS.length, 'every key once');
const quoted = new Set((app.match(/'\w+'/g) || []).map(x => x.slice(1, -1)));
for (const m of app.matchAll(/\bT\(([^()]*(?:\([^()]*\))?[^()]*)[,)]/g)) for (const k of m[1].split(/[?:]/).slice(m[1].includes('?') ? 1 : 0)){ const w = /^\s*'(\w+)'\s*$/.exec(k.split(',')[0]); if (w) ok(WORDS.en[w[1]], 'no words for ' + w[1]); }
eq(ROWS.map(r => r[0]).filter(k => !quoted.has(k)), [], 'words nobody uses');

/* ---------- PIN ---------- */
const salt = C.newSalt(); eq(await C.pinHash('1234', salt), await C.pinHash('1234', salt)); ok(await C.pinHash('1234', salt) !== await C.pinHash('1235', salt));
console.log('till: ' + n + ' checks, all ok');
