#!/usr/bin/env python3
"""The printed card with a reusable code (till/www/lib/card.js and its copy
www/card.js): every line stays inside the card and apart from the others in all
languages, with and without a shop's name; the sticker page prints one sheet on
any paper; the code on the sheet, on the ribbon of a receipt printer and in the
saved picture is the code of the link.

Run: python3 audit/card.py [folder for pictures]"""
import asyncio, base64, functools, glob, http.server, json, os, subprocess, sys, tempfile, threading, urllib.parse
import cv2, numpy as np, zxingcpp
from playwright.async_api import async_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www'); OUT = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
A = '0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2'; N = [0, 0]
def ok(cond, name, more=''):
    N[0] += 1
    if not cond: N[1] += 1; print('FAILED', name, '|', str(more)[:300])
def read(img):
    got = zxingcpp.read_barcodes(img); return got[0].text if got else ''
png = lambda b: cv2.imdecode(np.frombuffer(b, np.uint8), 1)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8833), functools.partial(H, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
# the boxes of all the texts and of the white field, in the units of the card
BOXES = """svg => { const r = []; for (const e of svg.querySelectorAll('text,rect,path')){ const b = e.getBBox(), m = e.transform.baseVal.consolidate(), k = m ? m.matrix.a : 1;
  if (e.tagName === 'text') r.push(['text', e.textContent, b.x, b.y + b.height * .2, b.width, b.height * .6]); else if (e.tagName === 'rect' && b.width > 500 && b.width < 1000) r.push(['field', '', b.x, b.y, b.width, b.height]); else if (e.tagName === 'path' && b.width * k > 500) r.push(['code', '', b.x * k + m.matrix.e, b.y * k + m.matrix.f, b.width * k, b.height * k]); }
  return [svg.viewBox.baseVal.height, r]; }"""
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); p = await b.new_page(viewport={'width':1000, 'height':1200}); errs = []; p.on('pageerror', lambda e: errs.append(str(e)))
        await p.goto('http://127.0.0.1:8833/sticker.html?m=' + A); await p.wait_for_timeout(400)
        langs = await p.evaluate('Object.keys(LANGS)'); names = ['', 'Кофейня на углу', 'Пекарня «Хлеб и соль» на Большой Садовой улице, дом 12, вход 3', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW']
        nets = ['BNB Chain', 'BNB Chain, Ethereum, Base, Solana', 'BNB Chain, Ethereum, Base, X Layer, Aptos', 'BNB Chain, Ethereum, Base, X Layer, Solana, Aptos']
        for l in langs:
            for brand in ('pay', 'non'):
                for name in names:
                    for till in ('', '12'):
                        for net in nets:
                            for plain in (False, True):
                                h, r = await p.evaluate("""async ([l, brand, name, till, nets, plain]) => { link = 'https://wallet.tavarov.com/pay#t=' + 'x'.repeat(110); const c = CAP[l], o = { code:dots(link), title:c[0], say:c[1], en: CAP.en[1], name, till: till && c[2] + ' ' + till, nets, brand, plain };
                                  await Card.ready(o); const s = Card.svg(o); s.style.cssText = 'position:fixed;left:0;top:0;width:1000px'; document.body.append(s); const r = (""" + BOXES + """)(s); s.remove(); return r; }""", [l, brand, name, till, net, plain])
                                who = f'{l} {brand} {name[:12]!r} {till} {net.count(",") + 1} {"ribbon" if plain else "sheet"}'
                                out = [x for x in r if x[2] < 82 or x[2] + x[4] > 918 or x[3] < 0 or x[3] + x[5] > h]; ok(not out, 'inside the card: ' + who, out)
                                t = [x for x in r if x[0] != 'code' or plain]; hit = [(x[1], y[1]) for i, x in enumerate(t) for y in t[i + 1:] if x[2] + x[4] > y[2] + 1 and y[2] + y[4] > x[2] + 1 and x[3] + x[5] > y[3] + 1 and y[3] + y[5] > x[3] + 1]; ok(not hit, 'nothing on top of anything: ' + who, hit)
        for l, name, k in (('ru', 'Кофейня на углу', '2'), ('en', '', '1'), ('tg', 'Пекарня «Хлеб и соль» на Большой Садовой улице, дом 12, вход 3', '99')):
            c = await b.new_context(viewport={'width':390, 'height':844}, locale='en-US', accept_downloads=True); q = await c.new_page(); q.on('pageerror', lambda e: errs.append(str(e)))
            await q.goto('http://127.0.0.1:8833/sticker.html?' + urllib.parse.urlencode({'m':A, 'n':name, 'k':k, 'lang':l})); await q.wait_for_timeout(500); link = await q.evaluate('link')
            want = json.loads(base64.urlsafe_b64decode(link.split('#t=')[1] + '===')); ok(want == {'m':A, 'k':int(k), 'n':name, 'net':'bnb'}, 'what is in the code', want)
            ok(read(png(await q.screenshot())) == link, 'the code on the screen, ' + l); ok(await q.evaluate('document.documentElement.lang') == l and await q.evaluate('document.documentElement.scrollWidth') <= 390, 'the page speaks ' + l)
            for fmt in ({'format':'A4'}, {'format':'A5'}, {'format':'A6'}, {'format':'Letter'}, {'format':'A4', 'landscape':True}, {'width':'80mm', 'height':'297mm'}, {'width':'58mm', 'height':'297mm'}):
                f = os.path.join(OUT, 'paper'); [os.remove(x) for x in glob.glob(f + '*.png')]; await q.pdf(path=f + '.pdf', **fmt); subprocess.run(['pdftoppm', '-r', '200', '-png', f + '.pdf', f], check=True, stderr=subprocess.DEVNULL); pages = sorted(glob.glob(f + '*.png'))
                ok(len(pages) == 1, 'one sheet', (fmt, len(pages))); ok(read(cv2.imread(pages[0])) == link, 'the code on paper', (l, fmt))
            async with q.expect_download() as d: await q.click('#picture')
            d = await d.value; im = cv2.imread(str(await d.path())); ok(d.suggested_filename == 'non-wallet-qr.png' and im.shape[:2] == (3507, 2480), 'the picture is an A4 sheet', im.shape); ok(read(im) == link and read(cv2.resize(im, None, fx=.12, fy=.12, interpolation=cv2.INTER_AREA)) == link, 'the code in the picture, also eight times smaller'); ok(os.path.getsize(await d.path()) < 900000, 'the picture is not heavy', os.path.getsize(await d.path()))
            cv2.imwrite(os.path.join(OUT, f'card-{l}.png'), cv2.resize(im, None, fx=.3, fy=.3, interpolation=cv2.INTER_AREA)); await c.close()
        c = await b.new_context(locale='ru-RU'); q = await c.new_page(); await q.goto('http://127.0.0.1:8833/sticker.html?net=bnbTestnet&m=' + A); await q.wait_for_timeout(400); t = await q.evaluate("document.querySelector('svg.sheet').textContent"); ok('TEST' in t and 'USDT' not in t and 'тестовой' in t and await q.is_visible('#testnetWarn'), 'a sticker of the test network says so', t); await c.close()
        ok(not errs, 'no errors on the page', errs); await b.close(); print(N[0], 'checks,', N[1], 'failed'); sys.exit(1 if N[1] else 0)
asyncio.run(main())
