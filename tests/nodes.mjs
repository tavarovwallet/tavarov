/* How the server asks public nodes (functions/api/_nodes.js) and what a shop
   sees when they refuse. Free nodes turn Cloudflare's addresses away more often
   than not, so "one node said 429" must cost milliseconds, never a payment; and
   a spare node must not be able to invent one. */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { newDB } from '../audit/payment-db.mjs';
import { NODES, rpc, readLogs, readWindow, asker, signerOf } from '../functions/api/_nodes.js';
import { onRequestGet as status } from '../functions/api/status.js';
import * as API from '../functions/api/v1/[[path]].js';

const realNow = Date.now; let shift = 0; Date.now = () => realNow() + shift * 1000; const now = () => Math.floor(Date.now() / 1000);
const host = u => new URL(u).hostname, sleep = ms => new Promise(r => setTimeout(r, ms));
let asked = [], hungUp = [];
/* act(host, method, params) → a result, { error }, { http: 429 }, { wait: ms, answer } or 'silent' */
function net(act){
  asked = []; hungUp = [];
  globalThis.fetch = async (url, init) => {
    const h = host(url), q = JSON.parse(init.body); asked.push(h);
    let a = await act(h, q.method, q.params);
    if (a === 'silent') a = { wait: 60_000 };
    if (a && a.wait) await new Promise((res, rej) => { const t = setTimeout(res, a.wait);
      init.signal?.addEventListener('abort', () => { clearTimeout(t); hungUp.push(h); rej(new Error('aborted')); }); });
    if (a && a.wait) a = a.answer;
    if (a && a.http) return { ok: false, status: a.http, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => a && a.error ? { error: { message: a.error } } : { result: a } };
  };
}
const list = (...n) => n.map(x => 'https://' + x + '/');
const spare = ['x.blockpi.network', 'y.nodies.app', 'z.blastapi.io', 't.tatum.io'];
const took = async f => { const t = Date.now(); let v, e; try{ v = await f(); } catch(x){ e = x; } return { v, e, ms: Date.now() - t }; };

/* ---- one question, many nodes ---- */
net(h => h === 'a1.org' ? { http: 429 } : h === 'a2.org' ? { error: 'limit exceeded' } : '0x5');
let r = await took(() => rpc(list('a1.org', 'a2.org', 'a3.org'), 'eth_blockNumber', []));
assert.equal(r.v, '0x5'); assert.ok(r.ms < 600, 'a refusal costs milliseconds, nobody waits: ' + r.ms); assert.deepEqual(asked, ['a1.org', 'a2.org', 'a3.org']);
asked = []; await rpc(list('a1.org', 'a2.org', 'a3.org'), 'eth_blockNumber', []);
assert.deepEqual(asked, ['a3.org'], 'the node that answered goes first next time');
net(h => h === spare[0] ? '0x1' : { http: 429 }); await rpc(list('m1.org', spare[0]), 'eth_blockNumber', []);
net(() => '0x2'); await rpc(list('m1.org', spare[0]), 'eth_blockNumber', []); assert.deepEqual(asked, [spare[0]], 'who has just refused rests, the spare one is asked instead');
shift += 21; asked = []; await rpc(list('m1.org', spare[0]), 'eth_blockNumber', []); assert.deepEqual(asked, ['m1.org'], 'but only for a while: a spare one never leads for long');

net(h => h === 'b1.org' ? 'silent' : '0x6');
r = await took(() => rpc(list('b1.org', 'b2.org', 'b3.org'), 'eth_blockNumber', []));
assert.equal(r.v, '0x6'); assert.ok(r.ms > 600 && r.ms < 3000, 'a silent node costs 0.7 s, not a minute: ' + r.ms);
assert.deepEqual(asked, ['b1.org', 'b2.org']); assert.deepEqual(hungUp, ['b1.org'], 'and is hung up on');

asked = []; r = await took(() => rpc(list('b1.org', 'b2.org', 'b3.org'), 'eth_blockNumber', []));
assert.ok(r.ms < 600, 'the next question does not wait for the silent one again: ' + r.ms);

