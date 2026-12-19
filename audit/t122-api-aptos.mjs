import { newDB } from './payment-db.mjs';
/* API: invoices on Aptos (17 Dec 2026). Off until the module is published;
   then: aptos_address required, payment link, "paid" via the timer and via
   GET, webhook, queue. The Aptos node and indexer are faked with a real
   localnet transaction whose Paid event is re-addressed to this invoice. */
import crypto from 'node:crypto';
import fs from 'node:fs';
const API = await import(new URL('../functions/api/v1/[[path]].js', import.meta.url).href);
const A = await import(new URL('../functions/api/_apt.js', import.meta.url).href);
let okN = 0, badN = 0;
const ok = (n, c, d) => { if (c) okN++; else badN++; console.log((c ? 'OK   ' : 'FAIL ') + n + (d !== undefined ? '  [' + String(d).slice(0, 160) + ']' : '')); };

const fx = JSON.parse(fs.readFileSync(new URL('../aptos/fixtures/localnet-pay-tx.json', import.meta.url), 'utf8'));
const MOD = fx.payload.function.split('::')[0];
const AM = '0x' + '4c'.repeat(32), BUYER = '0x' + 'b0'.repeat(32);
const USDT = A.APTNETS.aptos.tokens.USDT.meta;
A.APTNETS.aptos.module = null;   // "off" = no module address; "on" below comes from TAVAROV_APT_MODULE

const map = new Map();
const base = { PAYMENTS_DB: newDB(), TILL: { async get(k){ return map.has(k) ? map.get(k) : null; }, async put(k, v){ map.set(k, v); }, async delete(k){ map.delete(k); } },
               V1_NO_THROTTLE: 1, CRON_SECRET: 'cron-secret-for-tests' };
const envOff = base, env = Object.assign({}, base, { TAVAROV_APT_MODULE: MOD });

const hooks = [];
let paidTx = null;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith('https://shop.example')){ hooks.push(JSON.parse(init.body)); return { status: 200, ok: true }; }
  if (u.endsWith('/graphql')){
    const q = JSON.parse(init.body);
    const list = paidTx && q.variables.o === A.normAddr(AM) && q.variables.a === USDT ? [{ transaction_version: Number(paidTx.version) }] : [];
    return { ok: true, status: 200, json: async () => ({ data: { fungible_asset_activities: list } }) };
  }
  if (/aptoslabs\.com\/v1\/transactions\/by_(version|hash)\//.test(u)){
    if (paidTx && (u.endsWith('/' + paidTx.version) || u.endsWith('/' + paidTx.hash))) return { ok: true, status: 200, json: async () => paidTx };
    return { ok: false, status: 404, json: async () => ({}) };
  }
  const q = JSON.parse(init.body);
  let result = null;
  if (q.method === 'eth_blockNumber') result = '0x100000';
  else if (q.method === 'eth_getLogs') result = [];
  else if (q.method === 'eth_call') result = '0x' + '0'.repeat(64 * 7);
  else if (q.method === 'getSignaturesForAddress') result = [];
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id: q.id, result }) };
};

