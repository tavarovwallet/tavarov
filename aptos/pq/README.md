# Post-quantum key for an Aptos account (AIP-137)

Since 21 Dec 2026 Aptos accepts SLH-DSA-SHA2-128s signatures. In NoN Wallet the
owner can put such a key on the same account: Settings → Security →
Post-quantum key. The address and the money stay, only the authentication key
changes, and it can be changed back at any time.

## The rules the wallet keeps (www/index.html, `aptPq…`)

1. Which key is on the account is asked from the network before every signature
   (`authentication_key`), never remembered. That is why a wallet restored from
   the phrase, or a second phone, works without any setting.
2. The network does not check that we hold the new key, and a wrong one locks
   the account for good. So before the change:
   - a transaction signed with the new key goes from that key's own empty
     account with a fee nobody can pay. The answer
     `INSUFFICIENT_BALANCE_FOR_TRANSACTION_FEE` comes only after the signature
     and the key were checked (a spoiled signature gives `INVALID_SIGNATURE`,
     another account `INVALID_AUTH_KEY`). It costs nothing;
   - the change is simulated, and the key it would set must be ours.
3. The change is `0x1::account::rotate_authentication_key_call`, the way AIP-137
   names. `rotate_authentication_key_from_public_key` does not know these keys
   on mainnet and testnet yet and aborts.
4. Success is only what the account shows afterwards.

Measured on 24 Dec 2026 (gas price 100, the same schedule on mainnet): a USDT
payment costs 323 gas units instead of 91, the change itself 63, the way back
about 280. The very first transaction of an account costs about 5,000 more,
whatever it is, so a new account is asked for 0.008 APT and others for 0.003.
The signature is 7,856 bytes and takes 1–2 seconds to make, in a Worker.

## Getting the key without our wallet

The key comes from the same phrase the way the official SDK does it:

```js
import { SingleKeyAccount } from '@aptos-labs/ts-sdk';
import { SlhDsaSha2128sPrivateKey } from '@aptos-labs/ts-sdk/slh-dsa-sha2-128s';
const privateKey = SlhDsaSha2128sPrivateKey.fromDerivationPath("m/44'/637'/0'/0'/0'", phrase);
const account = new SingleKeyAccount({ privateKey, address });   // the address of the ordinary account
```

AIP-137 calls the path scheme preliminary: another wallet may one day derive a
different key from the same phrase. Never change ours (`APT.pqSeed`).

## Files

`www/lib/slh-dsa.min.js` is built from `slh-entry.js`:

```bash
npm i @noble/post-quantum@0.8.0 esbuild
npx esbuild slh-entry.js --bundle --minify --format=iife --target=es2020 --legal-comments=none --outfile=slh-dsa.min.js
```

`../fixtures/pq-vectors.json` comes from the official `@aptos-labs/ts-sdk` 8.0.2
(`make-vectors.mjs`): keys from phrases, authentication keys, signed and
simulation transactions. `tests/aptos-pq.test.mjs` compares our bytes with them,
`audit/t129-aptos-pq-wallet.mjs` walks through the wallet with a strict fake node.
