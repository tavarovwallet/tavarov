"""The shop dashboard (/shop): every payment to one address, no key, no sign-in.
Run: python3 audit/till/shop.py [folder for pictures]"""
import asyncio,csv,io,json,os,sys,time,datetime as D
from harness import *
bad=[]; n=0; OUT=sys.argv[1] if len(sys.argv)>1 else None
def ok(name,cond,detail=''):
    global n; n+=1
    if not cond: bad.append(name); print('FAILED',name,'|',str(detail)[:300])
def ts(days,h,m=0): d=D.datetime.now().replace(hour=h,minute=m,second=0,microsecond=0)-D.timedelta(days=days); return d.timestamp()
async def text(p,s='#view'): return (await p.inner_text(s)).replace('\u00a0',' ').replace('\u202f',' ')
async def at(p): return await p.evaluate('document.body.dataset.screen')
def month(ch):            # this month only, whatever day the test runs on
    now=D.datetime.now(); first=now.replace(day=1,hour=0,minute=0,second=1).timestamp(); return first,now.timestamp()
async def main():
    serve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        TABS='.tabs button >> nth='
        # 1. a new device: only the address is asked
        ch=Chain(); t=time.time(); a=[ch.event('bnb:USDT',1250,t-60,till=True),ch.event('base:USDC',4000,t-120),ch.event('eth:USDT',10000,t-180),ch.event('xlayer:USDC',99,t-240)]
        ch.event('bnb:USDT',77700,t-90,to='0x'+'ab'*20)                                     # somebody else's
        ch.event('bnb:USDT',55500,t-95,to='0x'+'cd'*20,hint=A)                              # a wrong hint of the server: paid to another address
        p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop',scale=2)
        ok('a new device starts with one field',await at(p)=='look' and await p.locator('#view input').count()==1,await at(p)); v=(await text(p)).lower(); ok('the name at the top is whole',await p.evaluate("(e=>e.scrollWidth<=e.clientWidth)(document.querySelector('.brand b'))")); ok('no word about keys',not any(x in v for x in('api','ключ','key')),v); ok('the title of the page',await p.title()=='Кабинет магазина · Tavarov Pay',await p.title())
        if OUT: await p.screenshot(path=OUT+'/1-start.png')
        for v,want in (('0x5e11e7C0FfeE000000000000000000000000BEef','опечатка'),('TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE','не имя NoN'),('!!','не имя NoN'),('nobody_here','ни у кого нет')):
            await p.fill('#view input',v); await p.click('#view .big'); await p.wait_for_timeout(250); ok('refuses '+v[:14],want in await text(p) and await at(p)=='look',await text(p))
        await p.fill('#view input','kofeinya'); await p.click('#view .big'); await p.wait_for_timeout(1800)
        v=await text(p); ok('opens by a NoN name',await at(p)=='shop',await at(p)); ok('the language is at hand, no gear without a till',await p.locator('.foot select').count()==1 and await p.locator('#top .round').count()==0); ok('two tabs',(await text(p,'.tabs')).split('\n')==['Касса','Оплаты'] and await p.get_attribute(TABS+'1','aria-current')=='page',await text(p,'.tabs'))
        ok('the sum of all networks','$153,49' in v,v[:200]); ok('what came to the seller','$151,95' in v or '$151,96' in v,v[:200]); ok('four payments, not somebody else\'s','4 оплаты' in v and '555' not in v and '777' not in v,v[:400])
        ok('where each one came from',v.count('Касса')==1 and v.count('Онлайн')==3,v[:500]); ok('no names of networks in the list',not any(x in v for x in('BNB Chain','Ethereum','X Layer')),v[:500]); ok('the address stays in the line of the browser',p.url.endswith('/shop'),p.url); ok('whose payments these are',A in v,v[-300:])
        if OUT: await p.screenshot(path=OUT+'/2-month.png',full_page=True)
        log=[k for k in ch.methods]; await p.reload(); await p.wait_for_timeout(1500); ok('a reload comes back here and remembers the shop',await at(p)=='shop' and '$153,49' in await text(p)); before=ch.asked; ch.methods.clear(); await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await p.wait_for_timeout(1200); ok('a transaction is read from the network once, the empty hint too','eth_getTransactionReceipt' not in ch.methods,ch.methods)
        ch.back[a[0]['id']]=5*10**18; await p.click('.list button >> nth=0'); await p.wait_for_timeout(500); s=await text(p,'.sheet'); ok('one payment: network, sums, what was given back','BNB Chain' in s and '12,375 USDT' in s and '0,125 USDT' in s and 'Возвращено' in s and '5,00 USDT' in s,s)
        await p.click('.sheet .acts button >> nth=1'); await p.wait_for_timeout(200); ok('how to give the money back','0x'+'77'*20 in await text(p,'.sheet'))
        if OUT: await p.screenshot(path=OUT+'/3-one.png')
        await p.click('.sheet .acts button >> nth=0'); await p.wait_for_timeout(200); ok('a receipt prints without a till on this device',await p.evaluate('window.printed')==1); await p.click('.sheet>.plain')
        async with p.expect_download() as d: await p.click('.pays .acts button')
        f=await d.value; rows=list(csv.reader(io.StringIO(open(await f.path(),encoding='utf-8-sig').read()))); ok('the table: a head and four rows, old ones first',len(rows)==5 and rows[1][3]=='0.99' and rows[4][3]=='12.50',rows); ok('the name of the file',f.suggested_filename.startswith('tavarov-pay-20') and f.suggested_filename.endswith(D.datetime.now().strftime('%Y-%m')+'.csv'),f.suggested_filename)
        await p.click('.dayhead >> nth=0'); await p.wait_for_timeout(200); s=await text(p,'.sheet'); ok('a day: till and online apart, the fee, what came',all(x in s for x in('Касса','Онлайн','Комиссия','Вам пришло')),s); await p.click('.sheet .acts button >> nth=0'); await p.wait_for_timeout(200); ok('a slip of the day',await p.evaluate('window.printed')==2 and 'Онлайн' in await p.evaluate("document.getElementById('paper').textContent")); await p.click('.sheet .acts button >> nth=1')
        await p.click(TABS+'0'); await p.wait_for_timeout(900); ok('from here to the till: the address is filled in, the owner confirms it',await at(p)=='s1' and await p.input_value('#view input.field')==A and await p.locator('.address').is_visible() and await p.is_disabled('#view .big'),await text(p)); ok('and the line of the browser is the till again',p.url.endswith('8813/'),p.url)
        ok('no errors',not p.errs,p.errs); ok('nothing else was asked',not ch.outside,ch.outside); await p.context.close()
        # 2. in step with everything: a payment made anywhere shows within seconds, without our server
        ch=Chain(); ch.hint=lambda u:{'sales':[],'more':False}; p=await open_page(b,ch,390,844,cfg=CFG,touch=True,home=True,path='/shop'); await p.wait_for_timeout(1500); v=await text(p); ok('nothing yet: three ways to begin','$0,00' in v and 'Открыть кассу' in v and 'Ссылка на оплату' in v and 'Оплата на вашем сайте' in v,v)
        await p.click('.ways button >> nth=1'); await p.wait_for_timeout(200); ok('for a website: the modules and the address','WooCommerce' in await text(p,'.sheet') and A in await text(p,'.sheet'),await text(p,'.sheet')); await p.click('.sheet .acts button >> nth=1')
        for way,c in (('bnb:USDT',5000),('base:USDC',700),('xlayer:USDT',300),('eth:USDC',900)): ch.event(way,c,time.time())
        t0=time.time()
        while time.time()-t0<20 and '$69,00' not in await text(p): await p.wait_for_timeout(200)
        ok('four networks, no server: here in %.0f s'%(time.time()-t0),'$69,00' in await text(p) and '4 оплаты' in await text(p),(await text(p))[:200]); ok('new ones glow',await p.locator('.list .new').count()==4,await p.locator('.list .new').count()); await p.wait_for_timeout(4000); await p.evaluate("window.dispatchEvent(new StorageEvent('storage',{key:'tavarov.pay.history.v1'}))"); ok('and calm down',await p.locator('.list .new').count()==0); ok('no errors',not p.errs,p.errs)
        # the same till in a second tab: a sale there is here at once
        q=await p.context.new_page(); await q.goto(p.url.replace('/shop','/')); await q.wait_for_timeout(500)
        for k in '12000': await q.click(f'.keys button:text-is("{k}")')
        await q.click('#charge'); s=await q.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.open.v1'))"); ch.pay(s)
        for _ in range(80):
            if await q.evaluate('document.body.dataset.screen')=='paid': break
            await q.wait_for_timeout(200)
        await p.wait_for_timeout(300); v=await text(p); ok('a sale in the other tab is in the list at once','5 оплат' in v and '12000,00' in v.replace(' ',''),v[:400]); await q.click('.done .big'); await q.click(TABS+'1'); await q.wait_for_timeout(900); w=await text(q); ok('both tabs show the same',w.split('Скачать')[0]==v.split('Скачать')[0],(v[:150],w[:150])); await p.context.close()
        # 3. months run one after another
        ch=Chain(); first,now=month(ch); y=D.datetime.now().replace(day=1)-D.timedelta(days=1); z=y.replace(day=1)-D.timedelta(days=1); ch.event('bnb:USDT',2000,now-30); ch.event('base:USDC',7000,y.replace(hour=12).timestamp()); ch.event('eth:USDT',300,y.replace(day=3,hour=12).timestamp()); ch.event('bnb:USDC',4400,z.replace(hour=12).timestamp())
        p=await open_page(b,ch,1366,900,cfg=CFG,home=True,path='/shop'); await p.wait_for_timeout(1500); ok('a till that is set up opens its own shop',await at(p)=='shop' and 'Кофейня на углу' in await text(p,'#top'),await text(p,'#top')); v=await text(p); ok('this month on top, a short one brings the month before','$20,00' in v and '1 оплата' in v and '$73,00' in v and '44,00' not in v,v[:400])
        await p.click('.pays>.ghost'); await p.wait_for_timeout(1200); v=await text(p); ok('one more month','$44,00' in v and '$20,00' in v,v[:600]); ok('the names of the months',await p.locator('.month').count()==2,v)
        await p.keyboard.press('Escape'); await p.wait_for_timeout(300); ok('Esc goes to the till',await at(p)=='till' and p.url.endswith('8813/'),p.url); ok('no errors',not p.errs,p.errs); await p.context.close()
        # 4. goods and prices of this device
        ch=Chain(); e=ch.event('bnb:USDT',282,time.time()-20,till=True); ch.event('bnb:USDT',900,time.time()-40); mine=[{'id':e['id'],'no':7,'at':int(time.time()*1000)-20000,'net':'bnb','cur':'USDT','amount':'2.82','received':'2.7918','fee':'0.0282','via':'contract','tx':None,'to':A,'price':{'c':'UAH','a':'120.00','r':'42.7'},'items':[{'n':'Капучино','p':'120.00','q':1}]}]
        p=await open_page(b,ch,390,844,cfg=CFG,store={'tavarov.pay.history.v1':json.dumps(mine)},touch=True,home=True,path='/'); await p.click(TABS+'1'); await p.wait_for_timeout(1200)
        v=await text(p); ok('both are here, the known one with its goods and price',await at(p)=='shop' and 'Капучино' in v and '120,00' in v and '9,00 USDT' in v,v); ok('the sum is in dollars when not everything has a price','$11,82' in v and '2 оплаты' in v,v[:200]); await p.context.close()
        # 5. with a PIN the cashier sees today's sales of this till, the rest is the owner's
        ch=Chain(); e=ch.event('bnb:USDT',900,time.time()-40); p=await open_page(b,ch,390,844,cfg=CFG,touch=True,home=True,path='/'); pin=await p.evaluate("(async()=>{const s=Core.newSalt();return {s,h:await Core.pinHash('1234',s)}})()"); await p.context.close()
        p=await open_page(b,ch,390,844,cfg={**CFG,'pin':pin},store={'tavarov.pay.history.v1':json.dumps(mine)},touch=True,home=True,path='/shop'); await p.wait_for_timeout(900); v=await text(p); ok('only what this till has sold today',await at(p)=='shop' and 'Сегодня' in v and '120,00' in v and '9,00' not in v and ch.asked==0,(v[:300],ch.asked))
        await p.click('.pays>.ghost'); ok('the rest asks the PIN',await p.locator('.sheet input').count()==1); await p.fill('.sheet input','1111'); await p.click('.sheet .big'); await p.wait_for_timeout(700); ok('a wrong PIN stays outside','9,00' not in await text(p)); await p.fill('.sheet input','1234'); await p.click('.sheet .big'); await p.wait_for_timeout(1800); ok('the right one opens everything','$11,82' in await text(p),await text(p))
        await p.click(TABS+'0'); await p.wait_for_timeout(200); await p.click(TABS+'1'); await p.wait_for_timeout(300); ok('back at the till it is locked again','9,00' not in await text(p)); await p.context.close()
        # 6. our server or the nodes do not answer
        ch=Chain(); ch.hints=False; old=time.time()-3600; e=ch.event('bnb:USDT',900,old); f=ch.event('bnb:USDT',800,old-10); p=await open_page(b,ch,390,844,cfg=CFG,touch=True,home=True,path='/shop'); await p.wait_for_timeout(900); ok('says that there is no answer','Сеть не отвечает' in await text(p) and '$0,00' in await text(p),await text(p)); ch.hints=True; ch.deaf.add(f['tx']); await p.wait_for_timeout(9500); v=await text(p); ok('tries again by itself; what was not read is not counted and not hidden','$9,00' in v and 'Сеть не отвечает' in v,v[:300]); ch.deaf.clear(); await p.wait_for_timeout(29000); v=await text(p); ok('and reads the rest later','$17,00' in v and 'Сеть не отвечает' not in v,v[:300]); await p.context.close()
        # 7. a big shop
        ch=Chain(); now=time.time(); first=(D.datetime.now().replace(day=1,hour=0,minute=0,second=1)-D.timedelta(days=20)).timestamp(); N=340
        for i in range(N): ch.event(['bnb:USDT','base:USDC','eth:USDC','xlayer:USDT'][i%4],100+i,now-60-i*(now-first-120)/N,till=i%2==0)
        p=await open_page(b,ch,1366,900,cfg=CFG,home=True,path='/shop'); t0=time.time(); total=sum(100+i for i in range(N))/100
        async def shown(): return await p.evaluate("[...document.querySelectorAll('.list li')].length")
        for _ in range(160):
            await p.wait_for_timeout(250)
            if await shown()==N and 'Ищем' not in await text(p): break
            if 'Ищем' not in await text(p) and await p.locator('.pays>.ghost').count(): await p.click('.pays>.ghost')
        got=sum(float(x.replace('$','').replace(' ','').replace(',','.')) for x in [(await text(p,'.total .figure'))]+[y for y in [i.replace('\u00a0',' ').replace('\u202f',' ') for i in await p.locator('.month b').all_inner_texts()]]); ok(f'{N} payments, the sum is right',await shown()==N and abs(got-total)<.005,(await shown(),got,total)); print(f'   {N} payments read in {time.time()-t0:.1f} s'); ok('no errors',not p.errs,p.errs[:3]); await p.context.close()
        ch=Chain(); now=time.time(); midnight=D.datetime.now().replace(day=1,hour=0,minute=0,second=1).timestamp()
        for i in range(1040): ch.event('bnb:USDT',100,now-1-i*(now-midnight)/1041)
        p=await open_page(b,ch,1366,900,cfg=CFG,home=True,path='/shop')
        for _ in range(200):
            await p.wait_for_timeout(250); v=await text(p)
            if 'Ищем' not in v and '1000' in v.replace(' ',''): break
        ok('a thousand at first, then a button',await shown()>=1000 and 'Показать ещё' in v,v[:200]); await p.click('.pays>.ghost')
        for _ in range(100):
            await p.wait_for_timeout(250)
            if await shown()==1040: break
        ok('and all the rest',await shown()==1040,await shown()); await p.context.close()
        # 8. the example
        ch=Chain(); p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop'); await p.click('#view .ghost'); await p.wait_for_timeout(500); v=await text(p); ok('the example is a shop with payments, marked as not real',await at(p)=='shop' and 'Касса' in v and 'Онлайн' in v and 'Это пример' in await text(p,'#bars'),v[:200]); ok('the example asks nobody',ch.asked==0); await p.click('.list button >> nth=0'); await p.wait_for_timeout(200); ok('a payment of the example opens','Сеть' in await text(p,'.sheet')); await p.click('.sheet>.plain'); await p.click('#bars button'); await p.wait_for_timeout(300); ok('finishing it returns to the question',await at(p)=='look'); await p.context.close()
        p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop',hash='#try'); await p.wait_for_timeout(400); ok('a link opens the example at once',await at(p)=='shop' and 'не настоящие' in await text(p,'#bars'),await at(p)); await p.context.close()
        # 9. Aptos: from the network's own search, old transactions too
        ch=Chain(); now=time.time(); x=ch.apt_in(APT,1500,inv='0x'+'c1'*16+'00'*16,at=now-3600); ch.apt_in(APT,2500,cur='USDC',inv='0x'+'d2'*32,at=now-86400*13); ch.apt_in(APT,9900,pay=False,at=now-60); ch.apt_in('0x'+'6b'*32,700,inv='0x'+'e3'*32,at=now-50); ch.event('bnb:USDT',1000,now-120)
        p=await open_page(b,ch,390,844,cfg={**CFG,'apt':APT,'routes':CFG['routes']+['aptos:USDT']},touch=True,home=True,path='/shop'); await p.wait_for_timeout(2500); v=await text(p); ok('both addresses in one list; a plain transfer is not a payment',await shown()==3 and '15,00 USDT' in v and '25,00 USDC' in v and '10,00 USDT' in v,v[:500])
        ch.apt_in(APT,333,inv='0x'+'f4'*32); t0=time.time()
        while time.time()-t0<20 and '3,33' not in await text(p): await p.wait_for_timeout(200)
        ok('a new one on Aptos shows by itself','3,33 USDT' in await text(p)); await p.click('.list button:has-text("15,00")'); await p.wait_for_timeout(200); ok('its page: Aptos and the link',"Aptos" in await text(p,'.sheet') and await p.get_attribute('.sheet a','href')==f"https://explorer.aptoslabs.com/txn/{x['tx']}?network=mainnet",await p.get_attribute('.sheet a','href')); ok('no errors',not p.errs and not ch.outside,(p.errs,ch.outside)); await p.context.close()
        p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop'); await p.fill('#view input',APT); await p.click('#view .big'); await p.wait_for_timeout(2000); v=await text(p); ok('opens by an Aptos address alone',await at(p)=='shop' and '15,00 USDT' in v and '10,00' not in v,v[:300]); await p.click(TABS+'0'); await p.wait_for_timeout(500); ok('but the till wants an address of its own',await at(p)=='s1' and await p.input_value('#view input.field')=='',await at(p)); await p.context.close()
        # 9. Solana beside them: a hundred and thirty payments on several pages, transfers and payments of others are not in the list
        ch=Chain(); now=time.time(); inv=lambda i:'0x'+hex(0x7700+i)[2:].zfill(32)+'0'*32
        for i in range(130): ch.sol_in(SOL,100,'USDC' if i%2 else 'USDT',inv(i),at=now-86400*9-i*60)
        ch.sol_in(SOL,1500,'USDT',inv(500),at=now-3600); ch.sol_in(SOL,9900,'USDT',pay=False,at=now-60); ch.sol_in(SOLBUYER,700,'USDT',inv(501),at=now-50); ch.event('bnb:USDT',1000,now-120); SC={**CFG,'cur':'','sol':SOL,'routes':CFG['routes']+['solana:USDT','solana:USDC']}
        p=await open_page(b,ch,390,844,cfg=SC,touch=True,home=True,path='/shop')
        for _ in range(120):
            await p.wait_for_timeout(250)
            if await shown()>=132: break
        v=await text(p); ok('Solana: every payment, and only payments',await shown()==132 and '15,00 USDT' in v and '10,00 USDT' in v and '99,00' not in v and '7,00 USDT' not in v,(await shown(),v[:300])); ch.sol_in(SOL,321,'USDC',inv(502)); t0=time.time()
        while time.time()-t0<20 and '3,21 USDC' not in await text(p): await p.wait_for_timeout(200)
        ok('a new one within seconds: %.0f s'%(time.time()-t0),'3,21 USDC' in await text(p)); await p.click('.list button >> nth=0'); await p.wait_for_timeout(300); q=await text(p,'.sheet'); ok('one payment on Solana','Solana' in q and '3,1779 USDC' in q and SOLBUYER[-4:] in q,q); ok('nothing strange, nothing forbidden',not p.errs and not ch.outside,(p.errs,ch.outside)); await p.context.close()
        ch.solslow={'public'}; p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop'); await p.fill('#view input',SOL); await p.click('#view .big'); await p.wait_for_timeout(9000); v=await text(p); ok('opens by a Solana address alone, one node is enough',await at(p)=='shop' and '15,00 USDT' in v and '10,00 USDT' not in v,v[:300]); await p.click(TABS+'0'); await p.wait_for_timeout(500); ok('the till still wants an address of its own',await at(p)=='s1' and await p.input_value('#view input.field')=='',await at(p)); await p.context.close()
        await b.close()
    print(f'\n{n} checks, {len(bad)} failed'); sys.exit(1 if bad else 0)
asyncio.run(main())
