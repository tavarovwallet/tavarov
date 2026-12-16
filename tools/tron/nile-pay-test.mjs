#!/usr/bin/env node
/* A real payment on Nile, end to end, with the deployer wallet as the buyer.
   Test money only: refuses to run on mainnet.

     TRON_NET=nile node tools/tron/nile-pay-test.mjs

   A. Through the contract (what TronLink does on the payment page):
      approve 1 USDT, then pay(merchant, USDT, 1, invoice). Checks that the
      merchant got 0.99 and the treasury 0.01, then asks /api/status
      (functions/api/status.js, run here against the real Nile node) until it
      says "paid".
   B. Through a merchant vault (a plain transfer, as from an exchange):
      createVault, transfer 1 USDT to the vault, settle(). Checks the same
      split on the real Tron USDT, which answers "false" to transfer.

   The merchants are fresh random addresses nobody holds: 2 test USDT are
   given away on purpose, so the split can be read exactly.
   Prints the energy and TRX each operation burned: what a buyer pays. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as D from './deploy-tron.mjs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;   // Node 18: functions/api/_tron.js uses crypto.subtle

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const EL = require(path.join(REPO, 'www/lib/ethers.umd.min.js'));
const E = EL.ethers || EL;

const cfg = D.config();
if (cfg.net !== 'nile') throw new Error('nile-pay-test runs on Nile only');
const st = JSON.parse(fs.readFileSync(cfg.stateFile, 'utf8'));
if (!st.pay || !st.vault) throw new Error('deploy first: ' + cfg.stateFile + ' has no contracts');
const call = D.api(cfg);
const PAY = st.pay.address, USDT = cfg.usdtHex;
const w = a => D.toHex41(a).slice(2).padStart(64, '0');
const n = v => BigInt(v).toString(16).padStart(64, '0');
const usd = u => (Number(u) / 1e6).toFixed(6) + ' USDT';
let fails = 0;
const ok = (c, m, d) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (d !== undefined ? '  [' + d + ']' : '')); if (!c) fails++; };
const costs = [];

const pw = process.env.TRON_KEYSTORE_PASSWORD != null ? process.env.TRON_KEYSTORE_PASSWORD : await D.askHidden('Keystore password: ');
const wallet = await E.Wallet.fromEncryptedJson(fs.readFileSync(cfg.keystore, 'utf8'), pw);
const me = D.toHex41(wallet.address);

const read = async (contract, sig, params) => {
  const r = await D.constant(call, me, contract, sig, params);
  return BigInt('0x' + ((r.constant_result && r.constant_result[0]) || '0'));
};
const bal = a => read(USDT, 'balanceOf(address)', w(a));
async function invoke(contract, sig, params, what, feeLimit = 150_000000){
  await D.constant(call, me, contract, sig, params);
  const r = await call('/wallet/triggersmartcontract', { owner_address: me, contract_address: contract,
    function_selector: sig, parameter: params, fee_limit: feeLimit, call_value: 0, visible: false });
  if (!r || !r.result || r.result.result !== true || !r.transaction) throw new Error(what + ': could not build: ' + JSON.stringify(r).slice(0, 200));
  const signed = D.signTx(r.transaction, wallet.privateKey);
  const b = await call('/wallet/broadcasttransaction', signed);
  if (!b || b.result !== true) throw new Error(what + ': refused: ' + JSON.stringify(b).slice(0, 200));
  const info = await D.waitInfo(call, r.transaction.txID, console.log);
  const energy = (info.receipt && info.receipt.energy_usage_total) || 0;
  const fee = info.fee || 0;
  costs.push({ what, energy, fee });
  console.log('  ' + what + ': ' + cfg.explorer + r.transaction.txID + '  energy ' + energy + ', burned ' + (fee / 1e6).toFixed(2) + ' TRX');
  return info;
}

console.log('Buyer (deployer): ' + D.toT(me));
const have = await bal(me);
console.log('Buyer has ' + usd(have) + ' (Nile test USDT)');
if (have < 2_000000n){
  console.log('\nNeed at least 2 test USDT on ' + D.toT(me) + '.\nGet them at https://nileex.io/join/getJoinPage (the USDT button), then run this again.');
  process.exit(2);
}
const treasury0 = await bal(cfg.treasury);

// ---------- A. through the contract ----------
console.log('\nA. Payment through the contract (approve + pay)');
const mA = '41' + crypto.randomBytes(20).toString('hex');
const inv = '0x' + crypto.randomBytes(32).toString('hex');
await invoke(USDT, 'approve(address,uint256)', w(PAY) + n(1_000000), 'approve 1 USDT');
await invoke(PAY, 'pay(address,address,uint256,bytes32)', w(mA) + w(USDT) + n(1_000000) + inv.slice(2), 'pay 1 USDT', 300_000000);
ok(await bal(mA) === 990000n, 'merchant got 0.99', usd(await bal(mA)));
ok(await bal(cfg.treasury) - treasury0 === 10000n, 'treasury got 0.01', usd(await bal(cfg.treasury) - treasury0));

const STATUS = await import(path.join(REPO, 'functions/api/status.js'));
const q = 'h=' + inv + '&m=' + D.toT(mA) + '&net=tronNile&a=1&c=USDT';
let last = null;
for (let i = 0; i < 40; i++){
  const res = await STATUS.onRequestGet({ request: new Request('https://wallet.tavarov.com/api/status?' + q), env: {} });
  last = await res.json();
  if (last.paid) break;
  if (i === 0) console.log('  /api/status: ' + JSON.stringify(last) + ' — waiting for depth…');
  await new Promise(r => setTimeout(r, 5000));
}
ok(last && last.paid === true && last.source === 'sale' && last.payer === D.toT(me), '/api/status says paid, payer is the buyer', JSON.stringify(last));
const res2 = await STATUS.onRequestGet({ request: new Request('https://wallet.tavarov.com/api/status?' + q.replace('a=1', 'a=2')), env: {} });
const body2 = await res2.json();
ok(body2.paid === false && body2.underpaid === true, '/api/status: billed 2, paid 1 → not paid (underpaid)', JSON.stringify(body2));

// ---------- B. through a vault ----------
console.log('\nB. Plain transfer to a merchant vault, then settle()');
const mB = '41' + crypto.randomBytes(20).toString('hex');
const t1 = await bal(cfg.treasury);
await invoke(PAY, 'createVault(address)', w(mB), 'create vault');
const vault = '41' + (await read(PAY, 'vaultOf(address)', w(mB))).toString(16).padStart(40, '0');
console.log('  vault: ' + D.toT(vault));
await invoke(USDT, 'transfer(address,uint256)', w(vault) + n(1_000000), 'plain transfer 1 USDT to the vault');
ok(await bal(vault) === 1_000000n, 'vault holds 1 USDT', usd(await bal(vault)));
await invoke(vault, 'settle(address)', w(USDT), 'settle', 300_000000);
ok(await bal(mB) === 990000n, 'vault: merchant got 0.99', usd(await bal(mB)));
ok(await bal(cfg.treasury) - t1 === 10000n, 'vault: treasury got 0.01', usd(await bal(cfg.treasury) - t1));
ok(await bal(vault) === 0n, 'vault: nothing left in it');

console.log('\nCost per operation (Nile has the same energy prices as mainnet):');
for (const c of costs) console.log('  ' + c.what.padEnd(36) + String(c.energy).padStart(8) + ' energy  ' + (c.fee / 1e6).toFixed(2).padStart(7) + ' TRX');
console.log(fails ? '\n' + fails + ' FAILED — send Claude everything above.' : '\nAll passed — send Claude everything above.');
process.exit(fails ? 1 : 0);
