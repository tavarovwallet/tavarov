/* Tavarov Pay till — everything that has no screen: networks, reading the
   chain, the code the customer scans, money arithmetic, exchange rates.

   What the till does: the cashier types an amount, the till shows a code and
   watches public blockchain nodes until the payment is there.

   What it does NOT do, on purpose, and must never start doing: it holds no
   keys, creates and imports no wallets, moves no money and signs nothing.
   Every question to a node goes through rpc(), which lets only reads through.
   It needs no account, no API key and no server of ours: if our own site is
   down, a till that is already open goes on working. Only the shop dashboard
   (all payments of one address) asks our server which transactions to read.

   The same file runs in the browser and in the tests (tests/till.test.mjs). */
'use strict';
const Core = (() => {
const VERSION = '2.0.0';
const SITE = 'https://wallet.tavarov.com';      // where the payment page lives

/* ---------- Networks ----------
   Addresses are the ones in www/pay.html and functions/api/status.js.
   pay      the payment contract: we only READ from it.
   conf     how many blocks a payment has to stay in the chain before the till
            says "Paid"; confBig is for amounts from BIG up (the depth the
            server uses for shops' webhooks).
   blockSec measured on 30 December 2026.
   call     nodes that answer reads; logs: nodes that answer event searches.
            Free nodes give events of the last few thousand blocks only, X Layer
            no more than 100 at a time, so the till walks in small steps. */
const NETS = {
  bnb: { name:'BNB Chain', short:'BNB', chainId:56, blockSec:0.45, conf:6, confBig:15, step:1000,
    call:['https://bsc-dataseed.binance.org', 'https://bsc-rpc.publicnode.com', 'https://bsc-dataseed1.bnbchain.org',
          'https://bsc.blockrazor.xyz', 'https://bsc-mainnet.public.blastapi.io'],
    logs:['https://bsc-rpc.publicnode.com'],
    explorer:'https://bscscan.com',
    pay:'0x1Fc681FA250A17e66B57B7150F2EeD4e71D1Ca35',
    tokens:{ USDT:{ a:'0x55d398326f99059fF775485246999027B3197955', d:18 },
             USDC:{ a:'0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', d:18 } } },
  eth: { name:'Ethereum', short:'Ethereum', chainId:1, blockSec:12, conf:2, confBig:3, step:1000,
    call:['https://ethereum-rpc.publicnode.com', 'https://rpc.mevblocker.io', 'https://cloudflare-eth.com',
          'https://eth.blockrazor.xyz', 'https://rpc.flashbots.net'],
    logs:['https://ethereum-rpc.publicnode.com', 'https://rpc.mevblocker.io', 'https://rpc.flashbots.net'],
    explorer:'https://etherscan.io',
    pay:'0x5046399643c387d93e1467bad3fd7edf3fb459da',
    tokens:{ USDT:{ a:'0xdAC17F958D2ee523a2206206994597C13D831ec7', d:6 },
             USDC:{ a:'0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', d:6 } } },
  base: { name:'Base', short:'Base', chainId:8453, blockSec:0.2, conf:15, confBig:60, step:1000,
    call:['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base-mainnet.public.blastapi.io', 'https://base.drpc.org'],
    logs:['https://base-rpc.publicnode.com'],
    explorer:'https://basescan.org',
    pay:'0x5046399643c387d93e1467bad3fd7edf3fb459da',
    tokens:{ USDC:{ a:'0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', d:6 } } },
  /* USDT on X Layer is USDT0 (Tether/OKX), USDC is Circle's own. */
  xlayer: { name:'X Layer', short:'X Layer', chainId:196, blockSec:1, conf:4, confBig:20, step:90,
    call:['https://rpc.xlayer.tech', 'https://xlayer.drpc.org', 'https://xlayerrpc.okx.com'],
    logs:['https://rpc.xlayer.tech', 'https://xlayer.drpc.org'],
    explorer:'https://web3.okx.com/explorer/x-layer',
    pay:'0x29a318431053127E2fBf3C0Ae9cbaF84Cb6Aa1D4',
    tokens:{ USDT:{ a:'0x779Ded0c9e1022225f8E0630b35a9b54bE713736', d:6 },
             USDC:{ a:'0xB6CEceAB302E2E4948951eE7843FC24E92933061', d:6 } } }
};
const BIG = 50000n;                             // 500.00 in cents
/* A way to pay = a coin on a network. The order is part of the printed code
   (one bit each): add new ones at the end, never move or remove. The same
   list is in www/pay.html and www/index.html. */
const ROUTES = ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC'];
const netsOf = routes => Object.keys(NETS).filter(k => routes.some(r => r.startsWith(k + ':')));
const coinsOn = (routes, net) => routes.filter(r => r.startsWith(net + ':')).map(r => r.split(':')[1]);

/* NoN names live on BNB Chain only (TavarovNames). Read-only: addressOf(name). */
const NAMES_CONTRACT = '0xd6E8A78634bE366bDbD041227D1E94F5b374338e';
const NAME_RE = /^[a-z][a-z0-9_]{2,19}$/;       // the contract's own rule

/* Selectors and event topics, checked against ethers in the tests. */
const SEL = { addressOf:'0xccf1454a', saleOf:'0x38d56afe', feeBps:'0x24a9d853' };
const TOPIC = {
  Paid:     '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861',
  Transfer: '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
};
const ZERO = '0x0000000000000000000000000000000000000000';

/* ---------- Money ----------
   Amounts are whole cents in a BigInt. No fractions, no floating point. */
function cents(s){
  const m = /^(\d{1,9})(?:\.(\d{0,2}))?$/.exec(String(s == null ? '' : s).trim());
  return m ? BigInt(m[1]) * 100n + BigInt(((m[2] || '') + '00').slice(0, 2)) : null;
}
function centsStr(c){ c = BigInt(c); return (c / 100n) + '.' + String(c % 100n).padStart(2, '0'); }
const toUnits = (c, d) => BigInt(c) * 10n ** BigInt(d - 2);
/* Units of a coin back to money, rounded down to the sixth place. */
function unitsStr(u, d){
  u = BigInt(u);
  const base = 10n ** BigInt(d), f = (u % base).toString().padStart(d, '0').slice(0, 6).replace(/0+$/, '');
  return (u / base) + '.' + f.padEnd(2, '0');
}
/* A decimal such as "42.7051" as a whole number of millionths. */
function micro(s){
  const m = /^(\d{1,9})(?:\.(\d{1,12}))?$/.exec(String(s).trim());
  return m ? BigInt(m[1]) * 1000000n + BigInt(((m[2] || '') + '000000').slice(0, 6)) : null;
}
/* The shop's price in dollars: rounded UP to a cent, so the shop never loses
   on rounding. rate = how much of the shop's currency one dollar costs;
   plus = the shop's own margin in hundredths of a percent. */
function toDollars(price, rate, plus){
  const r = micro(rate);
  if (!r) return null;
  const top = BigInt(price) * 1000000n * BigInt(10000 + (plus || 0)), low = r * 10000n;
  return (top + low - 1n) / low;
}

/* ---------- Bytes, hex, base64url ---------- */
const hex = n => '0x' + Math.max(0, Math.floor(n)).toString(16);
const word = (data, i) => '0x' + String(data).slice(2 + i * 64, 66 + i * 64);
const wordAddr = (data, i) => '0x' + String(data).slice(26 + i * 64, 66 + i * 64).toLowerCase();
const pad32 = a => '0x' + '0'.repeat(24) + String(a).toLowerCase().replace(/^0x/, '');
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
function b64url(bytes){ let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(s){ return Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); }
const hexBytes = h => String(h).replace(/^0x/, '').match(/../g).map(x => parseInt(x, 16));
const bytesHex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- The code the customer scans ----------
   The older code was the whole invoice as text, about 320 characters: a grid
   of 69 dots that cheap cameras read badly. This one holds the same facts as
   bytes, about 130 characters, 41 dots, so each dot is almost twice as big.
     1 version, 20 the seller's address, 16 the invoice number (the other 16
     bytes of the contract's number are zeros), 4 "valid until", 1 the ways to
     pay (a bit each, see ROUTES), 1 the way the shop likes best (its number in
     ROUTES; the customer sees it first and may take any other), 1-5 the amount
     in cents (7 bits a byte), and the shop's name in what is left.
     www/pay.html and www/index.html read it back. */
const NAME_BYTES = 40;
/* A name that does not fit is cut after a whole word, with dots. */
function shortName(name){
  const enc = new TextEncoder(), full = String(name || '').trim(), size = t => enc.encode(t).length; let out = '';
  if (size(full) <= NAME_BYTES) return full;
  for (const ch of full){ if (size(out + ch) > NAME_BYTES - 3) break; out += ch; }
  const at = out.lastIndexOf(' ');
  return (at > out.length / 2 ? out.slice(0, at) : out).trim() + '\u2026';
}
function counterCode(o){
  const mask = o.routes.reduce((m, r) => m | (1 << ROUTES.indexOf(r)), 0);
  const amount = []; let a = BigInt(o.cents);
  do { amount.push(Number(a & 127n) | (a > 127n ? 128 : 0)); a >>= 7n; } while (a > 0n);
  const t = o.t >>> 0;
  return b64url([1, ...hexBytes(o.to), ...hexBytes(o.id).slice(0, 16), t >>> 24, (t >>> 16) & 255, (t >>> 8) & 255, t & 255,
                 mask, ROUTES.indexOf(o.routes.includes(o.first) ? o.first : o.routes[0]), ...amount, ...new TextEncoder().encode(shortName(o.name))]);
}
function readCounterCode(code){
  let b; try { b = unb64url(code); } catch (e) { return null; }
  if (b.length < 44 || b[0] !== 1) return null;
  const routes = ROUTES.filter((r, i) => b[41] & (1 << i)), first = ROUTES[b[42]];
  let c = 0n, i = 43, s = 0n;
  for (;; i++, s += 7n){ if (i >= b.length || s > 28n) return null; c |= BigInt(b[i] & 127) << s; if (!(b[i] & 128)) break; }
  if (!routes.includes(first) || (b[41] >> ROUTES.length) || c <= 0n) return null;
  let name = ''; try { name = new TextDecoder('utf-8', { fatal:true }).decode(b.slice(i + 1)); } catch (e) { return null; }
  return { to:'0x' + bytesHex(b.slice(1, 21)), id:'0x' + bytesHex(b.slice(21, 37)) + '0'.repeat(32),
           t: b[37] * 16777216 + (b[38] << 16) + (b[39] << 8) + b[40], routes, first, cents:c, name };
}
/* The payment page stops taking a payment fifteen minutes after the code was
   drawn; a waiting till draws a fresh one long before that. */
const LINK_TTL = 900;
function counterLink(o){ return SITE + '/pay#k=' + counterCode({ ...o, t: o.t || Math.floor(Date.now() / 1000) + LINK_TTL }); }
function newId(){ const b = new Uint8Array(16); crypto.getRandomValues(b); return '0x' + bytesHex(b) + '0'.repeat(32); }

/* ---------- keccak256, only for the capital letters in an address ----------
   A mistyped address is money lost for good, and the capital letters (EIP-55)
   are the one thing that catches a typo. */
const KRC = ['0x1','0x8082','0x800000000000808a','0x8000000080008000','0x808b','0x80000001','0x8000000080008081','0x8000000000008009',
  '0x8a','0x88','0x80008009','0x8000000a','0x8000808b','0x800000000000008b','0x8000000000008089','0x8000000000008003',
  '0x8000000000008002','0x8000000000000080','0x800a','0x800000008000000a','0x8000000080008081','0x8000000000008080','0x80000001','0x8000000080008008'].map(BigInt);
const KROT = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];
const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64 : x;
function keccakF(s){
  for (let r = 0; r < 24; r++){
    const C = [0,1,2,3,4].map(x => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
    for (let x = 0; x < 5; x++){ const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) s[x + y] ^= D; }
    const B = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], KROT[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
    s[0] ^= KRC[r];
  }
}
function keccak(text){
  const bytes = new TextEncoder().encode(text), rate = 136, s = new Array(25).fill(0n);
  const m = new Uint8Array(bytes.length + rate - (bytes.length % rate));
  m.set(bytes); m[bytes.length] ^= 1; m[m.length - 1] ^= 0x80;
  for (let off = 0; off < m.length; off += rate){
    for (let i = 0; i < rate / 8; i++){ let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(m[off + i * 8 + b]); s[i] ^= v; }
    keccakF(s);
  }
  let out = '';
  for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) out += Number((s[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0');
  return out;
}
/* null: not an address. false: an address with a typo. Otherwise the address with proper capitals. */
function checkAddress(v){
  if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return null;
  const a = v.slice(2).toLowerCase(), h = keccak(a);
  const sum = '0x' + [...a].map((c, i) => parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c).join('');
  const body = v.slice(2), mixed = body !== a && body !== body.toUpperCase();
  return mixed && sum !== v ? false : sum;
}

/* ---------- Reading the chain ----------
   The only door to the network, and only reads fit through it: no later change
   can quietly turn this till into something that moves money.
   The next node is asked as soon as the previous one fails or keeps silent for
   HEDGE ms; the first real answer wins. A node that has just failed rests. */
const READ_ONLY = new Set(['eth_blockNumber', 'eth_call', 'eth_getLogs', 'eth_getCode', 'eth_getTransactionReceipt']);
const HEDGE = 900, GIVE_UP = 7000, REST = 20000;
const lastGood = new Map(), resting = new Map();
/* Who runs a node: a second opinion must come from other hands. */
function ownerOf(url){
  const host = url.replace(/^https?:\/\//, '').split(/[/:]/)[0], o = host.split('.').slice(-2).join('.');
  return o === 'bnbchain.org' ? 'binance.org' : o === 'okx.com' ? 'xlayer.tech' : o;
}
let seq = 0;
async function ask(url, method, params, ok, ms){
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms || GIVE_UP);
  try {
    const r = await fetch(url, { method:'POST', headers:{ 'content-type':'application/json' }, cache:'no-store', referrerPolicy:'no-referrer', signal:ctl.signal,
      body: JSON.stringify({ jsonrpc:'2.0', id:++seq, method, params }) });
    const d = await r.json();
    if (d.error) throw new Error(d.error.message || 'node error');
    if (ok && !ok(d.result)) throw new Error('strange answer');
    return d.result;
  } finally { clearTimeout(timer); }
}
function rpc(net, method, params, o = {}){
  if (!READ_ONLY.has(method)) return Promise.reject(new Error('not a read: ' + method));
  const all = (o.logs ? net.logs : net.call).filter(u => !o.not || ownerOf(u) !== o.not), key = all.join(), now = Date.now();
  const rank = u => (resting.get(u + !!o.logs) > now ? 2 : 0) + (u === lastGood.get(key) ? 0 : 1);
  const list = all.map((u, i) => [rank(u), i, u]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  return new Promise((resolve, reject) => {
    let i = 0, open = 0, done = false, last = null, timer = null;
    const next = () => {
      if (done) return;
      clearTimeout(timer);
      if (i >= list.length){ if (!open){ done = true; reject(last || new Error('no node answered')); } return; }
      const u = list[i++]; open++;
      timer = setTimeout(next, HEDGE);
      ask(u, method, params, o.ok, o.ms).then(
        result => { open--; if (done) return; done = true; clearTimeout(timer); lastGood.set(key, u); resolve({ result, owner: ownerOf(u) }); },
        e => { open--; last = e; resting.set(u + !!o.logs, Date.now() + REST); next(); });
    };
    next();
  });
}
const blockNumber = async net => parseInt((await rpc(net, 'eth_blockNumber', [], { ok: r => /^0x[0-9a-f]+$/i.test(r) })).result, 16);

async function resolveName(name){
  const bytes = [...new TextEncoder().encode(name)];
  const data = SEL.addressOf + (32).toString(16).padStart(64, '0') + bytes.length.toString(16).padStart(64, '0') + bytesHex(bytes).padEnd(64, '0');
  const { result } = await rpc(NETS.bnb, 'eth_call', [{ to: NAMES_CONTRACT, data }, 'latest'], { ok: r => /^0x[0-9a-f]{64}$/i.test(r) });
  const a = wordAddr(result, 0);
  return a === ZERO ? null : checkAddress(a);
}
async function isContract(net, addr){
  const { result } = await rpc(net, 'eth_getCode', [addr, 'latest'], { ok: r => /^0x[0-9a-f]*$/i.test(r) });
  return result !== '0x' && !/^0xef0100/i.test(result);     // 0xef0100…: an ordinary wallet with an EIP-7702 delegation
}

/* What the payment contract has written down under an invoice number. This is
   storage, not an event, so a payment cannot be missed. */
async function saleOf(net, id, o = {}){
  const { result, owner } = await rpc(net, 'eth_call', [{ to: net.pay, data: SEL.saleOf + id.slice(2) }, 'latest'],
    { ...o, ok: r => /^0x([0-9a-f]{64}){5,}$/i.test(r) });
  const merchant = wordAddr(result, 0);
  return { owner, sale: merchant === ZERO ? null
    : { merchant, amount: BigInt(word(result, 1)).toString(), buyer: wordAddr(result, 2), token: wordAddr(result, 4) } };
}
/* Is it THIS sale: our address, a coin we take, and no less than the price?
   Returns the coin, or null. */
function coinOf(sale, k, s){
  const net = NETS[k];
  if (!same(s.merchant, sale.to)) return null;
  const cur = coinsOn(sale.routes, k).find(c => same(net.tokens[c].a, s.token));
  return cur && BigInt(s.amount) >= toUnits(sale.cents, net.tokens[cur].d) ? cur : null;
}

/* One look at every network the sale can be paid on. */
async function look(sale){
  const all = await Promise.all(netsOf(sale.routes).map(async k => {
    try { return { k, ...(await saleOf(NETS[k], sale.id)) }; } catch (e) { return { k, failed:true }; }
  }));
  const hit = all.find(x => x.sale);
  const silent = all.filter(x => x.failed).map(x => x.k);
  if (!hit) return { silent, online: silent.length < all.length };
  return { silent, online:true, net: hit.k, owner: hit.owner, found: hit.sale, cur: coinOf(sale, hit.k, hit.sale) };
}

/* "Paid" is said only when the payment has stayed in the chain for a few
   blocks AND a second node, run by somebody else, says the same. If nobody
   else answers, the till waits four times longer instead. */
async function confirm(sale){
  const s = sale.seen, net = NETS[s.net], need = BigInt(sale.cents) >= BIG ? net.confBig : net.conf;
  const now = Math.max(s.last || 0, await blockNumber(net));
  s.last = now;
  if (!s.block) s.block = now;
  const again = await saleOf(net, sale.id);
  if (!again.sale || coinOf(sale, s.net, again.sale) !== s.cur) return { gone:true };
  if (!s.second){
    try {
      const other = await saleOf(net, sale.id, { not: s.owner, ms: 4000 });
      if (other.sale && coinOf(sale, s.net, other.sale) === s.cur) s.second = other.owner;
    } catch (e) { /* nobody else to ask right now */ }
  }
  const have = now - s.block;
  return { have, need, second: !!s.second, done: have >= need && (!!s.second || have >= need * 4) };
}

/* The transaction and the exact split, for the receipt. Not needed to say
   "Paid": if the node does not answer, the receipt goes without the link. */
async function paidEvent(sale){
  const s = sale.seen, net = NETS[s.net], d = net.tokens[s.cur].d;
  const back = Math.min(net.step - 10, Math.ceil(Math.max(30, (s.at - sale.at) / 1000) / net.blockSec) + 20);
  try {
    const { result } = await rpc(net, 'eth_getLogs', [{ address: net.pay, fromBlock: hex(s.block - back), toBlock: hex(s.block + 8),
      topics: [TOPIC.Paid, pad32(sale.to)] }], { logs:true, ok: Array.isArray });
    const l = result.find(x => same(word(x.data, 3), sale.id));
    if (l) return { tx: l.transactionHash, received: unitsStr(word(l.data, 0), d), fee: unitsStr(word(l.data, 1), d) };
  } catch (e) { /* below: our own arithmetic */ }
  let bps = 100n;
  try { bps = BigInt((await rpc(net, 'eth_call', [{ to: net.pay, data: SEL.feeBps }, 'latest'], { ok: r => /^0x[0-9a-f]{64}$/i.test(r) })).result); } catch (e) {}
  if (bps > 1000n) bps = 100n;
  const gross = BigInt(s.amount), fee = gross * bps / 10000n;
  return { tx:null, received: unitsStr(gross - fee, d), fee: unitsStr(fee, d) };
}

/* Money that came to the seller's address past the code: a plain transfer. It
   carries no invoice number, so nobody but the cashier can tell whose it is.
   The till used to take the first one for this sale, and with two tills on one
   address both would say "Paid". Now it only asks. */
async function strangers(sale, skip){
  const out = [];
  sale.scan = sale.scan || {};
  await Promise.all(netsOf(sale.routes).map(async k => {
    const net = NETS[k], coins = coinsOn(sale.routes, k);
    try {
      const latest = await blockNumber(net);
      if (sale.scan[k] === undefined){ sale.scan[k] = latest; return; }        // from the moment the code appeared
      for (let i = 0; i < 4 && sale.scan[k] < latest; i++){
        const from = sale.scan[k] + 1, to = Math.min(latest, from + net.step - 1);
        const { result } = await rpc(net, 'eth_getLogs', [{ address: coins.map(c => net.tokens[c].a), fromBlock: hex(from), toBlock: hex(to),
          topics: [TOPIC.Transfer, null, pad32(sale.to)] }], { logs:true, ok: Array.isArray });
        for (const l of result){
          const cur = coins.find(c => same(net.tokens[c].a, l.address));
          if (!cur || skip.has(String(l.transactionHash).toLowerCase())) continue;
          const units = BigInt(word(l.data, 0));
          if (units * 100n < toUnits(sale.cents, net.tokens[cur].d) * 99n) continue;
          /* A payment through the contract for some other invoice is not a stranger. */
          const rec = (await rpc(net, 'eth_getTransactionReceipt', [l.transactionHash], { ok: r => !!r })).result;
          if ((rec.logs || []).some(x => same(x.address, net.pay))) continue;
          out.push({ net: k, cur, tx: l.transactionHash, from: '0x' + String(l.topics[1]).slice(-40).toLowerCase(),
                     amount: unitsStr(units, net.tokens[cur].d) });
        }
        sale.scan[k] = to;
      }
    } catch (e) { /* the next round takes it from the same block */ }
  }));
  return out;
}

/* ---------- Every payment to one address ----------
   From the till, by a link, from a website. Nodes keep events for an hour, so
   our server, which sees each payment as it happens, says which transactions
   to read. That is only a hint: the amounts come from the chain itself, and a
   wrong hint cannot show money that never came. Times are in milliseconds. */
async function payments(to, since, until, offset){
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(SITE + '/api/sales?net=all&limit=100&offset=' + (offset || 0) + '&to=' + to + '&since=' + Math.floor(since / 1000) + '&until=' + Math.floor(until / 1000),
      { cache:'no-store', referrerPolicy:'no-referrer', signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    return { more: !!d.more, list: d.sales.filter(x => NETS[x.net] && /^0x[0-9a-f]{64}$/i.test(x.tx)).map(x => ({ net:x.net, tx:x.tx.toLowerCase(), at:x.at * 1000 })) };
  } finally { clearTimeout(timer); }
}
/* What one transaction paid to this address: usually one payment. */
async function paidIn(k, tx, to){
  const net = NETS[k], { result } = await rpc(net, 'eth_getTransactionReceipt', [tx], { ok: r => !!r && Array.isArray(r.logs) });
  const out = [];
  for (const l of result.logs){
    if (!same(l.address, net.pay) || !same(l.topics[0], TOPIC.Paid) || !same(l.topics[1], pad32(to))) continue;
    const cur = Object.keys(net.tokens).find(c => same(l.topics[3], pad32(net.tokens[c].a)));
    if (!cur) continue;
    const d = net.tokens[cur].d, got = BigInt(word(l.data, 0)), fee = BigInt(word(l.data, 1));
    out.push({ id: word(l.data, 3), net:k, tx, cur, amount: unitsStr(got + fee, d), received: unitsStr(got, d), fee: unitsStr(fee, d), from: '0x' + String(l.topics[2]).slice(-40).toLowerCase() });
  }
  return out;
}
/* The till's own invoice numbers end in sixteen zero bytes, nobody else's do. */
const fromTill = id => /0{32}$/.test(id);
/* What the contract says was given back to the customer, as money. */
async function givenBack(r){
  const net = NETS[r.net], { result } = await rpc(net, 'eth_call', [{ to: net.pay, data: SEL.saleOf + r.id.slice(2) }, 'latest'], { ok: x => /^0x([0-9a-f]{64}){5,}$/i.test(x) });
  const back = BigInt(word(result, 3));
  return back > 0n ? unitsStr(back, net.tokens[r.cur].d) : null;
}

/* ---------- Exchange rates ----------
   Two free public sources, asked by the till itself. Both follow central
   banks, once a day. Where the street rate differs the shop sets its own. */
const RATE_SOURCES = [
  ['open.er-api.com', 'https://open.er-api.com/v6/latest/USD', j => j.result === 'success' && [j.rates, j.time_last_update_unix * 1000]],
  ['frankfurter.dev', 'https://api.frankfurter.dev/v1/latest?base=USD', j => [j.rates, Date.parse(j.date)]]
];
async function fetchRates(){
  for (const [src, url, pick] of RATE_SOURCES){
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(url, { cache:'no-store', referrerPolicy:'no-referrer', signal: ctl.signal });
      const got = r.ok && pick(await r.json());
      if (got && got[0] && Number(got[0].EUR) > 0 && got[1] > 0) return { src, at: got[1], got: Date.now(), rates: { ...got[0], USD:1 } };
    } catch (e) { /* the next one */ } finally { clearTimeout(timer); }
  }
  return null;
}
const RATE_OLD = 4 * 86400 * 1000;              // long weekends without a new rate are normal

/* ---------- PIN ---------- */
async function pinHash(pin, salt){
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name:'PBKDF2', hash:'SHA-256', salt: new Uint8Array(hexBytes(salt)), iterations: 200000 }, key, 256);
  return bytesHex(new Uint8Array(bits));
}
function newSalt(){ const b = new Uint8Array(16); crypto.getRandomValues(b); return bytesHex(b); }

/* ---------- Sales book ---------- */
function totals(list){
  const out = { n: list.length, sum: {}, got: {}, price: {} };
  const add = (o, k, v) => { o[k] = (o[k] || 0n) + v; };
  for (const r of list){
    add(out.sum, r.cur, micro(r.amount) || 0n); add(out.got, r.cur, micro(r.received) || 0n);
    if (r.price) add(out.price, r.price.c, cents(r.price.a) || 0n);
  }
  const money = o => Object.entries(o).map(([k, v]) => [k, unitsStr(v, 6)]);
  return { n: out.n, sum: money(out.sum), got: money(out.got), price: Object.entries(out.price).map(([k, v]) => [k, centsStr(v)]) };
}
/* A table for the accountant. A cell that begins like a formula would run in
   Excel, so it gets an apostrophe. */
function csv(list, head){
  const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const p2 = n => String(n).padStart(2, '0');
  const rows = list.map(r => { const d = new Date(r.at);
    return [d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()), p2(d.getHours()) + ':' + p2(d.getMinutes()), r.no || '', r.amount, r.cur,
            (NETS[r.net] || {}).name || r.net, r.received, r.fee, r.price ? r.price.a : '', r.price ? r.price.c : '', r.price ? r.price.r : '',
            (r.items || []).map(i => i.n + ' x' + i.q).join('; ') || r.item || '', r.from || '', r.to || '', r.tx || '']; });
  return '\ufeff' + [head, ...rows].map(x => x.map(cell).join(',')).join('\r\n') + '\r\n';
}

return { VERSION, SITE, NETS, ROUTES, NAME_RE, ZERO, SEL, TOPIC, LINK_TTL, RATE_OLD, READ_ONLY, netsOf, coinsOn, cents, centsStr, toUnits, unitsStr, micro, toDollars,
         shortName, counterCode, readCounterCode, counterLink, newId, keccak, checkAddress, ownerOf, rpc, blockNumber, resolveName, isContract, saleOf, coinOf,
         look, confirm, paidEvent, strangers, payments, paidIn, fromTill, givenBack, fetchRates, pinHash, newSalt, totals, csv };
})();
if (typeof module !== 'undefined') module.exports = Core;
