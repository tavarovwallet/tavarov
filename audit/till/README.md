# The shop's till in a real browser

Python and Playwright, a make-believe network, nothing goes outside.

    python3 audit/till/flows.py      a shop's day: twelve situations, 73 checks (needs opencv, numpy, zxing-cpp)
    python3 audit/till/langs.py 0    every screen in seven languages; 0-6 is the screen size
    python3 audit/till/sw_test.py    opens without the internet, updates only at an empty counter

The logic without a screen is in tests/till.test.mjs and runs before every deploy.
