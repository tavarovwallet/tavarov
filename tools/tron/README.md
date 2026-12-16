# Tron tools (work in progress, branch `tron`)

Tavarov Pay on Tron, step 1: the contracts.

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
