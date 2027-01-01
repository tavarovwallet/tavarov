/* Tavarov Pay till — everything that has no screen: networks, reading the
   chain, the code the customer scans, money arithmetic, exchange rates.

   What the till does: the cashier types an amount, the till shows a code and
   watches public blockchain nodes until the payment is there.

   What it does NOT do, on purpose, and must never start doing: it holds no
   keys, creates and imports no wallets, moves no money and signs nothing.
   Every question to a node goes through rpc(), which lets only reads through.
   It needs no account and no API key, and takes money without any server of
   ours: if our own site is down, a till that is already open goes on working.
   Our server is asked for three things that are nice to have: which
   transactions the list of payments has to read, a second opinion on Solana,
   and to lend the amount of an open sale to whoever scans the printed code.

   The same file runs in the browser and in the tests (tests/till.test.mjs). */
'use strict';
const Core = (() => {
const S = typeof SOL === 'undefined' ? require('./lib/solcore.js') : SOL;      // addresses and accounts of Solana, a copy of solana/solcore.js
const VERSION = '2.3.0';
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
             USDC:{ a:'0xB6CEceAB302E2E4948951eE7843FC24E92933061', d:6 } } },
  /* Aptos is another family: its own addresses of 64 digits, its own nodes, and
     a payment is final the moment a node shows it. pay is our module
     (aptos/move/sources/pay.move), done the table where it marks paid invoices.
     The third node keeps every transaction ever made, the first two the last
     few weeks; logs answer "what came to this address". */
  aptos: { name:'Aptos', short:'Aptos', apt:true, own:'apt',
    call:['https://api.mainnet.aptoslabs.com/v1', 'https://fullnode.mainnet.aptoslabs.com/v1', 'https://rpc.sentio.xyz/aptos/v1'],
    logs:['https://api.mainnet.aptoslabs.com/v1', 'https://fullnode.mainnet.aptoslabs.com/v1'],
    explorer:'https://explorer.aptoslabs.com',
    pay:'0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647',
    done:'0x1e3caee02712d22bb09b451e1c32ff93a3151c8e3b66f2630d9b0b94fdbe789e',
    tokens:{ USDT:{ a:'0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b', d:6 },
             USDC:{ a:'0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b', d:6 } } },
  /* Solana has addresses of its own as well, and no contract of ours: a payment
     is one transaction with two transfers, 99% to the shop and 1% to pay, and
     the number of the sale is written into the first one (solana/README.md).
     The first node remembers the last days only. The second is our own door to
     a node of another company (functions/api/solrpc.js); it remembers all. */
  solana: { name:'Solana', short:'Solana', sol:true, own:'sol',
    call:['https://solana-rpc.publicnode.com', 'https://wallet.tavarov.com/api/solrpc'],
    explorer:'https://solscan.io',
    pay:'Ew2cTsGyPv7pmn6CyLzV1X1K8A6nBWvJvmkvMY1sM4KU',
    tokens:{ USDT:{ a:'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', d:6 },
             USDC:{ a:'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', d:6 } } }
};
/* own: the field where a sale and the settings keep the seller's address on a
   network of another family. All the others share one address, to. */
const payTo = (o, k) => o[NETS[k].own || 'to'];
const EVM = Object.keys(NETS).filter(k => !NETS[k].own);
const txUrl = (k, tx) => NETS[k].explorer + (NETS[k].apt ? '/txn/' + tx.replace(/^v/, '') + '?network=mainnet' : '/tx/' + tx);
const BIG = 50000n;                             // 500.00 in cents
/* A way to pay = a coin on a network. The order is part of the printed code
   (one bit each): add new ones at the end, never move or remove. The same
   list is in www/pay.html and www/index.html. */
const ROUTES = ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC', 'aptos:USDT', 'aptos:USDC', 'solana:USDT', 'solana:USDC'];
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

