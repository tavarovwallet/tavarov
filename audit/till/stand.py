# The reusable code of the till: the screen, the paper, and what the till does when somebody pays by it.
import os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from harness import *
import cv2, numpy as np, zxingcpp
REPO=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..'))
def read(png):
    r=zxingcpp.read_barcodes(cv2.imdecode(np.frombuffer(png,np.uint8),1)); return r[0].text if r else ''
old_app=lambda t: json.loads(subprocess.run(['node','-e',"console.log(JSON.stringify(require(%s)(%s)))"%(json.dumps(REPO+'/tests/released-scanner.cjs'),json.dumps(t))],capture_output=True,text=True,check=True).stdout)
N=[0,0]
def ok(c,m):
    N[0]+=1
    if not c: N[1]+=1; print('  ✗',m)
S="document.body.dataset.screen"
async def until(p,js,ms=15000):
    t=time.time()
    while time.time()-t<ms/1000:
        try:
            if await p.evaluate(js): return True
        except Exception: pass
        await p.wait_for_timeout(100)
    return False
book=lambda p:p.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.history.v1')||'[]')")
text=lambda p,s='#view': p.evaluate("s=>[...document.querySelectorAll(s)].map(e=>e.innerText).join('|').replace(/\\u00a0/g,' ')",s)
fields=lambda t: dict(x.split('=',1) for x in t.split('?',1)[1].split('&')) if '?' in t else {}
BASE={'address':A,'name':'','shop':'Corner Coffee','routes':['bnb:USDT','bnb:USDC','base:USDC'],'cur':'','goods':[],'sound':True}
ALL=dict(BASE,apt=APT,routes=['bnb:USDT','bnb:USDC','base:USDC','aptos:USDT','aptos:USDC'])
SID=lambda i:'0x'+hex(0x5a5a00+i)[2:].zfill(32)+'0'*30+'01'
async def main():
    serve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        # 1. the way there and the code itself
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=ALL,home=True,path='/'); await p.wait_for_timeout(13000); n=ch.asked; ok(n<=1,'a till that never used the code does not ask the nodes: %d'%n)
        await p.click('text=Reusable QR code'); await p.wait_for_timeout(500); ok(await p.evaluate(S)=='stand' and p.url.endswith('/#stand'),p.url)
        t=read(await p.screenshot()); f=fields(t); import base64
        ok(t.startswith('https://wallet.tavarov.com/pay#pay=tavarov:pay?m=0X5E11E7C0FFEE') or t.startswith('https://wallet.tavarov.com/pay#pay=tavarov:pay?m=0x5E11E7C0FFEE'),'read by a camera: '+t)
        ok(f.get('net')=='bnb' and f.get('cur')=='USDT' and f.get('w')=='403' and f.get('name')=='Corner%20Coffee' and base64.urlsafe_b64decode(f['ap']+'=').hex()==APT[2:],'whose it is and what it takes: '+t)
        ok(not {'amt','inv','t'}&set(f),'no amount, no number, no end in it: '+t); o=old_app(t); ok(o and o.get('m','').lower()==A.lower() and o.get('net')=='bnb' and not o.get('amt') and not o.get('inv'),'an app from November reads it too: '+json.dumps(o))
        d=await p.evaluate("document.querySelector('.code').viewBox.baseVal.width-6"); ok(d<=57,'no denser than old apps read: %d'%d); ok('Waiting for payment' in await text(p,'.status'),'it waits')
        # 2. a payment on BNB Chain
        ch.event('bnb:USDT',450,time.time(),stand=True); t0=time.time(); ok(await until(p,S+"=='paid'",16000),'paid'); dt=time.time()-t0; ok('4.50 USDT' in await text(p,'.done') and '4.45 USDT' in await text(p,'.done'),await text(p,'.done'))
        r=await book(p); ok(len(r)==1 and r[0]['amount']=='4.50' and r[0]['received']=='4.455' and r[0]['fee']=='0.045' and r[0]['no']==1 and r[0]['tx']==ch.paid[-1]['tx'] and r[0]['via']=='contract' and r[0]['to']==A and r[0]['id'].endswith('0'*30+'01'),json.dumps(r)); print('  seen, checked and shown in %.1f s'%dt)
        ok(await until(p,S+"=='stand'",9000),'the code comes back by itself'); ok('Last payment: 4.50 USDT' in await text(p,'.status'),await text(p,'.status')); ok(read(await p.screenshot())==t,'the same code')
        # 3. two at once, one of them on Aptos
        ch.event('base:USDC',1000,time.time(),stand=True); ch.apt_in(APT,725,'USDT',inv=SID(1)); ok(await until(p,S+"=='paid'",16000),'paid again'); a1=await text(p,'.done .figure'); ok(await until(p,"document.querySelector('.done .figure') && document.querySelector('.done .figure').innerText.replace(/\\u00a0/g,' ')!=="+json.dumps(a1),12000),'the second follows'); a2=await text(p,'.done .figure'); ok({a1,a2}=={'10.00 USDC','7.25 USDT'},a1+' '+a2)
        await p.keyboard.press('Enter'); ok(await p.evaluate(S)=='stand','Enter: next'); r=await book(p); ok(len(r)==3 and sorted(x['net'] for x in r)==['aptos','base','bnb'] and [x for x in r if x['net']=='aptos'][0]['to']==APT and [x for x in r if x['net']=='aptos'][0]['received']=='7.1775',json.dumps(r)[:600])
        # 4. what does not belong here: money from the website, crumbs, a payment the network took back
        ch.event('bnb:USDT',9900,time.time()); ch.event('bnb:USDT',.4,time.time(),stand=True); x=ch.event('bnb:USDC',3300,time.time(),stand=True); ch.sales.pop(('bnb',x['id'])); await p.wait_for_timeout(14000); ok(await p.evaluate(S)=='stand' and len(await book(p))==3,'nothing of that is shown as paid here: '+json.dumps(await book(p))[:300])
        # 5. after a reload the stand is back and nothing is said twice
        await p.reload(); await p.wait_for_timeout(12000); ok(await p.evaluate(S)=='stand' and len(await book(p))==3 and 'Last payment' in await text(p,'.status'),'the same screen, the same three sales, the last one is remembered')
        # 6. the list names them, the day counts them
        await p.click('text=Done'); ok(await p.evaluate(S)=='till' and p.url.endswith(':8813/'),'back at the counter '+p.url); await p.click('.tabs button >> nth=1'); ok(await until(p,"document.querySelectorAll('.list li').length>=4"),'the list'); v=await text(p,'.list'); ok(v.count('Reusable QR code')==5 and v.count('Online')==1,v)   # the crumb and the one that was taken back are records of the chain as well
        await p.click('.dayhead'); v=await text(p,'.sheet'); ok('Reusable QR code' in v and 'Online' in v and 'Till' not in v.split('Payments')[1].split('Online')[0],v); await p.click('.sheet .ghost >> nth=1')
        # 7. the cashier is typing the next sale: a line at the bottom, nothing else moves
        await p.click('.tabs button >> nth=0'); await p.keyboard.press('7'); ch.event('bnb:USDT',650,time.time(),stand=True); ok(await until(p,"!document.getElementById('toast').hidden",22000) and 'Paid with the reusable code: 6.50 USDT' in await text(p,'#toast'),'told at the counter'); ok(await p.inner_text('#big')=='$7' and await p.evaluate(S)=='till','the amount stays'); ok(not p.errs,p.errs); ok(not ch.outside,ch.outside[:3]); await p.context.close()
        # 8. behind a PIN the cashier sees the payments of the code, not the rest
        import hashlib; salt='ab'*16; pin={'s':salt,'h':hashlib.pbkdf2_hmac('sha256',b'2468',bytes.fromhex(salt),200000).hex()}
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=dict(BASE,pin=pin,stand=int(time.time()*1000))); await p.click('.tabs button >> nth=1'); ch.event('bnb:USDT',5000,time.time()); ch.event('base:USDC',310,time.time(),stand=True); ok(await until(p,"document.querySelectorAll('.list li').length===1",22000),'one line: '+await text(p)); v=await text(p); ok('3.10 USDC' in v and '50.00' not in v and 'Reusable QR code' in v,v)
        await p.click('.tabs button >> nth=0'); await p.click('text=Reusable QR code'); ok(await p.evaluate(S)=='stand','the code is not behind the PIN'); ok(not p.errs,p.errs); await p.context.close()
        # 9. nobody answers for a while; a second opinion is missing
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=BASE); await p.click('text=Reusable QR code'); await p.wait_for_timeout(500); ch.event('bnb:USDT',200,time.time(),stand=True); ch.down=True; ok(await until(p,"document.querySelector('.status.bad')!==null",20000) and 'The network is not answering' in await text(p,'.status'),'told when nobody answers'); ok(await p.evaluate(S)=='stand' and await book(p)==[],'silence is not a payment'); ch.down=False; ok(await until(p,S+"=='paid'",40000),'seen when the network is back'); await p.context.close()
        # 10. training
        ch=Chain(); p=await open_page(b,ch,lang='en-US'); await p.click('#view .ghost'); await p.click('text=Reusable QR code'); await p.wait_for_timeout(300); ok(read(await p.screenshot())=='https://tavarov.com/pay','the training code cannot be paid'); ok(await until(p,S+"=='paid'",9000),'a payment comes by itself'); ok(await until(p,S+"=='stand'",9000),'and goes'); ok(await book(p)==[] and ch.asked==0,'nothing kept, nobody asked'); await p.click('text=Done'); await p.click('.tabs button >> nth=1'); await p.wait_for_timeout(400); ok('Reusable QR code' in await text(p,'.list'),'the example knows such payments'); ok(not p.errs,p.errs); await p.context.close()
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=BASE); await p.click('#top .round'); await p.click('text=Training'); await p.click('text=Try it without money'); await p.click('text=Reusable QR code'); ok(await until(p,S+"=='paid'",9000),'a training payment'); await p.click('.bar button'); await p.click('text=Reusable QR code'); await p.wait_for_timeout(200); ok(await p.evaluate(S)=='stand' and 'Waiting for payment' in await text(p,'.status') and read(await p.screenshot()).startswith('https://wallet'),'nothing of the training is left on the real stand'); await p.context.close()
        # 11. paper, a picture, a link; a shop with prices in another money; a new address
        c=dict(ALL,shop='Кофейня на углу',cur='UAH',changed=int(time.time()*1000)-3600000,changedTo=A)
        ch=Chain(); p=await open_page(b,ch,390,844,cfg=c,touch=False); await p.context.grant_permissions(['clipboard-read','clipboard-write']); await p.click('text=Многоразовый QR'); await p.wait_for_timeout(300); t=read(await p.screenshot(full_page=True)); f=fields(t); import urllib.parse as U
        ok(U.unquote(f.get('name',''))=='Кофейня на углу','the whole name is in the code: '+t); v=await text(p); ok('Сумму вводят в долларах' in v and 'напечатайте новый' in v,v)
        await p.click('text=Напечатать'); ok(await until(p,"window.printed===1",5000),'printed once'); v=await p.evaluate("document.querySelector('#paper svg').textContent"); ok('USDT или USDC' in v and 'Кофейня на углу' in v and 'Наведите камеру и оплатите' in v and 'Scan to pay' in v and 'BNB Chain, Base, Aptos' in v and await p.evaluate("document.querySelectorAll('#paper svg').length")==2 and await p.evaluate("document.getElementById('paper').dataset.mm")=='page',v)
        for fmt in ({'format':'A4'},{'format':'A5'},{'format':'A6'},{'format':'Letter'},{'format':'A4','landscape':True},{'width':'80mm','height':'260mm'},{'width':'58mm','height':'260mm'}):
            await p.pdf(path='/tmp/stand.pdf',**fmt); subprocess.run(['pdftoppm','-r','200','-png','/tmp/stand.pdf','/tmp/stand'],check=True); import glob; pages=sorted(glob.glob('/tmp/stand-*.png')); ok(len(pages)==1,'one sheet %s: %d'%(fmt,len(pages))); ok(read(open(pages[0],'rb').read())==t,'the code on paper is the same %s'%fmt); [os.remove(x) for x in pages]
        async with p.expect_download() as d: await p.click('text=Сохранить картинку')
        d=await d.value; img=open(await d.path(),'rb').read(); ok(d.suggested_filename=='tavarov-pay-qr.png' and read(img)==t,'the picture holds the same code'); im=cv2.imdecode(np.frombuffer(img,np.uint8),1); ok(im.shape[:2]==(3507,2480),im.shape); ok(read(cv2.imencode('.png',cv2.resize(im,None,fx=.125,fy=.125,interpolation=cv2.INTER_AREA))[1].tobytes())==t,'also eight times smaller')
        await p.click('text=Отправить ссылкой'); await p.wait_for_timeout(200); ok(await p.evaluate("navigator.clipboard.readText()")==t,'the link is the code'); ok(not p.errs,p.errs); await p.context.close()
        # 12. the customer's window
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=BASE); q=await p.context.new_page(); q.errs=[]; q.on('pageerror',lambda e:q.errs.append(str(e))); await q.goto('http://127.0.0.1:8813/index.html#customer'); await q.wait_for_timeout(400); await p.bring_to_front(); await p.click('text=Reusable QR code'); await q.wait_for_timeout(500); await q.bring_to_front(); ok(read(await q.screenshot())==read(await p.screenshot())!='','the customer sees the code'); ok('type the amount' in await text(q),await text(q))
        await p.bring_to_front(); ch.event('bnb:USDT',120,time.time(),stand=True); ok(await until(p,S+"=='paid'",16000),'paid'); await q.wait_for_timeout(300); ok('Paid' in await text(q) and '1.20 USDT' in await text(q),await text(q)); ok(await until(q,"!!document.querySelector('.code')",9000),'and the code again'); ok(not p.errs and not q.errs,[p.errs,q.errs]); await p.context.close()
        await b.close(); print(N[0],'checks,',N[1],'failed')
asyncio.run(main())
