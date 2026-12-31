import os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from harness import *
import shutil,re
# a copy with the real headers, on localhost (a service worker is allowed there)
R='/tmp/tillcopy'; shutil.rmtree(R,ignore_errors=True); shutil.copytree(ROOT,R)
HEAD=dict(l.strip().split(': ',1) for l in open(R+'/_headers').read().split('\n')[1:] if ': ' in l)
up=[True]
class HH(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def end_headers(self):
        for k,v in HEAD.items():
            if k!='Strict-Transport-Security': self.send_header(k,v)
        super().end_headers()
    def do_GET(self):
        if not up[0]: self.connection.close(); return
        super().do_GET()
async def main():
    s=socketserver.ThreadingTCPServer(('127.0.0.1',8814),functools.partial(HH,directory=R)); threading.Thread(target=s.serve_forever,daemon=True).start()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(); ch=Chain(); c=await b.new_context(viewport={'width':1366,'height':768},locale='en-US'); p=await c.new_page(); errs=[]
        p.on('console',lambda m:errs.append(m.text) if m.type in('error','warning') else None); p.on('pageerror',lambda e:errs.append(str(e)))
        async def r(route):
            if 'localhost:8814' in route.request.url: return await route.continue_()
            await ch.route(route)
        await c.route('**/*',r)
        await c.add_init_script(f"if(!localStorage.getItem('tavarov.pay.cfg.v1'))localStorage.setItem('tavarov.pay.cfg.v1',{json.dumps(json.dumps(CFG))})")
        await p.goto('http://localhost:8814/'); await p.wait_for_timeout(2500); print('worker',await p.evaluate("navigator.serviceWorker.controller&&navigator.serviceWorker.controller.scriptURL"),'caches',await p.evaluate('caches.keys()'),'errors',errs)
        up[0]=False; await p.reload(); await p.wait_for_timeout(900); print('site down, page opens:',await p.evaluate("document.body.dataset.screen"),await p.evaluate("document.fonts.check('600 40px Manrope')"),errs[-2:]); up[0]=True
        # the reusable code under the real headers: the picture, the paper, and an update that comes while it stands on the counter
        await p.click('.pad>.plain'); await p.wait_for_timeout(300)
        async with p.expect_download() as d: await p.click('.acts .ghost >> nth=1')
        d=await d.value; await p.evaluate("window.print=()=>{window.printed=1}"); await p.click('.acts .ghost >> nth=0'); await p.wait_for_timeout(200)
        print('reusable code:',await p.evaluate("[document.body.dataset.screen,location.hash,window.printed]"),d.suggested_filename,os.path.getsize(await d.path()),'bytes, errors',errs[-2:]); await p.click('.acts .ghost >> nth=3')
        # a new version arrives: waits for an empty counter
        j=open(R+'/core.js').read().replace("VERSION = '","VERSION = '9"); open(R+'/core.js','w').write(j); w=open(R+'/sw.js').read(); open(R+'/sw.js','w').write(re.sub(r"till-[0-9a-f]{12}",'till-newversion01',w))
        await p.keyboard.press('5'); await p.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())"); await p.wait_for_timeout(7000); print('typing: still',await p.evaluate('Core.VERSION')); await p.keyboard.press('Backspace'); await p.wait_for_timeout(7000); print('empty: now',await p.evaluate('Core.VERSION'),'caches',await p.evaluate('caches.keys()')); print('errors',errs)
        await p.keyboard.press('Escape'); await p.click('.pad>.plain'); w=open(R+'/sw.js').read(); open(R+'/sw.js','w').write(w.replace('till-newversion01','till-newversion02')); j=open(R+'/core.js').read().replace("VERSION = '9","VERSION = '8"); open(R+'/core.js','w').write(j)
        await p.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())"); await p.wait_for_timeout(8000); print('on the stand: now',await p.evaluate('Core.VERSION'),'and still',await p.evaluate("document.body.dataset.screen")); print('errors',errs[-3:])
        await b.close()
asyncio.run(main())