/* ---------- Bytes, hex ---------- */
const hex = n => '0x' + Math.max(0, Math.floor(n)).toString(16);
const word = (data, i) => '0x' + String(data).slice(2 + i * 64, 66 + i * 64);
const wordAddr = (data, i) => '0x' + String(data).slice(26 + i * 64, 66 + i * 64).toLowerCase();
const pad32 = a => '0x' + '0'.repeat(24) + String(a).toLowerCase().replace(/^0x/, '');
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const hexBytes = h => String(h).replace(/^0x/, '').match(/../g).map(x => parseInt(x, 16));
const bytesHex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- The code the customer scans ----------
   One code for everybody, and nobody has to update anything first:
     a phone camera opens the payment page (www/pay.html), where the customer
       picks the coin and the network;
     NoN Wallet reads it with its own scanner. Every version since 1.1.0 knows
       #pay=tavarov:pay?…, takes the network and the coin the shop likes best
       and skips the fields it has never heard of.
   So the first five fields must stay as they are for as long as old versions
   are on people's phones. A shorter code of bytes (#k=…) lived here for one
   day: no installed app could read it.
     m the seller, net and cur the way the shop likes best (never Aptos or
     Solana: the address there is another one), amt dollars, inv the invoice
     number; for the payment page and new versions also w, the ways to pay (a
     bit each, see ROUTES), ap, the seller's address on Aptos, s, the same on
     Solana, t, "valid until" in seconds, in base 36, c, see below, and name,
     the shop.
   w holds the first nine ways and no more: the app of 1 January 2027 takes
   three digits there and no four. So s says by itself which coins it is for:
   its first digit is 1 for USDT, 2 for USDC, 3 for both. The other 78 digits
   are the address as one number, which is how a QR code packs it tightest. ap
   is written in 43 signs, as that app knows it, or in 78 digits if the name of
   the shop would not fit otherwise.
   The payment page stops taking a payment fifteen minutes after the code was
   drawn; a waiting till draws a fresh one long before that.

   The reusable code is the same line without amt, inv and t: it is printed once
   and anybody may scan it any day. The customer types the amount, and his side
   makes up the invoice number, ending it in thirty zeros and 01: that is how
   the till tells such a payment from the others (fromStand). If the till has a
   sale open at that moment, the customer does not type anything: c is the
   number of this till's counter, and under it the amount and the number of the
   sale wait for him (see "The amount for the printed code").

   At arm's length the app on people's phones reads a grid of 57 dots, not 61,
   so a line that does not fit into 57 gives up a part of the shop's name. */
