#!/usr/bin/env node
/* Tavarov Pay on Tron: deploy TavarovPayV3 (the same contract as on BNB Chain,
   Ethereum, Base and X Layer) with MerchantVaultTron as its vault template.

   USAGE (on your own computer, Node 18 or newer, nothing to install):

     node tools/tron/deploy-tron.mjs keystore                 make a NEW deployer wallet, saved encrypted
     TRON_NET=nile node tools/tron/deploy-tron.mjs plan       dry run: checks and costs, sends nothing
     TRON_NET=nile node tools/tron/deploy-tron.mjs deploy     the real thing, asks "yes" first
     TRON_NET=nile node tools/tron/deploy-tron.mjs verify     re-check what is deployed

   Start with Nile (Tron's test network). Free test TRX: https://nileex.io/join/getJoinPage
   Only when Nile works end to end, run the same with TRON_NET=mainnet.

   ENVIRONMENT
     TRON_NET                nile | mainnet                                     (required)
     TRON_KEYSTORE           encrypted key file        (default ~/.tavarov/tron-deployer.json)
     TRON_KEYSTORE_PASSWORD  if unset, asked in the terminal (not echoed)
     TRONGRID_KEY            free key from trongrid.io (mainnet allows few requests without one)
     TRON_TREASURY           where the 1% goes. Default: TDUhxV55sf7yyLjDhsswJVNcgz8Eui3aRk,
                             the owner's own Tron address (given 16 Dec 2026). Not the
                             0x73bb…f432 of the other networks: a seed phrase gives a
                             different Tron address than its 0x one, so fees there would
                             be reachable only by exporting that wallet's private key.
     TRON_NEW_OWNER          hand the payment contract to this T… address at the end
     TRON_STATE              progress file             (default tools/tron/state-<net>.json)
     TRON_YES=1              do not ask "yes"

   THE BYTES come from tools/tron/build.json (made by build.mjs: solc 0.8.34,
   evmVersion london, optimizer 200). The script refuses to deploy them if the
   contract sources no longer hash to what build.json recorded.

   SAFETY: the key exists only in memory, for "deploy". Each contract call is
   first run as a constant call (no fee) and stops on a revert. Progress is
   saved after each step: running "deploy" again continues, never deploys
   twice. Fees are paid in TRX for "energy"; "plan" prints an estimate. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const EL = require(path.join(REPO, 'www/lib/ethers.umd.min.js'));
const E = EL.ethers || EL;

export const NETS = {
  nile:    { api: 'https://nile.trongrid.io', name: 'Tron Nile (test)', explorer: 'https://nile.tronscan.org/#/transaction/',
             usdt: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf' },
  mainnet: { api: 'https://api.trongrid.io', name: 'Tron', explorer: 'https://tronscan.org/#/transaction/',
             usdt: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }
};
const TREASURY_TRON = 'TDUhxV55sf7yyLjDhsswJVNcgz8Eui3aRk';   // the owner's Tron address for the 1%
const HALVING = 5000000000000000000000000n;
const VESTING = 7776000n;          // 90 days
const FEE_LIMIT = { vault: 300_000000n, pay: 1500_000000n, call: 100_000000n };   // caps, in sun (1 TRX = 1e6)

/* ---------- Tron addresses ---------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha256 = b => crypto.createHash('sha256').update(b).digest();
export function toHex41(addr){
  if (/^41[0-9a-fA-F]{40}$/.test(addr)) return addr.toLowerCase();
  if (/^0x[0-9a-fA-F]{40}$/.test(addr)) return '41' + addr.slice(2).toLowerCase();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr || '')) throw new Error('not a Tron address: ' + addr);
  let n = 0n;
  for (const ch of addr) n = n * 58n + BigInt(B58.indexOf(ch));
  const raw = Buffer.from(n.toString(16).padStart(50, '0'), 'hex');
  if (raw.length !== 25 || raw[0] !== 0x41) throw new Error('not a Tron address: ' + addr);
  if (!sha256(sha256(raw.subarray(0, 21))).subarray(0, 4).equals(raw.subarray(21))) throw new Error('bad checksum: ' + addr);
  return raw.subarray(0, 21).toString('hex');
}
export function toT(hex){
  const h = toHex41(hex);
  const body = Buffer.from(h, 'hex');
  const full = Buffer.concat([body, sha256(sha256(body)).subarray(0, 4)]);
  let n = BigInt('0x' + full.toString('hex')), out = '';
  while (n > 0n){ out = B58[Number(n % 58n)] + out; n /= 58n; }
  return out;
}
const word = a => toHex41(a).slice(2).padStart(64, '0');
const num = v => BigInt(v).toString(16).padStart(64, '0');

/* ---------- config ---------- */
export function config(env = process.env){
  const net = env.TRON_NET;
  if (!NETS[net]) throw new Error('Set TRON_NET=nile or TRON_NET=mainnet');
  const treasury = toHex41(env.TRON_TREASURY || TREASURY_TRON);
  const newOwner = env.TRON_NEW_OWNER ? toHex41(env.TRON_NEW_OWNER) : null;
  return {
    net, ...NETS[net], usdtHex: toHex41(NETS[net].usdt), treasury, newOwner,
    key: env.TRONGRID_KEY || null,
    keystore: env.TRON_KEYSTORE || path.join(env.HOME || '.', '.tavarov', 'tron-deployer.json'),
    stateFile: env.TRON_STATE || path.join(HERE, 'state-' + net + '.json'),
    yes: env.TRON_YES === '1'
  };
}

