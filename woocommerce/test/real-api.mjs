/* The real API code (functions/api/v1) on 127.0.0.1:8898 with a pretend
   blockchain, for trying the plugin in a real WordPress:
     node real-api.mjs [http://localhost:8899]     — the shop's address
   The shop calls itself https://shop.test (mu-plugin), webhooks for that name
   are sent to the address above. More shops: node real-api.mjs ps9.test=8901,
   webhooks for that host go to the port on this machine as if through https.
   Extra calls: POST /_pay {id, amount?}, POST /_set {down}, POST /_cron, GET /_state,
   POST /_account {w, key, secret, url}: a wallet with a key from the cabinet. */
import http from 'node:http'; import crypto from 'node:crypto';
import { newDB } from '../../audit/payment-db.mjs';
const HOSTS = Object.fromEntries(process.argv.slice(2).filter(a => a.includes('=')).map(a => a.split('=')));
const SHOP = process.argv.slice(2).find(a => !a.includes('=')) || 'http://localhost:8899';
const post = (port, u, init) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port, path: u.pathname + u.search, method: init.method,
  headers: { ...Object.fromEntries(new Headers(init.headers)), host: u.host, 'x-forwarded-proto': 'https', 'content-length': Buffer.byteLength(init.body) } },
  r => { let b = ''; r.on('data', d => b += d).on('end', () => ok({ status: r.statusCode, text: async () => b })); }); q.on('error', no); q.end(init.body); });
const API = await import('../../functions/api/v1/[[path]].js');
const map = new Map(), logs = [], sales = {}, hooks = [], reqs = []; let block = 9_000_000, down = false;
const env = { PAYMENTS_DB: newDB(), CRON_SECRET: 'c', V1_NO_THROTTLE: 1, TILL: { get: async k => map.get(k) ?? null, put: async (k, v) => { map.set(k, v); }, delete: async k => { map.delete(k); } } };
const w = v => BigInt(v).toString(16).padStart(64, '0'), wa = a => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const PAID = '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861', BUYER = process.env.BUYER || '0x' + '33'.repeat(20);
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === 'shop.test' || HOSTS[u.hostname]){
    const r = HOSTS[u.hostname] ? await post(HOSTS[u.hostname], u, init) : await real(SHOP + u.pathname + u.search, { method: init.method, headers: init.headers, body: init.body, redirect: 'manual' });
    hooks.push({ id: JSON.parse(init.body).data?.id, url: String(url), status: r.status, answer: (await r.text()).slice(0, 200) }); return new Response('', { status: r.status });
  }
  if (u.hostname.includes('frankfurter') || u.hostname.includes('er-api')) return new Response(JSON.stringify({ rates: { USD: 1.0842 } }));
  const q = JSON.parse(init.body); const net = /bsc/.test(u.hostname) ? 'bnb' : /base/.test(u.hostname) ? 'base' : /xlayer/.test(u.hostname) ? 'xlayer' : 'eth'; let result = '0x';
  if (q.method === 'eth_blockNumber') result = '0x' + block.toString(16);
  else if (q.method === 'eth_getBlockByNumber') result = { timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) };
  else if (q.method === 'eth_getLogs'){ const f = q.params[0], a = parseInt(f.fromBlock, 16), b = parseInt(f.toBlock, 16);
    result = logs.filter(l => l.net === net && l.b >= a && l.b <= b && (f.topics || []).every((x, i) => !x || l.topics[i] === x.toLowerCase())).map((l, i) => ({ ...l, address: f.address, transactionHash: l.tx, blockNumber: '0x' + l.b.toString(16), logIndex: '0x' + i.toString(16) })); }
  else if (q.method === 'eth_call'){ const s = sales['0x' + q.params[0].data.slice(10)]; result = s && s.net === net ? '0x' + wa(s.m) + w(s.a) + wa(BUYER) + w(0) + wa(s.token) + w(0) + w(0) : '0x' + '0'.repeat(448); }
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
};
const TOK = { bnb: { USDT: ['0x55d398326f99059ff775485246999027b3197955', 18], USDC: ['0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', 18] }, eth: { USDT: ['0xdac17f958d2ee523a2206206994597c13d831ec7', 6], USDC: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', 6] },
  base: { USDC: ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6] }, xlayer: { USDT: ['0x779ded0c9e1022225f8e0630b35a9b54be713736', 6], USDC: ['0xb6ceceab302e2e4948951ee7843fc24e92933061', 6] } };
const units = (a, d) => { const [x, y = ''] = String(a).split('.'); return BigInt(x + y.padEnd(d, '0').slice(0, d)); };
const waits = [];
const call = (method, path, headers, body) => API.handle(new Request('https://wallet.tavarov.com/api/v1' + path, { method, headers, body: method === 'GET' ? undefined : body }), env, p => waits.push(p));
http.createServer((q, r) => { let b = ''; q.on('data', d => b += d).on('end', async () => {
  const send = (s, o) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(typeof o === 'string' ? o : JSON.stringify(o)); };
  try{
    if (q.url === '/_state') return send(200, { hooks, reqs, shops: [...map].filter(([k]) => k.startsWith('v1:shop:')).map(([, v]) => JSON.parse(v)), invoices: [...map].filter(([k]) => k.startsWith('v1:inv:')).map(([, v]) => JSON.parse(v)) });
    const o = q.url.startsWith('/_') ? JSON.parse(b || '{}') : null;
    if (q.url === '/_set'){ if ('down' in o) down = o.down; return send(200, {}); }
    if (q.url === '/_pay'){ const rec = JSON.parse(map.get('v1:inv:' + o.id)); const [token, d] = TOK[rec.net][o.currency || rec.c]; const a = units(o.amount || rec.a, d), tx = '0x' + crypto.randomBytes(32).toString('hex');
      sales[rec.h] = { m: rec.w, a, token, net: rec.net }; logs.push({ net: rec.net, b: block - 30, tx, topics: [PAID, '0x' + wa(rec.w), '0x' + wa(BUYER), '0x' + wa(token)], data: '0x' + w(a - a / 100n) + w(a / 100n) + w(0) + rec.h.slice(2) }); block += 5; return send(200, { tx }); }
    if (q.url === '/_account'){ const hash = crypto.createHash('sha256').update(o.key).digest('hex'), ct = Math.floor(Date.now() / 1000);
      map.set('v1:key:' + hash, JSON.stringify({ w: o.w, mode: 'live', ct })); map.set('v1:acct:' + o.w, JSON.stringify({ w: o.w, ct, keys: { live: { hash, tail: o.key.slice(-4), ct } }, webhook: { url: o.url, secret: o.secret, ct } })); return send(200, {}); }
    if (q.url === '/_cron'){ const x = await call('POST', '/cron', { authorization: 'Bearer c' }, '{}'); return send(200, await x.text()); }
    reqs.push(q.method + ' ' + q.url); if (down) return send(503, { error: { code: 'network', message: 'down' } });
    const x = await call(q.method, q.url, { 'content-type': 'application/json', ...(q.headers.authorization ? { authorization: q.headers.authorization } : {}) }, b); const t = await x.text(); await Promise.all(waits.splice(0)); send(x.status, t);
  } catch(e){ send(500, { error: { code: 'test', message: String(e.stack || e) } }); }
}); }).listen(8898, '127.0.0.1', () => console.log('API on 8898, shop', SHOP));
