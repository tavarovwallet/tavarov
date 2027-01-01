import os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from harness import *
CHECK="""(W)=>{const out=[];if(innerWidth>W)out.push("the page is wider than the phone: "+innerWidth);if(document.documentElement.scrollWidth>W+1)out.push('page '+document.documentElement.scrollWidth);
for(const e of document.querySelectorAll('button,a.ghost,.tabs,.bar,h1,h2,.figure,.label,.hint,.pair,.lead,.under,.month b,.list b,summary,.set-link,.seg button,.card p,.address')){const r=e.getBoundingClientRect();if(!r.width||e.closest('.goods'))continue;if(r.right>W+1||r.left<-1)out.push(e.tagName+'.'+e.className+' out '+Math.round(r.left)+'..'+Math.round(r.right)+' '+e.textContent.slice(0,40));if(e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflow!=='hidden'&&getComputedStyle(e).display!=='inline')out.push(e.tagName+'.'+e.className+' cut '+e.scrollWidth+'>'+e.clientWidth+' '+e.textContent.slice(0,40))}
const c=document.getElementById('charge');if(c){const r=c.getBoundingClientRect();if(r.bottom>innerHeight+1)out.push('charge below the screen '+Math.round(r.bottom)+'>'+innerHeight);const s=document.querySelector('.pad>.plain').getBoundingClientRect();if(s.bottom>innerHeight+1||s.top<r.bottom-1)out.push('the reusable code button '+Math.round(s.top)+'..'+Math.round(s.bottom)+'>'+innerHeight)}
const q=document.querySelector('.card');if(q){const r=q.getBoundingClientRect();if(r.bottom>innerHeight+1&&innerHeight>600)out.push('code below the screen '+Math.round(r.bottom)+'>'+innerHeight)}
return out}"""
async def main():
    port=8820+int(sys.argv[1]); serve(port); bad=0; n=0
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        for (w,h) in (((320,568),(360,640),(390,844),(768,1024),(1024,768),(1366,768),(1920,1080))[int(sys.argv[1])],):
            for l in ('en','ru','es','tr','pt','tg','id'):
                ch=Chain(); big=dict(CFG,cur='IDR',shop='Café Aroma de la Esquina Vieja',pin=None,foot='Thank you!',changed=int(time.time()*1000),apt=APT,sol=SOL,routes=CFG['routes']+['aptos:USDT','aptos:USDC','solana:USDT','solana:USDC']); touch=w<900
                p=await open_page(b,ch,w,h,port=port,lang='en-US',store={'tavarov.pay.lang.v1':l},touch=touch)
                async def look(name):
                    nonlocal bad,n
                    n+=1; o=await p.evaluate(CHECK,w)
                    if o: bad+=1; print(w,h,l,name,o[:4]); await p.screenshot(path=f'/tmp/till-bad-{w}-{l}-{name}.png')
                await look('s1'); await p.fill('#view input.field',A); await p.wait_for_timeout(650); await look('s1b'); await p.check('.tick input'); await p.click('#view .big'); await look('s2'); await p.context.close()
                p=await open_page(b,ch,w,h,port=port,lang='en-US',cfg=big,store={'tavarov.pay.lang.v1':l,'tavarov.pay.history.v1':day(5)},touch=touch)
                await look('till'); await p.click('.pad>.plain'); await p.wait_for_timeout(150); await look('stand')
                if l in ('ru','pt','tg'):
                    ch.event('bnb:USDT',123456,time.time(),stand=True)
                    for i in range(170):
                        await p.wait_for_timeout(100)
                        if await p.evaluate('document.body.dataset.screen')=='paid': break
                    await look('stand-paid'); await p.click('.done .big'); await look('stand-last')
                await p.click('.acts .ghost >> nth=3')
                for k in '18471000': await p.click(f'.keys button:text-is("{k}")')
                await look('till-typed'); await p.click('#charge'); await p.wait_for_timeout(600); await look('wait'); s=await p.evaluate("JSON.parse(localStorage.getItem('tavarov.pay.open.v1'))")
                if l in ('es','pt','id'):                                   # the question about a payment by the printed code
                    ch.event('bnb:USDT',int(s['cents']),time.time(),stand=True)
                    for i in range(150):
                        await p.wait_for_timeout(100)
                        if await p.evaluate("!!document.querySelector('.odd')"): break
                    await look('asked'); await p.click('.odd .plain')
                ch.pay(s)
                for i in range(60):
                    await p.wait_for_timeout(120); st=await p.evaluate('document.body.dataset.screen')
                    if st=='seen' and i>=0: await look('seen'); break
                for i in range(90):
                    await p.wait_for_timeout(120)
                    if await p.evaluate('document.body.dataset.screen')=='paid': break
                await look('paid'); await p.click('.done .big'); await p.click('.tabs button >> nth=1'); await p.wait_for_timeout(900); await look('pays'); await p.click('.dayhead'); await look('day'); await p.keyboard.press('Escape'); await p.click('.list button'); await p.click('.sheet .acts .ghost >> nth=1'); await look('sale'); await p.click('.sheet>.plain'); await p.click('#top .round'); await look('set')
                for i in range(await p.locator('.settings summary').count()): await p.locator(".settings summary").nth(i).evaluate("e=>e.click()"); await p.wait_for_timeout(30); await look('set'+str(i))
                await p.locator(".settings summary").nth(0).evaluate("e=>{if(!e.parentNode.open)e.click()}"); await p.wait_for_timeout(60); await p.click('.inner .acts .ghost'); await look('apt')
                for v in (A,'0x'+'77'*32): await p.fill('.sheet .field',v); await p.wait_for_timeout(600); await look('apt-'+v[2:6])
                await p.click('.sheet .plain'); await p.click('.inner .acts .ghost >> nth=2'); await look('sol')
                for v in (A,SOLBUYER): await p.fill('.sheet .field',v); await p.wait_for_timeout(600); await look('sol-'+v[:4])
                if p.errs: print('ERR',p.errs[:2])
                await p.context.close()
                # the shop dashboard: a new device, a full month, one payment, a day, an empty month, the example
                now=time.time()
                for i,(way,c) in enumerate((('bnb:USDT',1250),('eth:USDT',1999900),('xlayer:USDC',99),('base:USDC',250000))): ch.event(way,c,now-60*(i+1),till=i%2==0)
                p=await open_page(b,ch,w,h,port=port,lang='en-US',store={'tavarov.pay.lang.v1':l},touch=touch,home=True,path='/shop'); await look('look')
                for v in ('TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE','nobody_here'): await p.fill('#view input.field',v); await p.click('#view .big'); await p.wait_for_timeout(250); await look('look-'+v[:3])
                await p.fill('#view input.field',A); await p.click('#view .big'); await p.wait_for_timeout(900); await look('shop'); await p.click('.list button'); await p.wait_for_timeout(200); await p.click('.sheet .acts .ghost >> nth=1'); await look('shop-one'); await p.context.close()
                p=await open_page(b,Chain(),w,h,port=port,lang='en-US',cfg=big,store={'tavarov.pay.lang.v1':l},touch=touch,home=True,path='/shop'); await p.wait_for_timeout(600); await look('shop-empty'); await p.click('.ways button >> nth=1'); await look('site'); await p.context.close()
                p=await open_page(b,ch,w,h,port=port,lang='en-US',cfg=dict(big,pin={'s':'00','h':'00'}),store={'tavarov.pay.lang.v1':l,'tavarov.pay.history.v1':day(5)},touch=touch,home=True,path='/shop'); await p.wait_for_timeout(300); await look('shop-pin'); await p.click('.pays>.ghost'); await look('pin'); await p.context.close()
                p=await open_page(b,ch,w,h,port=port,lang='en-US',cfg=big,store={'tavarov.pay.lang.v1':l},touch=touch,home=True,path='/shop'); await p.wait_for_timeout(700); await look('shop-till')
                if p.errs: print('ERR',p.errs[:2])
                await p.context.close(); p=await open_page(b,ch,w,h,port=port,lang='en-US',store={'tavarov.pay.lang.v1':l},touch=touch,home=True,path='/shop',hash='#try'); await look('shop-example')
                if p.errs: print('ERR',p.errs[:2])
                await p.context.close()
        await b.close(); print(n,'screens,',bad,'with something wrong')
asyncio.run(main())
