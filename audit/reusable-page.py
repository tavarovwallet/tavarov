"""The reusable code of the till on the payment page (www/pay.html), 1.01.2027.

A phone camera opens the page by a code that is printed once: no amount in it,
no number, no end. The page asks for the amount, makes up the number, and from
there on it is an ordinary invoice, in the address of the page too: a reload or
the way back from a wallet must never open the empty field again, because people
would pay twice.

Run: python3 audit/reusable-page.py [folder for pictures]"""
import asyncio, json, os, re, subprocess, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
bad = []; n = 0
def ok(name, cond, detail=''):
    global n; n += 1
    if not cond: bad.append(name); print('FAILED', name, '|', str(detail)[:500])
TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json'}
EVM = '0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2'; APT = '0x181928ce8f281ba32482613798d9633d902fcde0db09a1cce46cde90b670bd7d'
ALL = ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC', 'aptos:USDT', 'aptos:USDC']
def code(**o): return subprocess.run(['node', '-e', "console.log(require(%s).counterLink(%s))" % (json.dumps(ROOT + '/till/www/core.js'), json.dumps({'to': EVM, 'first': 'bnb:USDT', 'name': 'Кофейня на углу', **o}))], capture_output=True, text=True, check=True).stdout.strip()
IPH = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
MARK = re.compile(r'0x[0-9a-f]{32}0{30}01')
CHAN = 'ABCDEFGH23456723'; SOL = 'GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB'; WITH = ALL + ['solana:USDT', 'solana:USDC']; SID = lambda c: '0x' + c * 16 + '0' * 32
async def main():
    full = code(routes=ALL, apt=APT); one = code(routes=['bnb:USDT'], name='nonwallet')
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); errs = []; asked = []; paid = {}; till = {'a': None, 'n': 0}
        async def route(r):
            m = re.match(r'https://wallet\.tavarov\.com(/[^?#]*)', r.request.url)
            if not m: return await r.abort()
            if m[1] == '/api/status':
                q = dict(re.findall(r'[?&](\w+)=([^&]*)', r.request.url)); asked.append(q); return await r.fulfill(status=200, content_type='application/json', body=json.dumps({'paid': True, 'payer': '0x' + '77' * 20, 'tx': '0x' + 'ab' * 32} if q['h'] in paid else {'paid': False}))
            if m[1] == '/api/stand':
                till['n'] += 1; ok('the question carries only the number of the counter', r.request.url == 'https://wallet.tavarov.com/api/stand?c=' + CHAN and r.request.method == 'GET' and 'referer' not in r.request.headers, r.request.url)
                return await r.abort() if till['a'] == 'down' else await r.fulfill(status=200, content_type='application/json', body=json.dumps(till['a'] or {'empty': True}))
            if m[1].startswith('/api/'): return await r.abort()
            f = os.path.join(ROOT, 'www', m[1].lstrip('/') or 'index.html'); f = f if os.path.isfile(f) else f + '.html'
            if not os.path.isfile(f): return await r.fulfill(status=404, body='')
            await r.fulfill(path=f, content_type=TYPES.get(os.path.splitext(f)[1], 'application/octet-stream'))
        async def page(url, lang='ru-RU', touch=True, w=390, h=844, look='light'):
            c = await b.new_context(viewport={'width': w, 'height': h}, locale=lang, has_touch=touch, is_mobile=touch, color_scheme=look, **({'user_agent': IPH} if touch else {})); await c.route('**/*', route)
            p = await c.new_page(); p.on('pageerror', lambda e: errs.append(url[:70] + ' ' + str(e)[:200])); await p.goto(url); await p.wait_for_timeout(600); return p
        inv = lambda p: p.evaluate("inv&&({m:inv.m,a:inv.a,c:inv.c,net:inv.net,h:inv.h,n:inv.n,o:inv.o,t:inv.t||null})")
        shown = lambda p, s: p.evaluate("s=>{const e=document.querySelector(s);return !!e&&e.offsetParent!==null}", s)

        # 1. The page asks for the amount before anything else
        p = await page(full); ok('it asks for the amount', await shown(p, '#pickInput') and not await shown(p, '#pickSum') and not await shown(p, '#main') and not await shown(p, '#stateCard'))
        ok('it names the shop', await p.inner_text('#pickShop') == 'Кофейня на углу', await p.inner_text('#pickShop')); ok('nothing is asked about a payment yet', not asked, asked); ok('eight more ways below the first', await p.locator('#pickNets button').count() == 8)
        for v in ('', '0', '0.00', 'abc', '1e3', '-5', '12.345', '12345678', '5 000', '5.5.5'):
            await p.fill('#pickInput', v); await p.click('#pickBest'); ok('not an amount: ' + (v or 'nothing'), await inv(p) is None and 'bad' in (await p.get_attribute('#pickAsk', 'class') or '') and await p.evaluate("document.activeElement.id") == 'pickInput')
        ok('after such a try the address is still the reusable code', p.url == full or p.url.split('#')[1] == full.split('#')[1], p.url)
        await p.fill('#pickInput', '7'); ok('typing takes the red away', 'bad' not in (await p.get_attribute('#pickAsk', 'class') or ''))
        if OUT: await p.screenshot(path=OUT + '/page-1.png')
        await p.context.close()

        # 2. The amounts as people type them; another number for every payment
        seen = set()
        for v, a in (('7', '7.00'), ('5,5', '5.50'), ('05.50', '5.50'), ('0.1', '0.10'), (' 12.30 ', '12.30'), ('3.', '3.00'), ('9999999', '9999999.00')):
            p = await page(full); await p.fill('#pickInput', v); await p.click('#pickBest'); await p.wait_for_timeout(200); i = await inv(p); ok('typed ' + v, i and i['a'] == a and i['c'] == 'USDT' and i['net'] == 'bnb' and i['m'] == EVM.lower() and i['n'] == 'Кофейня на углу' and i['t'] is None, i)
            ok('the number is marked and new', MARK.fullmatch(i['h']) and i['h'] not in seen and i['o'] == i['h'][28:34].upper(), i); seen.add(i['h']); ok('the sum is on the screen', a + ' USDT' in (await p.inner_text('#amount')).replace('\xa0', ' ')); await p.context.close()

        # 3. The address is now an ordinary invoice: a reload keeps it, the link can be sent
        p = await page(full); await p.fill('#pickInput', '4.20'); await p.click('#pickNets button:has-text("Base")'); await p.wait_for_timeout(300); i = await inv(p); ok('Base: USDC to the same address', i['net'] == 'base' and i['c'] == 'USDC' and i['m'] == EVM.lower(), i)
        u = p.url; ok('the address of the page is this invoice', '#p=' in u and 'pay=' not in u, u); asked.clear(); await p.reload(); await p.wait_for_timeout(900); j = await inv(p); ok('a reload opens the same invoice', j == i, (i, j)); ok('and it is being watched', asked and asked[-1]['h'] == i['h'] and asked[-1]['a'] == '4.20' and asked[-1]['c'] == 'USDC' and asked[-1]['net'] == 'base', asked[-1:]); ok('the empty field is gone', not await shown(p, '#pickInput'))
        paid[i['h']] = 1; await p.wait_for_timeout(4600); ok('paid', 'ok' in await p.get_attribute('#state', 'class'), await p.inner_text('#state')); ok('no buttons to pay once more', not await shown(p, '#openWallet') and not await shown(p, '#openOther') and not await shown(p, '#pickAgain')); await p.reload(); await p.wait_for_timeout(900); ok('paid after a reload as well', 'ok' in await p.get_attribute('#state', 'class'))
        if OUT: await p.screenshot(path=OUT + '/page-paid.png')
        await p.context.close()

        # 4. Another network: back to the code, the amount stays, the number is a new one
        p = await page(full); await p.fill('#pickInput', '3.30'); await p.click('#pickBest'); await p.wait_for_timeout(300); i = await inv(p); await p.click('#pickAgain'); await p.wait_for_timeout(1200)
        ok('back at the choice with the amount kept', await shown(p, '#pickInput') and await p.input_value('#pickInput') == '3.30' and await inv(p) is None, await p.evaluate('location.href')); await p.click('#pickNets button:has-text("Aptos") >> nth=0'); await p.wait_for_timeout(500); j = await inv(p)
        ok('Aptos: the address of Aptos, a new number', j['net'] == 'aptos' and j['m'] == APT and j['a'] == '3.30' and MARK.fullmatch(j['h']) and j['h'] != i['h'], j); ok('and its wallets', await shown(p, '#aptWallets')); await p.reload(); await p.wait_for_timeout(700); ok('Aptos after a reload', await inv(p) == {**j}, await inv(p)); paid[j['h']] = 1; await p.wait_for_timeout(4600); ok('paid on Aptos', 'ok' in await p.get_attribute('#state', 'class'), await p.inner_text('#state')); await p.context.close()
        # an ordinary code of the till: paid means paid there too
        k = code(routes=ALL, apt=APT, id='0x' + 'c4' * 16 + '0' * 32, cents=1250) if False else subprocess.run(['node', '-e', "const C=require(%s);console.log(C.counterLink({to:%s,apt:%s,routes:C.ROUTES,first:'bnb:USDT',name:'x',cents:1250n,id:'0x'+'c4'.repeat(16)+'0'.repeat(32)}))" % (json.dumps(ROOT + '/till/www/core.js'), json.dumps(EVM), json.dumps(APT))], capture_output=True, text=True, check=True).stdout.strip()
        p = await page(k); ok('an ordinary code shows its sum', not await shown(p, '#pickInput') and '12.50' in await p.inner_text('#pickSum')); await p.click('#pickBest'); await p.wait_for_timeout(300); ok('another network is offered', await shown(p, '#pickAgain')); paid['0x' + 'c4' * 16 + '0' * 32] = 1; await p.wait_for_timeout(4600); ok('and not after it is paid', not await shown(p, '#pickAgain')); await p.context.close()

        # 4a. The till has a sale open: the customer only chooses what to pay with
        live = code(routes=WITH, apt=APT, sol=SOL, c=CHAN); till.update(a={'a': '12.50', 'i': SID('a1'), 'left': 800}, n=0); p = await page(live)
        ok('the amount of the till is there at once', await shown(p, '#pickSum') and '12.50' in await p.inner_text('#pickSum') and not await shown(p, '#pickInput'), await p.inner_text('#pickCard')); ok('ten more ways', await p.locator('#pickNets button').count() == 10, await p.inner_text('#pickNets'))
        if OUT: await p.screenshot(path=OUT + '/page-till.png')
        await p.click('#pickNets button:has-text("Solana") >> nth=0'); await p.wait_for_timeout(500); i = await inv(p); ok('Solana: the address of Solana, the number of the sale', i['net'] == 'solana' and i['m'] == SOL and i['a'] == '12.50' and i['c'] == 'USDT' and i['h'] == SID('a1') and i['o'] == 'A1A1A1' and i['n'] == 'Кофейня на углу' and i['t'] > 1, i)
        ok('and its wallets', await shown(p, '#solWallets') or await shown(p, '#solBox') or 'Solana' in await p.inner_text('#main'), await p.inner_text('#main')); k = till['n']; await p.wait_for_timeout(4500); ok('chosen: nobody asks the till any more', till['n'] == k); till['a'] = {'a': '99.00', 'i': SID('b2')}; await p.reload(); await p.wait_for_timeout(800); ok('a reload keeps the sale', await inv(p) == i, await inv(p)); ok('and it is being watched', asked and asked[-1]['h'] == SID('a1') and asked[-1].get('net') == 'solana', asked[-1:])
        await p.context.close(); till['a'] = {'a': '12.50', 'i': SID('a1')}; p = await page(live); await p.click('#pickBest'); await p.wait_for_timeout(300); await p.click('#pickAgain'); await p.wait_for_timeout(1300); ok('another network: the amount of the till again, not a field', await shown(p, '#pickSum') and '12.50' in await p.inner_text('#pickSum') and not await shown(p, '#pickInput')); await p.click('#pickNets button:has-text("Base")'); await p.wait_for_timeout(300); i = await inv(p); ok('the same sale on another network', i['h'] == SID('a1') and i['net'] == 'base' and i['m'] == EVM.lower(), i); await p.context.close()
        # he is faster than the cashier; the cashier corrects himself; nonsense from the server; the server is down
        till.update(a=None, n=0); p = await page(live); ok('no sale yet: the field as before', await shown(p, '#pickInput') and not await shown(p, '#pickSum')); await p.fill('#pickInput', '3'); till['a'] = {'a': '7.00', 'i': SID('c3')}; await p.wait_for_timeout(2600); ok('the amount comes by itself', await shown(p, '#pickSum') and '7.00' in await p.inner_text('#pickSum') and not await shown(p, '#pickInput'))
        till['a'] = {'a': '8.00', 'i': SID('d4')}; await p.wait_for_timeout(2600); ok('and follows the cashier', '8.00' in await p.inner_text('#pickSum'), await p.inner_text('#pickSum')); till['a'] = None; await p.wait_for_timeout(2600); ok('it does not vanish under his finger', '8.00' in await p.inner_text('#pickSum')); await p.click('#pickBest'); await p.wait_for_timeout(300); i = await inv(p); ok('the sum and the number belong together', i['a'] == '8.00' and i['h'] == SID('d4'), i); await p.context.close()
        for what in ({'a': '1e3', 'i': SID('e5')}, {'a': '0.00', 'i': SID('e5')}, {'a': '5', 'i': SID('e5')}, {'a': '5.00'}, {'a': '5.00', 'i': '0x' + 'e5' * 32}, {'a': '5.00', 'i': '<img>'}, {'a': ['5.00'], 'i': [SID('e5')]}, 'down', []):
            till['a'] = what; p = await page(live); ok('not taken: ' + json.dumps(what), await shown(p, '#pickInput') and not await shown(p, '#pickSum')); await p.fill('#pickInput', '2'); await p.click('#pickBest'); await p.wait_for_timeout(150); i = await inv(p); ok('and he can still type it himself', i and i['a'] == '2.00' and MARK.fullmatch(i['h']), i); await p.context.close()
        till['a'] = {'a': '5.00', 'i': SID('f6')}
        for who, js, first in (('Phantom', "window.phantom={solana:{connect(){}}};window.ethereum={request:async()=>'0x1'}", 'Solana'), ('Solflare', "window.solflare={connect(){}}", 'Solana'), ('MetaMask on Base', "window.ethereum={request:async()=>'0x2105'}", 'Base')):
            c = await b.new_context(viewport={'width': 390, 'height': 844}, locale='en-US'); await c.route('**/*', route); await c.add_init_script(js); p = await c.new_page(); await p.goto(live); await p.wait_for_timeout(700); t = await p.inner_text('#pickNets button >> nth=0'); ok('opened inside ' + who + ': its network is first', first in t, t); await c.close()
        till.update(a=None, n=0); p = await page(full); await p.wait_for_timeout(2500); ok('a code without the number of a counter asks nobody', till['n'] == 0); await p.context.close()

        # 5. One way to pay, a fixed amount, a computer, six languages
        p = await page(one); ok('one way: the amount and one button', await shown(p, '#pickInput') and not await shown(p, '#pickOther') and await p.locator('#pickNets button').count() == 0); await p.fill('#pickInput', '2'); await p.press('#pickInput', 'Enter'); await p.wait_for_timeout(200); i = await inv(p); ok('Enter is enough', i and i['a'] == '2.00', i); await p.context.close()
        p = await page(full.replace('&w=', '&amt=2.00&w=')); ok('a fixed amount is shown, not asked', not await shown(p, '#pickInput') and '2.00' in await p.inner_text('#pickSum')); await p.click('#pickBest'); await p.wait_for_timeout(200); i = await inv(p); ok('and gets a number of its own', i['a'] == '2.00' and MARK.fullmatch(i['h']), i); await p.context.close()
        p = await page(full, touch=False, w=1280, h=800); ok('on a computer the cursor is already in the field', await p.evaluate("document.activeElement.id") == 'pickInput'); await p.keyboard.type('6.40'); await p.keyboard.press('Enter'); await p.wait_for_timeout(400); i = await inv(p); ok('the code for the phone is there', i['a'] == '6.40' and await p.evaluate("!!document.querySelector('#qr canvas,#qr img')")); await p.context.close()
        for l in ('en', 'es', 'tr', 'pt', 'id', 'ru'):
            for w in (320, 390):
                p = await page(full, lang=l, w=w, h=700); t = await p.inner_text('#pickCard'); wide = await p.evaluate("document.documentElement.scrollWidth-innerWidth"); ok('%s %d: words, nothing sticks out' % (l, w), wide <= 0 and 'pickOwn' not in t and 'tillOwn' not in t and (l == 'ru' or not re.search('[а-яё]', t.replace('Кофейня на углу', ''), re.I)), (wide, t[:200]))
                if OUT and w == 320: await p.screenshot(path=OUT + '/page-%s.png' % l)
                await p.context.close()

        # 6. Not everything without a number is a reusable code
        for why, u in (('no ways', re.sub(r'&w=\d+', '&w=0', full)), ('a way nobody knows', re.sub(r'&w=\d+', '&w=1023', full)), ('no address', full.replace(re.search('0x[0-9A-F]{40}', full)[0], '0x12')), ('Aptos first', full.replace('net=bnb', 'net=aptos')), ('a strange amount', full.replace('&w=', '&amt=2,5&w=')), ('zero', full.replace('&w=', '&amt=0.00&w=')), ('a number without an end', full.replace('&w=', '&amt=2.00&inv=0x' + 'ab' * 32 + '&w=')), ('an end without a number', full + '&t=tmz1ab')):
            p = await page(u); ok('refused: ' + why, await shown(p, '#err') and not await shown(p, '#pickCard'), u); await p.context.close()
        p = await page(one.replace('nonwallet', '%253Cimg%2520src%253Dx%2520onerror%253Dalert(1)%253E')); ok('the name is only text', '<img' in await p.inner_text('#pickShop') and not await p.query_selector('#pickShop img')); await p.context.close()
        ok('no errors on any page', not errs, errs[:4]); await b.close()
    print(f'{n} checks, {len(bad)} failed'); sys.exit(1 if bad else 0)
asyncio.run(main())
