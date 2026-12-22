# Tavarov Pay for WHMCS · staging preview

A third-party hosted gateway for one-time USD invoices. Configure one token
(USDT or USDC) and the networks to offer: BNB Smart Chain, Ethereum, Base (USDC
only), X Layer, Solana and Aptos. With several networks the customer picks one
on the invoice. Solana and Aptos need your address on that network. The gateway
requests one token unit per USD.
There is no currency conversion, automatic renewal capture or automated refund.
Other currencies are hidden. The WHMCS service fee entry assumes 1%, rounded to
USD cents. Check the actual transfer separately before reconciling.

## Install on a staging copy

1. Back up WHMCS. Use PHP with cURL, HTTPS and MySQL/MariaDB with named locks.
   Copy the modules folder into the WHMCS root. Keep tests outside the web root.
2. Enable Tavarov Pay in Payment Gateways. Disable automatic currency conversion.
3. Use a dedicated merchant wallet in https://wallet.tavarov.com/dev. Configure
   its webhook to https://YOUR-WHMCS/modules/gateways/callback/tavarovpay.php
   (include the installation path). A wallet can already have a webhook.
   Never overwrite one used by another integration.
4. Paste the webhook secret and a tp_test_ key into the gateway settings.
   Enable the test network and choose a token. Do not place secrets in files or logs.
5. Assign the gateway to a test customer's unpaid USD invoice. Click the button,
   verify the amount and network, and use a test wallet. Test payments never
   provision services. A test notification gets a deliberate 403.
6. Before production, test a signed live payment on an isolated store with manual
   provisioning. Verify the credited invoice, duplicate delivery, gateway logs,
   invoice currency, accounting fee and network settlement. This step requires
   explicit authorization to spend funds. It has not been performed here.

## Operation

Keep the API key, asset, installation URL and currency stable while invoices
are outstanding. The callback verifies a signature, re-reads the invoice with
the server key and checks the current WHMCS balance before adding a payment.
If a customer pays twice on two networks, the second
payment is written to the gateway log and is not credited. Late, partial, overpaid, refunded or mismatched payments require review.
Check pending orders after webhook failures or changes to invoices. Reconcile
manually before accepting another payment. The browser redirect never credits an order.

To roll back, stop offering the gateway on new invoices, reconcile outstanding
payments, then disable the module and remove its two PHP files. Preserve transaction
records. Run php whmcs/test/gateway.php and
php whmcs/test/callback.php from the repository for offline checks. The second
one uses a fake WHMCS and does not replace a test on a real installation.
