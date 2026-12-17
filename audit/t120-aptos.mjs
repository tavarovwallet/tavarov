/* Aptos (17 Dec 2026): the server's check of a Tavarov Pay payment.
   Fixtures are REAL transactions of aptos/move on a local Aptos network
   (aptos node run-localnet): 0.1 APT-as-coin without partner, 12.345678 with
   a partner. Set APT_LOCALNET=http://127.0.0.1:8080/v1 to also ask that node. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = await import(path.join(ROOT, 'functions/api/_apt.js'));
let okN = 0, badN = 0;
const ok = (n, c, d) => { if (c) okN++; else badN++; console.log((c ? 'OK   ' : 'FAIL ') + n + (d !== undefined ? '  [' + String(d).slice(0, 160) + ']' : '')); };

const tx1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'aptos/fixtures/localnet-pay-tx.json'), 'utf8'));
const tx2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'aptos/fixtures/localnet-pay-partner-tx.json'), 'utf8'));
const MOD = tx1.payload.function.split('::')[0];
const paid1 = tx1.events.find(e => /::pay::Paid$/.test(e.type)).data;
const paid2 = tx2.events.find(e => /::pay::Paid$/.test(e.type)).data;
const INV1 = '0x' + 'ab'.repeat(32), INV2 = '0x' + 'cd'.repeat(32);
const MERCHANT = A.normAddr(paid1.merchant), PARTNER = A.normAddr(paid2.partner);
const META = '0xa';
const base = { module: MOD, invoice: INV1, merchant: MERCHANT, meta: META, units: 10000000n, partner: null };

// ---- addresses ----
ok('short and long address are the same', A.normAddr('0xa') === '0x' + '0'.repeat(63) + 'a');
ok('merchant written without leading zero still matches', A.normAddr(paid1.merchant) === A.normAddr('0x0' + paid1.merchant.slice(2)));
ok('never a 40-digit EVM address', !A.isAptAddress('0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2'));
ok('wallet address: long or without leading zeros, never 0x1/0xa', A.isAptAddress('0x' + '1'.repeat(64)) && A.isAptAddress(paid1.merchant) && !A.isAptAddress('0x1') && !A.isAptAddress('0xa') && !A.isAptAddress('0x' + '0'.repeat(64)) && !A.isAptAddress('abc') && !A.isAptAddress('0x' + '1'.repeat(65)));

// ---- the pure check ----
let r = A.checkAptTx(tx1, base);
ok('real payment: paid', r.ok && r.amount === '10000000' && r.toMerchant === '9900000' && r.fee === '100000', JSON.stringify(r));
ok('payer is read from the event', r.ok && r.payer === A.normAddr(tx1.sender));
ok('merchant long form in the invoice also matches', A.checkAptTx(tx1, { ...base, merchant: '0x0' + paid1.merchant.slice(2).padStart(63, '0') }).ok);
ok('less billed than paid: still paid', A.checkAptTx(tx1, { ...base, units: 9999999n }).ok);
ok('more billed than paid: underpaid', A.checkAptTx(tx1, { ...base, units: 10000001n }).why === 'underpaid');
ok('other invoice: not paid', A.checkAptTx(tx1, { ...base, invoice: INV2 }).why === 'no_payment');
ok('other merchant: not paid', A.checkAptTx(tx1, { ...base, merchant: '0x' + '5'.repeat(64) }).why === 'no_payment');
ok('other coin: not paid', A.checkAptTx(tx1, { ...base, meta: '0x' + '7'.repeat(64) }).why === 'no_payment');
ok('event of a look-alike module: ignored', A.checkAptTx(tx1, { ...base, module: '0x' + '9'.repeat(64) }).why === 'no_payment');
const failed = JSON.parse(JSON.stringify(tx1)); failed.success = false;
ok('failed transaction: not paid', A.checkAptTx(failed, base).why === 'failed');
ok('nothing: not found', A.checkAptTx(null, base).why === 'not_found');
const forged = JSON.parse(JSON.stringify(tx1));
forged.events = forged.events.filter(e => !/::pay::Paid$/.test(e.type));
forged.events.push({ type: '0x' + 'e'.repeat(64) + '::pay::Paid', data: paid1 });
ok('same event from another address: not paid', A.checkAptTx(forged, base).why === 'no_payment');

// partner
ok('unexpected partner: refused', A.checkAptTx(tx2, { ...base, invoice: INV2, units: 12345678n }).why === 'partner');
r = A.checkAptTx(tx2, { ...base, invoice: INV2, units: 12345678n, partner: PARTNER });
ok('expected partner: paid, a fifth of the fee', r.ok && r.fee === '123456' && r.toPartner === '24691' && r.toMerchant === '12222222', JSON.stringify(r));
ok('partner expected but none named: not paid', A.checkAptTx(tx1, { ...base, partner: PARTNER }).why === 'partner');

// ---- payload for the wallet ----
A.APTNETS.aptos_testnet.module = MOD;
A.APTNETS.aptos_testnet.tokens = { APT: { meta: META, d: 8 } };
const pl = A.aptPayPayload('aptos_testnet', { h: INV1, merchant: paid1.merchant, amount: '0.1', cur: 'APT' }, {});
ok('payload: our function, coin, merchant, units, no partner, invoice',
   pl && pl.function === A.normAddr(MOD) + '::pay::pay' && pl.functionArguments[0] === META
   && pl.functionArguments[1] === MERCHANT && pl.functionArguments[2] === '10000000'
   && pl.functionArguments[3] === '0x0' && Array.isArray(pl.functionArguments[4]) && pl.functionArguments[4].length === 32
   && pl.functionArguments[4].every(b => b === 0xab), JSON.stringify(pl));
ok('payload: refuses a bad amount', A.aptPayPayload('aptos_testnet', { h: INV1, merchant: MERCHANT, amount: '0.123456789', cur: 'APT' }, {}) === null);
ok('Aptos mainnet: the published module', A.APTNETS.aptos.module === '0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647');
const keepMod = A.APTNETS.aptos.module; A.APTNETS.aptos.module = null;
ok('without a module address Aptos is off', (await A.aptCheckInvoice('aptos', { h: INV1, merchant: MERCHANT, amount: '1', cur: 'USDT' }, {})).unknown === true);
A.APTNETS.aptos.module = keepMod;

// ---- the whole check with a fake node and indexer ----
const byHash = { [tx1.hash]: tx1, [tx2.hash]: tx2 }, byVer = { [tx1.version]: tx1, [tx2.version]: tx2 };
let deposits = [tx2.version, tx1.version], asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  url = String(url); asked.push(url);
  if (url.endsWith('/graphql')){
    const q = JSON.parse(init.body);
    const list = q.variables.o === MERCHANT ? deposits.map(v => ({ transaction_version: Number(v) })) : [];
    return { ok: true, status: 200, json: async () => ({ data: { fungible_asset_activities: list } }) };
  }
  let m = url.match(/by_hash\/(0x[0-9a-f]+)$/), t = null;
  if (m) t = byHash[m[1]];
  m = url.match(/by_version\/(\d+)$/);
  if (m) t = byVer[m[1]];
  if (!t) return { ok: false, status: 404, json: async () => ({ message: 'not found' }) };
  return { ok: true, status: 200, json: async () => t };
};
const E = {};
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: paid1.merchant, amount: '0.1', cur: 'APT', tx: tx1.hash }, E);
ok('with the hash from the page: paid', r.paid === true && r.tx === tx1.hash && r.toMerchant === '9900000' && r.source === 'aptos', JSON.stringify(r));
ok('with the hash: indexer not asked', !asked.some(u => u.endsWith('/graphql')));
asked = [];
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: MERCHANT, amount: '0.1', cur: 'APT' }, E);
ok('without the hash: found among the deposits', r.paid === true && r.version === String(tx1.version), JSON.stringify(r));
ok('without the hash: re-read from a full node', asked.some(u => /by_version\//.test(u)));
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: MERCHANT, amount: '0.2', cur: 'APT' }, E);
ok('billed more: underpaid', r.paid === false && r.underpaid === true, JSON.stringify(r));
r = await A.aptCheckInvoice('aptos_testnet', { h: '0x' + '11'.repeat(32), merchant: MERCHANT, amount: '0.1', cur: 'APT' }, E);
ok('unknown invoice: not paid', r.paid === false && !r.underpaid);
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: MERCHANT, amount: '0.1', cur: 'APT', tx: tx2.hash }, E);
ok('a hash of another payment does not count, the scan still finds the real one', r.paid === true && r.tx === tx1.hash);
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: 'nonsense', amount: '0.1', cur: 'APT' }, E);
ok('bad merchant address: refused', r.bad === true);
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: MERCHANT, amount: '0.1', cur: 'DOGE' }, E);
ok('unknown coin: refused', r.unknown === true);
deposits = [];
r = await A.aptCheckInvoice('aptos_testnet', { h: INV1, merchant: MERCHANT, amount: '0.1', cur: 'APT' }, E);
ok('no deposits yet: not paid', r.paid === false);
globalThis.fetch = realFetch;

// ---- optional: the live local node ----
if (process.env.APT_LOCALNET){
  const t = await A.aptTx('aptos_testnet', { hash: tx1.hash }, { TAVAROV_APT_NODE: process.env.APT_LOCALNET });
  ok('localnet: the same transaction from the node', t && t.hash === tx1.hash && A.checkAptTx(t, base).ok);
}

console.log(`\n${okN} OK, ${badN} FAIL`);
process.exit(badN ? 1 : 0);
