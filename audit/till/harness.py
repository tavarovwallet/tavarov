import asyncio,json,http.server,socketserver,threading,functools,os,subprocess,time
from playwright.async_api import async_playwright
ROOT=os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','till','www'))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def translate_path(self,p): return super().translate_path('/index.html' if p.split('?')[0].split('#')[0]=='/shop' else p)     # as in _redirects
socketserver.ThreadingTCPServer.allow_reuse_address=True
_s={}
def serve(port=8813,root=ROOT):
    if port in _s: return
    s=socketserver.ThreadingTCPServer(('127.0.0.1',port),functools.partial(H,directory=root)); threading.Thread(target=s.serve_forever,daemon=True).start(); _s[port]=s
A='0x5e11e7C0FfeE000000000000000000000000BEeF'
TOK={'bnb:USDT':('0x55d398326f99059ff775485246999027b3197955',18),'bnb:USDC':('0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',18),'base:USDC':('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',6),'eth:USDT':('0xdac17f958d2ee523a2206206994597c13d831ec7',6),'xlayer:USDT':('0x779ded0c9e1022225f8e0630b35a9b54be713736',6),'eth:USDC':('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',6),'xlayer:USDC':('0xb6ceceab302e2e4948951ee7843fc24e92933061',6)}
PAY={'bnb':'0x1fc681fa250a17e66b57b7150f2eed4e71d1ca35','eth':'0x5046399643c387d93e1467bad3fd7edf3fb459da','base':'0x5046399643c387d93e1467bad3fd7edf3fb459da','xlayer':'0x29a318431053127e2fbf3c0ae9cbaf84cb6aa1d4'}
def netof(u):
    if 'base' in u: return 'base'
    if 'xlayer' in u: return 'xlayer'
    if 'bsc' in u: return 'bnb'
    return 'eth'
