(() => {
  'use strict';
  // Match www/invoice.html: reject token accounts and malformed public keys.
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function b58dec(str, len){
    if (typeof str !== 'string' || !str) throw new Error('bad base58');
    let num = 0n;
    for (const ch of str){ const i = B58.indexOf(ch); if (i < 0) throw new Error('bad base58'); num = num * 58n + BigInt(i); }
    const bytes = [];
    while (num > 0n){ bytes.unshift(Number(num & 255n)); num >>= 8n; }
    for (const ch of str){ if (ch === '1') bytes.unshift(0); else break; }
    if (len !== undefined){
      if (bytes.length > len) throw new Error('bad length');
      while (bytes.length < len) bytes.unshift(0);
    }
    return new Uint8Array(bytes);
  }
  /* Адрес Solana — 32 байта. Пустая строка, лишние буквы, 31 байт — нет. */
  function isAddress(s){
    if (typeof s !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
    try{ return b58dec(s).length === 32; } catch(e){ return false; }
  }
  const P = 2n ** 255n - 19n;
  const D = (-121665n * modInv(121666n)) % P;
  function mod(a){ const r = a % P; return r >= 0n ? r : r + P; }
  function pow(b, e){ let r = 1n; b = mod(b); while (e > 0n){ if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; }
  function modInv(a){ return pow(a, P - 2n); }
  function isOnCurve(bytes){
    let y = 0n;
    for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
    if (y >= P) return false;
    const y2 = y * y % P;
    const u = mod(y2 - 1n), v = mod(D * y2 + 1n);
    const x2 = u * modInv(v) % P;
    if (x2 === 0n) return true;
    return pow(x2, (P - 1n) / 2n) === 1n;      // критерий Эйлера: квадрат ли
  }
  // Full 64-digit form only (AIP-40). Padding a shorter one could turn a
  // badly copied address into somebody else's. EVM addresses are refused too.
  function aptosAddress(s){
    return /^0x[0-9a-fA-F]{64}$/.test(s)&&BigInt(s)>0xffn?s.toLowerCase():null;
  }
  const $ = id => document.getElementById(id);
  const words = {
    en:['Accept crypto','payments.','Share a payment link and get USDT or USDC directly in your wallet.','Amount','Network','Your wallet address','Create payment link','No registration required','Enter a positive amount with up to % decimals.','Check the recipient address for this network.','Payment link','Copy link','Copied','New payment link','Expires in','Expired','Select and copy the link manually.','Currency'],
    ru:['Принимайте','криптовалюту','Отправьте ссылку и получите USDT или USDC прямо на свой кошелёк.','Сумма','Сеть','Адрес вашего кошелька','Создать ссылку на оплату','Без регистрации','Введите сумму больше нуля, до % знаков после запятой.','Проверьте адрес получателя в выбранной сети.','Ссылка на оплату','Скопировать ссылку','Скопировано','Новая ссылка','Осталось','Срок истёк','Скопируйте ссылку вручную.','Валюта'],
    es:['Acepta pagos','en cripto.','Comparte un enlace y recibe USDT o USDC en tu billetera.','Importe','Red','Tu dirección','Crear enlace de pago','Sin registro','Importe positivo con hasta % decimales.','Revisa la dirección en esta red.','Enlace de pago','Copiar enlace','Copiado','Nuevo enlace','Caduca en','Caducado','Copia el enlace manualmente.','Moneda'],
    pt:['Aceite cripto','em pagamentos.','Envie um link e receba USDT ou USDC na sua carteira.','Valor','Rede','Endereço da carteira','Criar link de pagamento','Sem cadastro','Valor positivo com até % casas decimais.','Confira o endereço na rede escolhida.','Link de pagamento','Copiar link','Copiado','Novo link','Expira em','Expirado','Copie o link manualmente.','Moeda'],
    tr:['Kripto ödeme','alın.','Bağlantı paylaşarak cüzdanınıza USDT veya USDC alın.','Tutar','Ağ','Cüzdan adresiniz','Ödeme bağlantısı oluştur','Kayıt gerekmez','En fazla % ondalık basamaklı pozitif tutar girin.','Bu ağ için adresi kontrol edin.','Ödeme bağlantısı','Bağlantıyı kopyala','Kopyalandı','Yeni bağlantı','Kalan süre','Süre doldu','Bağlantıyı elle kopyalayın.','Para birimi'],
    tg:['Бо крипто','пардохт гиред.','Пайванд фиристед ва USDT ё USDC-ро ба ҳамёни худ гиред.','Маблағ','Шабака','Суроғаи ҳамён','Сохтани пайванди пардохт','Бе бақайдгирӣ','Маблағи мусбат бо то % рақам пас аз вергул ворид кунед.','Суроғаи ин шабакаро санҷед.','Пайванди пардохт','Нусха гирифтан','Нусха шуд','Пайванди нав','Вақти боқимонда','Муҳлат гузашт','Пайвандро дастӣ нусха гиред.','Асъор'],
    id:['Terima','pembayaran kripto.','Bagikan tautan dan terima USDT atau USDC langsung di dompet Anda.','Jumlah','Jaringan','Alamat dompet Anda','Buat tautan pembayaran','Tanpa pendaftaran','Masukkan jumlah positif hingga % desimal.','Periksa alamat di jaringan ini.','Tautan pembayaran','Salin tautan','Disalin','Tautan baru','Kedaluwarsa dalam','Kedaluwarsa','Salin tautan secara manual.','Mata uang']
  };
  let w, timer, expires, flow;
  const hex = size => Array.from(crypto.getRandomValues(new Uint8Array(size)), n => n.toString(16).padStart(2,'0')).join('');
  function track(step, id) {
    fetch('https://wallet.tavarov.com/api/link-event',{method:'POST',body:step+':'+id,
      credentials:'omit',referrerPolicy:'no-referrer',keepalive:true}).catch(()=>{});
  }
  function sync() {
    const net = $('network').value;
    $('money').disabled = net === 'base';
    if (net === 'base') $('money').value='USDC';
    const usd = $('money').value==='USDC';
    $('unit').textContent=$('money').value;
    const token=document.querySelector('.instant .token');
    token.textContent=usd?'$':'₮';
    token.style.background=usd?'#2775ca':'#26a17b';
    $('chain').textContent=$('network').selectedOptions[0].text;
    document.querySelector('.instant .field>svg').style.display=net==='bnb'?'':'none';
    $('address').placeholder=net==='solana'?'Solana':net==='aptos'?'Aptos · 0x…':'0x…';
    $('warning').hidden=true;
  }
  function localize(){
    w=words[document.documentElement.lang]||words.en;
    const title=document.querySelector('.instant h1');
    title.replaceChildren(w[0],document.createElement('br'),w[1]);
    for(const [i,selector] of Object.entries({2:'.intro p',3:'label[for=amount]',4:'label[for=network]',5:'label[for=address]',6:'#entry button span',7:'#entry p:last-child',10:'#out h2',11:'#copy',13:'#back'})){
      document.querySelector('.instant '+selector).textContent=w[i];
    }
    $('link').setAttribute('aria-label',w[10]);
    $('money').setAttribute('aria-label',w[17]);
    $('notice').textContent='';
    sync();
    if(active){ tick(); paint(); }
  }
  const messages={
    en:['Waiting for payment','Payment received','Checking again…','Transfer detected. Verify manually.','Check payment','Payment needs review'],
    ru:['Ожидаем оплату','Оплата прошла','Проверяем повторно…','Найден перевод. Проверьте его вручную.','Проверить оплату','Проверьте платёж'],
    es:['Esperando el pago','Pago recibido','Verificando de nuevo…','Transferencia detectada. Verifica manualmente.','Verificar pago','Revisa el pago'],
    pt:['Aguardando pagamento','Pagamento recebido','Verificando novamente…','Transferência detectada. Confira manualmente.','Verificar pagamento','Confira o pagamento'],
    tr:['Ödeme bekleniyor','Ödeme alındı','Tekrar kontrol ediliyor…','Transfer bulundu. Elle kontrol edin.','Ödemeyi kontrol et','Ödemeyi inceleyin'],
    tg:['Интизори пардохт','Пардохт қабул шуд','Санҷиши дубора…','Интиқол ёфт шуд. Дастӣ санҷед.','Санҷидани пардохт','Пардохтро санҷед'],
    id:['Menunggu pembayaran','Pembayaran diterima','Memeriksa kembali…','Transfer terdeteksi. Periksa secara manual.','Periksa pembayaran','Tinjau pembayaran']
  };
  const storageKey='tavarov.active-link.v1';
  let active=null;
  function paint(){
    if(!active)return;
    const msg=messages[document.documentElement.lang]||messages.en;
    const paid=active.state===1;
    $('out').classList.toggle('received',paid);
    $('out').querySelector('h2').textContent=paid?msg[1]:w[10];
    $('payment-state').textContent=paid?'':msg[active.state];
    $('payment-state').hidden=paid||(!active.state&&Date.now()>=expires*1000);
    $('recheck').textContent=msg[4];
    $('recheck').hidden=paid||(Date.now()<expires*1000&&active.state===0);
    $('recheck').disabled=!!active.request;
    $('copy').hidden=$('deadline').hidden=paid;
    if(paid){
      $('notice').textContent='';
      $('qr').hidden=$('link').hidden=$('copy').disabled=true;
    }
  }
  function stop(){
    clearInterval(timer);
    clearTimeout(active?.next);
    active?.request?.abort();
    active=null;
  }
  async function check(job){
    if(!job||job!==active||job.request||job.state===1)return;
    clearTimeout(job.next);
    const {a,c,h,m,net,s}=job.invoice;
    const controller=new AbortController();
    job.request=controller;
    $('recheck').disabled=true;
    const timeout=setTimeout(()=>controller.abort(),20000);
    try{
      const r=await fetch('https://wallet.tavarov.com/api/status?'+new URLSearchParams({a,c,h,m,net,s}),{
        signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'
      });
      if(!r.ok)throw Error('status unavailable');
      const d=await r.json();
      if(job!==active)return;
      if(d.unknown||typeof d.paid!=='boolean')job.state=2;
      else if(d.direct||d.uncertain)job.state=3;
      else if(d.underpaid||d.wrongToken||Number(d.refunded)>0||d.error)job.state=5;
      else job.state=d.paid===true?1:0;
    }catch{job.state=2;}
    finally{
      clearTimeout(timeout);
      job.request=null;
      if(job===active){
        paint();
        if(job.state===1){
          clearInterval(timer);
          $('out').querySelector('h2').focus({preventScroll:true});
          $('out').scrollIntoView({block:'nearest',behavior:'instant'});
        }else if(Date.now()<(expires+120)*1000){
          job.next=setTimeout(()=>check(job),job.state===2?9000:4000);
        }
      }
    }
  }
  $('recheck').onclick=()=>check(active);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check(active)});
  window.addEventListener('pageshow',e=>{if(e.persisted)check(active)});
  function tick(){
    if(active?.state===1)return;
    const left=Math.max(0,expires-Math.floor(Date.now()/1000));
    $('deadline').textContent=left?w[14]+' '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):w[15];
    if(!left){
      clearInterval(timer);
      $('copy').disabled=true;
      $('qr').hidden=$('link').hidden=true;
      paint();
    }
  }
  function fail(field,msg){
    $('warning').textContent=msg;
    $('warning').hidden=false;
    $(field).focus();
  }
  $('entry').onsubmit=e=>{
    e.preventDefault();
    sync();
    let m=$('address').value.trim();
    const net=$('network').value, c=$('money').value;
    const a=$('amount').value.trim().replace(',','.');
    const decimals=net==='bnb'?18:6;
    if(!/^\d{1,12}(\.\d{1,18})?$/.test(a)||Number(a)<=0||(a.split('.')[1]||'').replace(/0+$/,'').length>decimals)
      return fail('amount',w[8].replace('%',decimals));
    if(net==='aptos') m=aptosAddress(m)||'';
    const valid=net==='aptos'?!!m:net==='solana'?isAddress(m)&&!/^1+$/.test(m)&&isOnCurve(b58dec(m,32)):
      /^0x[0-9a-fA-F]{40}$/.test(m)&&!/^0x0{40}$/.test(m);
    if(!valid) return fail('address',w[9]);
    const s=Math.floor(Date.now()/1000);
    expires=s+900;
    flow=hex(16);
    const invoice={m,a,c,net,s,t:expires,o:'invoice-'+Date.now(),n:'Payment',i:'',h:'0x'+hex(32),flow};
    try{sessionStorage.setItem(storageKey,JSON.stringify(invoice));}catch{}
    present(invoice);
    track('created',flow);
  };
  function present(invoice){
    stop();
    active={invoice,state:0};
    const {a,c,m}=invoice;
    expires=invoice.t;
    flow=invoice.flow;
    const payload=btoa(JSON.stringify(invoice)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const url='https://wallet.tavarov.com/pay#p='+payload;
    $('link').value=url;
    $('detail').textContent=a+' '+c+' · '+$('chain').textContent;
    $('destination').textContent=m;
    $('notice').textContent='';
    $('qr').replaceChildren();
    $('qr').hidden=$('link').hidden=$('out').hidden=$('copy').disabled=false;
    $('entry').hidden=true;
    timer=setInterval(tick,1000);
    tick();
    paint();
    check(active);
    $('out').querySelector('h2').focus({preventScroll:true});
    try{
      new QRCode($('qr'),{text:url,width:600,height:600,correctLevel:QRCode.CorrectLevel.M});
    }catch{ $('qr').hidden=true; }
    if (innerWidth<=900) $('out').scrollIntoView({block:'start',behavior:'instant'});
  };
  $('copy').onclick=async()=>{
    tick();
    if($('copy').disabled)return;
    const id=flow;
    try{
      await navigator.clipboard.writeText($('link').value);
      track('copied',id);
      if(flow===id)$('notice').textContent=w[12];
    }catch{ $('link').select(); $('notice').textContent=w[16]; }
  };
  $('back').onclick=()=>{
    stop();
    flow=null;
    try{sessionStorage.removeItem(storageKey);}catch{}
    $('out').hidden=true;
    $('entry').hidden=false;
    $('amount').select();
  };
  $('entry').addEventListener('input',()=>{ $('warning').hidden=true; });
  $('network').onchange=$('money').onchange=sync;
  $('site-language').addEventListener('change',localize);
  localize();
  $('entry').hidden=false;
  $('fallback').hidden=true;
  // Restore only this tab's recent invoice. Never restore a paid flag.
  try{
    const v=JSON.parse(sessionStorage.getItem(storageKey));
    if(v&&v.t===v.s+900&&v.t+3600>Date.now()/1000&&v.s<=Date.now()/1000&&
      ['bnb','eth','base','solana','xlayer','aptos'].includes(v.net)&&/^0x[a-f0-9]{64}$/.test(v.h)&&
      /^[a-f0-9]{32}$/.test(v.flow)&&['USDT','USDC'].includes(v.c)&&
      (v.net!=='base'||v.c==='USDC')&&/^\d{1,12}(\.\d{1,18})?$/.test(v.a)&&Number(v.a)>0&&
      (v.net==='solana'?isAddress(v.m):v.net==='aptos'?aptosAddress(v.m)===v.m:/^0x[a-fA-F0-9]{40}$/.test(v.m))){
      $('network').value=v.net;
      $('money').value=v.c;
      $('address').value=v.m;
      $('amount').value=v.a;
      sync();
      present({m:v.m,a:v.a,c:v.c,net:v.net,s:v.s,t:v.t,o:v.o,n:'Payment',i:'',h:v.h,flow:v.flow});
    }
  }catch{}
  const visit=hex(16);
  track('view',visit);
  $('entry').addEventListener('input',()=>track('start',visit),{once:true});
})();
