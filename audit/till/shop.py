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
        # 1. a new device: only the address is asked
        ch=Chain(); t=time.time(); a=[ch.event('bnb:USDT',1250,t-60,till=True),ch.event('base:USDC',4000,t-120),ch.event('eth:USDT',10000,t-180),ch.event('xlayer:USDC',99,t-240)]
        ch.event('bnb:USDT',77700,t-90,to='0x'+'ab'*20)                                     # somebody else's
        ch.event('bnb:USDT',55500,t-95,to='0x'+'cd'*20,hint=A)                              # a wrong hint of the server: paid to another address
        p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop',scale=2)
        ok('a new device starts with one field',await at(p)=='look' and await p.locator('#view input').count()==1,await at(p)); v=(await text(p)).lower(); ok('the name at the top is whole',await p.evaluate("(e=>e.scrollWidth<=e.clientWidth)(document.querySelector('.brand b'))")); ok('no word about keys',not any(x in v for x in('api','ключ','key')),v); ok('the title of the page',await p.title()=='Кабинет магазина · Tavarov Pay',await p.title())
        if OUT: await p.screenshot(path=OUT+'/1-start.png')
        for v,want in (('0x5e11e7C0FfeE000000000000000000000000BEef','опечатка'),('7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV','Solana'),('0x'+'ab'*32,'Aptos'),('!!','не имя NoN'),('nobody_here','ни у кого нет')):
            await p.fill('#view input',v); await p.click('#view .big'); await p.wait_for_timeout(250); ok('refuses '+v[:14],want in await text(p) and await at(p)=='look',await text(p))
        await p.fill('#view input','kofeinya'); await p.click('#view .big'); await p.wait_for_timeout(1500)
        v=await text(p); ok('opens by a NoN name',await at(p)=='shop',await at(p)); ok('the name at the top is whole here too',await p.evaluate("(e=>e.scrollWidth<=e.clientWidth)(document.querySelector('.brand b'))")); ok('the language is at hand',await p.locator('.ways select').count()==1); ok('the sum of all networks','$153,49' in v,v[:200]); ok('what came to the seller','$151,95' in v or '$151,96' in v,v[:200]); ok('four payments, not somebody else\'s','Продаж: 4' in v and '555' not in v and '777' not in v,v[:400])
        ok('where each one came from',v.count('Касса · BNB Chain')==1 and v.count('Ссылка или сайт')==3,v[:500]); ok('three ways to be paid','Открыть кассу' in v and 'Сделать ссылку' in v and 'WooCommerce' in v); ok('the address stays in the line of the browser',p.url.endswith('/shop'),p.url)
        if OUT: await p.screenshot(path=OUT+'/2-month.png',full_page=True)
        asked=ch.asked; await p.reload(); await p.wait_for_timeout(1300); ok('a reload comes back here and remembers the shop',await at(p)=='shop' and '$153,49' in await text(p)); ok('a transaction is read from the network once, the empty hint too',ch.asked==asked,(asked,ch.asked))
        ch.back[a[0]['id']]=5*10**18; await p.click('.list button >> nth=0'); await p.wait_for_timeout(500); s=await text(p,'.sheet'); ok('one payment: network, sums, what was given back','BNB Chain' in s and '12,375 USDT' in s and '0,125 USDT' in s and 'Возвращено' in s and '5,00 USDT' in s,s)
        await p.click('.sheet .acts button >> nth=1'); await p.wait_for_timeout(200); ok('how to give the money back','0x'+'77'*20 in await text(p,'.sheet'))
        if OUT: await p.screenshot(path=OUT+'/3-one.png')
        await p.click('.sheet .acts button >> nth=0'); await p.wait_for_timeout(200); ok('a receipt prints without a till on this device',await p.evaluate('window.printed')==1); await p.click('.sheet .big')
        async with p.expect_download() as d: await p.click('.pays>.ghost')
        f=await d.value; rows=list(csv.reader(io.StringIO(open(await f.path(),encoding='utf-8-sig').read()))); ok('the table: a head and four rows, old ones first',len(rows)==5 and rows[1][3]=='0.99' and rows[4][3]=='12.50',rows); ok('the name of the file',f.suggested_filename=='tavarov-pay-'+D.datetime.now().strftime('%Y-%m')+'.csv',f.suggested_filename)
        new=ch.event('bnb:USDT',5000,time.time()); await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await p.wait_for_timeout(1000); ok('a new payment appears by itself','$203,49' in await text(p),(await text(p))[:200])
        await p.click('.way button >> nth=0'); await p.wait_for_timeout(900); ok('from here to the till: the address is filled in, the owner confirms it',await at(p)=='s1' and await p.input_value('#view input.field')==A and await p.locator('.address').is_visible() and await p.is_disabled('#view .big'),await text(p)); ok('and the line of the browser is the till again',p.url.endswith('8813/'),p.url)
        ok('no errors',not p.errs,p.errs); ok('nothing else was asked',not ch.outside,ch.outside); await p.context.close()
        # 2. days and months
        ch=Chain(); first,now=month(ch); y=D.datetime.now().replace(day=1)-D.timedelta(days=1); ch.event('bnb:USDT',2000,now-30); ch.event('bnb:USDC',1000,(D.datetime.now().replace(hour=0,minute=0,second=5)-D.timedelta(days=1)).timestamp()); ch.event('base:USDC',7000,y.replace(hour=12).timestamp())
        p=await open_page(b,ch,1366,900,cfg=CFG,home=True,path='/shop'); await p.wait_for_timeout(1000); ok('a till that is set up opens its own shop',await at(p)=='shop' and 'Кофейня на углу' in await text(p,'#top'),await text(p,'#top'))
        await p.click('.pays .seg button >> nth=0'); await p.wait_for_timeout(900); v=await text(p); ok('one day','Сегодня' in v and '$20,00' in v and 'Продаж: 1' in v,v[:200]); await p.click('.dayline .round >> nth=0'); await p.wait_for_timeout(900); v=await text(p); ok('the day before','$10,00' in v and 'Продаж: 1' in v,v[:200]); ok('forward is open now',await p.is_enabled('.dayline .round >> nth=1'))
        await p.click('.pays .seg button >> nth=1'); await p.wait_for_timeout(900); await p.click('.dayline .round >> nth=0'); await p.wait_for_timeout(900); v=await text(p); ok('the month before','$70,00' in v and 'Продаж: 1' in v or D.datetime.now().day==1 and '$80,00' in v,v[:200])
        await p.click('.dayline .round >> nth=0'); await p.wait_for_timeout(900); ok('an empty month says so','За это время оплат не было' in await text(p))
        await p.keyboard.press('Escape'); await p.wait_for_timeout(300); ok('Esc goes to the till',await at(p)=='till' and p.url.endswith('8813/'),p.url)
        if OUT: await p.click('#top .chip'); await p.wait_for_timeout(200); await p.screenshot(path=OUT+'/4-day.png')
        ok('no errors',not p.errs,p.errs); await p.context.close()
        # 3. from the till's day to everything; goods of this device are named
        ch=Chain(); e=ch.event('bnb:USDT',282,time.time()-20,till=True); ch.event('bnb:USDT',900,time.time()-40); mine=[{'id':e['id'],'no':7,'at':int(time.time()*1000)-20000,'net':'bnb','cur':'USDT','amount':'2.82','received':'2.7918','fee':'0.0282','via':'contract','tx':None,'to':A,'price':{'c':'UAH','a':'120.00','r':'42.7'},'items':[{'n':'Капучино','p':'120.00','q':1}]}]
        p=await open_page(b,ch,390,844,cfg=CFG,store={'tavarov.pay.history.v1':json.dumps(mine)},touch=True,home=True,path='/'); await p.click('#top .chip'); await p.wait_for_timeout(200); await p.click('text=Все оплаты магазина'); await p.wait_for_timeout(1000)
        v=await text(p); ok('both are here, the known one with its goods and price',await at(p)=='shop' and 'Капучино · Касса · BNB Chain' in v and '120,00' in v and '9,00 USDT' in v,v); ok('the sum is in dollars','$11,82' in v,v[:200]); await p.context.close()
        # 4. a PIN guards it on a till
        ch=Chain(); ch.event('bnb:USDT',900,time.time()-40); p=await open_page(b,ch,390,844,cfg=CFG,touch=True,home=True,path='/'); pin=await p.evaluate("(async()=>{const s=Core.newSalt();return {s,h:await Core.pinHash('1234',s)}})()"); await p.context.close()
        p=await open_page(b,ch,390,844,cfg={**CFG,'pin':pin},touch=True,home=True,path='/shop'); await p.wait_for_timeout(300); ok('asks the PIN, the till is behind it',await at(p)=='till' and await p.locator('.sheet input').count()==1,await at(p)); await p.fill('.sheet input','1111'); await p.click('.sheet .big'); await p.wait_for_timeout(700); ok('a wrong PIN stays outside',await at(p)=='till'); await p.fill('.sheet input','1234'); await p.click('.sheet .big'); await p.wait_for_timeout(1500); ok('the right one opens the shop',await at(p)=='shop' and '$9,00' in await text(p),await at(p))
        await p.click('#top .chip'); await p.wait_for_timeout(200); await p.click('#top .round'); await p.wait_for_timeout(200); ok('back at the till it is locked again',await p.locator('.sheet input').count()==1); await p.context.close()
        # 5. our server or the nodes do not answer
        ch=Chain(); ch.hints=False; e=ch.event('bnb:USDT',900,time.time()-40); f=ch.event('bnb:USDT',800,time.time()-50); p=await open_page(b,ch,390,844,cfg=CFG,touch=True,home=True,path='/shop'); await p.wait_for_timeout(700); ok('says that there is no answer','Сеть не отвечает' in await text(p) and 'Продаж: 0' in await text(p),await text(p)); ch.hints=True; ch.deaf.add(f['tx']); await p.wait_for_timeout(9500); v=await text(p); ok('tries again by itself; what was not read is not counted and not hidden','$9,00' in v and 'Сеть не отвечает' in v,v[:300]); ch.deaf.clear(); await p.wait_for_timeout(29000); v=await text(p); ok('and reads the rest later','$17,00' in v and 'Сеть не отвечает' not in v,v[:300]); await p.context.close()
        # 6. a big shop
        ch=Chain(); first,now=month(ch); N=340
        for i in range(N): ch.event(['bnb:USDT','base:USDC','eth:USDC','xlayer:USDT'][i%4],100+i,max(first,now-60-i*(now-first-120)/N),till=i%2==0)
        p=await open_page(b,ch,1366,900,cfg=CFG,home=True,path='/shop'); t0=time.time()
        for _ in range(120):
            await p.wait_for_timeout(250); v=await text(p)
            if f'Продаж: {N}' in v and 'Ищем' not in v: break
        total=sum(100+i for i in range(N))/100; ok(f'{N} payments, the sum is right',f'${total:.2f}'.replace('.',',') in v,v[:120]); print(f'   {N} payments read in {time.time()-t0:.1f} s'); ok('no errors',not p.errs,p.errs[:3]); await p.context.close()
        ch=Chain()
        for i in range(1040): ch.event('bnb:USDT',100,max(first,now-60-i*(now-first-120)/1040))
        p=await open_page(b,ch,1366,900,cfg=CFG,home=True,path='/shop')
        for _ in range(160):
            await p.wait_for_timeout(250); v=await text(p)
            if 'Продаж: 1000' in v and 'Ищем' not in v: break
        ok('more than a thousand: says that it is not everything','Здесь последние 1000 оплат' in v,v[:200]); await p.context.close()
        # 7. the example
        ch=Chain(); p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop'); await p.click('#view .ghost'); await p.wait_for_timeout(500); v=await text(p); ok('the example is a shop with payments, marked as not real',await at(p)=='shop' and 'Касса ·' in v and 'Это пример' in await text(p,'#bars'),v[:200]); ok('the example asks nobody',ch.asked==0); await p.click('.list button >> nth=0'); await p.wait_for_timeout(200); ok('a payment of the example opens','BNB' in await text(p,'.sheet') or 'Base' in await text(p,'.sheet') or 'X Layer' in await text(p,'.sheet') or 'Ethereum' in await text(p,'.sheet')); await p.click('.sheet .big'); await p.click('#bars button'); await p.wait_for_timeout(300); ok('finishing it returns to the question',await at(p)=='look'); await p.context.close()
        p=await open_page(b,ch,390,844,touch=True,home=True,path='/shop',hash='#try'); await p.wait_for_timeout(400); ok('a link opens the example at once',await at(p)=='shop' and 'не настоящие' in await text(p,'#bars'),await at(p)); await p.context.close()
        await b.close()
    print(f'\n{n} checks, {len(bad)} failed'); sys.exit(1 if bad else 0)
asyncio.run(main())
