=== Tavarov Pay – Crypto Payments for WooCommerce (USDT, USDC) ===
Contributors: tavarov
Tags: crypto payments, usdt, usdc, stablecoin, payment gateway
Requires at least: 6.2
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.4.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Non-custodial USDT and USDC payments on BNB Chain, Ethereum, Base, X Layer, Solana and Aptos. Money goes straight to your wallet. 1% fee.

== Description ==

Tavarov Pay adds a "USDT or USDC" payment method to WooCommerce checkout.

At checkout the customer is sent to a Tavarov Pay payment page with a QR code and "pay with wallet" buttons. They pay from any wallet — MetaMask, Trust Wallet, OKX, Phantom, Petra, NoN Wallet and others. The customer chooses the coin (USDT or USDC) and the network at checkout, from the ones you allow in the settings: BNB Chain, Ethereum, Base, X Layer, Solana and Aptos. On BNB Chain, Ethereum, Base and X Layer the payment goes through a small public contract, on Aptos through a public Move module; on Solana it is one transaction the customer signs. Either way **99% lands in your wallet in the same transaction, 1% is the Tavarov Pay fee.** Nobody holds your money, there are no payouts to wait for and no chargebacks.

Your order is marked paid automatically:

* by a signed webhook, within seconds of the payment;
* when the customer returns to the "order received" page;
* by background re-checks, even if neither of the above happened.

In every case the plugin asks the Tavarov Pay API itself before marking an order paid, so a forged webhook cannot complete an order.

**Features**