net(() => ({ http: 429 }));
r = await took(() => rpc(list('c1.org', 'c2.org'), 'eth_call', []));
assert.match(r.e.message, /c1\.org: answered 429 \| c2\.org: answered 429/, 'everybody refused: says who and how'); assert.equal(asked.length, 4, 'after asking twice');
let turn = 0; net(() => turn++ < 2 ? { http: 429 } : '0x9'); r = await took(() => rpc(list('n1.org', 'n2.org'), 'eth_call', []));
assert.equal(r.v, '0x9', 'a second later the same nodes answer'); assert.ok(r.ms > 500 && r.ms < 2500);
net(h => h === 'd1.org' ? null : '0x7');
assert.equal(await rpc(list('d1.org', 'd2.org'), 'eth_call', []), '0x7', 'an empty answer is not an answer');
net(() => ({ error: 'execution reverted' }));
r = await took(() => rpc(list('e1.org', 'e2.org'), 'eth_call', []));
assert.match(r.e.message, /reverted/); assert.equal(asked.length, 1, 'a contract refusal is an answer, nobody else is asked');
net(() => 'oops'); r = await took(() => rpc(list('l1.org'), 'eth_getLogs', [{}])); assert.match(r.e.message, /empty answer/);

/* ---- trust: a spare node cannot invent a payment ---- */
const PAID = '0xfeed', NONE = '0x0', worth = v => v === PAID;
net(h => h === spare[0] ? PAID : h === 'good.org' ? { wait: 900, answer: NONE } : { http: 429 });
assert.equal(await rpc(list('good.org', spare[0]), 'eth_call', [], worth), NONE, 'one spare node says "paid": not enough');
net(h => h.includes('blockpi') ? PAID : { http: 429 });
r = await took(() => rpc(list(spare[0], 'w.blockpi.network', 'f1.org'), 'eth_call', [], worth));
assert.match(r.e.message, /second opinion/, 'two machines of one owner are one opinion');
net(h => spare.includes(h) ? PAID : { http: 429 });
assert.equal(await rpc(list('g1.org', spare[0], spare[1]), 'eth_call', [], worth), PAID, 'two independent spare nodes agree: paid');
net(h => h === 'i1.org' ? PAID : { http: 429 });
assert.equal(await rpc(list('i1.org', spare[0]), 'eth_call', [], worth), PAID, 'a node of our own list is enough');
net(h => h === spare[1] ? { error: 'execution reverted' } : h === 'j2.org' ? PAID : { http: 429 });
assert.equal(await rpc(list(spare[1], 'j2.org'), 'eth_call', [], worth), PAID, 'a spare node cannot refuse for the contract either');
net(h => h === spare[1] ? { error: 'execution reverted' } : { http: 429 });
r = await took(() => rpc(list(spare[1], 'k2.org'), 'eth_call', [], worth)); assert.doesNotMatch(r.e.message, /revert/i);

/* ---- signatures: two different owners must agree ---- */
net((h, m, p) => '0x' + '0'.repeat(24) + (h.includes('bnbchain') || h.includes('binance') ? '11' : '22').repeat(20));
const sig = '0x' + '11'.repeat(32) + '22'.repeat(32) + '1b';
assert.equal(await signerOf(NODES.bnb, new Uint8Array(32), sig), null, 'machines of one owner do not outvote the others');
assert.ok(asked.some(h => h.includes('binance')) && asked.some(h => h.includes('publicnode')));

/* ---- logs ---- */
const LOG = b => ({ blockNumber: '0x' + b.toString(16), topics: [], data: '0x' });
const chainLogs = blocks => (h, m, [f]) => { const lo = parseInt(f.fromBlock, 16), hi = parseInt(f.toBlock, 16); return blocks.filter(b => b >= lo && b <= hi).map(LOG); };
const nodes = { call: [], wide: list('wide1.org', 'wide2.org'), narrow: list('narrow1.org', 'narrow2.org') };
const blocks = x => x.map(l => parseInt(l.blockNumber, 16));
let widths = [];
const picky = (found, wideOk) => (h, m, p) => { const w = parseInt(p[0].toBlock, 16) - parseInt(p[0].fromBlock, 16) + 1;
  if (h.startsWith('wide')) return wideOk ? chainLogs(found)(h, m, p) : { http: 429 };
  widths.push(w); return w > 100 ? { error: 'range over 100' } : chainLogs(found)(h, m, p); };