export function loadBuild(file = path.join(HERE, 'build.json')){
  const b = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [rel, want] of Object.entries(b.sources)){
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel), 'utf8')).digest('hex');
    if (got !== want) throw new Error(rel + ' changed since build.json was made: run "node tools/tron/build.mjs" first');
  }
  for (const k of ['TavarovPayV3', 'MerchantVaultTron'])
    if (!/^[0-9a-f]+$/.test(b[k] && b[k].bytecode || '')) throw new Error('build.json: no bytecode for ' + k);
  return b;
}

/* ---------- TronGrid HTTP API ---------- */
export function api(cfg, fetchImpl = fetch){
  return async (route, body) => {
    const headers = { 'content-type': 'application/json' };
    if (cfg.key) headers['TRON-PRO-API-KEY'] = cfg.key;
    const r = await fetchImpl(cfg.api + route, { method: 'POST', headers, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error(route + ': node answered ' + r.status);
    return r.json();
  };
}

/* Tron signs the transaction id (SHA-256 of raw_data) with secp256k1; the
   signature is r, s and v = 27/28, as TronWeb makes it. */
export function signTx(tx, privateKey){
  if (!/^[0-9a-f]{64}$/.test(tx.txID || '')) throw new Error('transaction without txID');
  if (tx.raw_data_hex && sha256(Buffer.from(tx.raw_data_hex, 'hex')).toString('hex') !== tx.txID)
    throw new Error('txID does not match raw_data_hex: refusing to sign');
  const sig = new E.utils.SigningKey(privateKey).signDigest('0x' + tx.txID);
  return Object.assign({}, tx, { signature: [sig.r.slice(2) + sig.s.slice(2) + (sig.recoveryParam + 27).toString(16)] });
}

const loadState = f => { try{ return JSON.parse(fs.readFileSync(f, 'utf8')); } catch(e){ return {}; } };
const saveState = (f, st) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(st, null, 2) + '\n'); };
const trx = sun => (Number(BigInt(sun)) / 1e6).toFixed(2) + ' TRX';

export async function waitInfo(call, txid, log){
  for (let i = 0; i < 60; i++){
    const info = await call('/wallet/gettransactioninfobyid', { value: txid });
    if (info && info.id){
      if (info.receipt && info.receipt.result && info.receipt.result !== 'SUCCESS')
        throw new Error('transaction ' + txid + ' failed: ' + info.receipt.result + ' ' + (info.resMessage ? Buffer.from(info.resMessage, 'hex').toString() : ''));
      return info;
    }
    if (i === 5) log('  waiting for the network…');
    await new Promise(r => setTimeout(r, 3000));
  }
  throw new Error('no answer about ' + txid + ' after 3 minutes; run "deploy" again later, it will check before sending anything');
}

export async function constant(call, owner, contract, sig, params){
  const r = await call('/wallet/triggerconstantcontract', { owner_address: owner, contract_address: contract,
    function_selector: sig, parameter: params || '', visible: false });
  if (!r || !r.result || r.result.result !== true || (r.transaction && r.transaction.ret && r.transaction.ret[0] && r.transaction.ret[0].ret === 'FAILED'))
    throw new Error(sig + ' would fail: ' + JSON.stringify((r && r.result) || r).slice(0, 200));
  return r;
}

