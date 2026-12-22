import http from 'http'; import crypto from 'crypto';
const inv={},ord={}; let down=false,rates={EUR:'1.0842',JPY:'0.0064'},log=[];
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d).on('end',()=>{const j=(c,o)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(o))};const u=q.url;
if(u=='/_state')return j(200,{inv,log}); if(u=='/_set'){const o=JSON.parse(b);if('down'in o)down=o.down;if(o.rates)rates=o.rates;if(o.id)Object.assign(inv[o.id],o.p);return j(200,{})}
log.push(q.method+' '+u); if(down)return j(503,{error:{code:'network',message:'down'}});
let m;if(m=u.match(/^\/rate\/(\w+)$/))return rates[m[1]]?j(200,{currency:m[1],usd:rates[m[1]]}):j(503,{error:{code:'no_rate',message:'no'}});
if(m=u.match(/^\/invoices\/(0x\w+)$/))return inv[m[1]]?j(200,inv[m[1]]):j(404,{error:{code:'not_found',message:'x'}});
if(u=='/invoices'){const o=JSON.parse(b);const net={ethereum:'eth'}[o.network]||o.network||'bnb';if(net=='base'&&o.currency=='USDT')return j(400,{error:{code:'bad_currency',message:'x'}});
const p=ord[o.order_id]&&inv[ord[o.order_id]];if(p){if(p.status=='paid')return j(409,{error:{code:'order_paid',message:'p'}});if(p.status=='pending'){if(p.amount!==o.amount||p.currency!==o.currency||p.network!==net)return j(409,{error:{code:'order_exists',message:'e'}});return j(200,p)}}
const id='0x'+crypto.randomBytes(32).toString('hex');inv[id]={id,livemode:true,status:'pending',amount:o.amount,currency:o.currency,network:net,payment_url:'https://wallet.tavarov.com/pay#p='+id.slice(2,12),expires_at:Math.floor(Date.now()/1000)+3600,order_id:o.order_id,solana_address:o.solana_address,aptos_address:o.aptos_address,metadata:o.metadata};ord[o.order_id]=id;return j(201,inv[id])}
j(404,{error:{code:'nf',message:'x'}})})}).listen(8898);
