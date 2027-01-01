"""The till, the paper, the customer's phone and our server, all at once.

The till and the payment page run in two browsers that share nothing but the
printed code, a pretend blockchain and the real functions/api/stand.js (in Node,
with SQLite for a database). The code is read from the picture of the screen,
as a camera would.

Run: python3 audit/till/together.py [folder for pictures]"""
import os,sys,re; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from harness import *
import urllib.request, cv2, numpy as np, zxingcpp
REPO=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..')); OUT=sys.argv[1] if len(sys.argv)>1 else None; PORT=8877
NODE="""import http from 'node:http'; import { newDB } from '%s/audit/payment-db.mjs'; import * as S from '%s/functions/api/stand.js';
const env={ADMIN_STATS:newDB()};
http.createServer(async(q,r)=>{let b='';for await(const c of q)b+=c;const u='https://wallet.tavarov.com'+q.url,h={};for(const k of ['origin','content-type'])if(q.headers[k])h[k]=q.headers[k];
const a=q.method==='OPTIONS'?S.onRequestOptions():await S[q.method==='POST'?'onRequestPost':'onRequestGet']({request:new Request(u,{method:q.method,headers:h,body:q.method==='POST'?b:undefined}),env});
r.writeHead(a.status,Object.fromEntries(a.headers));r.end(await a.text())}).listen(%d,()=>console.log('ready'));"""%(REPO,REPO,PORT)
N=[0,0]
def ok(c,m,more=''):
    N[0]+=1
    if not c: N[1]+=1; print('  ✗',m,str(more)[:600])
def server(m,u,body):
    q=urllib.request.Request('http://127.0.0.1:%d%s'%(PORT,u.split('tavarov.com')[1]),data=body.encode() if body else None,method=m)
    try: r=urllib.request.urlopen(q)
    except urllib.error.HTTPError as e: r=e
    return r.status,dict(r.headers),r.read()
