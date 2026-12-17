/* Run from a folder with `npm i tweetnacl @aptos-labs/ts-sdk` (17 Dec 2026: all checks pass). */
import crypto from 'node:crypto';
import nacl from 'tweetnacl';
import { Aptos, AptosConfig, Network, Account, AccountAddress, Ed25519PrivateKey } from '@aptos-labs/ts-sdk';
const APT = (await import(new URL('../aptcore.js', import.meta.url).href)).default || globalThis.APT;
let bad = 0; const ok = (n, c, d) => { if (!c) bad++; console.log((c ? 'OK   ' : 'FAIL ') + n + (d ? '  [' + String(d).slice(0, 140) + ']' : '')); };
for (const s of ['', 'abc', 'x'.repeat(135), 'y'.repeat(136), 'z'.repeat(300)]){
  ok('sha3-256 "' + s.slice(0, 5) + '…" len ' + s.length, APT.hex(APT.sha3_256(new TextEncoder().encode(s))) === '0x' + crypto.createHash('sha3-256').update(s).digest('hex'));
}
const mn = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const acct = Account.fromDerivationPath({ path: "m/44'/637'/0'/0'/0'", mnemonic: mn });
const seed = new Uint8Array(crypto.pbkdf2Sync(mn, 'mnemonic', 2048, 64, 'sha512'));
const sk = await APT.keyFromSeed(seed);
const kp = nacl.sign.keyPair.fromSeed(sk);
ok('derivation = Aptos SDK (Petra path)', APT.addressOf(kp.publicKey) === acct.accountAddress.toStringLong(), APT.addressOf(kp.publicKey) + ' vs ' + acct.accountAddress.toStringLong());
// build the same tx as the SDK
const aptos = new Aptos(new AptosConfig({ network: Network.MAINNET }));
const MOD = '0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647';
const USDT = '0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b';
const inv = new Uint8Array(32).fill(0xab);
const exp = BigInt(Math.floor(Date.now() / 1000) + 600);
const sdkTx = await aptos.transaction.build.simple({ sender: acct.accountAddress, data: { function: MOD + '::pay::pay', typeArguments: [],
  functionArguments: [USDT, MOD, '100000', '0x0', Array.from(inv)] }, options: { accountSequenceNumber: 7, maxGasAmount: 20000, gasUnitPrice: 100, expireTimestamp: Number(exp) } });
const sdkRaw = sdkTx.rawTransaction.bcsToBytes();
const payload = APT.entryFunction(MOD + '::pay::pay', [], [APT.arg.addr(USDT), APT.arg.addr(MOD), APT.arg.u64(100000), APT.arg.addr('0x0'), APT.arg.bytes(inv)]);
const raw = APT.rawTransaction({ sender: APT.addressOf(kp.publicKey), sequence: 7, payload, maxGas: 20000, gasPrice: 100, expires: exp, chainId: 1 });
ok('pay::pay raw transaction = SDK, byte for byte', APT.hex(raw) === APT.hex(sdkRaw), raw.length + ' vs ' + sdkRaw.length);
// with a type argument: primary_fungible_store::transfer<Metadata>
const sdkTx2 = await aptos.transaction.build.simple({ sender: acct.accountAddress, data: { function: '0x1::primary_fungible_store::transfer', typeArguments: ['0x1::fungible_asset::Metadata'],
  functionArguments: [USDT, MOD, '5'] }, options: { accountSequenceNumber: 0, maxGasAmount: 2000, gasUnitPrice: 100, expireTimestamp: Number(exp) } });
const raw2 = APT.rawTransaction({ sender: APT.addressOf(kp.publicKey), sequence: 0, maxGas: 2000, gasPrice: 100, expires: exp, chainId: 1,
  payload: APT.entryFunction('0x1::primary_fungible_store::transfer', ['0x1::fungible_asset::Metadata'], [APT.arg.addr(USDT), APT.arg.addr(MOD), APT.arg.u64(5)]) });
ok('FA transfer with type argument = SDK', APT.hex(raw2) === APT.hex(sdkTx2.rawTransaction.bcsToBytes()));
// signature = SDK signature
const priv = new Ed25519PrivateKey(APT.hex(sk));
const sdkAuth = aptos.transaction.sign({ signer: acct, transaction: sdkTx });
const signed = APT.signedTransaction(raw, kp.publicKey, m => nacl.sign.detached(m, kp.secretKey));
ok('signed transaction = SDK authenticator', APT.hex(signed).endsWith(APT.hex(sdkAuth.bcsToBytes()).slice(2)), '');
// mainnet simulation of our bytes (account has no funds: we want a Move-level answer, not a decoding error)
const seq0 = APT.rawTransaction({ sender: APT.addressOf(kp.publicKey), sequence: 0, payload, maxGas: 20000, gasPrice: 100, expires: exp, chainId: 1 });
const r = await fetch('https://fullnode.mainnet.aptoslabs.com/v1/transactions/simulate', { method: 'POST', headers: { 'content-type': 'application/x.aptos.signed_transaction+bcs' }, body: APT.simulationTransaction(seq0, kp.publicKey) });
const j = await r.json();
ok('mainnet decodes our bytes and runs them', Array.isArray(j) && !!j[0].vm_status, j[0].vm_status);
process.exit(bad ? 1 : 0);
