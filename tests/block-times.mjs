/* Time counted in blocks. Base went from one block in 2 seconds to five a
   second on 5 November 2026, and the public BNB Chain nodes stopped serving logs
   older than 10,000 blocks. These checks hold what broke then: direct transfers
   on Base were looked for in a window ten times too short, a payment counted as
   final after 1.2 seconds, and an outage of over an hour locked the timer. */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { newDB } from '../audit/payment-db.mjs';
import * as store from '../functions/api/_payment-store.js';
import { onRequestGet } from '../functions/api/status.js';
import { recordChainPaid } from '../functions/api/_admin-events.js';
import { onRequestGet as sales } from '../functions/api/sales.js';

const M = '0x' + 'a1'.repeat(20), BUYER = '0x' + 'b2'.repeat(20), H = '0x' + 'c3'.repeat(32);
const w = v => BigInt(v).toString(16).padStart(64, '0'), pad = a => '0x' + a.slice(2).toLowerCase().padStart(64, '0');
const now = Math.floor(Date.now() / 1000);
/* A chain with its own block time; one ordinary transfer in it. */
function chain({ head, sec, transferAgo, token, amount, depth }){
  const asked = [], block = Math.round(head - transferAgo / sec);
  globalThis.fetch = async (url, init) => {
    const q = JSON.parse(init.body), p = q.params; let result = null;
    if (q.method === 'eth_blockNumber') result = '0x' + head.toString(16);
    else if (q.method === 'eth_call') result = '0x' + '0'.repeat(64 * 7);
    else if (q.method === 'eth_getBlockByNumber') result = { timestamp: '0x' + Math.round(now - (head - parseInt(p[0], 16)) * sec).toString(16) };
    else if (q.method === 'eth_getTransactionReceipt') result = { status: '0x1', logs: [{ address: token }] };
    else if (q.method === 'eth_getLogs'){
      const lo = parseInt(p[0].fromBlock, 16), hi = parseInt(p[0].toBlock, 16); asked.push([lo, hi]);
      if (depth && head - lo > depth) return { ok: true, json: async () => ({ error: { message: 'Archive requests require a personal token' } }) };
      result = String(p[0].address).toLowerCase() === token && block >= lo && block <= hi
        ? [{ address: token, topics: ['0x', pad(BUYER), pad(M)], data: '0x' + w(amount), transactionHash: '0x' + 'd4'.repeat(32), blockNumber: '0x' + block.toString(16) }] : [];
    }
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
  };
  return asked;
}
const ask = async (net, cur, sinceAgo) => (await onRequestGet({ env: {}, request: new Request(`https://x/api/status?net=${net}&h=${H}&m=${M}&a=5&c=${cur}&s=${now - sinceAgo}`) })).json();
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', USDT = '0x55d398326f99059ff775485246999027b3197955';
const base = o => chain({ head: 74163356, sec: 0.2, token: USDC, amount: 5_000_000, ...o });
const bnb = o => chain({ head: 141011768, sec: 0.45, token: USDT, amount: 5n * 10n ** 18n, depth: 10000, ...o });

base({ transferAgo: 480 }); assert.equal((await ask('base', 'USDC', 600)).paid, true, 'Base: paid 8 minutes ago, invoice 10 minutes old');
let asked = base({ transferAgo: 3300 }); assert.equal((await ask('base', 'USDC', 3540)).paid, true, 'Base: a payment 55 minutes ago is still found');
assert.ok(asked.every(([a, b]) => b - a < 9000), 'Base: read in pieces the node accepts');
base({ transferAgo: 6 }); assert.equal((await ask('base', 'USDC', 600)).paid, false, 'Base: 6 seconds deep is not final yet');
base({ transferAgo: 14 }); assert.equal((await ask('base', 'USDC', 600)).paid, true, 'Base: 14 seconds deep is');
base({ transferAgo: 780 }); assert.equal((await ask('base', 'USDC', 600)).paid, false, 'Base: a transfer made 3 minutes before the invoice does not pay it');
bnb({ transferAgo: 480 }); assert.equal((await ask('bnb', 'USDT', 600)).paid, true, 'BNB Chain: paid 8 minutes ago');
asked = bnb({ transferAgo: 3000 }); assert.equal((await ask('bnb', 'USDT', 3400)).paid, true, 'BNB Chain: the longest window stays inside what the node remembers');
assert.ok(asked.every(([a]) => 141011768 - a < 10000));

