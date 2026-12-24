/* Post-quantum key of an Aptos account: our bytes against the official SDK
   8.0.2 (aptos/fixtures/pq-vectors.json, made by aptos/pq/make-vectors.mjs). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), at = f => new URL('../' + f, import.meta.url);
const APT = require('../www/lib/aptcore.js');
assert.equal(fs.readFileSync(at('www/lib/aptcore.js'), 'utf8'), fs.readFileSync(at('aptos/aptcore.js'), 'utf8'), 'aptcore.js is the same file in both places');
const ctx = vm.createContext({ Uint8Array, console }); vm.runInContext(fs.readFileSync(at('www/lib/slh-dsa.min.js'), 'utf8'), ctx);
const SLH = vm.runInContext('SLH', ctx);
const F = JSON.parse(fs.readFileSync(at('aptos/fixtures/pq-vectors.json'), 'utf8'));
const hex = u => '0x' + Buffer.from(u).toString('hex'), un = h => Uint8Array.from(Buffer.from(h.slice(2), 'hex'));
let n = 0; const is = (a, b, what) => { assert.equal(a, b, what); n++; };
const bip39 = phrase => new Uint8Array(crypto.pbkdf2Sync(phrase, 'mnemonic', 2048, 64, 'sha512'));
for (const v of F.vectors){
  const seed = bip39(v.phrase), pq = await APT.pqSeed(seed);
  is(hex(pq), v.pqSeed, 'key from the phrase');
  const pub = SLH.publicKey(pq);
  is(hex(pub), v.pqPublic, 'public key'); is(APT.pqAuthKey(pub), v.pqAuthKey, 'authentication key');
  is(APT.addressOf(un(v.edPublic)), v.address, 'the address stays the one of the ordinary key');
  const raw = p => APT.rawTransaction({ sender: v.address, sequence: v.sequence, payload: p, maxGas: F.maxGas, gasPrice: F.gasPrice, expires: F.expires, chainId: F.chainId });
  const pay = raw(APT.entryFunction('0x1::aptos_account::transfer', [], [APT.arg.addr(F.to), APT.arg.u64(F.amount)]));
  is(hex(pay), v.rawPay, 'payment'); is(hex(raw(APT.rotateKey(APT.pqAuthKey(pub)))), v.rawToPq, 'switch to the new key'); is(hex(raw(APT.rotateKey(v.address))), v.rawBack, 'switch back');
  const sig = SLH.sign(pq, APT.signingMessage(pay));
  is(sig.length, SLH.SIG); is(hex(APT.pqSignedTransaction(pay, pub, sig)), v.signedPay, 'signed payment, byte for byte');
  is(hex(APT.pqSimulationTransaction(pay, pub)).slice(-400), v.simulationPayTail, 'simulation');
  is(SLH.verify(sig, APT.signingMessage(pay), pub), true); const bad = Uint8Array.from(sig); bad[5000] ^= 1; is(SLH.verify(bad, APT.signingMessage(pay), pub), false, 'a spoiled signature');
}
// another path or another phrase gives another key; the ordinary key does not move
const a = await APT.pqSeed(bip39(F.vectors[0].phrase)), b = await APT.pqSeed(bip39(F.vectors[0].phrase), [44, 637, 1, 0, 0]);
assert.notEqual(hex(a), hex(b)); n++;
assert.throws(() => APT.pqPublicKey(new Uint8Array(31))); assert.throws(() => APT.pqSignedTransaction(new Uint8Array(1), new Uint8Array(32), new Uint8Array(64))); n += 2;
// the file also answers as a Worker, and forgets the key after each answer
const got = []; class WorkerGlobalScope {} ; const self = Object.assign(new WorkerGlobalScope(), { postMessage: m => got.push(m) });
const w = vm.createContext({ Uint8Array, console, WorkerGlobalScope, self }); vm.runInContext(fs.readFileSync(at('www/lib/slh-dsa.min.js'), 'utf8'), w);
const seed = Uint8Array.from(a); self.onmessage({ data: { id: 1, op: 'publicKey', seed } }); is(hex(got[0].ok), F.vectors[0].pqPublic, 'worker'); is(hex(seed), '0x' + '00'.repeat(48), 'worker wipes the seed');
self.onmessage({ data: { id: 2, op: 'nothing', seed: Uint8Array.from(a) } }); is(got[1].err, 'unknown op');
console.log('aptos-pq: ' + n + ' checks passed');
