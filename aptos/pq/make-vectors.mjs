/* Reference values from the official SDK. Run from a folder with
   `npm i @aptos-labs/ts-sdk@8.0.2`; writes ../fixtures/pq-vectors.json. */
import fs from 'node:fs';
import { Account, AccountAddress, Aptos, AptosConfig, Network, SigningSchemeInput, SingleKeyAccount, Ed25519PrivateKey, ChainId, RawTransaction, TransactionPayloadEntryFunction, EntryFunction, U64, MoveVector, SimpleTransaction, AccountAuthenticatorSingleKey, AnyPublicKey, AnySignature, generateSigningMessageForTransaction, TransactionAuthenticatorSingleSender, SignedTransaction } from '@aptos-labs/ts-sdk';
import { SlhDsaSha2128sPrivateKey, SlhDsaSha2128sSignature } from '@aptos-labs/ts-sdk/slh-dsa-sha2-128s';
const phrases = [   // public test phrases (BIP-39 vectors); never put money on them
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  'legal winner thank year wave sausage worth useful legal winner thank yellow',
  'letter advice cage absurd amount doctor acoustic avoid letter advice cage above',
  'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong',
  'gravity machine north sort system female filter attitude volume fold club stay feature office ecology stable narrow fog' ];
const path = "m/44'/637'/0'/0'/0'", out = [];
for (const [i, phrase] of phrases.entries()) {
  const key = SlhDsaSha2128sPrivateKey.fromDerivationPath(path, phrase);
  const ed = Ed25519PrivateKey.fromDerivationPath(path, phrase);
  const edAcc = Account.fromPrivateKey({ privateKey: ed });
  const acc = new SingleKeyAccount({ privateKey: key, address: edAcc.accountAddress });
  const to = AccountAddress.from('0x' + '5a'.repeat(32));
  const make = (fn, args) => new RawTransaction(edAcc.accountAddress, BigInt(7 + i), new TransactionPayloadEntryFunction(EntryFunction.build('0x1::' + fn.split('::')[0], fn.split('::')[1], [], args)), 2500n, 100n, 1798000000n, new ChainId(2));
  const pay = make('aptos_account::transfer', [to, new U64(12345n)]);
  const toPq = make('account::rotate_authentication_key_call', [MoveVector.U8(new AnyPublicKey(key.publicKey()).authKey().toUint8Array())]);
  const back = make('account::rotate_authentication_key_call', [MoveVector.U8(ed.publicKey().authKey().toUint8Array())]);
  const wrap = (raw, sig) => new SignedTransaction(raw, new TransactionAuthenticatorSingleSender(new AccountAuthenticatorSingleKey(new AnyPublicKey(key.publicKey()), new AnySignature(sig)))).bcsToHex().toString();
  const signed = acc.signTransactionWithAuthenticator(new SimpleTransaction(pay));
  out.push({ phrase, address: edAcc.accountAddress.toStringLong(), edPublic: ed.publicKey().toString(), pqSeed: key.toHexString(), pqPublic: key.publicKey().toString(),
    pqAuthKey: new AnyPublicKey(key.publicKey()).authKey().toString(), sequence: String(7 + i), rawPay: pay.bcsToHex().toString(),
    rawToPq: toPq.bcsToHex().toString(), rawBack: back.bcsToHex().toString(),
    signedPay: new SignedTransaction(pay, new TransactionAuthenticatorSingleSender(signed)).bcsToHex().toString(),
    simulationPayTail: wrap(pay, SlhDsaSha2128sSignature.getSimulationSignature()).slice(-400) });
}
fs.writeFileSync(new URL('../fixtures/pq-vectors.json', import.meta.url), JSON.stringify({ sdk: '@aptos-labs/ts-sdk 8.0.2', path, to: '0x' + '5a'.repeat(32), amount: '12345', maxGas: '2500', gasPrice: '100', expires: '1798000000', chainId: 2, vectors: out }, null, 1));
console.log('vectors', out.length, 'signed size', out[0].signedPay.length / 2 - 1);
