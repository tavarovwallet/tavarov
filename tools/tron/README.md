# Tron tools (work in progress, branch `tron`)

Tavarov Pay on Tron. Done so far, all switched off until a contract address is filled in:

1. Contracts (this folder, below).
2. `/api/status` for Tron (`functions/api/status.js`, `functions/api/_tron.js`; test `audit/t115-tron-status.mjs`).
3. The payment page (`www/pay.html`): Tron invoices, TronLink / Trust Wallet / OKX through `window.tronWeb`, the same approve + `pay()` as on EVM (test `audit/t116-tron-pay.mjs`).

## Turning Tron on (after the deploy)

1. `www/pay.html`: `const TRON_PAY = null;` → the hub address in hex (`0x` + 20 bytes, no `41`). For the test network: `TRON_NILE_PAY`.
2. `functions/api/status.js`: `tron: { … pay: null …` (or `tronNile`) → the same hex address.
3. Optional: a Cloudflare secret `TRONGRID_KEY` (free key from trongrid.io), sent as `TRON-PRO-API-KEY`.
4. Run `audit/t115`, `t116` and the old `t107`, `t83`, `t29`, `t113`.

4. The invoice page (`www/invoice.html`): a Tron button, T… wallet, USDT only (test `audit/t117-tron-invoice.mjs`).
5. The deploy script (`deploy-tron.mjs`, test `test-deploy.mjs`).

Still to do: the merchant API v1 and the WooCommerce plugin, the till.

## Deploying (on your own computer)

Node 18 or newer; nothing to install. From the repository folder:

```
node tools/tron/deploy-tron.mjs keystore             # new deployer wallet, encrypted; prints its T… address
# send free Nile test TRX to that address: https://nileex.io/join/getJoinPage
TRON_NET=nile node tools/tron/deploy-tron.mjs plan   # checks and a cost estimate; sends nothing
TRON_NET=nile node tools/tron/deploy-tron.mjs deploy # asks "yes", then: vault template, TavarovPayV3, accept USDT
TRON_NET=nile node tools/tron/deploy-tron.mjs verify
```

It prints the payment contract in hex at the end: that is what goes into `TRON_NILE_PAY` / `tronNile.pay`.
The treasury defaults to the same 20 bytes as on the other networks (`0x73bb…f432`); that is right only if the
treasury is an ordinary wallet with one key. Otherwise set `TRON_TREASURY=T…`.

The bytes are in `build.json` (`node build.mjs` rebuilds them after a contract change; the deploy refuses
stale bytes).

## Step 1: the contracts

| File | What it is |
|---|---|
| `../../token/MerchantVaultTron.sol` | MerchantVaultV2 with one change: `_send` checks the recipient's balance instead of the token's answer, because Tron USDT answers `false` to a successful `transfer`. |
| `TronUSDTMock.sol` | Test token that behaves like Tron USDT (`transfer` returns false, `transferFrom` and `approve` return true). |
| `test-contracts.mjs` | Local EVM test: `npm install && node test-contracts.mjs`. |

What the test shows:
- `TavarovPayV3` works on Tron unchanged: `pay()` and `refund()` only use `transferFrom`, which Tron USDT answers correctly.
- `MerchantVaultV2` does **not**: its `settle()` reverts on Tron USDT, so money paid to a vault by plain transfer would be stuck until a fixed vault exists. On Tron the hub must be deployed with `MerchantVaultTron` as the vault implementation.

Not checked yet (needs the Nile testnet, which this sandbox cannot reach):
- that the bytecode (solc 0.8.34, evmVersion `london`) deploys and runs on TVM as on the local EVM, including the EIP-1167 clones;
- energy cost of `approve` + `pay()` and of `settle()`, to tell buyers what a payment costs in TRX.
