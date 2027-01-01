# The shop's till in a real browser

Python and Playwright, a make-believe network, nothing goes outside.

    python3 audit/till/flows.py      a shop's day: thirteen situations, 100 checks (needs opencv, numpy, zxing-cpp); the last one is Aptos
    python3 audit/till/shop.py       the Payments tab: one list for the till, links and the website, Aptos and Solana too, 76 checks
    python3 audit/till/stand.py      the reusable code: the screen, the paper, the picture, the amount lent to it, and payments by it, 112 checks
    python3 audit/till/together.py   the till, the paper, the customer's phone and our real server file, all at once
    python3 audit/till/langs.py 0    every screen in seven languages; 0-6 is the screen size
    python3 audit/till/sw_test.py    opens without the internet, updates only at an empty counter
    node audit/t130-till-code-network.mjs    NoN Wallet: the code is scanned, then the network is changed by hand
    node audit/t131-reusable-code.mjs        NoN Wallet: the reusable code, the buyer types the amount or the till lends it
    python3 audit/reusable-page.py           the payment page that a phone camera opens by the reusable code

The logic without a screen is in tests/till.test.mjs and runs before every deploy.
