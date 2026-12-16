// Test for deploy-tron.mjs against a fake TronGrid (no network).
// Run: cd tools/tron && node test-deploy.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as D from './deploy-tron.mjs';

const require = createRequire(import.meta.url);
const EL = require('../../www/lib/ethers.umd.min.js');
const E = EL.ethers || EL;
let fails = 0;
const ok = (c, m, d) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (d && !c ? '  [' + d + ']' : '')); if (!c) fails++; };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

// addresses
ok(D.toHex41('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t') === '41a614f803b6fd780986a42c78ec9c7f77e6ded13c', 'T… → 41 hex');
ok(D.toT('0xa614f803b6fd780986a42c78ec9c7f77e6ded13c') === 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', '0x hex → T…');
let threw = false; try{ D.toHex41('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u'); } catch(e){ threw = true; }
ok(threw, 'a typo in T… is refused');

const wallet = E.Wallet.createRandom();
const me = D.toHex41(wallet.address);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trondeploy-'));
const cfg = D.config({ TRON_NET: 'nile', TRON_STATE: path.join(tmp, 'state.json'), TRON_YES: '1', TRON_NEW_OWNER: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' });
const build = D.loadBuild();

// fake TronGrid
const chain = { contracts: {}, n: 0, txs: {}, sent: [] };
const asked = [];
function newTx(extra){
  const raw = crypto.randomBytes(40).toString('hex');
  const tx = Object.assign({ raw_data: { contract: [] }, raw_data_hex: raw, txID: sha(Buffer.from(raw, 'hex')) }, extra);
  chain.txs[tx.txID] = tx;
  return tx;
}
const recover = (txID, sigHex) => {
  const r = '0x' + sigHex.slice(0, 64), s = '0x' + sigHex.slice(64, 128), v = parseInt(sigHex.slice(128, 130), 16);
  return D.toHex41(E.utils.recoverAddress('0x' + txID, { r, s, v }));
};
const fakeFetch = async (url, init) => {
  const route = new URL(url).pathname, b = JSON.parse(init.body);
  asked.push(route);
  const reply = o => ({ ok: true, json: async () => o });
  if (route === '/wallet/getaccount') return reply({ balance: 2000_000000 });
  if (route === '/wallet/getchainparameters') return reply({ chainParameter: [{ key: 'getEnergyFee', value: 100 }] });
  if (route === '/wallet/deploycontract'){
    const addr = '41' + crypto.randomBytes(20).toString('hex');
    return reply(newTx({ contract_address: addr, _deploy: { name: b.name, parameter: b.parameter, owner: b.owner_address, bytecode: b.bytecode } }));
  }
  if (route === '/wallet/triggersmartcontract')
    return reply({ result: { result: true }, transaction: newTx({ _call: { contract: b.contract_address, sig: b.function_selector, parameter: b.parameter, owner: b.owner_address } }) });
  if (route === '/wallet/broadcasttransaction'){
    const tx = chain.txs[b.txID];
    if (!tx || !b.signature || recover(b.txID, b.signature[0]) !== b._deploy?.owner && recover(b.txID, b.signature[0]) !== me) return reply({ result: false, code: 'SIGERROR' });
    chain.sent.push(tx);
    if (tx._deploy) chain.contracts[tx.contract_address] = { name: tx._deploy.name, parameter: tx._deploy.parameter, owner: me, accepted: false };
    if (tx._call){
      const c = chain.contracts[tx._call.contract];
      if (tx._call.sig.startsWith('configureToken')) c.accepted = tx._call.parameter.slice(24, 64);
      if (tx._call.sig.startsWith('transferOwnership')) c.owner = '41' + tx._call.parameter.slice(24);
    }
    return reply({ result: true, txid: b.txID });
  }
  if (route === '/wallet/gettransactioninfobyid'){
    const tx = chain.sent.find(t => t.txID === b.value);
    return reply(tx ? { id: tx.txID, receipt: { result: 'SUCCESS' }, contract_address: tx.contract_address } : {});
  }
  if (route === '/wallet/triggerconstantcontract'){
    const c = chain.contracts[b.contract_address];
    const w = v => v.padStart(64, '0');
    if (!c) return reply({ result: { result: true }, constant_result: [''] });
    const p = c.parameter || '';
    const map = {
      'VERSION()': w('3'), 'treasury()': p.slice(64, 128), 'feeBps()': w('64'), 'vaultImplementation()': p.slice(256, 320),
      'acceptedToken(address)': w(c.accepted && b.parameter && b.parameter.slice(24) === c.accepted ? '1' : '0'), 'owner()': w(c.owner.slice(2)),
      'configureToken(address,bool,uint256)': '', 'transferOwnership(address)': ''
    };
    return reply({ result: { result: true }, constant_result: [map[b.function_selector] ?? ''] });
  }
  return { ok: false, status: 404, json: async () => ({}) };
};
const call = D.api(cfg, fakeFetch);
const quiet = () => {};

// plan
const pl = await D.plan(cfg, build, call, wallet.address, quiet);
ok(pl.balance === 2000_000000n && pl.estimate > 0n, 'plan: balance read, estimate made');
ok(!asked.includes('/wallet/broadcasttransaction'), 'plan sends nothing');

// "yes" required
let stopped = false;
try{ await D.deploy(Object.assign({}, cfg, { yes: false }), build, call, wallet, async () => 'no', quiet); } catch(e){ stopped = /not "yes"/.test(e.message); }
ok(stopped && chain.sent.length === 0, 'without "yes" nothing is sent');

// deploy
const st = await D.deploy(cfg, build, call, wallet, async () => 'yes', quiet);
const deploys = chain.sent.filter(t => t._deploy);
ok(deploys.length === 2 && deploys[0]._deploy.name === 'MerchantVaultTron' && deploys[1]._deploy.name === 'TavarovPayV3', 'two contracts deployed, vault first');
ok(deploys[1]._deploy.bytecode === build.TavarovPayV3.bytecode, 'TavarovPayV3 bytes are the ones in build.json');
const p = deploys[1]._deploy.parameter;
ok(p.slice(24, 64) === 'eca9bc828a3005b9a3b909f2cc5c2a54794de05f', 'constructor: reward slot = Nile USDT');
ok(p.slice(88, 128) === '73bbcd23735257660a9f6be57d057dc4a2abf432', 'constructor: treasury = the same 20 bytes as on the other networks');
ok(BigInt('0x' + p.slice(192, 256)) === 7776000n, 'constructor: vesting 90 days');
ok('41' + p.slice(280, 320) === st.vault.address, 'constructor: vault template = the MerchantVaultTron just deployed');
const calls = chain.sent.filter(t => t._call).map(t => t._call.sig);
ok(calls.join() === 'configureToken(address,bool,uint256),transferOwnership(address)', 'then: accept USDT, hand over ownership', calls.join());
ok(chain.sent.every(t => true) && JSON.parse(fs.readFileSync(cfg.stateFile, 'utf8')).pay.address === st.pay.address, 'progress saved');

// running again deploys nothing new
const before = chain.sent.length;
await D.deploy(cfg, build, call, wallet, async () => 'yes', quiet);
ok(chain.sent.length === before, 'running deploy again sends nothing new');

// verify
const problems = await D.verify(cfg, call, undefined, quiet);
ok(problems.length === 0, 'verify: no problems', problems.join('; '));

// a signature check
const tx = { raw_data_hex: 'ab', txID: sha(Buffer.from('ab', 'hex')) };
const signed = D.signTx(tx, wallet.privateKey);
ok(recover(tx.txID, signed.signature[0]) === me && /(1b|1c)$/.test(signed.signature[0]), 'signature: r, s, v=27/28, recovers the deployer');
let refused = false; try{ D.signTx({ raw_data_hex: 'ab', txID: 'cd'.repeat(32) }, wallet.privateKey); } catch(e){ refused = true; }
ok(refused, 'refuses to sign when txID is not the hash of raw_data_hex');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
process.exit(fails ? 1 : 0);