class Both(Chain):
    talk=[]
    async def route(s,route):
        q=route.request; u=q.url
        if u.startswith('https://wallet.tavarov.com/api/stand'):
            st,hd,b=await asyncio.to_thread(server,q.method,u,q.post_data); s.talk.append((q.method,q.headers.get('origin'),q.post_data)); return await route.fulfill(status=st,headers=hd,body=b)
        m=re.match(r'https://wallet\.tavarov\.com(/[^?#]*)',u)
        if m and m[1]=='/api/status':
            p=dict(re.findall(r'[?&](\w+)=([^&]*)',u)); x=next((x for x in s.sol if x['inv']==p['h'] and time.time()-x['at']>.5),None); y=s.sales.get((p.get('net','bnb'),p['h']))
            return await route.fulfill(status=200,content_type='application/json',body=json.dumps({'paid':True,'payer':SOLBUYER,'tx':x['sig']} if x else {'paid':True,'payer':'0x'+'77'*20,'tx':'0x'+'ab'*32} if y else {'paid':False}))
        if m and not m[1].startswith('/api/'):
            f=os.path.join(REPO,'www',m[1].lstrip('/')); f=f if os.path.isfile(f) else f+'.html'; t={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'}.get(os.path.splitext(f)[1],'application/octet-stream')
            return await (route.fulfill(path=f,content_type=t) if os.path.isfile(f) else route.fulfill(status=404,body=''))
        return await super().route(route)
def read(png):
    r=zxingcpp.read_barcodes(cv2.imdecode(np.frombuffer(png,np.uint8),1)); return r[0].text if r else ''
async def until(p,js,ms=12000):
    t=time.time()
    while time.time()-t<ms/1000:
        try:
            if await p.evaluate(js): return round(time.time()-t,1)+.1
        except Exception: pass
        await p.wait_for_timeout(50)
    return 0
async def main():
    serve(); node=subprocess.Popen(['node','--no-warnings','--input-type=module','-e',NODE],stdout=subprocess.PIPE,text=True); node.stdout.readline()
    try:
        async with async_playwright() as pw:
            b=await pw.chromium.launch(); ch=Both(); errs=[]
            CF=dict(address=A,name='',shop='Corner Coffee',routes=['bnb:USDT','bnb:USDC','base:USDC','aptos:USDT','solana:USDT','solana:USDC'],apt=APT,sol=SOL,cur='',goods=[],sound=True)
            till=await open_page(b,ch,1280,800,lang='en-US',cfg=CF,home=True,path='/'); await till.click('text=Reusable QR code'); await till.wait_for_timeout(600); paper=read(await till.screenshot()); ok('&c=' in paper,'the code on the paper',paper); await till.click('text=Done')
            async def customer(url):
                c=await b.new_context(viewport={'width':390,'height':844},locale='en-US',has_touch=True,is_mobile=True,user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'); await c.route('**/*',ch.route); p=await c.new_page(); p.on('pageerror',lambda e:errs.append(str(e))); await p.goto(url); await p.wait_for_timeout(500); return p
            asks="getComputedStyle(document.getElementById('pickAsk')).display!=='none'"; sum_=lambda v:"!document.getElementById('pickSum').classList.contains('hidden')&&document.getElementById('pickSum').textContent.includes('%s')"%v; scr="document.body.dataset.screen=='%s'"
            # he scans first, the cashier types afterwards
            one=await customer(paper); ok(await one.evaluate(asks),'nothing is asked for yet: a field'); ok('Corner Coffee' in await one.inner_text('#pickCard'),'the shop')
            await till.keyboard.type('12.5'); await till.keyboard.press('Enter'); s=await until(one,sum_('12.50')); ok(s and s<4,'the amount is on his phone in %.1f s'%s); ok(not await one.evaluate(asks),'and nothing to type'); ok('printed one' in await till.inner_text('.card'),'the cashier knows that both codes will do')
            if OUT: await one.screenshot(path=OUT+'/phone-1.png'); await till.screenshot(path=OUT+'/till-1.png')
            await one.click('#pickNets button:has-text("Solana") >> nth=0'); await one.wait_for_timeout(400); inv=await one.evaluate('({m:inv.m,a:inv.a,c:inv.c,net:inv.net,h:inv.h})'); sale=await till.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.open.v1'))"); ok(inv=={'m':SOL,'a':'12.50','c':'USDT','net':'solana','h':sale['id']},'his invoice is the sale of this till',(inv,sale['id']))
            t=time.time(); ch.sol_in(inv['m'],int(float(inv['a'])*100),inv['c'],inv['h']); a=await until(till,scr%'paid'); c=await until(one,"document.getElementById('state').className.includes('ok')"); ok(a and a<8,'the till says Paid in %.1f s'%a); ok(c,'so does his phone',await one.inner_text('#state'))
            if OUT: await one.screenshot(path=OUT+'/phone-2.png'); await till.screenshot(path=OUT+'/till-2.png')
            # the next customer in the line scans before the cashier has started
            two=await customer(paper); ok(await two.evaluate(asks),'the next one does not see somebody else\'s bill'); await till.keyboard.type('3'); await till.keyboard.press('Enter'); ok(await until(two,sum_('3.00')),'his own amount'); await till.click('text=Cancel'); await till.keyboard.press('Escape'); await till.keyboard.type('4.2'); await till.keyboard.press('Enter'); ok(await until(two,sum_('4.20')),'the cashier was wrong and has corrected it')
            await two.click('#pickBest'); await two.wait_for_timeout(300); inv=await two.evaluate('({m:inv.m,a:inv.a,c:inv.c,net:inv.net,h:inv.h})'); sale=await till.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.open.v1'))"); ok(inv=={'m':A.lower(),'a':'4.20','c':'USDT','net':'bnb','h':sale['id']},'BNB Chain',inv); ch.pay(sale); ok(await until(till,scr%'paid'),'paid'); book=await till.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.history.v1'))"); ok([x['amount'] for x in book]==['4.20','12.50'],'two sales in the book',book)
            # what has gone over the wire
            posts=[json.loads(x[2]) for x in ch.talk if x[0]=='POST']; ok(all(set(x)=={'k','n','a','i'} for x in posts) and not any(w in json.dumps(posts) for w in (A,A.lower(),SOL,APT,'Corner')),'no address and no name are sent',posts); ok(all(x[2] is None for x in ch.talk if x[0]=='GET'),'the phone only asks'); ok(not any(x[0]=='OPTIONS' for x in ch.talk),'nothing is asked beforehand'); ok(not errs and not till.errs and not ch.outside,'no errors',(errs,till.errs,ch.outside)); await b.close()
    finally: node.kill()
    print('%d checks, %d failed'%tuple(N)); sys.exit(1 if N[1] else 0)
asyncio.run(main())