net(picky([1005, 5000, 9999], true));
assert.deepEqual(blocks(await readLogs(nodes, {}, 1000, 10000, 4500)), [1005, 5000, 9999], 'in pieces, oldest first');
net(picky([5010, 5150, 5899], false)); widths = [];
assert.deepEqual(blocks(await readLogs(nodes, {}, 5000, 5900, 0)), [5010, 5150, 5899], 'wide nodes refuse: the same blocks through the narrow ones');
assert.ok(widths.every(w => w <= 100) && widths.reduce((a, b) => a + b, 0) === 901, 'every block once');
net(picky([5010], false)); await assert.rejects(readLogs(nodes, {}, 1000, 5900, 4500), /429/, 'too much for them: an error, not a silent gap');
const want = b => part => part.some(l => parseInt(l.blockNumber, 16) === b);
net(picky([5650], false)); assert.deepEqual(blocks(await readLogs(nodes, {}, 1000, 5900, 4500, want(5650))), [5650], 'looking for something recent: its newest part is enough');
assert.ok(asked.filter(h => h.startsWith('narrow')).length <= 3, 'and stops there');
net(picky([1200], false)); await assert.rejects(readLogs(nodes, {}, 1000, 5900, 4500, want(1200)), /429/, 'not in the newest part: unknown, not "absent"');
net((h, m, p) => h.startsWith('wide') ? { http: 429 } : parseInt(p[0].fromBlock, 16) === 5101 ? { http: 429 } : []);
await assert.rejects(readLogs(nodes, {}, 5000, 5400, 0), /429/, 'one missing piece fails the read');
net((h, m, p) => h.startsWith('wide') ? 'silent' : chainLogs([5650])(h, m, p)); r = await took(() => readLogs(nodes, {}, 1000, 5900, 0, want(5650)));
assert.deepEqual(blocks(r.v), [5650]); assert.ok(r.ms > 600 && r.ms < 3000, 'the wide nodes keep silent: the narrow ones join without waiting for them: ' + r.ms);
r = await took(() => readLogs({ ...nodes, wide: list('wide1.org') }, {}, 1000, 5900, 0, want(5650))); assert.ok(r.ms < 600, 'one wide node: both ways at once: ' + r.ms);
let tries = 0; net((h, m, p) => h.startsWith('wide') ? { http: 429 } : tries++ < 2 ? { http: 429 } : []);
r = await took(() => readLogs(nodes, {}, 5000, 5050, 0)); assert.deepEqual(r.v, [], 'refused by all: asked once more after a breath'); assert.ok(r.ms > 500);

/* ---- the timer's window: all of it, or at least what is new ---- */
const windowOf = (from, to, next) => ({ from, to, next });
net(picky([8010, 9950], true)); r = await readWindow(nodes, {}, windowOf(8000, 10000, 9900), 4500);
assert.deepEqual([blocks(r.logs), r.end], [[8010, 9950], 10000]);
net(picky([8010, 9850, 9950], false)); widths = []; r = await readWindow(nodes, {}, windowOf(8000, 10000, 9900), 4500);
assert.deepEqual([blocks(r.logs), r.end], [[9850, 9950], 10000], 'only the new blocks and a hundred before them'); assert.equal(widths.length, 3);
net(picky([3000, 3500], false)); r = await readWindow(nodes, {}, windowOf(3000, 10000, 3000), 4500);
assert.deepEqual([blocks(r.logs), r.end], [[3000, 3500], 3999], 'far behind: a thousand blocks a minute, and the cursor knows it');
net(() => ({ http: 429 })); await assert.rejects(readWindow({ ...nodes, narrow: [] }, {}, windowOf(8000, 10000, 9900), 4500), /429/);
net((h, m) => m === 'eth_getLogs' ? [] : '0x1'); assert.equal(await asker({ ...nodes, call: list('state.org') })('eth_blockNumber', []), '0x1');

