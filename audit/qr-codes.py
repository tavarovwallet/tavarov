"""Every payment code we draw, wherever we draw it (31.12.2026).

On 30 December the new till drew a code that the NoN Wallet on people's phones
could not read: the whole link landed in the field for the address. The codes on
the payment links were readable, but so dense that the app caught them every
other time. So this walks through all the places, takes the code from the
running page and asks three readers: the scanner of NoN Wallet 1.1.0 word for
word (tests/released-scanner.cjs), today's wallet, and the payment page that a
phone camera opens. Nothing leaves the computer.

Run: python3 audit/qr-codes.py [folder for pictures]"""
import asyncio, json, os, re, subprocess, sys
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
bad = []; n = 0
def ok(name, cond, detail=''):
    global n; n += 1
    if not cond: bad.append(name); print('FAILED', name, '|', str(detail)[:400])
# The pages run under their real addresses, but every file comes from this folder.
SITES = {'https://tavarov.com': 'site', 'https://wallet.tavarov.com': 'www', 'https://till.tavarov.com': 'till/www'}; WALLET = 'https://wallet.tavarov.com'
TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json'}
async def local(r):
    m = re.match(r'(https://[^/]+)(/[^?#]*)', r.request.url)
    if not m or m[1] not in SITES or '/api/' in m[2]: return await r.abort()
    f = os.path.join(ROOT, SITES[m[1]], m[2].lstrip('/') or 'index.html'); f = f if os.path.isfile(f) else f + '.html'
    if not os.path.isfile(f): return await r.fulfill(status=404, body='')
    await r.fulfill(path=f, content_type=TYPES.get(os.path.splitext(f)[1], 'application/octet-stream'))
EVM = '0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2'; SOL = '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV'; APT = '0x' + '5a' * 32
to = lambda net: SOL if net == 'solana' else APT if net == 'aptos' else EVM
coin = lambda net: 'USDC' if net == 'base' else 'USDT'
# Remembers what was asked to be drawn; the grid size comes from the library itself.
HOOK = """window.__qr=[];{let Q;Object.defineProperty(window,'QRCode',{configurable:true,get:()=>Q,set(v){const W=function(el,o){const q=new v(el,o);try{window.__qr.push([typeof o==='string'?o:o.text,q._oQRCode.getModuleCount()])}catch(e){}return q};W.CorrectLevel=v.CorrectLevel;W.prototype=v.prototype;Q=W}})}"""
def old_reader(texts):
    js = "const S=require(%s);console.log(JSON.stringify(%s.map(t=>S(t))))" % (json.dumps(ROOT + '/tests/released-scanner.cjs'), json.dumps(texts))
    return json.loads(subprocess.run(['node', '-e', js], capture_output=True, text=True, check=True).stdout)