/* ---------- commands ---------- */
export async function plan(cfg, build, call, deployer, log = console.log){
  const owner = toHex41(deployer);
  log('Network:   ' + cfg.name + ' (' + cfg.api + ')');
  log('Deployer:  ' + toT(owner));
  log('Treasury:  ' + toT(cfg.treasury) + '  (1% of every payment)');
  log('USDT:      ' + cfg.usdt);
  if (cfg.newOwner) log('Owner at the end: ' + toT(cfg.newOwner));
  const acc = await call('/wallet/getaccount', { address: owner, visible: false });
  const bal = BigInt((acc && acc.balance) || 0);
  log('Balance:   ' + trx(bal));
  const params = await call('/wallet/getchainparameters', {});
  const p = Object.fromEntries(((params && params.chainParameter) || []).map(x => [x.key, x.value || 0]));
  const energyFee = BigInt(p.getEnergyFee || 100);          // sun per unit of energy
  /* A rough guide, not a quote: about 200 energy per byte of contract code
     plus the constructor's storage writes. The real figure is on Tronscan
     after the deploy. */
  const est = (BigInt(build.MerchantVaultTron.bytecode.length / 2) + BigInt(build.TavarovPayV3.bytecode.length / 2)) * 200n + 400000n;
  const cost = est * energyFee;
  log('Estimate:  about ' + est.toLocaleString() + ' energy ≈ ' + trx(cost) + ' if you have no staked energy');
  const st = loadState(cfg.stateFile);
  for (const k of ['vault', 'pay', 'token', 'owner']) if (st[k]) log('Done before: ' + k + ' ' + (st[k].address ? toT(st[k].address) : st[k].tx));
  if (bal < cost) log('NOT ENOUGH TRX for the estimate. ' + (cfg.net === 'nile' ? 'Get free test TRX: https://nileex.io/join/getJoinPage' : 'Top up or rent energy first.'));
  return { balance: bal, estimate: cost };
}

export async function deploy(cfg, build, call, wallet, ask, log = console.log){
  const owner = toHex41(wallet.address);
  const st = loadState(cfg.stateFile);
  st.net = cfg.net;
  const send = async (tx, what) => {
    const signed = signTx(tx, wallet.privateKey);
    const r = await call('/wallet/broadcasttransaction', signed);
    if (!r || r.result !== true) throw new Error(what + ': the network refused it: ' + JSON.stringify(r).slice(0, 200));
    log('  sent ' + what + ': ' + cfg.explorer + tx.txID);
    return waitInfo(call, tx.txID, log);
  };
  const create = async (name, ctor, feeLimit) => {
    const b = build[name];
    const tx = await call('/wallet/deploycontract', { owner_address: owner, abi: JSON.stringify(b.abi), bytecode: b.bytecode,
      parameter: ctor || '', fee_limit: Number(feeLimit), call_value: 0, consume_user_resource_percent: 100,
      origin_energy_limit: 10000000, name, visible: false });
    if (!tx || !tx.txID) throw new Error(name + ': could not build the deploy: ' + JSON.stringify(tx).slice(0, 200));
    const info = await send(tx, 'deploy ' + name);
    const address = info.contract_address || tx.contract_address;
    if (!/^41[0-9a-f]{40}$/i.test(address || '')) throw new Error(name + ': no contract address in the answer');
    return { address: address.toLowerCase(), tx: tx.txID };
  };
  const invoke = async (contract, sig, params, what) => {
    await constant(call, owner, contract, sig, params);
    const r = await call('/wallet/triggersmartcontract', { owner_address: owner, contract_address: contract,
      function_selector: sig, parameter: params, fee_limit: Number(FEE_LIMIT.call), call_value: 0, visible: false });
    if (!r || !r.result || r.result.result !== true || !r.transaction) throw new Error(what + ': could not build: ' + JSON.stringify(r).slice(0, 200));
    await send(r.transaction, what);
    return { tx: r.transaction.txID };
  };

  if (!cfg.yes && (await ask('Deploy Tavarov Pay on ' + cfg.name + ' from ' + toT(owner) + '? Type yes: ')).trim() !== 'yes')
    throw new Error('stopped: not "yes"');

  if (!st.vault){ st.vault = await create('MerchantVaultTron', '', FEE_LIMIT.vault); saveState(cfg.stateFile, st); }
  log('MerchantVaultTron: ' + toT(st.vault.address));
  if (!st.pay){
    const ctor = word(cfg.usdtHex) + word(cfg.treasury) + num(HALVING) + num(VESTING) + word(st.vault.address);
    st.pay = await create('TavarovPayV3', ctor, FEE_LIMIT.pay); saveState(cfg.stateFile, st);
  }
  log('TavarovPayV3:      ' + toT(st.pay.address) + '   hex 0x' + st.pay.address.slice(2));
  if (!st.token){
    /* USDT accepted, bonus rate 0: there is no TVR on Tron. */
    st.token = await invoke(st.pay.address, 'configureToken(address,bool,uint256)', word(cfg.usdtHex) + num(1) + num(0), 'accept USDT');
    saveState(cfg.stateFile, st);
  }
  if (cfg.newOwner && !st.owner){
    st.owner = await invoke(st.pay.address, 'transferOwnership(address)', word(cfg.newOwner), 'hand over ownership');
    saveState(cfg.stateFile, st);
  }
  await verify(cfg, call, st, log);
  log('\nNext: put 0x' + st.pay.address.slice(2) + ' into ' + (cfg.net === 'nile' ? 'TRON_NILE_PAY / tronNile.pay' : 'TRON_PAY / tron.pay') +
      ' (www/pay.html, www/invoice.html, functions/api/status.js). See tools/tron/README.md.');
  return st;
}