/* ================= what a shop and its customer see ================= */
const w = v => BigInt(v).toString(16).padStart(64, '0'), wa = a => a.slice(2).toLowerCase().padStart(64, '0');
const SHOP = '0x' + 'ab'.repeat(20), BUYER = '0x' + '77'.repeat(20), PAY = NODES && '0x5046399643c387d93e1467bad3fd7edf3fb459da';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', TOPIC = '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861';
const chain = { head: 74_000_000, sales: {}, logs: [], logsOpen: true, logsSilent: false, wideOpen: true, callsOpen: true, saleOpen: true, liar: null, hooks: [] };
globalThis.fetch = async (url, init) => {
  const h = host(url), q = JSON.parse(init.body); asked.push(h + ' ' + (q.method || 'hook'));
  if (h === 'shop.example'){ chain.hooks.push(q); return { ok: true, status: 200 }; }
  const refuse = { ok: false, status: 429, json: async () => ({}) }, say = result => ({ ok: true, status: 200, json: async () => ({ result }) });
  if (q.method === 'eth_getLogs'){
    if (chain.logsSilent) return new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('aborted'))));
    if (!chain.logsOpen && h !== chain.liar) return refuse;
    const f = q.params[0], lo = parseInt(f.fromBlock, 16), hi = parseInt(f.toBlock, 16);
    if (!chain.wideOpen && (NODES.base.wide.some(u => host(u) === h) || hi - lo > 99)) return refuse;
    if (h === chain.liar) return say([paidLog(chain.lie, 10n ** 9n, chain.head - 100)]);
    return say(chain.logs.filter(l => l.address === f.address.toLowerCase() && parseInt(l.blockNumber, 16) >= lo && parseInt(l.blockNumber, 16) <= hi));
  }
  if (!chain.callsOpen && h !== chain.liar) return refuse;
  if (q.method === 'eth_blockNumber') return say('0x' + chain.head.toString(16));
  if (q.method === 'eth_getBlockByNumber') return say({ timestamp: '0x' + now().toString(16) });
  if (q.method === 'eth_getTransactionReceipt') return say(h === chain.liar ? { status: '0x1', logs: [paidLog(chain.lie, 10n ** 9n, 1)] } : { status: '0x1', logs: chain.logs.filter(l => l.transactionHash === q.params[0]) });
  if (q.method === 'eth_call'){
    if (!chain.saleOpen) return refuse;
    const id = '0x' + q.params[0].data.slice(10), at = parseInt(q.params[1], 16), s = h === chain.liar && id === chain.lie ? { amount: 10n ** 9n, block: 0 } : chain.sales[id];
    return say(s && s.block <= at ? '0x' + wa(SHOP) + w(s.amount) + wa(BUYER) + w(0) + wa(USDC) + w(0) + w(0) : '0x' + '0'.repeat(448));
  }
  return say('0x');
};
const paidLog = (id, amount, block) => ({ address: PAY, topics: [TOPIC, '0x' + wa(SHOP), '0x' + wa(BUYER), '0x' + wa(USDC)],
  data: '0x' + w(BigInt(amount) * 99n / 100n) + w(BigInt(amount) / 100n) + w(0) + id.slice(2), transactionHash: '0x' + crypto.createHash('sha256').update(id).digest('hex'), blockNumber: '0x' + block.toString(16), logIndex: '0x0' });
const payIn = (id, usd) => { const a = BigInt(usd) * 10n ** 6n; chain.sales[id] = { amount: a, block: chain.head }; chain.logs.push(paidLog(id, a, chain.head)); };
const pass = s => { shift += s; chain.head += Math.round(s / 0.2); };