def node(js): return json.loads(subprocess.run(['node', '--input-type=module', '-e', js], capture_output=True, text=True, check=True, cwd=ROOT).stdout)
async def main():
    codes = []                                                        # where, code, grid, what it has to say
    async with async_playwright() as pw:
        b = await pw.chromium.launch(); errs = []
        async def ctx(w=1200, h=900, lang='ru-RU', touch=False, ua=None):
            c = await b.new_context(viewport={'width': w, 'height': h}, locale=lang, has_touch=touch, is_mobile=touch, **({'user_agent': ua} if ua else {})); await c.add_init_script(HOOK)
            await c.route('**/*', local); return c
        async def page(url, wait=700, **k):
            c = await ctx(**k); p = await c.new_page(); p.on('pageerror', lambda e: errs.append(url[:60] + ' ' + str(e)[:200])); await p.goto(url); await p.wait_for_timeout(wait); return p
        async def last(p): return (await p.evaluate('window.__qr') or [[None, 0]])[-1]
        say = lambda net, **k: {'m': to(net), 'net': net, 'cur': coin(net), 'amt': '12.50', **k}

        # 1. tavarov.com/pay
        for net in ('bnb', 'eth', 'base', 'solana', 'xlayer', 'aptos'):
            p = await page('https://tavarov.com/pay', 500); await p.fill('#amount', '12.50'); await p.select_option('#network', net); await p.fill('#address', to(net)); await p.click('#entry .go'); await p.wait_for_timeout(300)
            link = await p.input_value('#link'); codes.append(('tavarov.com/pay ' + net, *await last(p), say(net, link=link))); await p.context.close()
        # 2. The payment page, opened on a computer from a shop: a long name, an order, goods, the way back
        full = {}
        for net in ('bnb', 'eth', 'base', 'solana', 'xlayer', 'aptos', 'bnbTestnet'):
            o = {'m': to(net), 'a': '12.50', 'c': coin(net), 'h': '0x' + 'c4' * 32, 'net': net, 'o': 'WC-10457', 'n': 'Кофейня «Угол & Ко» 100% + выпечка', 'i': 'Капучино × 2', 'r': 'https://shop.example/order/10457?key=wc_order_abc', 't': 1999999999, 'api': 1}
            full[net] = await (await page('about:blank', 0)).evaluate("([b,o])=>b+'/pay#p='+btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'')", [WALLET, o])
            p = await page(full[net], 900); codes.append(('payment page ' + net, *await last(p), say(net, h=o['h'], name='Кофейня', api='1')))
            if OUT and net == 'bnb': await p.screenshot(path=OUT + '/pay-computer.png')
            await p.context.close()
        o = {**o, 'm': EVM, 'net': 'bnb', 'c': 'USDT', 'n': 'Corner Coffee', 'i': ''}; p = await page(await (await page('about:blank', 0)).evaluate("([b,o])=>b+'/pay#p='+btoa(JSON.stringify(o)).replace(/=+$/,'')", [WALLET, o]), 900); codes.append(('payment page, a short name', *await last(p), say('bnb', h=o['h'], name='Corner Coffee', order='WC-10457', api='1'))); await p.context.close()
        # 3. wallet.tavarov.com/invoice: the seller draws an invoice by hand
        for net in ('bnb', 'eth', 'base', 'solana'):
            p = await page(WALLET + '/invoice', 500)
            await p.evaluate("([net,to,cur])=>{const g=i=>document.getElementById(i);g('net').value=net;g('net').dispatchEvent(new Event('change'));g('wallet').value=to;g('amount').value='12.50';g('cur').value=cur;g('cur').dispatchEvent(new Event('change'));g('makeBtn').click()}", [net, to(net), coin(net)]); await p.wait_for_timeout(600)
            codes.append(('invoice page ' + net, *await last(p), say(net))); await p.context.close()
        # 4. The seller's own till inside NoN Wallet
        c = await ctx(414, 896); w = await c.new_page(); w.on('pageerror', lambda e: errs.append('wallet ' + str(e)[:200])); await w.goto(WALLET + '/')
        async def until(js):
            for _ in range(250):
                try:
                    if await w.evaluate(js): return
                except Exception: pass
                await w.wait_for_timeout(100)
            raise SystemExit('never happened: ' + js)
        await until("typeof renderWalletState==='function'"); await w.evaluate("chooseRole('seller')"); await w.evaluate('beginGenerate()'); await until("document.querySelectorAll('#mnemonicGrid .mnemonic-word').length===12")
        await w.evaluate('finishGenerate()'); await w.fill('#newPass', 'testpassword1'); await w.fill('#newPass2', 'testpassword1'); await w.evaluate('void savePassword()'); await until("flowStage==='ready'"); await w.wait_for_timeout(900); await w.evaluate('closeBackupSheet()')
        mine = await w.evaluate("({evm:wallet.evm.address,solana:wallet.solana.address,aptos:wallet.aptos.address})")
        await w.evaluate("saveShopName('Кофейня на углу')")
        for net in ('bnb', 'eth', 'base', 'solana', 'xlayer', 'aptos'):
            await w.evaluate("n=>switchNetwork(n)", net); await w.evaluate("()=>{window.__qr=[];tab='pay';setPayMode('kassa')}"); await w.wait_for_timeout(500)
            await w.evaluate("([a,cur])=>{getBalances=async()=>({native:'1',USDT:'0',USDC:'0',TVR:'0'});const g=i=>document.getElementById(i);g('kassaAmount').value=a;g('kassaCurrency').value=cur;createTicket().catch(e=>{window.lastErr=String(e)})}", ['12.50', coin(net)]); await w.wait_for_timeout(1500)
            q = await last(w); codes.append(('till in the wallet ' + net, *q, {**say(net), 'm': mine.get(net, mine['evm']), 'name': 'Кофейня'}))
            if q[0] is None: print('  no code:', net, await w.evaluate("(window.lastErr||'')+' '+document.getElementById('kassaCurrency').value"))
            await w.evaluate('cancelTicket()')
        # 5. The Telegram bot's picture, 6. the web till
        for net in ('bnb', 'eth', 'base', 'solana', 'aptos'):
            url = full[net] + '&lang=ru'; t = node("import{codeOf}from'./functions/api/_tg.js';console.log(JSON.stringify(codeOf(%s)))" % json.dumps(url)); codes.append(('Telegram bot ' + net, t, 0, say(net, h='0x' + 'c4' * 32, name='Кофейня', api='1')))
        # The web till draws its own way (pieces of the line in the cheapest alphabet), so the code and its grid come from the screen itself
        import cv2, numpy as np, zxingcpp
        for where, cfg in (('web till', {}), ('web till with Aptos', {'apt': APT, 'routes': ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC', 'aptos:USDT', 'aptos:USDC']}),
                           ('web till with Aptos and Solana', {'apt': APT, 'sol': SOL, 'routes': ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC', 'aptos:USDT', 'aptos:USDC', 'solana:USDT', 'solana:USDC']})):
            c = await ctx(); p = await c.new_page(); p.on('pageerror', lambda e: errs.append('till ' + str(e)[:200])); cfg = {'address': EVM, 'shop': 'Кофейня на углу', 'cur': '', 'goods': [], 'sound': True, 'routes': ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC'], **cfg}
            await c.add_init_script("localStorage.setItem('tavarov.pay.cfg.v1',%s)" % json.dumps(json.dumps(cfg))); await p.goto('https://till.tavarov.com/'); await p.wait_for_timeout(500)
            for k in ('1', '2', '.', '5', 'Enter'): await p.keyboard.press(k)
            await p.wait_for_timeout(300); size = await p.evaluate("document.querySelector('.code').viewBox.baseVal.width-6"); got = zxingcpp.read_barcodes(cv2.imdecode(np.frombuffer(await p.screenshot(), np.uint8), 1)); codes.append((where, got[0].text if got else None, size, say('bnb', name='' if 'Solana' in where else 'Кофейня', till=1)))       # with two more addresses there is no room left for a Russian name
            if OUT: await p.screenshot(path=OUT + '/' + where.replace(' ', '-') + '.png')
            await c.close()

        for c in codes:
            if 'aptos' in c[0] and 'name' in c[3] and not c[3].get('till'): c[3]['name'] = 'Коф'                    # an Aptos address is 24 characters longer: of a Russian name only the beginning fits
        # The readers
        grid = await page(WALLET + '/pay.html', 300); old = old_reader([c[1] or '' for c in codes]); await w.evaluate("()=>{switchNetwork('bnb')}")
        for (where, text, size, want), o in zip(codes, old):
            ok(where + ': a code is there', bool(text), text)
            if not text: continue
            size = size or await grid.evaluate("t=>{const q=new QRCode(document.createElement('div'),{text:t,width:64,height:64,correctLevel:QRCode.CorrectLevel.L});return q._oQRCode.getModuleCount()}", text)
            ok(where + ': sparse enough for the scanner in the app', size <= 57, (size, len(text)))
            low = lambda x: (x or '').lower() if (x or '')[:2] == '0x' else x or ''
            good = lambda r: r and low(r.get('m') or r.get('to')) == low(want['m']) and r.get('net') == want['net'] and r.get('cur') == want['cur'] and float(r.get('amt') or 0) == 12.5 and re.fullmatch(r'0x[0-9a-f]{64}', low(r.get('inv'))) and ('h' not in want or low(r['inv']) == want['h']) and (r.get('name') or '').startswith(want.get('name', ''))
            ok(where + ': read by NoN Wallet 1.1.0', good(o), o)
            now = await w.evaluate('t=>parsePayLink(t)', text)
            if want.get('till'):          # the wallet itself picks where to pay from
                ok(where + ': every way is known', len(now.get('ways') or []) == (11 if 'Solana' in where else 9 if 'Aptos' in where else 7), now); now = {**now, 'net': want['net'], 'cur': want['cur']}
            ok(where + ': read by the wallet of today', good(now), now)
            # A phone camera opens the page: the same money to the same shop
            ph = await page(text, 900, w=390, h=844, touch=True, ua='Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1')
            if want.get('till'): ok(where + ': the page lets the customer choose', await ph.is_visible('#pickCard') and '12.50' in await ph.inner_text('#pickSum') and ('Aptos' in await ph.inner_text('#pickNets')) == ('Aptos' in where))
            if want.get('till') and 'Aptos' in where:
                await ph.click('#pickNets button:has-text("Aptos") >> nth=0'); await ph.wait_for_timeout(500); g = await ph.evaluate("[inv.m,inv.net,inv.c,inv.a,inv.h,!document.getElementById('aptWallets').classList.contains('hidden')]"); ok(where + ': Aptos on the page: the address of Aptos and its wallets', g[0] == APT and g[1] == 'aptos' and g[2] in ('USDT', 'USDC') and g[3] == '12.50' and g[5], g)
                if OUT: await ph.screenshot(path=OUT + '/pay-aptos.png')
                if 'Solana' in where:
                    await ph.click('#pickAgain'); await ph.wait_for_timeout(900); await ph.click('#pickNets button:has-text("Solana") >> nth=0'); await ph.wait_for_timeout(500); g = await ph.evaluate("[inv.m,inv.net,inv.c,inv.a]"); ok(where + ': Solana on the page: the address of Solana', g[0] == SOL and g[1] == 'solana' and g[2] in ('USDT', 'USDC') and g[3] == '12.50', g)
            if not want.get('till'):
                g = await ph.evaluate("({m:inv&&inv.m,net:inv&&inv.net,c:inv&&inv.c,a:inv&&inv.a,h:inv&&inv.h,api:inv&&inv.api,t:inv&&inv.t,amount:document.getElementById('amount').textContent,shop:document.getElementById('shop').textContent,order:document.getElementById('order').textContent,item:document.getElementById('item').textContent,err:!document.getElementById('err').classList.contains('hidden'),sheet:!document.getElementById('wSheet').classList.contains('hidden')})")
                ok(where + ': the payment page takes it', not g['err'] and (g['m'] or '').lower() == want['m'].lower() and g['net'] == want['net'] and g['c'] == want['cur'] and float(g['a'] or 0) == 12.5 and want['cur'] in g['amount'] and ('h' not in want or g['h'] == want['h']) and (g['t'] or 0) > 1.7e9, (text, g))
                if 'name' in want: ok(where + ': the shop is named', want['name'] in g['shop'], g['shop'])
                if 'api' in want: ok(where + ': the hurry-up to the shop is kept', str(g['api']) == want['api'], g)
                if 'order' in want: ok(where + ': the order is kept', g['order'] == want['order'], g['order'])
                if want['net'] not in ('aptos', 'solana'): ok(where + ': the choice of wallets opens by itself', g['sheet'])
                if OUT and where == 'payment page bnb': await ph.screenshot(path=OUT + '/pay-phone.png')
            await ph.context.close()
        # The link for copying is still the whole one, with the way back to the shop
        ok('the link for copying is the whole one', all('#p=' in c[3]['link'] for c in codes if 'link' in c[3]))
        p = await page(full['bnb'], 500); ok('and it still brings the customer back to the shop', await p.evaluate("inv.r") == 'https://shop.example/order/10457?key=wc_order_abc'); await p.context.close()
        # A code that is not a payment: the wallet says so in words, the text never lands in the field for the address
        async def scan(t):
            await w.evaluate("()=>{switchNetwork('bnb');tab='pay';setPayMode('send')}"); await w.evaluate('t=>applyScannedPayment(t)', t); await w.wait_for_timeout(250)
            return await w.evaluate("()=>{const b=document.getElementById('scanIntentBox');return {to:document.getElementById('sendTo').value,shown:!b.classList.contains('hidden'),text:b.textContent,button:!!b.querySelector('button')}}")
        for l in ('en', 'es', 'pt', 'tr', 'tg', 'id', 'ru'):
            await w.evaluate("l=>setLang(l)", l)
            g = await scan('https://bscscan.com/tx/0x' + 'ab' * 32); ok(l + ': a link to another site is named and not opened', g['to'] == '' and g['shown'] and 'bscscan.com' in g['text'] and not g['button'], g)
            g = await scan(WALLET + '/pay#z=something-new'); ok(l + ': our payment page is offered', g['to'] == '' and g['shown'] and g['button'] and len(g['text']) > 60, g)
        if OUT: await w.screenshot(path=OUT + '/not-understood.png')
        for t in ('wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn', 'bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq?amount=0.01', 'javascript:alert(1)'):
            g = await scan(t); ok('no address inside: ' + t[:12], g['to'] == '' and g['shown'] and not g['button'], g)
        g = await scan(EVM); ok('a plain address still goes into the field', g['to'] == EVM, g); g = await scan('nonwallet'); ok('and a NoN name', g['to'] == 'nonwallet', g)
        g = await scan(WALLET + '/d/nonwallet?net=bnb'); ok('and the name from a page for tips', g['to'] == 'nonwallet', g)
        g = await scan(codes[0][1]); ok('after that a good code works again', g['to'].lower() == EVM.lower(), g)
        # Rubbish in a short code is not an invoice
        base = 'tavarov:pay?m=' + EVM + '&net=bnb&cur=USDT&amt=12.50&inv=0x' + 'ab' * 32
        for why, line in (('no address', base.replace(EVM, '0x12')), ('another network', base.replace('net=bnb', 'net=tron')), ('a comma in the sum', base.replace('12.50', '12,50')), ('zero', base.replace('12.50', '0')), ('no number of the invoice', base[:-4]), ('a broken sign', base + '&name=%E0%A4%A'), ('a Solana address in Ethereum', base.replace(EVM, SOL).replace('bnb', 'eth'))):
            p = await page(WALLET + '/pay#pay=' + line, 400); ok('refused: ' + why, await p.is_visible('#err'), await p.evaluate('JSON.stringify(inv)')); await p.context.close()
        p = await page(WALLET + '/pay#pay=' + base + '&name=' + '%253Cimg%2520src%253Dx%2520onerror%253Dalert(1)%253E', 400); ok('a name is only text', '<img' in await p.inner_text('#shop') and not await p.query_selector('#shop img')); await p.context.close()
        # The reusable code of the web till: printed once, no amount in it. Old apps read whose it is and leave the amount to the buyer
        for where, cfg, ways in (('reusable code', {}, 7), ('reusable code with Aptos', {'apt': APT, 'routes': ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC', 'aptos:USDT', 'aptos:USDC']}, 9)):
            c = await ctx(); p = await c.new_page(); p.on('pageerror', lambda e: errs.append('till ' + str(e)[:200])); cfg = {'address': EVM, 'shop': 'Кофейня на углу', 'cur': '', 'goods': [], 'sound': True, 'routes': ['bnb:USDT', 'bnb:USDC', 'eth:USDT', 'eth:USDC', 'base:USDC', 'xlayer:USDT', 'xlayer:USDC'], **cfg}
            await c.add_init_script("localStorage.setItem('tavarov.pay.cfg.v1',%s)" % json.dumps(json.dumps(cfg))); await p.goto('https://till.tavarov.com/'); await p.wait_for_timeout(400); await p.click('.pad>.plain'); await p.wait_for_timeout(300)
            size = await p.evaluate("document.querySelector('.code').viewBox.baseVal.width-6"); got = zxingcpp.read_barcodes(cv2.imdecode(np.frombuffer(await p.screenshot(), np.uint8), 1)); text = got[0].text if got else ''; ok(where + ': a code is there, sparse enough', text and size <= 57, (size, text)); print(f'{where:28} {len(text):4} characters, {size:.0f} dots')
            o = old_reader([text])[0]; ok(where + ': read by NoN Wallet 1.1.0', o and o['m'].lower() == EVM.lower() and o['net'] == 'bnb' and o['cur'] == 'USDT' and not o['amt'] and not o['inv'] and o['name'] == 'Кофейня на углу', o)
            now = await w.evaluate('t=>parsePayLink(t)', text); ok(where + ': read by the wallet of today', now['open'] and len(now['ways']) == ways and not now['amt'] and now['name'] == 'Кофейня на углу', now)
            ph = await page(text, 900, w=390, h=844, touch=True); ok(where + ': the page asks for the amount', await ph.is_visible('#pickInput') and await ph.inner_text('#pickShop') == 'Кофейня на углу' and not await ph.is_visible('#err')); await ph.context.close(); await c.close()
        ok('no errors on any page', not errs, errs[:4]); await b.close()
    for where, text, size, want in codes: print(f'{where:28} {len(text or ""):4} characters')
    print(f'\n{n} checks, {len(bad)} failed'); sys.exit(1 if bad else 0)
asyncio.run(main())