const LINK_TTL = 900, LINK_BITS = 2192;
/* The reader decodes the line twice, so the signs that would break it go in twice. */
const forLink = s => encodeURIComponent(s.replace(/[%&+]/g, c => encodeURIComponent(c)));
/* A name that does not fit is cut after a whole word, with dots. */
function shortName(name, fits){
  const full = String(name || '').replace(/\p{Surrogate}/gu, '').replace(/\s+/g, ' ').trim(); let out = '';
  if (fits(full)) return full;
  for (const ch of full){ if (!fits(out + ch + '\u2026')) break; out += ch; }
  const at = out.lastIndexOf(' ');
  return out.length < 3 ? '' : (at > out.length / 2 ? out.slice(0, at) : out).trim() + '\u2026';
}
/* Hexadecimal digits go in capitals: in a QR code they take a third less room. */
const caps = h => '0x' + h.slice(2).toUpperCase();
const digits = h => BigInt(h).toString().padStart(78, '0');
function counterLink(o){
  const ways = o.routes.filter(r => payTo(o, r.split(':')[0])), old = ways.filter(r => EVM.includes(r.split(':')[0])), on = k => ways.some(r => r.startsWith(k + ':'));
  const [net, cur] = (old.includes(o.first) ? o.first : old[0]).split(':'), mask = ways.reduce((m, r) => m | (1 << ROUTES.indexOf(r)), 0);
  const url = SITE + '/pay#pay=tavarov:pay?m=' + caps(o.to) + '&net=' + net + '&cur=' + cur + (o.id ? '&amt=' + centsStr(o.cents) + '&inv=' + caps(o.id) : '')
    + '&w=' + (mask & 511) + (o.id ? '&t=' + (o.t || Math.floor(Date.now() / 1000) + LINK_TTL).toString(36) : '');
  const rest = ap => (on('aptos') ? '&ap=' + ap(o.apt) : '') + (on('solana') ? '&s=' + (mask >> 9) + digits(solHex(o.sol)) : '') + (o.c ? '&c=' + o.c : '');
  const line = (n, ap) => url + (n ? '&name=' + forLink(n) : '') + rest(ap), fit = ap => shortName(o.name, n => qrBits(line(n, ap)) <= LINK_BITS);
  const whole = shortName(o.name, () => true), ap = [b64, digits].find(x => fit(x) === whole && qrBits(line(whole, x)) <= LINK_BITS) || digits;
  return line(fit(ap), ap);
}
const b64 = h => btoa(String.fromCharCode(...hexBytes(h))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ---------- Writing a line into a QR code ----------
   A QR code has three alphabets: digits, 45 signs with the capital letters, and
   any bytes. The line is cut into pieces, each in the cheapest alphabet; every
   reader knows all three. The result goes to lib/qrcode.min.js as its data. */
const QR45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const QR_KINDS = [{ mode:1, head:96, each:20, has: c => c >= '0' && c <= '9' }, { mode:2, head:90, each:33, has: c => QR45.includes(c) }, { mode:4, head:120, each:48, has: () => true }];   // prices in sixths of a bit
function qrParts(text){
  if (!/^[\x20-\x7e]*$/.test(text)) text = encodeURI(text);
  let cost = QR_KINDS.map(k => k.head); const from = [];
  for (const c of text){
    const now = [], was = [];
    QR_KINDS.forEach((k, i) => {
      if (!k.has(c)){ now[i] = Infinity; was[i] = 0; return; }
      let best = i; cost.forEach((x, j) => { if (x + (j === i ? 0 : k.head) < cost[best] + (best === i ? 0 : k.head)) best = j; });
      now[i] = cost[best] + (best === i ? 0 : k.head) + k.each; was[i] = best;
    });
    cost = now; from.push(was);
  }
  const kind = []; let i = cost.indexOf(Math.min(...cost));
  for (let n = text.length - 1; n >= 0; n--){ kind[n] = i; i = from[n][i]; }
  const parts = [];
  for (let n = 0; n < text.length; n++){ if (n && kind[n] === kind[n - 1]) parts[parts.length - 1].text += text[n]; else parts.push({ mode: QR_KINDS[kind[n]].mode, text: text[n] }); }
  return parts.map(p => ({ mode: p.mode, text: p.text, getLength: () => p.text.length, write(out){
    const t = p.text;
    if (p.mode === 1) for (let k = 0; k < t.length; k += 3){ const g = t.slice(k, k + 3); out.put(Number(g), g.length * 3 + 1); }
    else if (p.mode === 2) for (let k = 0; k < t.length; k += 2) t[k + 1] ? out.put(QR45.indexOf(t[k]) * 45 + QR45.indexOf(t[k + 1]), 11) : out.put(QR45.indexOf(t[k]), 6);
    else for (const c of t) out.put(c.charCodeAt(0), 8);
  } }));
}
/* The length in bits on a grid of 57 dots (version 10). */
const qrBits = text => qrParts(text).reduce((n, p) => n + 4 + (p.mode === 1 ? 12 + Math.ceil(p.text.length * 10 / 3) : p.mode === 2 ? 11 + Math.ceil(p.text.length * 5.5) : 16 + p.text.length * 8), 0);
/* Thirty-two random digits, not hexadecimal ones: 106 bits are more than enough,
   and in the code they leave room for a dozen more letters of the shop's name. */
function newId(){
  let d = '';
  while (d.length < 32){ const b = new Uint8Array(40); crypto.getRandomValues(b); for (const x of b) if (x < 250 && d.length < 32) d += x % 10; }
  return '0x' + d + '0'.repeat(32);
}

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

/* An Aptos address in its full form, or null. It has no capital letters to catch
   a typo; 40 digits are an address of the other family, not a short one. */
function aptAddress(v){
  const m = /^0x([0-9a-f]{50,64})$/i.exec(String(v || '').trim());
  return m && !/^0*[0-9a-f]{0,2}$/i.test(m[1]) ? '0x' + m[1].toLowerCase().padStart(64, '0') : null;
}
/* An address of a wallet on Solana, or null. An account of a coin or of a
   program has no key behind it: money sent "to it" nobody could ever move. */
function solAddress(v){ const a = String(v || '').trim(); return S.isAddress(a) && S.isOnCurve(S.b58dec(a, 32)) ? a : null; }
const solHex = a => '0x' + bytesHex(S.b58dec(a, 32));
const aptSame = (a, b) => [a, b].map(x => String(x || '').toLowerCase().replace(/^0x0*/, '')).every((x, i, all) => x === all[0]);

/* ---------- Reading the chain ----------
   The only door to the network, and only reads fit through it: no later change
   can quietly turn this till into something that moves money.
   The next node is asked as soon as the previous one fails or keeps silent for
   HEDGE ms; the first real answer wins. A node that has just failed rests. */
const READ_ONLY = new Set(['eth_blockNumber', 'eth_call', 'eth_getLogs', 'eth_getCode', 'eth_getTransactionReceipt', 'getSignaturesForAddress', 'getTransaction']);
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
/* turn: begin with another node each time, not with the one that answered last. */
function race(all, logs, go, turn){
  const key = all.join() + !!logs, now = Date.now();
  const rank = u => (resting.get(u + !!logs) > now ? 2 : 0) + (turn !== undefined || u === lastGood.get(key) ? 0 : 1);
  const list = all.map((u, i) => [rank(u), turn === undefined ? i : (i + turn) % all.length, u]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  return new Promise((resolve, reject) => {
    let i = 0, open = 0, done = false, last = null, timer = null;
    const next = () => {
      if (done) return;
      clearTimeout(timer);
      if (i >= list.length){ if (!open){ done = true; reject(last || new Error('no node answered')); } return; }
      const u = list[i++]; open++;
      timer = setTimeout(next, HEDGE);
      go(u).then(
        result => { open--; if (done) return; done = true; clearTimeout(timer); lastGood.set(key, u); resolve({ result, owner: ownerOf(u) }); },
        e => { open--; last = e; resting.set(u + !!logs, Date.now() + REST); next(); });
    };
    next();
  });
}
const others = (list, o) => list.filter(u => ![].concat(o.not || []).includes(ownerOf(u)));
function rpc(net, method, params, o = {}){
  if (!READ_ONLY.has(method)) return Promise.reject(new Error('not a read: ' + method));
  return race(others(o.logs ? net.logs : net.call, o), o.logs, u => ask(u, method, params, o.ok, o.ms), o.turn);
}
/* The same door for Aptos: how high the chain is, one line of a table, one
   transaction, a search. There is no path here that could send anything. */
const APT_READS = /^\/(tables\/0x[0-9a-f]{64}\/item|transactions\/by_version\/\d+|graphql)?$/;
function aptGet(path, body, o = {}){
  if (!APT_READS.test(path)) return Promise.reject(new Error('not a read: ' + path));
  const net = NETS.aptos, search = path === '/graphql';
  return race(others(search ? net.logs : net.call, o), search, async u => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), o.ms || GIVE_UP);
    try {
      const r = await fetch(u + path, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type':'application/json' } : {}, cache:'no-store', referrerPolicy:'no-referrer', signal: ctl.signal, body: body ? JSON.stringify(body) : undefined });
      const d = await r.json();
      if (r.status === 404 && d.error_code === 'table_item_not_found') return null;
      if (!r.ok || d.errors) throw new Error('HTTP ' + r.status);
      if (o.ok && !o.ok(d)) throw new Error('strange answer');
      return d;
    } finally { clearTimeout(timer); }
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
  if (!same(s.merchant, payTo(sale, k))) return null;
  const cur = coinsOn(sale.routes, k).find(c => same(net.tokens[c].a, s.token)), need = cur && toUnits(sale.cents, net.tokens[cur].d);
  /* On Solana only what the shop itself has got is certain. */
  return cur && (net.sol ? BigInt(s.got) * 100n >= need * 99n : BigInt(s.amount) >= need) ? cur : null;
}

/* ---------- Aptos ----------
   The module marks an invoice as paid in a table, so a payment cannot be missed
   here either. The mark does not say how much was paid: that is in the record
   of the transaction. Which transaction, a search over what came to the seller
   tells; it is only a hint, the record itself is read from a node. */
const APT_CAME = 'query($a:String!,$v:bigint!){fungible_asset_activities(where:{owner_address:{_eq:$a},transaction_version:{_gte:$v},type:{_eq:"0x1::fungible_asset::Deposit"},is_transaction_success:{_eq:true}},order_by:{transaction_version:desc},limit:60){transaction_version transaction_timestamp asset_type amount entry_function_id_str}}';
const APT_PAID = 'query($a:String!,$f:String!,$from:timestamp!,$to:timestamp!,$o:Int!){fungible_asset_activities(where:{owner_address:{_eq:$a},entry_function_id_str:{_eq:$f},transaction_timestamp:{_gte:$from,_lt:$to},type:{_eq:"0x1::fungible_asset::Deposit"}},order_by:{transaction_version:desc},limit:100,offset:$o){transaction_version transaction_timestamp}}';
const APT_USED = 'query($a:String!){current_fungible_asset_balances(where:{owner_address:{_eq:$a}},limit:1){asset_type}}';
const aptPay = NETS.aptos.pay + '::pay::pay', aptTime = s => Date.parse(String(s) + 'Z');
async function aptSearch(query, variables){
  const { result } = await aptGet('/graphql', { query, variables }, { ok: d => d.data && Object.values(d.data).every(Array.isArray) });
  return Object.values(result.data)[0];
}
const aptHeight = async () => Number((await aptGet('/', null, { ok: d => /^\d+$/.test(d.ledger_version) })).result.ledger_version);
/* Every payment through our module inside one transaction. */
async function aptRecords(version, o = {}){
  const net = NETS.aptos, { result: tx, owner } = await aptGet('/transactions/by_version/' + version, null, { ...o, ok: d => d.type === 'user_transaction' && Array.isArray(d.events) });
  const list = tx.success !== true ? [] : tx.events.filter(e => { const [a, ...rest] = String(e.type).split('::'); return aptSame(a, net.pay) && rest.join('::') === 'pay::Paid'; }).map(({ data: d }) => ({
    id: String(d.invoice).toLowerCase(), merchant: aptAddress(d.merchant), buyer: aptAddress(d.payer), token: '0x' + String(d.asset).toLowerCase().replace(/^0x/, '').padStart(64, '0'),
    amount: BigInt(d.amount).toString(), got: BigInt(d.to_merchant).toString(), fee: (BigInt(d.fee) + BigInt(d.to_partner || 0)).toString(), tx: tx.hash, version: String(tx.version), at: Math.floor(Number(tx.timestamp) / 1000) }));
  return { list, owner };
}
async function aptSale(sale){
  const net = NETS.aptos, scan = sale.scan = sale.scan || {};
  /* From half a minute before the code appeared; Aptos makes some 150 versions a second. */
  if (scan.apt === undefined) scan.apt = Math.max(0, await aptHeight() - 5000 - Math.ceil(Math.max(0, Date.now() - sale.at) * .4));
  const { result, owner } = await aptGet('/tables/' + net.done + '/item', { key_type: net.pay + '::pay::ReceiptKey', value_type: 'bool', key: { merchant: sale.apt, invoice: sale.id } }, { ok: d => d === null || typeof d === 'boolean' });
  if (result !== true) return { owner, sale:null };
  for (const x of await aptSearch(APT_CAME, { a: sale.apt, v: scan.apt })){
    if (x.entry_function_id_str !== aptPay) continue;
    const r = await aptRecords(x.transaction_version), hit = r.list.find(p => p.id === sale.id && p.merchant === sale.apt);
    if (hit) return { owner: r.owner, sale: hit };
  }
  return { owner, sale:null, coming:true };                                              // paid, but the search has not caught up yet
}

/* ---------- Solana ----------
   The number of the sale is one of the accounts of the transfer, as Solana Pay
   does it, so a node finds the payment by that number. What was paid is read
   from the transaction: a transfer of the coin itself, to the shop's own
   account for that coin, with that one mark and no other (with several marks
   one payment would close several sales). */
const solAccounts = new Map();
function solAccount(to, mint){
  if (!solAccounts.has(to + mint)) solAccounts.set(to + mint, S.ata(S.b58dec(to, 32), S.b58dec(mint, 32)).then(S.b58enc));
  return solAccounts.get(to + mint);
}
const solFind = (address, o = {}, limit = 25, before) => rpc(NETS.solana, 'getSignaturesForAddress', [address, { limit, commitment:'confirmed', ...(before ? { before } : {}) }], { ...o, ok: Array.isArray });
const le64 = d => d.slice(1, 9).reduceRight((n, b) => (n << 8n) | BigInt(b), 0n);
/* One transaction: list, the payments with a number, and plain, money that came
   without one. known is false while the node has not got the transaction yet. */
async function solRecords(tx, to, o = {}){
  const net = NETS.solana, { result: t, owner } = await rpc(net, 'getTransaction', [tx, { encoding:'json', commitment: o.final ? 'finalized' : 'confirmed', maxSupportedTransactionVersion:1 }],
    { ...o, ok: r => r === null || !!(r && r.meta && r.transaction && r.transaction.message) });
  const list = [], plain = [];
  if (t && !t.meta.err){
    const m = t.transaction.message, more = t.meta.loadedAddresses || {}, keys = [...m.accountKeys, ...(more.writable || []), ...(more.readonly || [])], program = S.b58enc(S.TOKEN);
    const moves = [...m.instructions, ...(t.meta.innerInstructions || []).flatMap(x => x.instructions)].filter(i => keys[i.programIdIndex] === program)
      .map(i => ({ d: [...S.b58dec(i.data)], a: i.accounts.map(n => keys[n]) })).filter(x => x.d.length === 10 && x.d[0] === 12)
      .map(({ d, a }) => ({ mint:a[1], dest:a[2], by:a[3], mark: a.length === 5 && keys.indexOf(a[4]) >= m.header.numRequiredSignatures ? a[4] : null, units: le64(d) }));
    for (const { a: mint } of Object.values(net.tokens)){
      const mine = await solAccount(to, mint), ours = await solAccount(net.pay, mint), here = moves.filter(x => x.mint === mint), paid = here.filter(x => x.dest === mine && x.mark);
      for (const p of paid){
        const fee = paid.length > 1 ? p.units / 99n : here.filter(x => x.dest !== mine && x.by === p.by).reduce((n, x) => n + x.units, 0n);
        list.push({ id: solHex(p.mark), merchant:to, buyer:p.by, token:mint, amount:(p.units + fee).toString(), got:p.units.toString(), fee:fee.toString(), tx, at:t.blockTime, ours: here.some(x => x.dest === ours) });
      }
      const has = side => (t.meta[side] || []).filter(b => b.owner === to && b.mint === mint).reduce((n, b) => n + BigInt(b.uiTokenAmount.amount), 0n), came = has('postTokenBalances') - has('preTokenBalances');
      if (!paid.length && came > 0n) plain.push({ token:mint, units:came, from:keys[0] });
    }
  }
  return { list, plain, owner, known: !!t };
}
async function solSale(sale){
  const scan = sale.scan = sale.scan || {}, turn = scan.sol = (scan.sol || 0) + 1;
  /* The nodes are asked in turn: one whose search lags behind says "nothing". */
  const { result, owner } = await solFind(S.refFromInvoice(sale.id), { turn }), fine = result.filter(x => !x.err);
  for (const x of fine){
    const r = await solRecords(x.signature, sale.sol, { turn }), hit = r.list.find(p => p.id === sale.id);
    if (hit) return { owner: r.owner, sale: hit };
  }
  return { owner, sale:null, coming: fine.length > 0 };
}
/* The latest transactions on the shop's accounts, one for each coin. */
async function solCame(to, since, turn){
  const out = new Map();
  await Promise.all(Object.values(NETS.solana.tokens).map(async t => (await solFind(await solAccount(to, t.a), { turn })).result.forEach(x => {
    const at = x.blockTime ? x.blockTime * 1000 : Date.now(); if (!x.err && at >= since) out.set(x.signature, at); })));
  return [...out].map(([tx, at]) => ({ tx, at }));
}

/* One look at every network the sale can be paid on. */
async function look(sale){
  const all = await Promise.all(netsOf(sale.routes).map(async k => {
    try { return { k, ...(NETS[k].apt ? await aptSale(sale) : NETS[k].sol ? await solSale(sale) : await saleOf(NETS[k], sale.id)) }; } catch (e) { return { k, failed:true }; }
  }));
  const hit = all.find(x => x.sale);
  const silent = all.filter(x => x.failed).map(x => x.k);
  if (!hit) return { silent, online: silent.length < all.length, coming: all.some(x => x.coming) };
  return { silent, online:true, net: hit.k, owner: hit.owner, found: hit.sale, cur: coinOf(sale, hit.k, hit.sale) };
}

/* "Paid" is said only when the payment has stayed in the chain for a few
   blocks AND a second node, run by somebody else, says the same. If nobody
   else answers, the till waits four times longer instead. If somebody answers
   and does not see the payment, waiting does not help: the next one is asked,
   and so on in a circle, until there are two who do. */
async function second(s, ask, agree){
  const no = s.no || (s.no = []);
  try {
    const r = await ask([s.owner, ...no]);
    if (agree(r)) s.second = r.owner; else no.push(r.owner);
    return !!s.second || 'against';
  } catch (e) { const was = no.length; s.no = []; return was ? 'against' : false; }
}
async function confirm(sale){
  const s = sale.seen, net = NETS[s.net], need = BigInt(sale.cents) >= BIG ? net.confBig : net.conf;
  if (net.own){
    /* Aptos: final already. Solana: two thirds of the network have voted for it,
       and for a large sum it has to be final, which takes a quarter of a minute.
       A node of other hands has to show the same record; after five tries
       without an answer the first one is asked again. Solana has two nodes, and
       one of them is ours: if the other keeps saying no, ours may overrule it,
       but only when the payment is final. This page comes from the same hands. */
    s.tries = (s.tries || 0) + 1;
    const agree = r => r.list.some(p => p.id === sale.id && coinOf(sale, s.net, p) === s.cur);
    const read = (o = {}) => net.apt ? aptRecords(s.version, o) : solRecords(s.tx, sale.sol, { final: BigInt(sale.cents) >= BIG, ...o });
    const said = !s.second && await second(s, not => read({ not, ms: 3000 }), agree);
    if (!s.second && s.tries > 5 && (!said || net.sol))
      try { const r = await read({ final:true, not: said ? [ownerOf(net.call[0])] : [] }); if (agree(r)) s.second = r.owner; } catch (e) { /* the next try */ }
    return { have: s.tries, need: 1, second: !!s.second, done: !!s.second };
  }
  const now = Math.max(s.last || 0, await blockNumber(net));
  s.last = now;
  if (!s.block) s.block = now;
  const again = await saleOf(net, sale.id);
  if (!s.owner) s.owner = again.owner;
  if (!again.sale || coinOf(sale, s.net, again.sale) !== s.cur) return { gone:true };
  const said = s.second ? true : await second(s, not => saleOf(net, sale.id, { not, ms: 4000 }), r => !!r.sale && coinOf(sale, s.net, r.sale) === s.cur);
  const have = now - s.block;
  return { have, need, second: !!s.second, done: have >= need && (!!s.second || (!said && have >= need * 4)) };
}

/* The transaction and the exact split, for the receipt. Not needed to say
   "Paid": if the node does not answer, the receipt goes without the link. */
async function paidEvent(sale){
  const s = sale.seen, net = NETS[s.net], d = net.tokens[s.cur].d;
  if (net.own) return { tx: s.tx, received: unitsStr(s.got, d), fee: unitsStr(s.fee, d) };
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
      if (net.apt){
        if (sale.scan.apt === undefined) return;
        for (const x of await aptSearch(APT_CAME, { a: sale.apt, v: sale.scan.apt })){
          const cur = coins.find(c => aptSame(net.tokens[c].a, x.asset_type)), tx = 'v' + x.transaction_version;
          if (cur && x.entry_function_id_str !== aptPay && !skip.has(tx) && BigInt(x.amount) * 100n >= toUnits(sale.cents, 6) * 99n) out.push({ net:k, cur, tx, from:'', amount: unitsStr(x.amount, 6) });
        }
        return;
      }
      if (net.sol){
        const read = sale.scan.read = sale.scan.read || {};
        for (const x of await solCame(sale.sol, sale.at - 5000, ++sale.scan.sol)){
          if (read[x.tx] || skip.has(x.tx.toLowerCase())) continue;
          const r = await solRecords(x.tx, sale.sol); if (r.known) read[x.tx] = 1;
          for (const p of r.plain){ const cur = coins.find(c => net.tokens[c].a === p.token); if (cur && p.units * 100n >= toUnits(sale.cents, 6) * 99n){ delete read[x.tx]; out.push({ net:k, cur, tx:x.tx, from:p.from, amount: unitsStr(p.units, 6) }); } }
        }
        return;
      }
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
/* One record of the payment contract as a payment to this address, or null. */
function paidOf(k, l, to){
  const net = NETS[k];
  if (!same(l.address, net.pay) || !same(l.topics[0], TOPIC.Paid) || !same(l.topics[1], pad32(to))) return null;
  const cur = Object.keys(net.tokens).find(c => same(l.topics[3], pad32(net.tokens[c].a)));
  if (!cur) return null;
  const d = net.tokens[cur].d, got = BigInt(word(l.data, 0)), fee = BigInt(word(l.data, 1));
  return { id: word(l.data, 3).toLowerCase(), net:k, tx: l.transactionHash, cur, amount: unitsStr(got + fee, d), received: unitsStr(got, d), fee: unitsStr(fee, d),
           from: '0x' + String(l.topics[2]).slice(-40).toLowerCase() };
}
/* What one transaction paid to this address: usually one payment. */
async function paidIn(k, tx, to){
  if (NETS[k].apt) return (await aptRecords(tx.slice(1))).list.filter(p => p.merchant === to).map(aptRow).filter(Boolean);
  if (NETS[k].sol){ const r = await solRecords(tx, to, { not: [ownerOf(NETS.solana.call[0])] }); if (!r.known) throw new Error('not there yet'); return r.list.filter(p => p.ours).map(solRow); }
  const { result } = await rpc(NETS[k], 'eth_getTransactionReceipt', [tx], { ok: r => !!r && Array.isArray(r.logs) });
  return result.logs.map(l => paidOf(k, { ...l, transactionHash: tx }, to)).filter(Boolean);
}
function aptRow(p){
  const cur = Object.keys(NETS.aptos.tokens).find(c => NETS.aptos.tokens[c].a === p.token);
  return cur ? { id: p.id, net:'aptos', tx: p.tx, cur, amount: unitsStr(p.amount, 6), received: unitsStr(p.got, 6), fee: unitsStr(p.fee, 6), from: p.buyer } : null;
}
/* The same list for the seller's address on Aptos: the network's own search
   remembers everything, so our server is not asked. tx is 'v' and a number. */
async function aptPayments(to, since, until, offset){
  const day = t => new Date(t).toISOString().slice(0, 19), list = await aptSearch(APT_PAID, { a: to, f: aptPay, from: day(since), to: day(until), o: offset || 0 });
  return { more: list.length === 100, list: list.map(x => ({ net:'aptos', tx:'v' + x.transaction_version, at: aptTime(x.transaction_timestamp) })) };
}
/* The last five minutes of it, with the sums. */
async function aptFresh(to, mark){
  const { list } = await aptPayments(to, Date.now() - 300000, Date.now() + 60000), out = [];
  for (const x of list){
    if (mark[x.tx]) continue;
    const version = x.tx.slice(1), r = await aptRecords(version);
    out.push(...r.list.filter(p => p.merchant === to).map(aptRow).filter(Boolean).map(p => ({ ...p, at:x.at, version, owner:r.owner }))); mark[x.tx] = 1;
  }
  return out;
}
function solRow(p){
  const cur = Object.keys(NETS.solana.tokens).find(c => NETS.solana.tokens[c].a === p.token);
  return { id: p.id, net:'solana', tx: p.tx, cur, amount: unitsStr(p.amount, 6), received: unitsStr(p.got, 6), fee: unitsStr(p.fee, 6), from: p.buyer };
}
/* The same list on Solana: whatever touched the shop's two accounts, a hundred
   at a time. Transfers that are not payments turn into nothing when read. */
const solPages = new Map();
async function solPayments(to, since, until, offset){
  const key = to + since; if (!offset || !solPages.has(key)) solPages.set(key, Object.values(NETS.solana.tokens).map(t => ({ mint:t.a, before:undefined, end:false })));
  const list = new Map(), pages = solPages.get(key), door = { not: [ownerOf(NETS.solana.call[0])] };
  await Promise.all(pages.filter(p => !p.end).map(async p => {
    const { result } = await solFind(await solAccount(to, p.mint), door, 100, p.before);
    if (result.length) p.before = result[result.length - 1].signature;
    p.end = result.length < 100 || result[result.length - 1].blockTime * 1000 < since;
    result.forEach(x => { const at = x.blockTime * 1000; if (!x.err && at >= since && at < until) list.set(x.signature, { net:'solana', tx:x.signature, at }); });
  }));
  return { more: pages.some(p => !p.end), list: [...list.values()] };
}
/* The last five minutes of it, with the sums. */
async function solFresh(to, mark){
  const out = []; mark.turn = (mark.turn || 0) + 1;
  for (const x of await solCame(to, Date.now() - 300000, mark.turn)){
    if (mark[x.tx]) continue;
    const r = await solRecords(x.tx, to, { turn: mark.turn }); if (!r.known) continue;
    out.push(...r.list.filter(p => p.ours).map(p => ({ ...solRow(p), at:x.at, owner:r.owner }))); mark[x.tx] = 1;
  }
  return out;
}
const solUsed = async to => (await solFind(to, { not: [ownerOf(NETS.solana.call[0])] }, 1)).result.length > 0;
/* Has this Aptos address ever held anything? A new wallet has not, a mistyped address neither. */
const aptUsed = async to => (await aptSearch(APT_USED, { a: to })).length > 0;
/* The payments of the last five minutes, straight from the nodes: our server's
   list is a minute or two behind. mark remembers how far each network is read. */
async function fresh(to, mark){
  const out = [];
  await Promise.all(EVM.map(async k => {
    const net = NETS[k];
    try {
      const latest = await blockNumber(net);
      for (let from = Math.max(latest - Math.ceil(300 / net.blockSec), (mark[k] || 0) - 6); from <= latest; from += net.step){
        const { result } = await rpc(net, 'eth_getLogs', [{ address: net.pay, fromBlock: hex(from), toBlock: hex(Math.min(latest, from + net.step - 1)), topics: [TOPIC.Paid, pad32(to)] }], { logs:true, ok: Array.isArray });
        for (const l of result){ const r = paidOf(k, l, to); if (r) out.push({ ...r, at: Math.round(Date.now() - (latest - parseInt(l.blockNumber, 16)) * net.blockSec * 1000) }); }
      }
      mark[k] = latest;
    } catch (e) { /* the next look starts from the same block */ }
  }));
  return out;
}
/* The till's own invoice numbers end in sixteen zero bytes, nobody else's do. */
const fromTill = id => /0{32}$/.test(id);
/* A payment by the reusable code: www/pay.html and www/index.html number it so. */
const fromStand = id => /0{30}01$/.test(id);
/* What the contract says was given back to the customer, as money. */
async function givenBack(r){
  if (NETS[r.net].own) return null;
  const net = NETS[r.net], { result } = await rpc(net, 'eth_call', [{ to: net.pay, data: SEL.saleOf + r.id.slice(2) }, 'latest'], { ok: x => /^0x([0-9a-f]{64}){5,}$/i.test(x) });
  const back = BigInt(word(result, 3));
  return back > 0n ? unitsStr(back, net.tokens[r.cur].d) : null;
}

/* ---------- The amount for the printed code ----------
   The printed code never changes, so there is no amount in it. While a sale is
   open, its amount and its number lie on our server under c, the number of this
   till's counter (functions/api/stand.js), and the customer's page or wallet
   picks them up there. Only the till knows the key that c is made from, so
   nobody who has merely seen the paper can change the amount. The address the
   money goes to is in the code itself and never comes from the server. */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
async function channelOf(key){
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tavarov-stand:' + key)));
  let out = '', bits = 0, n = 0;
  for (const b of h){ bits = (bits << 8) | b; n += 8; while (n >= 5 && out.length < 16){ out += B32[(bits >> (n - 5)) & 31]; n -= 5; } bits &= (1 << n) - 1; }
  return out;
}
/* n puts the messages in order, whichever arrives first. sale = null: nothing to
   pay now. true: the server has it; a number: it has a later one already. */
async function lend(key, n, sale){
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(SITE + '/api/stand', { method:'POST', cache:'no-store', referrerPolicy:'no-referrer', signal:ctl.signal, keepalive:true,
      body: JSON.stringify({ k:key, n, a: sale ? centsStr(sale.cents) : '', i: sale ? sale.id : '' }) });
    const d = r.ok ? await r.json() : {}; return d.ok === true || (d.late && Number(d.n)) || false;
  } catch (e) { return false; } finally { clearTimeout(timer); }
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

return { VERSION, SITE, NETS, ROUTES, NAME_RE, ZERO, SEL, TOPIC, LINK_TTL, LINK_BITS, RATE_OLD, READ_ONLY, APT_READS, txUrl, qrParts, qrBits, netsOf, coinsOn, cents, centsStr, toUnits, unitsStr, micro, toDollars,
         shortName, counterLink, newId, keccak, checkAddress, aptAddress, solAddress, payTo, ownerOf, rpc, aptGet, aptRecords, aptPayments, aptFresh, aptUsed, solRecords, solPayments, solFresh, solUsed, channelOf, lend, blockNumber, resolveName, isContract, saleOf, coinOf,
         look, confirm, paidEvent, strangers, payments, paidIn, fresh, fromTill, fromStand, givenBack, fetchRates, pinHash, newSalt, totals, csv };
})();
if (typeof module !== 'undefined') module.exports = Core;
