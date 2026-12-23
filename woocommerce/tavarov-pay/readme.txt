=== Tavarov Pay – USDT & USDC Payments for WooCommerce ===
Contributors: tavarov
Tags: usdt, usdc, crypto payments, stablecoin, payment gateway
Requires at least: 6.2
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.5.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Accept USDT and USDC in WooCommerce. Paste your wallet address and start: no account, no API key. Money goes straight to your wallet. 1% fee.

== Description ==

Tavarov Pay adds USDT and USDC to your WooCommerce checkout. **Paste your wallet address, save, and it works.** There is no account to open and no API key to copy.

The customer chooses USDT or USDC and the network, and pays from any wallet: MetaMask, Trust Wallet, OKX Wallet, Phantom, Petra, NoN Wallet. Each payment is one blockchain transaction: 99% lands in your wallet, 1% is the fee. Nobody holds your money, so there is nothing to withdraw.

* **Networks:** USDT and USDC on BNB Chain, Ethereum, X Layer, Solana and Aptos, USDC on Base.
* **Orders are marked paid automatically**, usually within a minute.
* **Any store currency:** totals are converted to US dollars at the daily rate.
* **Short or wrong payments** put the order on hold with a note.
* **Classic checkout and the Checkout block**, compatible with HPOS.

The plugin uses the Tavarov Pay API. What is sent and when is listed in the FAQ below.

== Installation ==

1. Install and activate the plugin. WooCommerce must be active.
2. Open WooCommerce → Settings → Payments → Tavarov Pay, paste your wallet address and save. Add a Solana or Aptos address if you want these networks too.
3. Place a small order and pay it from another wallet to see the whole way.

== Frequently Asked Questions ==

= Which address should I paste? =

The address of a wallet that you control: MetaMask, Trust Wallet, OKX Wallet, NoN Wallet and so on. One 0x… address receives payments on BNB Chain, Ethereum, Base and X Layer. Do not use a deposit address of an exchange: it may not credit payments that come through a contract or on a network it does not support.

= Who holds the money? =

Nobody. Each payment is one transaction: 99% to your wallet, 1% fee. There is no balance with us.

The contracts are public: BNB Chain https://bscscan.com/address/0x1Fc681FA250A17e66B57B7150F2EeD4e71D1Ca35#code and Aptos https://explorer.aptoslabs.com/account/0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647/modules/code/pay?network=mainnet

= Can I change the address later? =

Yes, save a new one. New payment links use it at once. Links created before the change still pay to the old address, and their orders are still marked paid.

= My shop already uses an API key. =

Nothing changes, the key keeps working. You can switch to the wallet address in the settings whenever you like.

= My store is not in USD. =

The order total is converted to US dollars at the daily rate and rounded up to a cent; the customer sees the rate at checkout. The amount is fixed when the payment page opens. If there is no rate for your currency, the method is not offered. Developers can set their own rate with the `tavarov_pay_exchange_rate` filter.

= The customer paid twice, on two networks. =

The order is paid once, and a note on the order tells you about the second payment so you can return it.

= What if the customer pays less? =

The order is put on hold with a note, and it is not marked paid. The same happens if they pay in the other stablecoin.

= Refunds? =

Refunds are sent from your wallet (the NoN Wallet app has a refund button for payments made through the contract on BNB Chain). WooCommerce refunds through this plugin are not supported yet.

= Can I test without real money? =

Yes, with a developer key. In the settings choose "API key from the developer cabinet", create a tp_test_ key at https://wallet.tavarov.com/dev and paste it. Payments then use test dollars on the BNB test network, only store managers can see the method, and test payments never complete an order.

= Is there a token I need to buy? =

No. Payments are in USDT and USDC only. The customer pays the network fee: a fraction of a cent on every network except Ethereum.

= External services: what is sent, and when? =

The plugin relies on the Tavarov Pay API (https://wallet.tavarov.com/api/v1), operated by Tavarov, to connect the shop, to create payment pages, to check whether they were paid and, for stores not in US dollars, to get the daily exchange rate. Without it the payment method does not work.

* When you save your wallet address: your addresses, the address of your site, the webhook URL of this plugin and the plugin version. The API answers with a key for your shop, which the plugin keeps in its settings.
* When a customer places an order with this method: order amount, coin, network and, for Solana or Aptos, your address there; an order reference (order ID plus a short hash of your site address), the text "Order #N", your site title, the invoice lifetime, the two-letter language of the checkout page, the "order received" page address, the WooCommerce order ID and your site's host name. No customer name, email, address or phone number is sent.
* When a payment is checked (webhook, return page, background check or the "Check payment" order action): the invoice ID.
* When the store currency is not US dollars: the currency code, about once an hour.
* Every request carries your shop's key and a User-Agent header with the plugin version and your site address.
* The customer's browser opens the payment page at https://wallet.tavarov.com/pay, which reads the chosen network through public RPC nodes to show the payment status.

Payments themselves happen on the chosen network between the customer's wallet and yours; like every blockchain transaction, they are public.

Terms of use: https://tavarov.com/terms.html
Privacy policy: https://tavarov.com/privacy.html

== Screenshots ==

1. Setup: paste your wallet address and save.
2. At checkout the customer chooses the coin and the network.
3. The payment page: amount, QR code and wallet buttons.
4. The order is marked paid, with a link to the transaction.

== Changelog ==

= 1.5.0 =
* Connect with your wallet address: no account, no API key, no webhook to set up. Shops with an API key keep working as they are.
* The address is checked for typos, and addresses of coins and contracts are refused.
* Every payment link is checked to pay exactly the address in your settings.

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