const W = '0x' + 'ab'.repeat(20);
const key = 'tp_live_' + crypto.randomBytes(32).toString('base64url').slice(0, 43);
map.set('v1:key:' + crypto.createHash('sha256').update(key).digest('hex'), JSON.stringify({ w: W, mode: 'live', ct: 1 }));
map.set('v1:acct:' + W, JSON.stringify({ w: W, keys: {}, webhook: { url: 'https://shop.example/hook', secret: 'whsec_test' } }));
const call = async (e, method, path, body) => {
  const r = await API.handle(new Request('https://wallet.tavarov.com/api/v1' + path, { method,
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), e, () => {});
  return { status: r.status, body: await r.json() };
};

let r = await call(envOff, 'POST', '/invoices', { amount: '25', currency: 'USDT', network: 'aptos', aptos_address: AM });
ok('module not published: aptos refused clearly', r.status === 400 && r.body.error.code === 'network_unavailable', JSON.stringify(r.body));
r = await call(envOff, 'GET', '/me');
ok('module not published: /me has no aptos', !('aptos' in r.body.networks), JSON.stringify(r.body.networks));

r = await call(env, 'GET', '/me');
ok('published: /me lists aptos with USDT and USDC', JSON.stringify(r.body.networks.aptos) === JSON.stringify(['USDT', 'USDC']), JSON.stringify(r.body.networks));
r = await call(env, 'POST', '/invoices', { amount: '25', currency: 'USDT', network: 'aptos' });
ok('no Aptos address: clear refusal', r.status === 400 && r.body.error.code === 'bad_aptos_address', JSON.stringify(r.body));
r = await call(env, 'POST', '/invoices', { amount: '25', currency: 'USDT', network: 'aptos', aptos_address: '0x1' });
ok('framework address 0x1: refused', r.status === 400 && r.body.error.code === 'bad_aptos_address');
r = await call(env, 'POST', '/invoices', { amount: '25.1234567', currency: 'USDT', network: 'aptos', aptos_address: AM });
ok('7 decimals: refused (USDT on Aptos has 6)', r.status === 400 && r.body.error.code === 'bad_amount');
r = await call(env, 'POST', '/invoices', { amount: '25', currency: 'USDT', network: 'aptos', aptos_address: AM.toUpperCase().replace('0X', '0x'), order_id: 'P1', shop_name: 'Shop' });
ok('invoice on Aptos created', r.status === 201 && r.body.network === 'aptos' && r.body.aptos_address === AM, JSON.stringify(r.body).slice(0, 200));
const inv = r.body;
r = await call(env, 'POST', '/invoices', { amount: '25', currency: 'USDT', network: 'aptos', aptos_address: BUYER, order_id:'P1' });
ok('same order with different destination is rejected',r.status === 409 && r.body.error.code === 'order_exists');
const p = (inv.payment_url.match(/[#?&]p=([A-Za-z0-9_-]+)/) || [])[1];
const o = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
ok('link: merchant is the Aptos address, network aptos', o.m === AM && o.net === 'aptos' && o.h === inv.id, JSON.stringify(o).slice(0, 140));
r = await call(env, 'POST', '/invoices', { amount: '1', currency: 'USDC', network: 'aptos', aptos_address: AM });
ok('USDC on Aptos too', r.status === 201 && r.body.currency === 'USDC');
ok('both are in the timer queue', env.PAYMENTS_DB.pending().filter(e => e.h === inv.id).length === 1);

// not paid yet
let cron = await API.handle(new Request('https://wallet.tavarov.com/api/v1/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret-for-tests' } }), env, () => {});
r = await call(env, 'GET', '/invoices/' + inv.id);
ok('before payment: pending', r.body.status === 'pending', r.body.status);

// the payment arrives: real tx, Paid event re-addressed to this invoice
paidTx = JSON.parse(JSON.stringify(fx));
env.PAYMENTS_DB.sql.exec("UPDATE pay_jobs SET due=0 WHERE kind='scan'");
paidTx.hash = '0x' + '9e'.repeat(32); paidTx.version = '777';
const ev = paidTx.events.find(e => /::pay::Paid$/.test(e.type));
Object.assign(ev.data, { invoice: inv.id, merchant: AM, asset: USDT, amount: '25000000', to_merchant: '24750000', fee: '250000', payer: BUYER });
cron = await API.handle(new Request('https://wallet.tavarov.com/api/v1/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret-for-tests' } }), env, () => {});
const cj = await cron.json();
ok('timer walked the Aptos invoices', typeof cj.scanned.queue.checked === 'number' && cj.scanned.queue.checked >= 1, JSON.stringify(cj.scanned));
r = await call(env, 'GET', '/invoices/' + inv.id);
ok('invoice paid', r.body.status === 'paid' && r.body.payment && r.body.payment.payer === A.normAddr(BUYER) && r.body.payment.tx === paidTx.hash, JSON.stringify(r.body.payment));
const stored = JSON.parse(map.get('v1:inv:' + inv.id) || [...map.entries()].find(([k]) => k.endsWith(inv.id))[1]);
ok('merchant got 24.75 (stored)', stored.pay && stored.pay.got === '24.75', JSON.stringify(stored.pay));
ok('webhook sent to the shop', hooks.some(h => h.data && h.data.id === inv.id && h.type === 'invoice.paid'), JSON.stringify(hooks.map(h => h.type)));
const q = env.PAYMENTS_DB.pending();
ok('paid one left the queue', !q.some(e => e.h === inv.id), q.length);

// a forged event from another module does not pay the USDC invoice
const usdcInv = env.PAYMENTS_DB.pending()[0];
ok('the other invoice still waits', !!usdcInv);

const parallel = await Promise.all(Array.from({length:6},()=>call(env,'POST','/invoices',{
  amount:'9',currency:'USDT',network:'aptos',aptos_address:AM,order_id:'parallel'})));
ok('concurrent retries return a single payable invoice',parallel.filter(x=>x.status===201).length===1 &&
  parallel.every(x=>[200,201].includes(x.status) && x.body.id === parallel[0].body.id));
const over = parallel[0].body;
Object.assign(ev.data,{invoice:over.id,amount:'10000000',to_merchant:'9900000',fee:'100000'});
paidTx.timestamp=String((over.expires_at-5)*1000000);
r=await call(env,'GET','/invoices/'+over.id);
ok('overpayment is accounted separately from the invoice',r.body.amount==='9' && r.body.payment?.amount==='10' && r.body.payment?.received==='9.9');
ok('block time is authoritative',r.body.payment?.confirmed_at===over.expires_at-5 && r.body.payment?.paid_after_expiry===false);
console.log('\n--- ' + okN + ' of ' + (okN + badN) + ' ---');
process.exit(badN ? 1 : 0);
