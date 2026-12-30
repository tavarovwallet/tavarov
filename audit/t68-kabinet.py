"""The shop dashboard and the wallet.

The section "Accept payments on a website (API)" is gone from the wallet.
Whoever already has a dashboard signs in from wallet.tavarov.com/dev: the page
opens the wallet at #dev, the wallet asks for a confirmation, signs exactly the
text the server expects, and goes back with the signature after the hash.

Run: python3 audit/t68-kabinet.py [folder for a picture]
"""
import asyncio, http.server, json, os, re, subprocess, sys, threading
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(ROOT, 'www')
CSP = re.search(r'Content-Security-Policy: (default-src[^\n]+)', open(os.path.join(WWW, '_headers'), encoding='utf8').read()).group(1)
PASS = 'testpassword1'
bad = []


def ok(name, cond, detail=''):
    print(('OK     ' if cond else 'FAILED ') + name + (f'  [{detail}]' if detail and not cond else ''))
    if not cond: bad.append(name)


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=WWW, **k)
    def log_message(s, *a): pass
    def translate_path(s, p):
        q = p.split('?')[0].split('#')[0]
        return os.path.join(WWW, {'/': 'index.html', '/dev': 'dev.html'}.get(q, q.lstrip('/')))
    def end_headers(s):
        if s.path.split('?')[0] in ('/', '/index.html'): s.send_header('Content-Security-Policy', CSP)
        super().end_headers()


def signer(addr, nonce, ts, sig):
    """Who signed the server's own text."""
    js = f'''const E=require({json.dumps(WWW + "/lib/ethers.umd.min.js")});const e=E.ethers||E;
    import({json.dumps(ROOT + "/functions/api/v1/[[path]].js")}).then(m=>console.log(e.utils.verifyMessage(m.loginText({json.dumps(addr)},{json.dumps(nonce)},{ts}),{json.dumps(sig)})))'''
    r = subprocess.run(['node', '-e', js], capture_output=True, text=True)
    return (r.stdout.strip().split('\n') or [''])[-1] or r.stderr[-300:]


async def until(p, js, sec=20):
    # The page's rules forbid eval, so wait_for_function cannot be used here.
    for _ in range(int(sec * 10)):
        try:
            if await p.evaluate(js): return True
        except Exception: pass
        await p.wait_for_timeout(100)
    raise SystemExit('never happened: ' + js)