class Chain:
    def __init__(s): s.t0=time.time(); s.sales={}; s.logs=[]; s.rcp={}; s.down=False; s.names={'kofeinya':A.lower()}; s.contracts=set(); s.methods=set(); s.rates=True; s.asked=0; s.outside=[]; s.paid=[]; s.hints=True; s.deaf=set(); s.back={}
    def event(s,way,cents,at,till=False,to=A,hint=None):
        # a payment that is already in the chain and that our server has noticed
        n=way.split(':')[0]; a,d=TOK[way]; i=len(s.paid)+1; pad=lambda x:'0x'+'0'*24+x.lower()[2:]; w=lambda x:hex(x)[2:].zfill(64)
        tx='0x'+hex(i)[2:].zfill(64); u=cents*10**(d-2); inv=hex(0xabc000+i)[2:].zfill(32)+('0' if till else '7')*32
        s.rcp[tx]={'logs':[{'address':PAY[n],'topics':['0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861',pad(to),pad('0x'+'77'*20),pad(a)],'data':'0x'+w(u-u//100)+w(u//100)+w(0)+inv}]}
        s.sales[(n,'0x'+inv)]=(to,u,'0x'+'77'*20,a); s.paid.append({'net':n,'tx':tx,'at':int(at),'to':(hint or to).lower(),'id':'0x'+inv}); return s.paid[-1]
    def hint(s,u):
        q=dict(x.split('=') for x in u.split('?')[1].split('&')); l=sorted([p for p in s.paid if p['to']==q['to'].lower() and int(q['since'])<=p['at']<int(q['until'])],key=lambda p:-p['at']); o,m=int(q['offset']),int(q['limit'])
        return {'sales':[{k:p[k] for k in('net','tx','at')} for p in l[o:o+m]],'more':len(l)>o+m}
    def height(s,n): return 1000000+int((time.time()-s.t0)/{'bnb':.45,'eth':1.5,'base':.2,'xlayer':1}[n])
    def pay(s,sale,way='bnb:USDT',cents=None,to=None):
        n=way.split(':')[0]; a,d=TOK[way]; s.sales[(n,sale['id'].lower())]=(to or sale['to'],int(cents or sale['cents'])*10**(d-2),'0x'+'77'*20,a)
    def transfer(s,to,way,cents,tx):
        n=way.split(':')[0]; a,d=TOK[way]; pad=lambda x:'0x'+'0'*24+x.lower()[2:]
        s.logs.append((n,s.height(n)+1,{'address':a,'topics':['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',pad('0x'+'99'*20),pad(to)],'data':'0x'+hex(cents*10**(d-2))[2:].zfill(64),'transactionHash':tx}))
    def answer(s,n,m,p):
        s.methods.add(m); s.asked+=1; w=lambda x:hex(x)[2:].zfill(64)
        if m=='eth_blockNumber': return hex(s.height(n))
        if m=='eth_getCode': return '0x6001' if n in s.contracts else '0x'
        if m=='eth_getTransactionReceipt': return None if p[0] in s.deaf else s.rcp.get(p[0],{'logs':[]})
        if m=='eth_getLogs':
            q=p[0]; f,t=int(q['fromBlock'],16),int(q['toBlock'],16); ads=q['address'] if isinstance(q['address'],list) else [q['address']]
            return [dict(l,blockNumber=hex(b)) for k,b,l in s.logs if k==n and f<=b<=t and l['address'].lower() in [x.lower() for x in ads] and l['topics'][0]==q['topics'][0]]
        if m=='eth_call':
            d=p[0]['data']
            if d.startswith('0x38d56afe'):
                x=s.sales.get((n,'0x'+d[10:].lower()))
                return '0x'+(''.join(['0'*24+x[0].lower()[2:],w(x[1]),'0'*24+x[2][2:],w(s.back.get('0x'+d[10:].lower(),0)),'0'*24+x[3][2:],w(0),w(0)]) if x else '0'*448)
            if d.startswith('0xccf1454a'):
                L=int(d[74:138],16); nm=bytes.fromhex(d[138:138+L*2]).decode(); return '0x'+'0'*24+s.names.get(nm,'0x'+'0'*40)[2:]
            if d.startswith('0x24a9d853'): return '0x'+w(100)
        raise ValueError(m)
    async def route(s,route):
        u=route.request.url
        if u.startswith(('http://127.0.0.1','http://localhost')) or u.startswith('blob:') or u.startswith('data:'): return await route.continue_()
        if s.down: return await route.abort()
        hd={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
        if route.request.method=='OPTIONS': return await route.fulfill(status=204,headers=hd)
        if 'er-api' in u: return await route.fulfill(status=200 if s.rates else 500,headers=hd,content_type='application/json',body=json.dumps({'result':'success','time_last_update_unix':int(time.time())-3600,'rates':{'EUR':.93791,'UAH':42.7051,'IDR':18471,'BRL':5.6804,'TJS':10.61,'JPY':162.79}}))
        if 'frankfurter' in u: return await route.fulfill(status=500,headers=hd,body='{}')
        if u.startswith('https://wallet.tavarov.com/api/sales?'): return await route.fulfill(status=200 if s.hints else 503,headers=hd,content_type='application/json',body=json.dumps(s.hint(u) if s.hints else {'error':'x'}))
        if route.request.method!='POST': s.outside.append(u); return await route.abort()
        q=json.loads(route.request.post_data); 
        try: r=s.answer(netof(u),q['method'],q['params'])
        except Exception as e: s.outside.append(u+' '+q['method']); return await route.abort()
        await route.fulfill(status=200,headers=hd,content_type='application/json',body=json.dumps({'jsonrpc':'2.0','id':q['id'],'result':r}))
async def open_page(b,chain,w=1366,h=768,lang='ru-RU',cfg=None,store=None,scale=1,touch=False,look='light',hash='',port=8813,home=False,path='/index.html'):
    c=await b.new_context(viewport={'width':w,'height':h},locale=lang,device_scale_factor=scale,has_touch=touch,is_mobile=touch,color_scheme=look,accept_downloads=True); p=await c.new_page(); p.errs=[]
    p.on('pageerror',lambda e:p.errs.append(str(e))); p.on('console',lambda m:p.errs.append(m.text) if m.type=='error' and 'ERR_' not in m.text and '500' not in m.text else None)
    await c.route('**/*',chain.route)
    init={}
    if cfg: init['tavarov.pay.cfg.v1']=json.dumps(cfg)
    init.update(store or {})
    if init: await c.add_init_script('if(!sessionStorage.t){sessionStorage.t=1;'+''.join(f'localStorage.setItem({json.dumps(k)},{json.dumps(v)});' for k,v in init.items())+'}window.print=()=>{window.printed=(window.printed||0)+1}')
    else: await c.add_init_script('window.print=()=>{window.printed=(window.printed||0)+1}')
    await p.goto(f'http://{"localhost" if home else "127.0.0.1"}:{port}{path}{hash}'); await p.wait_for_timeout(500); return p
CFG={'address':A,'name':'','shop':'Кофейня на углу','routes':['bnb:USDT','bnb:USDC','base:USDC'],'cur':'UAH','goods':[{'n':'Капучино','p':'120.00'},{'n':'Латте','p':'140.00'},{'n':'Круассан','p':'95.00'},{'n':'Чизкейк','p':'180.00'},{'n':'Вода','p':'40.00'}],'sound':True}
def day(n=9):
    import random; random.seed(4); r=[]; now=int(time.time()*1000)
    for i in range(n):
        a=random.choice([12000,14000,9500,21500,35500]); usd=-(-a*10000//427051)
        r.append({'id':'0x'+hex(i+1)[2:].zfill(64),'no':n-i,'at':now-(i*7+2)*60000,'net':random.choice(['bnb','bnb','base']),'cur':'USDT','amount':f'{usd//100}.{usd%100:02d}','received':f'{usd*99/10000:.4f}','fee':f'{usd/10000:.4f}','via':'contract','tx':'0x'+'ab'*32,'from':'0x'+'77'*20,'to':A,'price':{'c':'UAH','a':f'{a//100}.{a%100:02d}','r':'42.7051'},'items':[{'n':random.choice(['Капучино','Латте','Круассан']),'q':1,'p':f'{a//100}.00'}]})
    return json.dumps(r)