export async function verify(cfg, call, st = loadState(cfg.stateFile), log = console.log){
  if (!st.pay) throw new Error('nothing deployed yet (' + cfg.stateFile + ')');
  const ask = async (sig, params) => {
    const r = await constant(call, st.pay.address, st.pay.address, sig, params);
    return (r.constant_result && r.constant_result[0]) || '';
  };
  const addrOf = w => '41' + w.slice(24, 64);
  const problems = [];
  if (BigInt('0x' + (await ask('VERSION()') || '0')) !== 3n) problems.push('VERSION is not 3');
  if (addrOf(await ask('treasury()')) !== cfg.treasury) problems.push('treasury is not ' + toT(cfg.treasury));
  if (BigInt('0x' + (await ask('feeBps()') || '0')) !== 100n) problems.push('fee is not 1%');
  if (addrOf(await ask('vaultImplementation()')) !== st.vault.address) problems.push('vault template is not MerchantVaultTron');
  if (BigInt('0x' + (await ask('acceptedToken(address)', word(cfg.usdtHex)) || '0')) !== 1n) problems.push('USDT is not accepted');
  const ow = addrOf(await ask('owner()'));
  if (cfg.newOwner && st.owner && ow !== cfg.newOwner) problems.push('owner is not ' + toT(cfg.newOwner));
  log(problems.length ? 'PROBLEMS:\n  ' + problems.join('\n  ') : 'Verified: version 3, 1% to ' + toT(cfg.treasury) + ', USDT accepted, vault template ' + toT(st.vault.address) + ', owner ' + toT(ow));
  return problems;
}

/* ---------- keystore and terminal ---------- */
export function askLine(q){
  return new Promise(res => { process.stdout.write(q); process.stdin.resume(); process.stdin.once('data', d => { process.stdin.pause(); res(String(d)); }); });
}
export function askHidden(q){
  return new Promise(res => {
    process.stdout.write(q);
    const stdin = process.stdin;
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    let s = '';
    const on = c => {
      c = String(c);
      for (const ch of c){
        if (ch === '\n' || ch === '\r' || ch === '\u0004'){ stdin.off('data', on); if (stdin.isTTY) stdin.setRawMode(false); stdin.pause(); process.stdout.write('\n'); return res(s); }
        if (ch === '\u0003') process.exit(1);
        if (ch === '\u007f') s = s.slice(0, -1); else s += ch;
      }
    };
    stdin.on('data', on);
  });
}

async function main(){
  const cmd = process.argv[2];
  if (cmd === 'keystore'){
    const file = process.env.TRON_KEYSTORE || path.join(process.env.HOME || '.', '.tavarov', 'tron-deployer.json');
    if (fs.existsSync(file)) throw new Error(file + ' already exists: not overwriting a key');
    const pw = process.env.TRON_KEYSTORE_PASSWORD || await askHidden('New keystore password (12+ characters): ');
    if (pw.length < 12) throw new Error('password too short');
    if (!process.env.TRON_KEYSTORE_PASSWORD && (await askHidden('Same password again: ')) !== pw) throw new Error('the two passwords differ: nothing saved');
    const w = E.Wallet.createRandom();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await w.encrypt(pw), { mode: 0o600 });
    console.log('Saved ' + file + '\nTron address: ' + toT(w.address) + '\nSend test TRX there (Nile) before "plan".');
    return;
  }
  const cfg = config();
  const build = loadBuild();
  const call = api(cfg);
  if (cmd === 'plan'){
    const j = JSON.parse(fs.readFileSync(cfg.keystore, 'utf8'));
    await plan(cfg, build, call, '0x' + j.address.replace(/^0x/, ''));
  } else if (cmd === 'deploy'){
    const pw = process.env.TRON_KEYSTORE_PASSWORD != null ? process.env.TRON_KEYSTORE_PASSWORD : await askHidden('Keystore password: ');
    const wallet = await E.Wallet.fromEncryptedJson(fs.readFileSync(cfg.keystore, 'utf8'), pw);
    await plan(cfg, build, call, wallet.address);
    await deploy(cfg, build, call, wallet, askLine);
  } else if (cmd === 'verify'){
    const problems = await verify(cfg, call);
    process.exitCode = problems.length ? 1 : 0;
  } else {
    console.log('Commands: keystore | plan | deploy | verify   (see the top of this file)');
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch(e => { console.error('ERROR: ' + (e && e.message || e)); process.exit(1); });
