# Tavarov Pay on Aptos

`move/` is the payment module `tavarov::pay`. One call, one transaction: the
payer's USDT or USDC goes from the payer's wallet — 99% to the merchant, 1% to
the treasury (a fifth of the fee to a partner, when there is one) — and the
module emits `Paid` with the 32-byte invoice id. The module never holds money.
The fee can never be set above 2%.

| | |
|---|---|
| USDT (Tether, native FA) | `0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b` |
| USDC (Circle, native FA) | `0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b` |
| Treasury (owner's Petra) | `0x181928ce8f281ba32482613798d9633d902fcde0db09a1cce46cde90b670bd7d` |
| Module address | `0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647` (17 Dec 2026, tx `0x5aebbbae003b96faf8915b1f656a04b1d7468c21f67a7279d4a5bbafbe45bff7`, original deployment, before the receipt registry) |

Checked so far: 18 Move unit tests (`aptos move test --dev`), a real publish
and payments on a local Aptos network (`aptos node run-localnet`, transactions
in `fixtures/`), server checks `audit/t120`–`t123`, the pay page with fake
wallets in a browser.

## Fresh publication only (on your Mac)

Nothing here touches your Petra seed phrase. The CLI makes a separate
publisher key on your Mac; it only needs about 0.1 APT (publishing cost
0.04 APT on the local network).

```bash
brew install aptos                       # Aptos CLI
git clone -b main https://github.com/tavarovwallet/tavarov && cd tavarov/aptos/move
aptos move test --dev                    # 18 tests must pass

aptos init --network mainnet --profile tavarov
#   prints the publisher address: send ~0.1 APT to it from Petra or an exchange

aptos move publish --profile tavarov --named-addresses tavarov=tavarov
aptos move run --profile tavarov \
  --function-id tavarov::pay::set_treasury \
  --args address:0x181928ce8f281ba32482613798d9633d902fcde0db09a1cce46cde90b670bd7d
aptos move view --profile tavarov --function-id tavarov::pay::config
#   → [publisher, treasury 0x1819…bd7d, "100", "200"]
```

Back up `.aptos/config.yaml` (it holds the publisher key: it can change the
fee up to 2% and the treasury — never the merchants' money).

## Turning Aptos on

1. `functions/api/_apt.js`: `APTNETS.aptos.module` → the publisher address.
2. `www/pay.html`: `const APTOS_MODULE = null;` → the same address.
3. Deploy, then pay a real 0.1 USDT invoice with Petra, OKX Wallet and Bitget
   Wallet from a phone and from a computer.
4. Keep the deployed upgrade policy compatible for the registry rollout.
5. Confirm the bot, WooCommerce plugin and site list Aptos.

## Receipt registry rollout

The existing package uses the compatible upgrade policy. Publish both
`pay` and the new `receipt_bootstrap` module in one package at the original
address. Aptos runs the new module's initializer on upgrade. It installs the
receipt table and checks readiness in the same transaction. On a fresh
deployment, `pay` initializes the table first. Repeating migration is a no-op.

Before signing, rehearse the upgrade on a private network and simulate the exact
payload on mainnet. Verify the publisher, current package version, upgrade
policy, Config, balance and gas cap. Check that the write set creates Receipts
and preserves Config. If the bootstrap module already exists but Receipts
is missing, stop. The initializer will not run a second time.

Reconcile pre-upgrade payments and outstanding QR codes. The registry does
not reconstruct historical transactions. Do not reuse earlier invoice IDs.
After confirmation verify both modules, `pay::receipts_ready` and the original
`pay::config` values. Reconcile partial payments before issuing a new invoice
for any remainder. Never repeat a submitted transaction without checking its
status first.