async def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://localhost:{srv.server_address[1]}'
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        c = await b.new_context(viewport={'width': 414, 'height': 896}, device_scale_factor=2, locale='ru-RU')
        async def route(r):
            u = r.request.url
            if u.startswith(base + '/api/') or not u.startswith((base, 'data:', 'blob:', 'https://wallet.tavarov.com/dev')): return await r.abort()
            if u.startswith('https://wallet.tavarov.com/dev'): return await r.fulfill(status=200, content_type='text/html', body='<title>dashboard</title>')
            await r.continue_()
        await c.route('**/*', route)
        p = await c.new_page(); errs = []; p.on('pageerror', lambda e: errs.append(str(e)))

        await p.goto(base + '/#dev'); await until(p, "typeof renderWalletState === 'function'")
        ok('no wallet yet: the first screen, no question', await p.evaluate("document.getElementById('confirmModal').classList.contains('hidden')"))
        await p.goto(base + '/dev'); await p.goto(base + '/')
        await p.evaluate("chooseRole('seller')"); await p.evaluate('beginGenerate()')
        await until(p, "document.querySelectorAll('#mnemonicGrid .mnemonic-word').length === 12")
        await p.evaluate('finishGenerate()'); await p.fill('#newPass', PASS); await p.fill('#newPass2', PASS); await p.evaluate('void savePassword()')
        await until(p, "flowStage === 'ready'"); await p.wait_for_timeout(1200)
        await p.evaluate("closeBackupSheet()"); me = await p.evaluate('wallet.evm.address')

        for l in ('en', 'es', 'pt', 'tr', 'tg', 'id', 'ru'):
            await p.evaluate(f"setLang('{l}')"); await p.evaluate("setTab('pay')"); await p.wait_for_timeout(250)
            t = await p.evaluate("document.body.innerText")
            ok(f'{l}: a seller sees no API on the Pay tab', not re.search(r'\bAPI\b|webhook|вебхук', t, re.I) and await p.evaluate("!document.getElementById('apiBox')"))
        ok('the seller still has Receive and the till', await p.evaluate("!document.getElementById('hubKassa').classList.contains('hidden')"))
        if len(sys.argv) > 1: await p.screenshot(path=os.path.join(sys.argv[1], 'wallet-pay.png'))

        # The programmers' page: a shop owner is sent to the simple dashboard, the keys wait folded at the end.
        for l, name in (('ru', 'Кабинет магазина'), ('en', 'Shop dashboard')):
            await p.goto('about:blank'); await p.goto(base + '/dev?lang=' + l); await p.wait_for_timeout(300)
            o = p.locator('.owner a'); ok(f'/dev {l}: the first button leads to the simple dashboard', await o.get_attribute('href') == 'https://till.tavarov.com/shop' and (await o.inner_text()).strip() == name)
            ok(f'/dev {l}: no dashboard with keys in sight', not await p.is_visible('#nonLogin') and not re.search(r'cabinet|developer dashboard|Кабинет(?! магазина)|кабинет', await p.evaluate("document.body.innerText")))
        for h in ('#keys', '#cabinet'):
            await p.goto('about:blank'); await p.goto(base + '/dev' + h); await p.wait_for_timeout(300); ok(f'/dev{h} opens the keys', await p.is_visible('#nonLogin'))
        await p.goto('about:blank'); await p.goto(base + '/dev#login=' + '0x' + 'ab' * 20 + '.' + 'n' * 24 + '.1798000000.0x' + 'cd' * 65); await p.wait_for_timeout(900)
        ok('coming back from the wallet opens the keys, an error is in sight, the signature leaves the address', await p.is_visible('#nonLogin') and await p.is_visible('#loginErr') and p.url.endswith('/dev#keys'), p.url)

        async def come():
            await p.goto('about:blank'); await p.goto(base + '/dev'); await p.wait_for_timeout(300); await p.click('nav a[href="#keys"]'); await p.wait_for_timeout(1500); await p.click('#nonLogin')
            await until(p, "typeof renderWalletState === 'function' && flowStage === 'lock'")
            ok('the dashboard page opens the wallet, and the address is clean again', p.url.rstrip('#') == base + '/', p.url)
            ok('locked: nothing is asked yet', await p.evaluate("document.getElementById('confirmModal').classList.contains('hidden')"))
            await p.fill('#unlockPass', PASS); await p.evaluate('void doUnlock()')
            await until(p, "!document.getElementById('confirmModal').classList.contains('hidden')")
        await come(); ok('the question names the dashboard', 'Tavarov Pay' in await p.inner_text('#confirmReason'))
        await p.evaluate('confirmCancel()'); await p.wait_for_timeout(700)
        ok('"no" leaves the person in the wallet', p.url.startswith(base) and await p.evaluate("flowStage") == 'ready')
        await p.evaluate("renderWalletState()"); await p.wait_for_timeout(300)
        ok('and it does not ask again', await p.evaluate("document.getElementById('confirmModal').classList.contains('hidden')"))
        await come(); await p.fill('#confirmPass', PASS); await p.evaluate('void confirmSubmit()')
        await p.wait_for_url('https://wallet.tavarov.com/dev*', timeout=20000)
        m = re.search(r'^https://wallet\.tavarov\.com/dev#login=(0x[0-9a-fA-F]{40})\.([a-z0-9]{24})\.(\d+)\.(0x[0-9a-f]{130})$', p.url)
        ok('back on the dashboard, the signature is after the hash', bool(m), p.url[:80])
        if m: ok('signed by this wallet, exactly the text the server expects', signer(*m.groups()).lower() == me.lower())
        ok('no errors on the page', not errs, ' | '.join(errs[:3]))
        await b.close()
    print(f'\n{len(bad)} failed'); sys.exit(1 if bad else 0)

asyncio.run(main())