const reads = {};
const map = new Map(), KV = { get: async k => { reads[k] = (reads[k] || 0) + 1; return map.get(k) ?? null; }, put: async (k, v) => { map.set(k, v); }, delete: async k => { map.delete(k); } };
const env = { PAYMENTS_DB: newDB(), TILL: KV, V1_NO_THROTTLE: 1, CRON_SECRET: 'c' };
const key = 'tp_live_' + 'k'.repeat(43);
map.set('v1:key:' + crypto.createHash('sha256').update(key).digest('hex'), JSON.stringify({ w: SHOP, mode: 'live', ct: 1 }));
map.set('v1:acct:' + SHOP, JSON.stringify({ w: SHOP, webhook: { url: 'https://shop.example/hook', secret: 'whsec_x', ct: 1 } }));
const waits = [];
const api = async (method, path, body, auth) => { const x = await API.handle(new Request('https://wallet.tavarov.com/api/v1' + path, { method,
  headers: { authorization: 'Bearer ' + (auth || key), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, p => waits.push(p));
  const j = await x.json(); await Promise.all(waits.splice(0)); return { status: x.status, j }; };
const timer = async phase => (await api('GET', '/cron?phase=' + phase, null, 'c')).j;
const invoice = async (usd, id) => (await api('POST', '/invoices', { amount: String(usd), currency: 'USDC', network: 'base', order_id: id })).j;
const page = async (id, usd) => { const x = await status({ env: {}, request: new Request(`https://x/api/status?net=base&h=${id}&m=${SHOP}&a=${usd}&c=USDC`) }); return { s: x.status, ...(await x.json()) }; };
const job = id => env.PAYMENTS_DB.sql.prepare("SELECT due FROM pay_jobs WHERE kind='evm' AND id=?").get(id);

/* 1. The usual road: the contract's log. */
let inv = await invoice(5, 'A1'); assert.match(inv.id || '', /^0x/, JSON.stringify(inv));
assert.equal(job(inv.id).due - now(), 180, 'the first direct look is in three minutes');
payIn(inv.id, 5); pass(60); await timer('base');
assert.equal(chain.hooks.length, 1, 'the shop is told by the log'); assert.equal(chain.hooks[0].data.id, inv.id); assert.ok(chain.hooks[0].data.payment.tx);
pass(180); await timer('retry'); assert.equal(chain.hooks.length, 1, 'and only once'); assert.equal(job(inv.id), undefined, 'a paid invoice leaves the queue');

/*    The big readers refuse, the small ones do not: the log still tells. */
await timer('base'); chain.wideOpen = false; chain.hooks.length = 0; inv = await invoice(2, 'A9'); payIn(inv.id, 2); pass(60);
r = await timer('base'); assert.equal(r.scanned.base, 1, JSON.stringify(r)); assert.equal(chain.hooks.length, 1); chain.wideOpen = true;

/*    The transaction's number is looked for in the log, but "paid" does not wait for it. */
chain.logsSilent = true; r = await took(() => page(inv.id, 2)); chain.logsSilent = false;
assert.equal(r.v.paid, true); assert.equal(r.v.tx, null); assert.ok(r.ms < 5000, 'silent logs must not hold "paid" back: ' + r.ms);
r = await page(inv.id, 2); assert.match(r.tx, /^0x/, 'and when the log answers, the number is there');

/* 2. Nobody gives logs at all. The customer paid and closed the page. */
chain.logsOpen = false; chain.hooks.length = 0;
inv = await invoice(7, 'A2'); payIn(inv.id, 7); pass(60); await timer('base'); await timer('retry'); assert.equal(chain.hooks.length, 0);
pass(130); await timer('retry');
assert.equal(chain.hooks.length, 1, 'the second road: the contract itself is asked'); assert.equal(chain.hooks[0].data.id, inv.id); assert.equal(chain.hooks[0].data.status, 'paid');

/* 3. The page says "sent" a second before it is closed: the shop knows in a minute. */
chain.hooks.length = 0; inv = await invoice(8, 'A3'); pass(20); payIn(inv.id, 8);
r = await api('POST', '/invoices/' + inv.id + '/check'); assert.equal(r.j.status, 'pending', 'not final yet');
assert.equal(job(inv.id).due - now(), 45); pass(50); await timer('retry'); assert.equal(chain.hooks.length, 1);
/*    The wallet asks for the receipt right after paying: the same. */
chain.hooks.length = 0; inv = await invoice(9, 'A4'); pass(20); payIn(inv.id, 9);
await api('GET', '/receipts/' + inv.id); assert.equal(job(inv.id).due - now(), 60); pass(65); await timer('retry'); assert.equal(chain.hooks.length, 1);

/* 4. The network is silent when the page asks: nothing is lost either. */
chain.hooks.length = 0; inv = await invoice(4, 'A5'); payIn(inv.id, 4); pass(30); chain.callsOpen = false;
r = await api('POST', '/invoices/' + inv.id + '/check'); assert.equal(r.status, 503);
r = await page(inv.id, 4); assert.equal(r.s, 503); assert.equal(r.unknown, true, 'and the page is told "unknown", never "not paid"');
pass(50); await timer('retry'); assert.equal(chain.hooks.length, 0); chain.callsOpen = true; pass(65); await timer('retry'); assert.equal(chain.hooks.length, 1, 'asked again a minute later');

/*    The contract does not answer, the log does: paid is paid, but an empty log is "unknown". */
chain.logsOpen = true; chain.saleOpen = false; inv = await invoice(6, 'A8'); pass(20);
r = await page(inv.id, 6); assert.equal(r.s, 503); assert.equal(r.unknown, true, 'an empty log does not mean "not paid"');
payIn(inv.id, 6); pass(20); r = await page(inv.id, 6); assert.equal(r.paid, true); assert.equal(r.source, 'logs'); chain.saleOpen = true; chain.logsOpen = false;

/* 5. An unpaid invoice is asked about less and less, and then dropped. */
chain.logsOpen = true; inv = await invoice(3, 'A6'); const t0 = now(), looks = [], readsOf = () => reads['v1:inv:' + inv.id] || 0, before = readsOf();
for (let i = 0; i < 60 * 30; i++){ pass(60); const due = job(inv.id)?.due; if (due && due <= now()) looks.push(now() - t0); if (due) await timer('retry'); }
assert.ok(looks.length > 8 && looks.length < 30, looks.length + ' looks in a day'); assert.equal(readsOf(), before, 'and the invoice itself is not read from KV: a stale "pending" would be shown to the timer for a minute'); assert.ok(looks[0] <= 240 && looks[1] - looks[0] <= 300);
assert.equal(job(inv.id), undefined, 'a day after it expired nobody asks any more');

/* 6. A lying spare node: neither the page nor the shop believes it. */
chain.hooks.length = 0; inv = await invoice(1000, 'A7'); chain.lie = inv.id; chain.liar = 'base.public.blockpi.network'; chain.callsOpen = false;
chain.logsOpen = false; r = await page(inv.id, 1000); assert.notEqual(r.paid, true, 'only the liar answers: ' + JSON.stringify(r)); chain.callsOpen = chain.logsOpen = true;
for (let i = 0; i < 5; i++){ r = await page(inv.id, 1000); assert.notEqual(r.paid, true); pass(60); await timer('base'); await timer('retry'); }
assert.equal(chain.hooks.length, 0);
/* 7. Cloudflare puts its own page in place of any 502 or 504, so an error said with
   them never reaches the page, the app or the shop. */
const api_ = new URL('../functions/api/', import.meta.url);
for (const f of fs.readdirSync(api_, { recursive: true }).filter(x => x.endsWith('.js') && !/_secp256k1|_nacl/.test(x)))
  assert.doesNotMatch(fs.readFileSync(new URL(f.replaceAll('[', '%5B').replaceAll(']', '%5D'), api_), 'utf8'), /(, |status: |: )50[24][),]/, f);
console.log('nodes: ok');
process.exit(0);