* The customer chooses USDT or USDC and the network. If they go back and choose another network, a payment on either link counts for the order.
* Prices in euros, pounds, yen and other currencies: the order total is converted to US dollars at the daily rate and rounded up to a cent. The rate is shown at checkout.
* USDT or USDC on BNB Chain, Ethereum, X Layer, Solana or Aptos; USDC on Base. Network fees are a fraction of a cent on BNB Chain, Base, X Layer, Solana and Aptos and noticeably higher on Ethereum.
* X Layer (OKX's network): USDT is USDT0, USDC is Circle's; the customer pays gas in OKB from MetaMask, OKX Wallet or another EVM wallet.
* Aptos: native USDT (Tether) and USDC (Circle); the customer pays gas in APT from Petra, OKX Wallet or Bitget Wallet, on a computer or a phone.
* Classic checkout and the Checkout block.
* High-Performance Order Storage (HPOS) compatible.
* Underpaid or wrong-currency payments put the order on hold with a note instead of completing it.
* Test mode: a `tp_test_` key uses test dollars on the BNB test network. Only store managers can use test checkout. Test payments never complete an order.
* "Check Tavarov Pay payment" action on the order screen.

**Requirements**

* Store currency: US dollar (charged 1:1), or another currency that has a daily exchange rate.
* A wallet that will receive the money: any EVM wallet for BNB Chain, Ethereum, Base and X Layer; for Solana or Aptos, also a Solana or Aptos wallet address (set in the plugin settings). Test keys work on the BNB test network only, so try Aptos with a live key and a small amount.
* A free API key from the developer cabinet: https://wallet.tavarov.com/dev

The payment contracts are open source and verified on BscScan: https://bscscan.com/address/0x1Fc681FA250A17e66B57B7150F2EeD4e71D1Ca35#code
The Aptos module is public on the Aptos Explorer: https://explorer.aptoslabs.com/account/0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647/modules/code/pay?network=mainnet

== External services ==

This plugin relies on the **Tavarov Pay API** (https://wallet.tavarov.com/api/v1), operated by Tavarov, to create payment pages, to check whether they were paid and, for stores not in US dollars, to get the daily exchange rate. Without it the payment method does not work.

What is sent, and when:

* **When a customer places an order with this method:** order amount, currency (USDT/USDC), the network and, for Solana or Aptos, your Solana or Aptos address, an order reference (order ID plus a short hash of your site address), the text "Order #N", your site title, the invoice lifetime, the language WordPress uses on the checkout page (two letters, e.g. "en"), the "order received" page address, the WooCommerce order ID and your site's host name. Your API key is sent in the Authorization header. **No customer name, email, address or phone number is sent.**
* **When checking a payment** (webhook, return page, background check, or the "Check payment" order action): the invoice ID and your API key.
* **When the store currency is not US dollars:** the currency code (e.g. EUR) and your API key, about once an hour, to get the exchange rate.
* **With every request:** a User-Agent header with the plugin version and your site address, so a failing shop can be identified in the API logs.
* The customer's browser opens the payment page at https://wallet.tavarov.com/pay, which reads the chosen network through public RPC nodes to show the payment status.

Tavarov Pay terms of use: https://tavarov.com/terms.html
Tavarov Pay privacy policy: https://tavarov.com/privacy.html

Payments themselves happen on the chosen network between the customer's wallet and your wallet (through the Tavarov Pay contract on BNB Chain, Ethereum, Base and X Layer, and the Tavarov Pay module on Aptos); they are public, like every blockchain transaction.

== Installation ==

1. Install and activate the plugin (WooCommerce must be active).
2. Open https://wallet.tavarov.com/dev and sign in with the wallet that should receive the money. Signing in is a free message signature, it does not move any funds.
3. Create a key (start with a `tp_test_` key to try it on the test network) and paste it into WooCommerce → Settings → Payments → Tavarov Pay.
4. In the cabinet, set the webhook URL shown on the plugin's settings page and paste the `whsec_…` secret into the plugin settings.
5. Enable the method. Place a test order, pay it with test dollars (the cabinet has a "get 100 test USDT" button), then switch to a `tp_live_` key.

== Frequently Asked Questions ==

= Who holds the money? =

Nobody. Each payment is one transaction: 99% to your wallet, 1% fee. There is no balance with us and nothing to withdraw.

= My store is not in USD. =

The order total is converted to US dollars at the daily rate and rounded up to a cent; the customer sees the rate at checkout. The amount is fixed when the payment page opens. If there is no rate for your currency, the method is not offered. Developers can set their own rate with the `tavarov_pay_exchange_rate` filter.

= I updated from 1.3 and customers still see one network. =

The update keeps your previous choice. Open WooCommerce → Settings → Payments → Tavarov Pay and add networks and coins.

= The customer paid twice, on two networks. =

The order is paid once, and a note on the order tells you about the second payment so you can return it.

= What if the customer pays less? =

The order is put on hold with a note, and it is not marked paid. The same happens if they pay in the other stablecoin.

= Refunds? =

Refunds are sent from your wallet (the NoN Wallet app has a refund button for payments made through the contract on BNB Chain). WooCommerce refunds through this plugin are not supported yet.

= Is there a token I need to buy? =

No. Payments are in USDT and USDC only.

== Screenshots ==

1. The payment page your customer sees: amount, QR code and "pay with wallet" buttons.
2. On Solana the customer scans a Solana Pay code or pays in Phantom or Solflare.

== Changelog ==

= 1.4.0 =
* Fixed: the payment method did not appear in the Checkout block.
* The customer chooses the coin (USDT or USDC) and the network at checkout. You choose which ones to offer.
* Stores in euros and other currencies: totals are converted to US dollars at the daily rate.
* A payment on an earlier link for the same order and total now completes the order, so switching networks is safe.
* Normal icon size in the classic checkout.

= 1.3.1 =
* Restrict test checkout to store managers and require a confirmed live invoice for fulfillment.
* Flag payments on previous checkout links for manual review.

= 1.3.0 =
* New network: Aptos. USDT or USDC go to your Aptos address through the public Tavarov Pay Move module: 99% to you, 1% fee, in the same transaction. Customers pay with Petra, OKX Wallet or Bitget Wallet. Set your Aptos address in the settings.
* The order note links Aptos payments to the Aptos Explorer.

= 1.2.1 =
* At checkout, redirect to the order confirmation when the invoice is already paid. If the previous payment status cannot be checked, ask the customer to wait before trying again.
* Compare a paid invoice with the current order total before completing the order.
* Limit webhook request size and ignore event types unrelated to payment confirmation.

= 1.2.0 =
* New network: X Layer (OKX, chain 196). USDT (USDT0) or USDC, paid through the Tavarov Pay contract; gas in OKB. The order note links the payment to the OKX X Layer explorer.

= 1.1.1 =
* The order note links the payment to the right explorer: Etherscan, BaseScan or Solscan (it always pointed to BscScan before), and Solana transaction ids are now recorded.
* Deleting the plugin also removes its pending payment re-checks.
* The External services section now lists the User-Agent header and says the language sent is the checkout page's.

= 1.1.0 =
* Translations now come from translate.wordpress.org; the bundled language files are removed.
* Choose the network: BNB Chain, Ethereum, Base or Solana (Solana needs your Solana address). Base always charges in USDC.
* The plugin checks that the invoice the API returns is on the network it asked for.

= 1.0.0 =
* First release: invoices, signed webhooks, return-page and background checks, Checkout block, HPOS.
