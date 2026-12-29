import os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from harness import *
import cv2, numpy as np, zxingcpp
def read(img):
    r=zxingcpp.read_barcodes(img); return r[0].text if r else ''
N=[0,0]
def ok(c,m):
    N[0]+=1
    if not c: N[1]+=1; print('  ✗',m)
S="document.body.dataset.screen"
async def until(p,js,ms=12000):
    t=time.time()
    while time.time()-t<ms/1000:
        try:
            if await p.evaluate(js): return True
        except Exception: pass
        await p.wait_for_timeout(100)
    return False
async def type_(p,s):
    for c in s: await p.keyboard.press(c)
opened=lambda p:p.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.open.v1'))")
book=lambda p:p.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.history.v1')||'[]')")
async def main():
    serve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        BASE={'address':A,'name':'','shop':'Corner Coffee','routes':['bnb:USDT','bnb:USDC','base:USDC'],'cur':'','goods':[],'sound':True}
        # 1. keyboard only, QR is readable and says the right thing, payment on another network
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=BASE); await type_(p,'12.5'); ok(await p.inner_text('#big')=='$12.5','typing 12.5: '+await p.inner_text('#big')); await type_(p,'09'); ok(await p.inner_text('#big')=='$12.50','two places only '+await p.inner_text('#big'))
        await p.keyboard.press('Enter'); ok(await p.evaluate(S)=='wait','Enter shows the code'); await p.wait_for_timeout(200)
        img=cv2.imdecode(np.frombuffer(await p.screenshot(),np.uint8),1); txt=read(img); s=await opened(p)
        ok(txt.startswith('https://wallet.tavarov.com/pay#k='),'QR read by a camera: '+txt[:60]); back=json.loads(subprocess.run(['node','-e',f"const C=require('{ROOT}/core.js');const r=C.readCounterCode('{txt.split('=')[1]}');r.cents=String(r.cents);console.log(JSON.stringify(r))"],capture_output=True,text=True).stdout)
        ok(back['id']==s['id'] and back['cents']=='1250' and back['to'].lower()==A.lower() and back['name']=='Corner Coffee' and back['first']=='bnb:USDT','the code says the same as the till'); small=cv2.resize(img,None,fx=.32,fy=.32,interpolation=cv2.INTER_AREA); t2=read(small); ok(t2==txt,'readable three times smaller')
        ch.pay(s,'base:USDC'); ok(await until(p,S+"=='seen'"),'seen'); t=time.time(); ok(await until(p,S+"=='paid'"),'paid'); r=(await book(p))[0]; ok(r['net']=='base' and r['cur']=='USDC' and r['amount']=='12.50' and r['received']=='12.375' and r['no']==1,'book '+json.dumps(r)[:200])
        ok('$12.38' not in await p.inner_text('.done') and '12.37 USDC' in (await p.inner_text('.done')).replace('\xa0',' '),'never rounds up: '+(await p.inner_text('.done')).replace('\n','|'))
        await type_(p,'7'); ok(await p.evaluate(S)=='till' and await p.inner_text('#big')=='$7','typing after Paid starts the next sale'); ok(not p.errs,p.errs); ok(ch.methods<={'eth_blockNumber','eth_call','eth_getLogs','eth_getCode','eth_getTransactionReceipt'},ch.methods)
        # 2. cancelled, then paid
        await p.keyboard.press('Enter'); s=await opened(p); await p.keyboard.press('Escape'); ok(await p.evaluate(S)=='till','cancel'); ch.pay(s); ok(await until(p,"!!document.querySelector('.bar') && document.querySelector('.bar').innerText.includes('after you cancelled')",50000),'late payment is told'); r=(await book(p))[0]; ok(r.get('late') and r['amount']=='7.00' and r['no']==2,'late in the book'); ok(not await p.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.left.v1')).length"),'not watched any more')
        # 3. a transfer past the code: only asked
        await p.click('.bar button'); await type_(p,'10'); await p.keyboard.press('Enter'); await p.wait_for_timeout(14000); ch.transfer(A,'bnb:USDT',1000,'0x'+'c1'*32); ok(await until(p,"!!document.querySelector('.odd')",20000),'asks about a stranger'); ok(await p.evaluate(S)=='wait','not paid by itself'); await p.click('.odd .plain'); await p.wait_for_timeout(13000); ok(not await p.evaluate("!!document.querySelector('.odd')"),'does not ask twice'); ch.transfer(A,'bnb:USDT',1100,'0x'+'c2'*32); ok(await until(p,"!!document.querySelector('.odd')",20000),'asks about the next one'); await p.click('.odd .ghost'); ok(await p.evaluate(S)=='paid','accepted by the cashier'); r=(await book(p))[0]; ok(r['via']=='transfer' and r['amount']=='11.00' and r['tx']=='0x'+'c2'*32,json.dumps(r)[:200]); await p.context.close()
        # 4. somebody paid less under our number
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=BASE); await type_(p,'10'); await p.keyboard.press('Enter'); s=await opened(p); ch.pay(s,cents=500); ok(await until(p,"!!document.querySelector('.odd')"),'told about a wrong amount'); ok('5.00 USDT' in (await p.inner_text('.odd')).replace('\xa0',' '),'which amount'); ok(await p.evaluate(S)=='wait','not paid')
        # 5. the network is silent, then comes back; the page is reloaded in the middle
        await p.keyboard.press('Escape'); await type_(p,'3'); await p.keyboard.press('Enter'); s=await opened(p); ch.down=True; ok(await until(p,"document.getElementById('status').classList.contains('bad')",40000),'says the network is silent'); ch.down=False; await p.reload(); await p.wait_for_timeout(500); ok(await p.evaluate(S)=='wait' and (await opened(p))['id']==s['id'],'the same sale after a reload'); ch.pay(s); ok(await until(p,S+"=='paid'",20000),'paid after the reload')
        await p.context.set_offline(True); await p.click('.done .big'); ok(await p.evaluate("document.querySelector('.bar.bad')!==null"),'offline is told'); await type_(p,'5'); await p.keyboard.press('Enter'); ok(await p.evaluate(S)=='till','no code while offline'); await p.context.set_offline(False); await p.wait_for_timeout(300); ok(await p.evaluate("document.querySelector('.bar.bad')===null"),'back online'); ok(not [e for e in p.errs if 'Failed to load' not in e],p.errs); await p.context.close()
        # 6. PIN
        ch=Chain(); p=await open_page(b,ch,lang='en-US'); await p.fill('#view .field',A); await p.wait_for_timeout(900); await p.check('.tick input'); await p.click('#view .big'); await p.fill('#view input[type=password]','12'); await p.click('#view .big'); ok('4 to 8' in await p.inner_text('#view'),'short PIN refused'); await p.fill('#view input[type=password]','2468'); await p.fill('#view input[type=text]','My shop'); await p.click('#view .big'); ok(await until(p,S+"=='till'"),'ready'); c=await p.evaluate("localStorage.getItem('tavarov.pay.cfg.v1')"); ok('2468' not in c,'PIN is not kept as it is')
        await p.click('#top .round'); ok(await p.evaluate(S)=='till','settings are locked')
        for i in range(5): await p.fill('.sheet input','1111'); await p.click('.sheet .big'); await p.wait_for_timeout(350)
        await p.fill('.sheet input','2468'); await p.click('.sheet .big'); await p.wait_for_timeout(300); ok('Wait' in await p.inner_text('.sheet') and await p.evaluate(S)=='till','five wrong tries: a pause'); await p.evaluate("localStorage.removeItem('tavarov.pay.pintries.v1')"); await p.fill('.sheet input','2468'); await p.click('.sheet .big')
        ok(await until(p,S+"=='set'"),'opened with the PIN'); await p.click('#view .big'); await p.click('#top .round'); ok(await p.evaluate(S)=='till','locked again after leaving')
        await p.click('.sheet .plain'); await p.click('.sheet .ghost'); ok(await p.evaluate(S)=='s1','reset asks for the address again'); ok(not p.errs,p.errs)
        # 7. training: no money, nothing kept
        await p.click('#view .ghost'); n=ch.asked; await type_(p,'4'); await p.keyboard.press('Enter'); await p.wait_for_timeout(300); txt=read(cv2.imdecode(np.frombuffer(await p.screenshot(),np.uint8),1)); ok(txt=='https://tavarov.com/pay','the training code cannot be paid: '+txt); ok(await until(p,S+"=='paid'"),'training payment'); ok(await book(p)==[] and await opened(p) is None and ch.asked==n,'nothing saved, nobody asked'); await p.click('.bar button'); ok(await p.evaluate(S)=='s1','training ends'); await p.context.close()
        # 8. money of the country
        ch=Chain(); ch.rates=False; p=await open_page(b,ch,lang='en-US',cfg=dict(BASE,cur='TRY')); await type_(p,'100'); ok('exchange rate' in await p.inner_text('#small') and await p.is_disabled('#charge'),'no rate, no sale'); await p.context.close()
        p=await open_page(b,ch,lang='en-US',cfg=dict(BASE,cur='TRY',ownRate='50')); await type_(p,'100'); ok('2.00 USDT' in (await p.inner_text('#small')).replace('\xa0',' '),'own rate '+await p.inner_text('#small')); await p.context.close()
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=dict(BASE,cur='JPY')); await type_(p,'1500'); await p.keyboard.press('.'); await type_(p,'5'); ok(await p.inner_text('#big')=='¥15,005','no cents in yen '+await p.inner_text('#big')); ok('92.18 USDT' in (await p.inner_text('#small')).replace('\xa0',' '),await p.inner_text('#small')); await p.context.close()
        # 9. settings of the first version
        old={'address':A.lower(),'name':'kofeinya','shop':'Old','nets':['bnb','base'],'coins':['USDT'],'askNote':False}; hist=[{'id':'0x'+'1'*64,'at':int(time.time()*1000)-5000,'net':'bnb','cur':'USDT','amount':'3.5','item':'tea','received':'3.465','fee':'0.035','via':'contract','tx':'0x'+'2'*64,'from':'0x'+'3'*40,'to':A,'testnet':False}]
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=old,store={'tavarov.pay.history.v1':json.dumps(hist)}); ok(await p.evaluate(S)=='till' and '3.50' in await p.inner_text('.chip'),'old settings and sales are here: '+await p.inner_text('#top')); await type_(p,'1'); await p.keyboard.press('Enter'); s=await opened(p); ok(s['routes']==['bnb:USDT','base:USDC'],s['routes']); await p.keyboard.press('Escape'); ch.names['kofeinya']='0x'+'44'*20; await p.reload(); ok(await until(p,"document.querySelector('.bar.bad') && document.querySelector('.bar.bad').innerText.includes('another address')"),'the name moved: told'); ok(not p.errs,p.errs); await p.context.close()
        # 10. the customer's window follows
        ch=Chain(); p=await open_page(b,ch,lang='en-US',cfg=dict(CFG,shop='Shop')); q=await p.context.new_page(); q.errs=[]; q.on('pageerror',lambda e:q.errs.append(str(e))); await q.goto('http://127.0.0.1:8813/index.html#customer'); await q.wait_for_timeout(500); ok('Shop' in await q.inner_text('#view'),'idle'); await p.click('.far button >> nth=1'); await q.wait_for_timeout(200); ok('140' in await q.inner_text('#view'),'the sum'); await p.click('#charge'); await q.wait_for_timeout(400); ok(await q.evaluate("document.body.dataset.state")=='wait' and await q.evaluate("!!document.querySelector('.code')"),'the code'); ch.pay(await opened(p)); ok(await until(q,"document.body.dataset.state=='paid'",15000),'paid on the second screen'); ok(not q.errs,q.errs); await q.close()
        # 11. table and paper
        await p.click('.chip');
        async with p.expect_download() as d: await p.click('.acts .ghost >> nth=1')
        f=await (await d.value).path(); t=open(f,encoding='utf-8-sig').read(); ok(t.split('\r\n')[0].startswith('Date,Time,No.') and 'Латте' in t and (await d.value).suggested_filename.startswith('tavarov-pay-20'),t[:200]); await p.click('.acts .ghost >> nth=0'); await p.wait_for_timeout(200); await p.click('.list button'); await p.click('.sheet .ghost'); await p.wait_for_timeout(200); ok(await p.evaluate('window.printed')==2,'printed'); ok('Not a fiscal receipt' in await p.evaluate("document.getElementById('paper').textContent"),'honest receipt'); await p.click('.sheet .ghost >> nth=1'); ok('customer’s address' in await p.inner_text('.sheet'),'how to give money back'); ok(not p.errs,p.errs); await p.context.close()
        # 12. an address with a mistake, a name nobody has, a contract
        ch=Chain(); ch.contracts.add('bnb'); p=await open_page(b,ch,lang='en-US'); await p.fill('#view .field',A[:-1]+'f'); await p.wait_for_timeout(700); ok('typo' in await p.inner_text('#view'),'typo'); await p.fill('#view .field','nobody_here'); await p.wait_for_timeout(900); ok('Nobody has' in await p.inner_text('#view'),'no such name'); await p.fill('#view .field','@Kofeinya'); await p.wait_for_timeout(900); ok('smart contract' in await p.inner_text('#view') and await p.is_disabled('#view .big'),'a contract is told, and a tick is needed'); await p.fill('#view .field','привет'); await p.wait_for_timeout(700); ok('neither' in await p.inner_text('#view'),'nonsense'); ok(not p.errs,p.errs); await p.context.close()
        ch=Chain(); ch.contracts.add('eth'); p=await open_page(b,ch,lang='en-US',cfg=BASE); await p.click('#top .round'); await p.click('summary >> nth=2'); await p.click('.tick >> nth=2'); await p.wait_for_timeout(500); ok('smart contract' in await p.inner_text('#toast') and not await p.is_checked('.tick input >> nth=2'),'a stranger’s contract on Ethereum is not turned on'); await p.click('.tick >> nth=5'); await p.wait_for_timeout(500); ok('xlayer:USDT' in await p.evaluate("localStorage.getItem('tavarov.pay.cfg.v1')"),'X Layer turned on'); await p.select_option('.inner select >> nth=2','base:USDC'); ok('"first":"base:USDC"' in await p.evaluate("localStorage.getItem('tavarov.pay.cfg.v1')"),'first way'); ok(not p.errs,p.errs)
        await b.close(); print(N[0],'checks,',N[1],'failed')
asyncio.run(main())
