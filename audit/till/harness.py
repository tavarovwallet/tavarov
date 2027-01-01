import base64,hashlib,datetime as D,asyncio,json,http.server,socketserver,threading,functools,os,subprocess,time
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
# Aptos: a family of its own
APT='0x'+'5a'*32; APTPAY='0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647'
APTTOK={'USDT':'0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b','USDC':'0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b'}
# Solana: a shop's wallet, the accounts of its coins, and a payment the way a node writes it down
SOL='GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB'; SOLPAY='Ew2cTsGyPv7pmn6CyLzV1X1K8A6nBWvJvmkvMY1sM4KU'; SOLBUYER='7B2NcSGvrWXCH5hzGHxEFnnMEbX3fACjyE8nkDPZcgsh'
SOLTOK={'USDT':'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB','USDC':'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'}
_B='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
def b58d(t):
    n=0
    for c in t: n=n*58+_B.index(c)
    return b'\0'*(len(t)-len(t.lstrip('1')))+n.to_bytes((n.bit_length()+7)//8,'big')
def b58e(b):
    n=int.from_bytes(b,'big'); o=''
    while n: n,r=divmod(n,58); o=_B[r]+o
    return '1'*(len(b)-len(b.lstrip(b'\0')))+o
def _curve(b):
    P=2**255-19; y=int.from_bytes(b,'little')&(2**255-1); d=-121665*pow(121666,P-2,P)%P; x=(y*y-1)*pow(d*y*y+1,P-2,P)%P; return y<P and (x==0 or pow(x,(P-1)//2,P)==1)
@functools.lru_cache(None)
def ata(owner,cur):
    for n in range(255,-1,-1):
        h=hashlib.sha256(b58d(owner)+b58d('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')+b58d(SOLTOK[cur])+bytes([n])+b58d('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')+b'ProgramDerivedAddress').digest()
        if not _curve(h): return b58e(h)
PAY={'bnb':'0x1fc681fa250a17e66b57b7150f2eed4e71d1ca35','eth':'0x5046399643c387d93e1467bad3fd7edf3fb459da','base':'0x5046399643c387d93e1467bad3fd7edf3fb459da','xlayer':'0x29a318431053127e2fbf3c0ae9cbaf84cb6aa1d4'}
def netof(u):
    if 'solana' in u or 'solrpc' in u: return 'solana'
    if 'base' in u: return 'base'
    if 'xlayer' in u: return 'xlayer'
    if 'bsc' in u: return 'bnb'
    return 'eth'
class Chain:
    def __init__(s): s.t0=time.time(); s.sales={}; s.logs=[]; s.rcp={}; s.down=False; s.names={'kofeinya':A.lower()}; s.contracts=set(); s.methods=set(); s.rates=True; s.asked=0; s.outside=[]; s.paid=[]; s.hints=True; s.deaf=set(); s.back={}; s.apt=[]; s.sol=[]; s.solslow=set(); s.stand={}; s.lent=[]; s.nolend=False; s.lag=0; s.sentio=True; s.paths=set()
    def event(s,way,cents,at,till=False,to=A,hint=None,stand=False):
        # a payment that is already in the chain and that our server has noticed
        n=way.split(':')[0]; a,d=TOK[way]; i=len(s.paid)+1; pad=lambda x:'0x'+'0'*24+x.lower()[2:]; w=lambda x:hex(x)[2:].zfill(64)
        tx='0x'+hex(i)[2:].zfill(64); u=int(cents*10**(d-2)); inv=hex(0xabc000+i)[2:].zfill(32)+('0'*30+'01' if stand else ('0' if till else '7')*32)
        s.rcp[tx]={'logs':[{'address':PAY[n],'topics':['0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861',pad(to),pad('0x'+'77'*20),pad(a)],'data':'0x'+w(u-u//100)+w(u//100)+w(0)+inv}]}
        s.logs.append((n,s.height(n)-int((time.time()-at)/{'bnb':.45,'eth':12,'base':.2,'xlayer':1}[n]),dict(s.rcp[tx]['logs'][0],transactionHash=tx)))
        s.sales[(n,'0x'+inv)]=(to,u,'0x'+'77'*20,a); s.paid.append({'net':n,'tx':tx,'at':int(at),'to':(hint or to).lower(),'id':'0x'+inv}); return s.paid[-1]
    def hint(s,u):
        q=dict(x.split('=') for x in u.split('?')[1].split('&')); l=sorted([p for p in s.paid if p['to']==q['to'].lower() and int(q['since'])<=p['at']<int(q['until'])],key=lambda p:-p['at']); o,m=int(q['offset']),int(q['limit'])
        return {'sales':[{k:p[k] for k in('net','tx','at')} for p in l[o:o+m]],'more':len(l)>o+m}
    # ---- the amount an open sale lends to the printed code: the same rules as functions/api/stand.js
    def lend(s,m,u,body):
        now=time.time()
        if m=='POST':
            o=json.loads(body); c=base64.b32encode(hashlib.sha256(('tavarov-stand:'+o['k']).encode()).digest())[:16].decode(); s.lent.append(dict(o,c=c)); assert set(o)=={'k','n','a','i'}
            if c in s.stand and o['n']<=s.stand[c]['n']: return {'ok':False,'late':True,'n':s.stand[c]['n']}
            s.stand[c]={'n':o['n'],'a':o['a'],'i':o['i'],'until':now+900}; return {'ok':True,'left':900 if o['a'] else 0}
        r=s.stand.get(u.split('c=')[1]); return {'a':r['a'],'i':r['i'],'left':int(r['until']-now)} if r and r['a'] and r['until']>now else {'empty':True}
    # ---- Solana
    def sol_in(s,to,cents,cur='USDT',inv=None,at=None,pay=True):
        s.sol.append({'sig':b58e(hashlib.sha512(b'%d'%len(s.sol)).digest()),'at':at or time.time(),'to':to,'u':cents*10000,'cur':cur,'inv':inv,'pay':pay}); return s.sol[-1]
    def sol_answer(s,u,m,p):
        s.asked+=1; s.methods.add(m); own='public' if 'publicnode' in u else 'ours'
        if own in s.solslow: return [] if m=='getSignaturesForAddress' else None
        ref=lambda x:b58e(bytes.fromhex(x['inv'][2:])); touched=lambda x:{ata(x['to'],x['cur']),x['to'],SOLBUYER,*([ref(x),ata(SOLPAY,x['cur'])] if x['pay'] else [])}
        if m=='getSignaturesForAddress':
            l=sorted([x for x in s.sol if p[0] in touched(x) and (own=='ours' or time.time()-x['at']<7200)],key=lambda x:-x['at']); b=p[1].get('before')
            if b: l=l[[x['sig'] for x in l].index(b)+1:]
            return [{'signature':x['sig'],'slot':1,'err':None,'blockTime':int(x['at']),'memo':None,'confirmationStatus':'finalized'} for x in l[:p[1]['limit']]]
        if m=='getTransaction':
            x=next((x for x in s.sol if x['sig']==p[0] and (own=='ours' or time.time()-x['at']<7200)),None)
            if not x: return None
            fee=x['u']//100 if x['pay'] else 0; T='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'; k=[SOLBUYER,ata(SOLBUYER,x['cur']),ata(x['to'],x['cur']),ata(SOLPAY,x['cur']),SOLTOK[x['cur']],T]+([ref(x)] if x['pay'] else [])
            mv=lambda to,n,mark=[]:{'programIdIndex':5,'accounts':[1,4,to,0]+mark,'data':b58e(bytes([12])+n.to_bytes(8,'little')+bytes([6])),'stackHeight':1}
            bal=lambda n:[{'accountIndex':2,'mint':SOLTOK[x['cur']],'owner':x['to'],'programId':T,'uiTokenAmount':{'amount':str(n),'decimals':6}}]
            return {'blockTime':int(x['at']),'slot':1,'version':'legacy','meta':{'err':None,'fee':5000,'innerInstructions':[],'loadedAddresses':{'writable':[],'readonly':[]},'preTokenBalances':bal(5),'postTokenBalances':bal(5+x['u']-fee)},
                'transaction':{'signatures':[x['sig']],'message':{'header':{'numRequiredSignatures':1,'numReadonlySignedAccounts':0,'numReadonlyUnsignedAccounts':len(k)-4},'accountKeys':k,'recentBlockhash':SOLPAY,'instructions':[mv(2,x['u']-fee,[6] if x['pay'] else [])]+([mv(3,fee)] if fee else [])}}}
        raise ValueError(m)
    # ---- Aptos: ledger versions go with the time; the module marks an invoice, the search is a little behind
    def version(s,at=None): return 8700000000+int(((at or time.time())-s.t0)*130)
    def apt_in(s,to,cents,cur='USDT',inv=None,at=None,pay=True,by='0x'+'99'*32):
        at=at or time.time(); u=cents*10000; v=s.version(at)+len(s.apt)+1; s.apt.append({'v':v,'at':at,'to':to,'u':u,'cur':cur,'inv':inv,'pay':pay,'by':by,'tx':'0x'+hex(v)[2:].zfill(64)}); return s.apt[-1]
    def apt_answer(s,u,body):
        p=u.split('/v1',1)[1] or '/'; s.paths.add(p.split('/')[1]); s.asked+=1
        if p=='/': return 200,{'chain_id':1,'ledger_version':str(s.version()),'ledger_timestamp':str(int(time.time()*1e6))}
        if p.endswith('/item'):
            k=body['key']; ok=body['key_type']==APTPAY+'::pay::ReceiptKey' and body['value_type']=='bool' and any(x['pay'] and x['to']==k['merchant'] and x['inv']==k['invoice'] for x in s.apt)
            return (200,True) if ok else (404,{'message':'Table Item not found','error_code':'table_item_not_found','vm_error_code':None})
        if p.startswith('/transactions/by_version/'):
            x=next((x for x in s.apt if str(x['v'])==p.split('/')[-1]),None)
            if not x: return 404,{'message':'not found','error_code':'version_not_found'}
            if 'sentio' not in u and time.time()-x['at']>86400*12: return 410,{'message':'pruned','error_code':'version_pruned'}
            fee=x['u']//100; ev=[{'type':'0x1::fungible_asset::Deposit','data':{'amount':str(x['u'])}}]
            if x['pay']: ev.append({'type':APTPAY+'::pay::Paid','data':{'amount':str(x['u']),'asset':APTTOK[x['cur']],'fee':str(fee),'fee_bps':'100','invoice':x['inv'],'merchant':x['to'],'partner':'0x0','payer':x['by'],'to_merchant':str(x['u']-fee),'to_partner':'0'}})
            return 200,{'type':'user_transaction','version':str(x['v']),'hash':x['tx'],'success':True,'timestamp':str(int(x['at']*1e6)),'events':ev}
        if p=='/graphql':
            q,v=body['query'],body['variables']; t=lambda x:D.datetime.fromtimestamp(x,D.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')
            if 'current_fungible_asset_balances' in q: return 200,{'data':{'current_fungible_asset_balances':[{'asset_type':'0xa'}] if any(x['to']==v['a'] for x in s.apt) else []}}
            l=[x for x in s.apt if x['to']==v['a'] and time.time()-x['at']>=s.lag]
            l=[x for x in l if x['v']>=v['v']] if 'v' in v else [x for x in l if x['pay'] and v['f']==APTPAY+'::pay::pay' and v['from']<=t(x['at'])<v['to']]; l.sort(key=lambda x:-x['v'])
            if 'o' in v: l=l[v['o']:v['o']+100]
            return 200,{'data':{'fungible_asset_activities':[{'transaction_version':x['v'],'transaction_timestamp':t(x['at']),'asset_type':APTTOK[x['cur']],'amount':x['u']*99//100 if x['pay'] else x['u'],'entry_function_id_str':APTPAY+'::pay::pay' if x['pay'] else '0x1::primary_fungible_store::transfer'} for x in l]}}
        raise ValueError(p)
    def height(s,n): return 1000000+int((time.time()-s.t0)/{'bnb':.45,'eth':1.5,'base':.2,'xlayer':1}[n])
    def pay(s,sale,way='bnb:USDT',cents=None,to=None):
        n=way.split(':')[0]
        if n=='aptos': return s.apt_in(to or sale['apt'],int(cents or sale['cents']),way.split(':')[1],sale['id'].lower())
        if n=='solana': return s.sol_in(to or sale['sol'],int(cents or sale['cents']),way.split(':')[1],sale['id'].lower())
        a,d=TOK[way]; s.sales[(n,sale['id'].lower())]=(to or sale['to'],int(cents or sale['cents'])*10**(d-2),'0x'+'77'*20,a)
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
            return [dict(l,blockNumber=hex(b)) for k,b,l in s.logs if k==n and f<=b<=t and l['address'].lower() in [x.lower() for x in ads] and all(want is None or got.lower()==want.lower() for want,got in zip(q['topics'],l['topics']))]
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
        if u.startswith('https://wallet.tavarov.com/api/stand'):
            if s.nolend: return await route.abort()
            return await route.fulfill(status=200,headers=hd,content_type='application/json',body=json.dumps(s.lend(route.request.method,u,route.request.post_data)))
        if 'aptoslabs.com/v1' in u or 'sentio.xyz/aptos/v1' in u:
            if 'sentio' in u and not s.sentio: return await route.abort()
            try: code,r=s.apt_answer(u,json.loads(route.request.post_data) if route.request.method=='POST' else None)
            except Exception as e: s.outside.append(u+' '+repr(e)); return await route.abort()
            return await route.fulfill(status=code,headers=hd,content_type='application/json',body=json.dumps(r))
        if route.request.method!='POST': s.outside.append(u); return await route.abort()
        q=json.loads(route.request.post_data); 
        try: r=s.sol_answer(u,q['method'],q['params']) if netof(u)=='solana' else s.answer(netof(u),q['method'],q['params'])
        except Exception as e: s.outside.append(u+' '+q['method']); return await route.abort()
        await route.fulfill(status=200,headers=hd,content_type='application/json',body=json.dumps({'jsonrpc':'2.0','id':q['id'],'result':r}))
async def open_page(b,chain,w=1366,h=768,lang='ru-RU',cfg=None,store=None,scale=1,touch=False,look='light',hash='',port=8813,home=False,path='/index.html'):
    c=await b.new_context(viewport={'width':w,'height':h},locale=lang,device_scale_factor=scale,has_touch=touch,is_mobile=touch,color_scheme=look,accept_downloads=True); p=await c.new_page(); p.errs=[]
    p.on('pageerror',lambda e:p.errs.append(str(e))); p.on('console',lambda m:p.errs.append(m.text) if m.type=='error' and 'ERR_' not in m.text and '500' not in m.text and '404' not in m.text and '410' not in m.text else None)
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