/* The timer after an outage: from what is still readable, not from a dead end. */
const env = { PAYMENTS_DB: newDB() };
await store.advance(env, 'bnb:x', 1_000_000);
assert.deepEqual(await store.scanWindow(env, 'bnb:x', 1_000_500, 800, 9500), { from: 999_700, to: 1_000_500, next: 1_000_001 });
assert.deepEqual(await store.scanWindow(env, 'bnb:x', 1_005_000, 800, 9500), { from: 1_000_001, to: 1_000_801, next: 1_000_001 });
assert.deepEqual(await store.scanWindow(env, 'bnb:x', 1_050_000, 800, 9500), { from: 1_040_500, to: 1_041_300, next: 1_040_500 });
/* Behind, but not by much: one run may take more than the usual overlap. */
assert.deepEqual(await store.scanWindow(env, 'bnb:x', 1_005_000, 800, 9500, 4500), { from: 1_000_001, to: 1_004_501, next: 1_000_001 });

/* Remembered sales: per merchant, per network, newest first, hashes only. */
const sql = new DatabaseSync(':memory:'); sql.exec(fs.readFileSync(new URL('../tools/admin-stats/schema.sql', import.meta.url), 'utf8'));
const stats = { prepare(q){ let v = []; return { bind(...a){ v = a; return this; }, async run(){ sql.prepare(q).run(...v); }, async all(){ return { results: sql.prepare(q).all(...v) }; } }; } };
const senv = { ADMIN_STATS: stats, ADMIN_STATS_SALT: 'salt', ADMIN_STATS_START: '2026-11-16T00:00:00Z' };
const tx = n => '0x' + n.toString(16).padStart(64, '0');
for (let i = 1; i <= 13; i++){ await recordChainPaid(senv, 'bnb', { topics: ['0x', pad(M)], transactionHash: tx(i), logIndex: '0x' + i.toString(16) }); sql.prepare('UPDATE admin_events SET occurred = ? WHERE id LIKE ?').run(now - 86400 * 20 + i, '%' + tx(i) + '%'); }
await recordChainPaid(senv, 'base', { topics: ['0x', pad(M)], transactionHash: tx(99), logIndex: '0x0' });
await recordChainPaid(senv, 'bnb', { topics: ['0x', pad(BUYER)], transactionHash: tx(77), logIndex: '0x0' });
const S = async q => { const r = await sales({ env: senv, request: new Request('https://x/api/sales?' + q, { headers: { Origin: 'https://localhost' } }) }); return { s: r.status, h: r.headers, j: await r.json() }; };
let r = await S('net=bnb&to=' + M);
assert.equal(r.j.sales.length, 10); assert.equal(r.j.more, true); assert.equal(r.j.sales[0].tx, tx(13)); assert.equal(r.h.get('access-control-allow-origin'), 'https://localhost');
r = await S('net=bnb&to=' + M.toUpperCase().replace('0X', '0x') + '&offset=10'); assert.deepEqual(r.j.sales.map(x => x.tx), [tx(3), tx(2), tx(1)]); assert.equal(r.j.more, false);
r = await S('net=base&to=' + M); assert.deepEqual(r.j.sales.map(x => x.tx), [tx(99)]);
assert.equal((await S('net=tron&to=' + M)).s, 400); assert.equal((await S('net=bnb&to=0x12')).s, 400);
assert.deepEqual((await (await sales({ env: {}, request: new Request('https://x/api/sales?to=' + M) })).json()), { sales: [], more: false });
/* The shop dashboard: every network at once, a stretch of time, newest first. */
r = await S('net=all&limit=100&to=' + M); assert.equal(r.j.sales.length, 14); assert.deepEqual(Object.keys(r.j.sales[0]).sort(), ['at', 'net', 'tx']); assert.deepEqual([r.j.sales[0].net, r.j.sales[0].tx], ['base', tx(99)]); assert.equal(r.j.more, false);
const t0 = now - 86400 * 20; r = await S('net=all&to=' + M + '&since=' + (t0 + 3) + '&until=' + (t0 + 6)); assert.deepEqual(r.j.sales.map(x => x.tx), [tx(5), tx(4), tx(3)], 'the end of the stretch is not in it');
r = await S('net=all&limit=5&offset=5&to=' + M); assert.equal(r.j.sales.length, 5); assert.equal(r.j.more, true);
assert.ok((await S('net=all&limit=100&to=' + BUYER)).j.sales.every(x => x.tx === tx(77)), 'one shop never sees another');
const cors = async o => (await sales({ env: senv, request: new Request('https://x/api/sales?net=all&to=' + M, { headers: { Origin: o } }) })).headers.get('access-control-allow-origin');
assert.equal(await cors('https://till.tavarov.com'), 'https://till.tavarov.com'); assert.equal(await cors('https://till.tavarov.com.evil.com'), null);
console.log('block-times: ok');
