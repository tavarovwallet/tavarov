/* Tavarov Pay till — the screens. The cashier sees an amount, a keypad and one
   button; everything else waits in Settings. The rules of money and of reading
   the chain live in core.js, the words in words.js. */
'use strict';
(() => {
const C = Core, $ = id => document.getElementById(id), TITLE = document.title, customer = location.hash === '#customer', tryNow = location.hash === '#try', standNow = location.hash === '#stand';
const K = { cfg:'tavarov.pay.cfg.v1', book:'tavarov.pay.history.v1', open:'tavarov.pay.open.v1', lang:'tavarov.pay.lang.v1',
            left:'tavarov.pay.left.v1', rates:'tavarov.pay.rates.v1', tries:'tavarov.pay.pintries.v1', was:'tavarov.pay.address.v1', view:'tavarov.pay.shop.v1', read:'tavarov.pay.read.v1', wasApt:'tavarov.pay.aptos.v1', wasSol:'tavarov.pay.solana.v1', lent:'tavarov.pay.lent.v1' };
/* Prices can be typed in any of these. The rouble and the lira are not here on
   purpose: in Russia and in Turkey goods may not be paid for in crypto. */
const MONEY = ('EUR GBP AED AMD ARS AUD AZN BGN BHD BOB BRL CAD CHF CLP COP CRC CZK DKK DOP GEL GHS GTQ HKD HNL HUF IDR ILS INR ISK JPY KES KGS KHR ' +
  'KRW KZT LKR MDL MNT MXN MYR NGN NOK NZD OMR PAB PEN PHP PKR PLN PYG RON RSD SAR SEK SGD THB TJS TWD TZS UAH UGX UYU UZS VND XAF XOF ZAR ZMW').split(' ');
const FIRST_ROUTES = ['bnb:USDT', 'bnb:USDC', 'base:USDC'];
const HOUR = 3600e3, MAX_CENTS = 999999999n;
const HOME = /^(till\.tavarov\.com|localhost)$|\.pages\.dev$/.test(location.hostname);

/* ---------- storage (never throws) ---------- */
const store = {
  get(k){ try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v){ try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  del(k){ try { localStorage.removeItem(k); } catch (e) {} },
  json(k, d){ try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch (e) { return d; } }
};
/* Networks of other families: the seller has another address there, so each one
   is asked for by itself. own is its name in the settings and in a sale. */
const FAMILY = { aptos:{ own:'apt', was:K.wasApt, ph:'0x…', read:C.aptAddress, used:C.aptUsed }, solana:{ own:'sol', was:K.wasSol, ph:'', read:C.solAddress, used:C.solUsed } };
const netOf = r => r.split(':')[0], isOwn = r => netOf(r) in FAMILY, owns = Object.values(FAMILY);
/* Settings of the first version kept networks and coins as two separate lists. */
function readCfg(){
  const c = store.json(K.cfg, null);
  if (!c || !C.checkAddress(c.address || '')) return null;
  if (!Array.isArray(c.routes)){
    const nets = Array.isArray(c.nets) ? c.nets : ['bnb'], coins = Array.isArray(c.coins) && c.coins.length ? c.coins : ['USDT'];
    c.routes = C.ROUTES.filter(r => nets.includes(r.split(':')[0]) && (coins.includes(r.split(':')[1]) || r === 'base:USDC'));
  }
  owns.forEach(f => { c[f.own] = f.read(c[f.own]) || undefined; });
  c.routes = c.routes.filter(r => C.ROUTES.includes(r) && (!isOwn(r) || c[FAMILY[netOf(r)].own]));
  return c;
}
let cfg = readCfg();
/* Every address the money may go to now: one for most networks, one for each other family. */
const payees = c => Object.assign({ to:c.address }, ...Object.entries(FAMILY).filter(([k]) => c.routes.some(r => netOf(r) === k)).map(([, f]) => ({ [f.own]: c[f.own] })));
const save = () => { if (cfg && !demo) store.set(K.cfg, JSON.stringify(cfg)); };
const book = () => { const b = store.json(K.book, []); return Array.isArray(b) ? b.filter(r => r && !r.testnet) : []; };

/* ---------- words, numbers ---------- */
const LOCALE = { en:'en-US', ru:'ru-RU', es:'es-ES', tr:'tr-TR', pt:'pt-BR', tg:'ru-RU', id:'id-ID' };
let lang = (() => {
  const saved = store.get(K.lang); if (WORDS[saved]) return saved;
  for (const l of navigator.languages || [navigator.language || 'en']){ let c = String(l).slice(0, 2).toLowerCase(); if (c === 'in') c = 'id'; if (WORDS[c]) return c; }
  return 'en';
})();
const T = (k, m) => { const s = WORDS[lang][k] || WORDS.en[k] || k; return m ? s.replace(/%([a-z])/g, (x, c) => c in m ? m[c] : x) : s; };
/* "1 payment", "2 payments": the forms of a word stand in one row, split by |. */
const N = (k, n) => { const f = T(k).split('|'), i = { one:0, few:1, many:2 }[new Intl.PluralRules(lang).select(n)]; return f[Math.min(f.length - 1, i === undefined ? 9 : i)].replace('%n', num(n, 0, 0)); };
const num = (s, min, max) => Number(s).toLocaleString(LOCALE[lang], { minimumFractionDigits:min, maximumFractionDigits:max });
const usd = (s, cur) => num(s, 2, 4) + (cur ? '\u00a0' + cur : '');
/* What came to the seller, at a glance: two places, never rounded up. */
const usdShort = (s, cur) => { const n = Number(s); return (n < 1 ? num(n, 2, 4) : num(Math.floor(n * 100 + 1e-6) / 100, 2, 2)) + (cur ? '\u00a0' + cur : ''); };
const digits = {};
function places(cur){ if (!cur) return 2; if (!(cur in digits)){ try { digits[cur] = Math.min(2, new Intl.NumberFormat('en', { style:'currency', currency:cur }).resolvedOptions().maximumFractionDigits); } catch (e) { digits[cur] = 2; } } return digits[cur]; }
function money(centsText, cur){
  if (!cur) return '$' + num(centsText, 2, 2);
  try { return Number(centsText).toLocaleString(LOCALE[lang], { style:'currency', currency:cur, currencyDisplay:'narrowSymbol', minimumFractionDigits:places(cur), maximumFractionDigits:places(cur) }); }
  catch (e) { return num(centsText, places(cur), places(cur)) + '\u00a0' + cur; }
}
function curName(c){ if (!c) return T('dollars'); let n = ''; try { n = new Intl.DisplayNames([LOCALE[lang]], { type:'currency' }).of(c); } catch (e) {} return (n && n !== c ? n[0].toUpperCase() + n.slice(1) + ' · ' : '') + c; }
const clock = at => new Date(at).toLocaleTimeString(LOCALE[lang], { hour:'2-digit', minute:'2-digit' });
const dayTime = at => new Date(at).toLocaleString(LOCALE[lang], { day:'numeric', month:'long', hour:'2-digit', minute:'2-digit' });
const tail = a => a ? a.slice(0, 6) + '…' + a.slice(-4) : '';

/* ---------- building the page ---------- */
function h(tag, p, ...kids){
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(p || {})){
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  kids.flat(3).forEach(c => { if (c !== null && c !== undefined && c !== false) el.append(c); });
  return el;
}
const NS = 'http://www.w3.org/2000/svg';
function svg(box, d, cls, fill){ const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); if (fill) s.setAttribute('shape-rendering', 'crispEdges'); p.setAttribute('d', d); s.append(p); return s; }
const ICON = {
  gear:'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.3 14.6l1.6 1.2-1.9 3.3-1.9-.8a7.6 7.6 0 0 1-2 1.2l-.3 2h-3.7l-.3-2a7.6 7.6 0 0 1-2-1.2l-1.9.8-1.9-3.3 1.6-1.2a7.7 7.7 0 0 1 0-2.4L5 9.4l1.9-3.3 1.9.8a7.6 7.6 0 0 1 2-1.2l.3-2h3.7l.3 2a7.6 7.6 0 0 1 2 1.2l1.9-.8 1.9 3.3-1.6 1.2a7.7 7.7 0 0 1 0 2.4z',
  left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7', erase:'M21 5H9l-6 7 6 7h12zM17 9.5l-5 5M12 9.5l5 5', check:'M4 13l5.5 5.5L20.5 7', x:'M6 6l12 12M18 6L6 18' };
const icon = k => svg('0 0 24 24', ICON[k], 'icon');
/* The code as a drawing: sharp at any size, on paper too. On a screen nothing
   can smudge it, so bigger dots are worth more than spare ones: the smallest
   grid that holds the line. Paper gets dirty, so there the spare ones come
   first (level M), as long as the grid stays within 57 dots. */
function dots(text, levels = ['L']){
  const m = new QRCode(document.createElement('div'), { text:'0', width:8, height:8 })._oQRCode, parts = C.qrParts(text); let ok = false;
  for (const level of levels) for (let t = 1; t <= (level === 'L' ? 40 : 10) && !ok; t++) try { Object.assign(m, { typeNumber:t, errorCorrectLevel:QRCode.CorrectLevel[level], dataList:parts, dataCache:null }); m.make(); ok = true; } catch (e) { /* does not fit: the next size */ }
  if (!ok) return null;
  const n = m.getModuleCount(); let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m.isDark(r, c)){ let w = 1; while (c + w < n && m.isDark(r, c + w)) w++; d += `M${c} ${r}h${w}v1h-${w}z`; c += w; }
  return { n, d };
}
const qr = (text, levels) => { const c = dots(text, levels); return c ? svg(`-3 -3 ${c.n + 6} ${c.n + 6}`, c.d, 'code', true) : h('p', {}, text); };

/* ---------- state ---------- */
let screen = '', demo = false, typed = '', cart = [], sale = null, last = null, shift = 0, unlocked = false, note = null, movedName = false;
let rates = store.json(K.rates, null), installer = null, sheetEl = null;
const conf = () => demo ? demoCfg : cfg;
const demoCfg = { address:'0x000000000000000000000000000000000000dEaD', shop:'', routes:FIRST_ROUTES, cur:'', goods:[], sound:true };
const shopCur = () => conf().cur || '';
function rateNow(){
  const c = shopCur(); if (!c) return '1';
  if (conf().ownRate && C.micro(conf().ownRate)) return conf().ownRate;
  return rates && rates.rates && rates.rates[c] > 0 && Date.now() - rates.at < C.RATE_OLD ? String(+Number(rates.rates[c]).toPrecision(8)) : null;
}
async function loadRates(force){
  if (!conf() || !shopCur() || (!force && rates && Date.now() - rates.got < 6 * HOUR)) return;
  const r = await C.fetchRates();
  if (r){ const keep = {}; MONEY.forEach(m => { if (r.rates[m] > 0) keep[m] = r.rates[m]; }); rates = { ...r, rates:keep }; store.set(K.rates, JSON.stringify(rates)); if (screen === 'till') paintAmount(); }
}
/* What is on the counter now: the goods picked, plus the amount being typed. */
function bill(){
  const sum = cart.reduce((a, i) => a + C.cents(i.p) * BigInt(i.q), 0n), more = C.cents(typed) || 0n, price = sum + more, rate = rateNow();
  const dollars = price > 0n && rate ? C.toDollars(price, rate, 0) : null;
  return { price, more, rate, dollars: dollars && dollars <= MAX_CENTS ? dollars : null };
}

/* ---------- frame ----------
   Two words at the top, the till and its payments, and a gear. */
function show(name){
  if (['set', 'shop'].includes(screen) && !['set', 'shop'].includes(name)) unlocked = false;
  screen = name; closeSheet(); paint(); window.scrollTo(0, 0);
  if (HOME && !customer) history.replaceState(null, '', ['shop', 'look'].includes(name) ? '/shop' : name === 'stand' ? '/#stand' : '/');
  if (name === 'shop') loadAll();
  if (['shop', 'stand'].includes(name)) freshen();
}
function paint(){
  document.body.dataset.screen = screen === 'wait' && sale && sale.seen ? 'seen' : screen === 'stand' && hits.length ? 'paid' : screen;
  document.documentElement.lang = lang;
  document.documentElement.dataset.look = (conf() && conf().look) || (cfg && cfg.look) || 'auto';
  const inside = !['s1', 's2', 'look'].includes(screen) && !!conf(), tabs = ['till', 'set', 'shop'].includes(screen);
  const tab = (at, key, go) => h('button', { 'aria-current': screen === at ? 'page' : null, onclick:go }, T(key));
  document.title = ['shop', 'look'].includes(screen) ? T('shopTitle') + ' · Tavarov Pay' : TITLE;
  $('top').replaceChildren(...[
    tabs ? h('nav', { class:'tabs' }, tab('till', 'atTill', toCounter), tab('shop', 'pays', openShop))
      : h('button', { class:'brand', onclick: () => { if (['look', 'paid', 'stand'].includes(screen)) toCounter(); } }, h('img', { src:'mark.svg', alt:'', width:28, height:28 }), h('b', {}, (inside && conf().shop) || 'Tavarov Pay')),
    tabs && inside && conf().shop && h('span', { class:'who' }, conf().shop),
    !tabs && !inside && langPick(),
    tabs && inside && !demo && h('button', { class:'round', 'aria-label':T('settings'), 'aria-current': screen === 'set' ? 'page' : null, onclick:openSettings }, icon('gear'))
  ].filter(Boolean));
  $('bars').replaceChildren(...[
    demo && h('div', { class:'bar demo' }, h('span', {}, T(screen === 'shop' ? 'exampleOn' : 'trainingOn')), screen !== 'wait' && h('button', { onclick:endDemo }, T('finish'))),
    !demo && !navigator.onLine && h('div', { class:'bar bad', role:'alert' }, T('offline')),
    note && inside && h('div', { class:'bar', role:'alert' }, h('span', {}, note), h('button', { onclick: () => { note = null; paint(); } }, T('ok'))),
    !demo && inside && screen === 'till' && cfg.changed && Date.now() - cfg.changed < 72 * HOUR && h('div', { class:'bar' }, h('span', {}, T('addrChanged', { t:dayTime(cfg.changed), a:(cfg.changedTo || cfg.address).slice(-6) }))),
    !demo && movedName && screen === 'till' && h('div', { class:'bar bad' }, T('nameMoved', { n:cfg.name }))
  ].filter(Boolean));
  $('view').replaceChildren(...[].concat(({ s1:viewFirst, s2:viewShop, till:viewTill, wait:viewWait, paid: () => viewPaid(), set:viewSettings, look:viewLook, shop:viewPays, stand:viewStand })[screen]()));
  const paper = getComputedStyle(document.body).getPropertyValue('--ground').trim();              // the bar of the phone goes with the page
  document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.content = paper; });
  if (screen === 'till') paintAmount();
  if (screen === 'wait') offer();
  tell();
}
let toastT = null;
function toast(text, ms){ const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 3200); }
function sheet(...kids){ closeSheet(); sheetEl = h('dialog', { class:'sheet' }, kids); sheetEl.addEventListener('click', e => { if (e.target === sheetEl) closeSheet(); }); document.body.append(sheetEl); sheetEl.showModal(); return sheetEl; }
function closeSheet(){ if (sheetEl){ const s = sheetEl; sheetEl = null; s.close(); s.remove(); } }
const copy = async text => { try { await navigator.clipboard.writeText(text); toast(T('copied')); } catch (e) { toast(text); } };
const toTill = () => { show('till'); };
const toCounter = () => { show(conf() ? 'till' : 's1'); };

/* ---------- 1. Where the money goes ---------- */
let found = null, seq = 0, typing = null;
function viewFirst(){
  found = null;
  const status = h('p', { class:'hint', 'aria-live':'polite' }), box = h('div', { hidden:true }), addr = h('p', { class:'address' }), warn = h('p', { class:'warn', hidden:true }, T('s1Contract'));
  const own = h('input', { type:'checkbox', onchange: () => { go.disabled = !(found && own.checked); } });
  const go = h('button', { class:'big', type:'submit', disabled:true }, T(cfg ? 'done' : 'next'));
  const input = h('input', { type:'text', class:'field', placeholder:T('s1Ph'), 'aria-label':T('s1Ph'), autocomplete:'off', autocapitalize:'off', spellcheck:'false', value: cfg ? '' : who() || '',
    oninput: () => { found = null; own.checked = false; go.disabled = true; box.hidden = true; status.textContent = ''; clearTimeout(typing); typing = setTimeout(check, 500); } });
  async function check(){
    const raw = input.value.trim(), mine = ++seq; found = null; box.hidden = true; status.className = 'hint';
    const say = (key, m) => { if (mine === seq){ status.className = 'hint bad'; status.textContent = T(key, m); } };
    if (!raw){ status.textContent = ''; return; }
    let address = C.checkAddress(raw), name = '';
    if (address === false) return say('errTypo');
    if (!address){
      name = raw.toLowerCase().replace(/^@+/, '');
      if (!C.NAME_RE.test(name)){ if (/^0x/i.test(raw) && raw.length < 42) return; return say('errFormat'); }
      status.textContent = T('checking');
      try { address = await C.resolveName(name); } catch (e) { return say('errNet'); }
      if (mine !== seq) return;
      if (!address) return say('errNoName', { n:name });
    }
    if (address.toLowerCase() === C.ZERO) return say('errFormat');
    found = { address, name };
    status.textContent = ''; box.hidden = false; warn.hidden = true;
    addr.replaceChildren(name ? h('b', {}, name + ' ') : '', h('span', {}, address.slice(0, 6)), address.slice(6, -6), h('span', {}, address.slice(-6)));
    C.isContract(C.NETS.bnb, address).then(is => { if (mine === seq) warn.hidden = !is; }).catch(() => {});
  }
  if (input.value) setTimeout(check, 0);
  box.append(h('p', { class:'label' }, T('s1Found')), addr, warn, h('label', { class:'tick' }, own, h('span', {}, T('s1Own'))));
  return h('form', { class:'narrow', onsubmit: e => { e.preventDefault(); if (!found || !own.checked){ clearTimeout(typing); check(); return; }
      /* The last address is remembered past a reset: whoever changes it, the
         owner sees a line about it on the main screen for three days. */
      const first = !cfg, before = (cfg && cfg.address) || store.get(K.was);
      cfg = { routes:FIRST_ROUTES, cur:'', goods:[], sound:true, shop:'', ...(cfg || {}), address:found.address, name:found.name };
      if (before && before !== cfg.address) {
        cfg.changed = Date.now(); cfg.changedTo = cfg.address;
        owns.forEach(f => delete cfg[f.own]); cfg.routes = cfg.routes.filter(r => !isOwn(r));       // another wallet has other addresses there too
        delete cfg.key; delete cfg.chan;                                                         // the codes on paper lead to the old address: no amounts for them
        if (!cfg.routes.some(r => r.startsWith('bnb:'))) cfg.routes = FIRST_ROUTES; }
      store.set(K.was, cfg.address); movedName = false; save(); show(first ? 's2' : 'set'); } },
    h('h1', {}, T('s1Title')), h('p', { class:'lead' }, T('s1Sub')), input, status, box, go,
    cfg ? h('button', { type:'button', class:'plain', onclick: () => show('set') }, T('cancel')) : [
      h('button', { type:'button', class:'ghost', onclick:startDemo }, T('tryIt')),
      h('p', { class:'hint center' }, h('a', { href:'https://tavarov.com/wallet', target:'_blank', rel:'noopener' }, T('s1New')))]);
}
function langPick(){ return h('select', { class:'field slim', 'aria-label':T('language'), onchange: e => { lang = e.target.value; store.set(K.lang, lang); paint(); } }, Object.entries(LANGS).map(([c, n]) => h('option', { value:c, selected: c === lang }, n))); }
function curPick(on){ return h('select', { class:'field', 'aria-label':T('pricesIn'), onchange: e => on(e.target.value) }, ['', ...MONEY].map(c => h('option', { value:c, selected: c === (cfg.cur || '') }, curName(c)))); }
function pinField(){ return h('input', { type:'password', class:'field', inputmode:'numeric', autocomplete:'new-password', maxlength:8, 'aria-label':T('pin'), placeholder:'••••' }); }

/* ---------- 2. About the shop ---------- */
function viewShop(){
  const shop = h('input', { type:'text', class:'field', maxlength:40, value:cfg.shop || '', placeholder:T('shopPh'), 'aria-label':T('shop') });
  return h('form', { class:'narrow', onsubmit: e => { e.preventDefault(); cfg.shop = shop.value.trim(); save(); loadRates(true); show('till'); } },
    h('h1', {}, T('s2Title')), h('p', { class:'lead' }, T('s2Sub')),
    h('label', { class:'row' }, h('span', { class:'label' }, T('shop')), shop),
    h('label', { class:'row' }, h('span', { class:'label' }, T('pricesIn')), curPick(v => { cfg.cur = v; delete cfg.ownRate; save(); loadRates(true); })),
    h('button', { class:'big', type:'submit' }, T('start')), h('p', { class:'hint center' }, T('law')));
}
async function setPin(p){ const s = C.newSalt(); cfg.pin = { s, h: await C.pinHash(p, s) }; }

/* ---------- 3. The counter ---------- */
let stale = false;       // the amount is left over from a cancelled sale: the first digit starts a new one
function press(k){
  if (stale && k !== 'back') typed = '';
  stale = false;
  if (k === 'back') typed = typed.slice(0, -1);
  else if (k === '.'){ if (places(shopCur()) && !typed.includes('.')) typed = (typed || '0') + '.'; }
  else if (/^\d$/.test(k)){
    const [w, f] = typed.split('.');
    if (f !== undefined ? f.length < places(shopCur()) : w.length < 9) typed = typed === '0' ? k : typed + k;
  }
  paintAmount();
}
function viewTill(){
  const goods = conf().goods || [], keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];
  return h('section', { class: goods.length ? 'pad shelf' : 'pad' },
    h('div', { class:'amount', 'aria-live':'polite' }, h('div', { id:'big', class:'figure' }), h('p', { id:'small', class:'under' })),
    h('ul', { id:'lines', class:'lines' }),
    goods.length ? h('div', { class:'goods', role:'group', 'aria-label':T('goods') }, goods.map(g => h('button', { onclick: () => addGood(g) }, h('span', {}, g.n), h('b', {}, money(g.p, shopCur()))))) : null,
    h('div', { class:'keys' }, keys.map(k => h('button', { 'aria-label': k === 'back' ? T('erase') : null, onclick: () => press(k) }, k === 'back' ? icon('erase') : k === '.' ? (1.1).toLocaleString(LOCALE[lang])[1] : k))),
    h('button', { id:'charge', class:'big', onclick:startSale }, T('charge')), h('button', { class:'plain', onclick:openStand }, T('stand')));
}
function addGood(g){ const same = cart.find(i => i.n === g.n && i.p === g.p); if (same) same.q = Math.min(999, same.q + 1); else cart.push({ n:g.n, p:g.p, q:1 }); paintAmount(); }
function paintAmount(){
  if (screen !== 'till' || !$('big')) return;
  const cur = shopCur(), b = bill();
  /* While typing, the figure shows exactly what was typed; with goods, the sum. */
  let text = money(C.centsStr(b.price), cur);
  if (!cart.length && typed.includes('.')){ const f = typed.split('.')[1], full = C.centsStr(b.price).split('.')[1].slice(0, places(cur)); const i = text.lastIndexOf(full); if (i > 0 && f.length < places(cur)) text = text.slice(0, i + f.length) + text.slice(i + full.length); }
  else if (!cart.length && !typed.includes('.') && places(cur)) text = text.replace(new RegExp('[.,]0{' + places(cur) + '}(?!\\d)'), '');
  $('big').textContent = text; $('big').classList.toggle('empty', b.price === 0n);
  $('big').dataset.long = text.length > 13 ? '3' : text.length > 9 ? '2' : '1';
  $('small').textContent = b.price > 0n && !b.rate ? T('noRate') : cur && b.dollars ? '≈ ' + usd(C.centsStr(b.dollars), 'USDT') : '\u00a0';
  $('small').classList.toggle('bad', b.price > 0n && !b.rate);
  $('lines').hidden = !cart.length;
  $('lines').replaceChildren(...cart.map((i, at) => h('li', {}, h('span', {}, i.n), h('button', { 'aria-label':T('remove'), onclick: () => { i.q--; if (!i.q) cart.splice(at, 1); paintAmount(); } }, '−'), h('b', {}, i.q), h('button', { 'aria-label':T('add'), onclick: () => { i.q = Math.min(999, i.q + 1); paintAmount(); } }, '+'), h('span', { class:'sum' }, money(C.centsStr(C.cents(i.p) * BigInt(i.q)), cur)))));
  $('charge').disabled = !b.dollars;
  tell();
}

/* ---------- 4. Waiting for the money ---------- */
let audio = null, loopT = null, round = 0;
function wakeSound(){ try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) {} }
function startSale(){
  const b = bill(); if (!b.dollars) return;
  if (!demo && !navigator.onLine){ toast(T('offline')); return; }
  wakeSound();
  const items = cart.map(i => ({ ...i })); if (items.length && b.more > 0n) items.push({ n:'+', q:1, p:C.centsStr(b.more) });
  sale = { id:C.newId(), at:Date.now(), ...payees(conf()), shop:conf().shop || '', cents:b.dollars.toString(), routes:conf().routes, first:conf().first, items, demo,
           price: shopCur() ? { c:shopCur(), a:C.centsStr(b.price), r:b.rate } : null };
  keepOpen(); round = 0; show('wait'); watch(600); lend(sale);
}
const keepOpen = () => { if (sale && !sale.demo) store.set(K.open, JSON.stringify(sale)); };
const linkOf = s => s.demo ? 'https://tavarov.com/pay' : C.counterLink({ to:s.to, apt:s.apt, sol:s.sol, id:s.id, routes:s.routes, first:s.first, cents:BigInt(s.cents), name:s.shop });
const bigOf = s => s.price ? money(s.price.a, s.price.c) : usd(C.centsStr(s.cents), s.routes.every(r => r.endsWith('USDC')) ? 'USDC' : 'USDT');
const smallOf = s => s.price ? '≈ ' + usd(C.centsStr(s.cents), 'USDT') : '';
/* The amount for the printed code. While a sale is open, our server lends its
   amount to whoever scans that code (C.lend); the customer then pays this very
   sale, and the till sees it like any other. Without our server he types the
   amount himself. Messages are numbered: the last one counts. */
let lent = Number(store.get(K.lent)) || 0;
async function lend(s){
  if (demo || (s && s.demo) || !cfg || !cfg.key) return;
  const n = lent = Math.max(Date.now(), lent + 1); store.set(K.lent, n);
  if (s) s.lentAt = Date.now();
  for (let i = 0; i < 3 && n === lent && cfg && cfg.key; i++){
    const r = await C.lend(cfg.key, n, s); if (n !== lent) return;
    if (r === true){ if (s && s === sale && !s.both){ s.both = true; const el = $('how'); if (el && !s.seen) el.textContent = T('scanBoth'); } return; }
    if (r >= n){ lent = r; return lend(s); }                                 // the clock of this device has been moved back
    await new Promise(ok => setTimeout(ok, 1500 * (i + 1)));
  }
}
let codeAt = 0;
function viewWait(){
  codeAt = Date.now();
  const s = sale;
  return [h('section', { class:'ask' },
      h('p', { class:'label' }, T('toPay')), h('div', { class:'figure', 'data-long': bigOf(s).length > 13 ? '3' : bigOf(s).length > 9 ? '2' : '1' }, bigOf(s)), smallOf(s) && h('p', { class:'under' }, smallOf(s)),
      s.seen ? null : h('p', { id:'status', class:'status', role:'status' }, T('waiting')), h('div', { id:'extra' })),
    h('section', { class:'card' }, h('div', { class:'code-box' }, s.seen ? h('div', { class:'spin' }) : qr(linkOf(s))), h('p', { id:'how' }, T(s.seen ? 'seen' : s.both ? 'scanBoth' : 'scan'))),
    h('section', { class:'acts pairs' }, s.seen ? null : [h('button', { class:'ghost', onclick:cancelSale }, T('cancel')), s.demo ? null : h('button', { class:'ghost', onclick:sendLink }, T('sendLink'))])];
}
function status(key, bad){ const el = $('status'); if (el && el.textContent !== T(key)){ el.textContent = T(key); el.classList.toggle('bad', !!bad); } }
const sendLink = () => share(linkOf(sale), (sale.shop ? sale.shop + ' · ' : '') + bigOf(sale));
async function share(url, text){
  if (navigator.share && matchMedia('(pointer: coarse)').matches){ try { await navigator.share({ text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  copy(url);
}
function watch(ms){
  clearTimeout(loopT); const mine = sale;
  loopT = setTimeout(async () => {
    if (!mine || sale !== mine) return;
    try { await step(mine); } catch (e) { if (sale === mine) status('noNet', true); }
    if (sale === mine) watch(mine.seen ? 1200 : 3000);
  }, ms);
}
const seenOf = r => ({ ...r.found, net:r.net, cur:r.cur, owner:r.owner, at:Date.now() });
async function step(s){
  if (s.demo){
    if (!s.seen && Date.now() - s.at > 5000){ s.seen = { net:'bnb', cur:'USDT', at:Date.now(), amount:'0', buyer:'0x' + '12'.repeat(20) }; paint(); }
    else if (s.seen && Date.now() - s.seen.at > 1800) finish(s);
    return;
  }
  if (s.seen){
    const c = await C.confirm(s); if (sale !== s) return;
    if (c.gone){ s.seen = null; keepOpen(); toast(T('gone')); paint(); lend(s); return; }
    keepOpen(); if (c.done) finish(s);
    return;
  }
  const r = await C.look(s); if (sale !== s) return;
  if (r.found && r.cur){ s.seen = seenOf(r); keepOpen(); paint(); lend(null); return; }
  if (r.found){ $('extra').replaceChildren(h('p', { class:'odd' }, T('wrong', { a:oddText(r) }))); return; }
  status(r.coming ? 'seen' : r.online ? 'waiting' : 'noNet', !r.online);
  if (++round % 4 === 0 && !$('extra').childElementCount){
    const used = new Set([...book().map(x => String(x.tx || '').toLowerCase()), ...(s.skip || [])]);
    const [x] = await C.strangers(s, used); if (sale !== s || s.seen) return;
    keepOpen(); if (x) askStranger(s, x);
  }
  /* The payment page takes the code for fifteen minutes, and the server lends the amount for as long: a fresh one in time. */
  if (Date.now() - (s.lentAt || 0) > (s.both ? 5 * 60e3 : 20e3)) lend(s);
  if (Date.now() - codeAt > 8 * 60e3 && !$('extra').childElementCount) paint();
}
function oddText(r){ const net = C.NETS[r.net], c = Object.keys(net.tokens).find(k => net.tokens[k].a.toLowerCase() === r.found.token.toLowerCase()); return c ? usd(C.unitsStr(r.found.amount, net.tokens[c].d), c) : net.name; }
function ask(s, x, key, yes, no){
  $('extra').replaceChildren(h('div', { class:'odd' }, h('p', {}, T(key, { a:usd(x.amount, x.cur) }), ' ', h('small', {}, tail(x.from))),
    h('button', { class:'ghost', onclick: () => { if (sale === s && !s.seen) yes(); } }, T('yes')), h('button', { class:'plain', onclick: () => { $('extra').replaceChildren(); no(); } }, T('no'))));
}
const askStranger = (s, x) => ask(s, x, 'stranger', () => finish(s, { net:x.net, cur:x.cur, tx:x.tx, from:x.from, amount:x.amount, received:x.amount, fee:'0.00', via:'transfer' }),
  () => { s.skip = [...(s.skip || []), x.tx.toLowerCase()]; keepOpen(); });
/* A cancelled code can still be paid from the customer's phone. The till keeps
   an eye on it for an hour and tells the cashier. */
function cancelSale(){
  if (!sale || sale.seen) return;
  if (!sale.demo){ const left = store.json(K.left, []).filter(x => Date.now() - x.at < 2 * HOUR); left.push(sale); store.set(K.left, JSON.stringify(left.slice(-12))); store.del(K.open); }
  sale = null; stale = true; clearTimeout(loopT); show('till'); lend(null);
}
let lateBusy = false;
async function checkLeft(){
  if (lateBusy || demo) return; lateBusy = true;
  try {
    for (const s of store.json(K.left, [])){
      if (Date.now() - s.at > (s.tried ? HOUR : 24 * HOUR)){ dropLeft(s.id); continue; }
      let done = false;
      try {
        if (!s.seen){ const r = await C.look(s); if (r.found && r.cur) s.seen = seenOf(r); s.tried = true; }
        if (s.seen){ const c = await C.confirm(s); if (c.gone) s.seen = null; done = c.done; }
      } catch (e) { continue; }
      if (done){ dropLeft(s.id); const rec = enter(s, { late:true }); chime(); note = T('lateMsg', { a:usd(rec.amount, rec.cur) }); if (screen !== 'wait') paint(); else toast(note); }
      else store.set(K.left, JSON.stringify(store.json(K.left, []).map(x => x.id === s.id ? s : x)));
    }
  } finally { lateBusy = false; }
}
const dropLeft = id => store.set(K.left, JSON.stringify(store.json(K.left, []).filter(x => x.id !== id)));

/* ---------- 5. Paid ---------- */
let demoBook = [];
function enter(s, more = {}){
  const all = s.demo ? demoBook : book(), old = all.find(r => r.id === s.id); if (old) return old;
  const on = more.net || (s.seen && s.seen.net), c = BigInt(s.cents), fee = c * 100n;                       // 1% in millionths; the exact split comes with the transaction
  const rec = { id:s.id, no: 1 + all.reduce((m, r) => Math.max(m, r.no || 0), 0), at:Date.now(), net:s.seen && s.seen.net, cur:s.seen && s.seen.cur, amount:C.centsStr(c),
    received:C.unitsStr(c * 10000n - fee, 6), fee:C.unitsStr(fee, 6), via:'contract', tx:null, from:s.seen && s.seen.buyer, to: on ? C.payTo(s, on) : s.to, price:s.price || undefined,
    items: s.items && s.items.length ? s.items : undefined, ...more };
  if (s.demo){ demoBook.unshift(rec); return rec; }
  store.set(K.book, JSON.stringify([rec, ...all].slice(0, 5000)));
  if (rec.via === 'contract' && !rec.tx) split(s, 0);
  return rec;
}
async function split(s, n){
  const ev = await C.paidEvent(s).catch(() => null);
  if (ev){ const all = book(), r = all.find(x => x.id === s.id); if (r){ Object.assign(r, ev); store.set(K.book, JSON.stringify(all)); if (last && last.id === r.id){ last = r; if (screen === 'paid') paint(); } } }
  if ((!ev || !ev.tx) && n < 3) setTimeout(() => split(s, n + 1), 15000);
}
function finish(s, more){
  clearTimeout(loopT); store.del(K.open); sale = null; typed = ''; cart = [];
  if (!s.demo && cfg && cfg.key){ standUsed(); lend(null); }
  last = enter(s, more); chime(); show('paid');
  if (conf().autoPrint && !s.demo) printReceipt(last);
}
function viewPaid(r = last, go = toTill, word = 'newSale'){
  return h('section', { class:'done' }, h('div', { class:'ring' }, icon('check')), h('h1', {}, T('paid')),
    h('div', { class:'figure', 'data-long':'2' }, r.price ? money(r.price.a, r.price.c) : usd(r.amount, r.cur)),
    h('p', { class:'under' }, T('youGot', { a:usdShort(r.received, r.cur) })),
    h('button', { class:'big', onclick:go }, T(word)), h('button', { class:'ghost', onclick: () => printReceipt(r) }, T('receipt')));
}
function chime(){
  if (conf() && conf().sound === false) return;
  try { if (navigator.vibrate) navigator.vibrate([90, 60, 90]); } catch (e) {}
  try { wakeSound(); const t0 = audio.currentTime + .02;
    [[784, 0], [1046.5, .13], [1568, .26]].forEach(([f, dt]) => { const o = audio.createOscillator(), g = audio.createGain(); o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(.6, t0 + dt + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + dt + .6); o.connect(g).connect(audio.destination); o.start(t0 + dt); o.stop(t0 + dt + .65); });
  } catch (e) {}
}

/* ---------- 6. One code for everybody ----------
   Printed once, or left on a tablet on the counter. There is no amount in it.
   If this till has a sale open, the customer gets the amount from there (lend
   above). Otherwise he types it, and his side makes up the number of the
   invoice. So the till also looks through what has come to the address, checks
   such a payment like any other sale and writes it into its own book: the
   cashier sees it even when the list of payments is behind a PIN. */
let hits = [], hitT = null, deaf = false;                 // deaf: not one network has answered the last time
const checking = new Set();
const lastStand = () => (demo ? demoBook : book()).find(r => byStand(r) && Date.now() - r.at < 12 * HOUR);
/* A till that has used the code in the last two months keeps looking for its payments. */
const standUsed = () => { cfg.stand = Date.now(); save(); }, usesStand = () => !!cfg && Date.now() - cfg.stand < 60 * 24 * HOUR;
const standCode = () => demo ? 'https://tavarov.com/pay' : C.counterLink({ ...payees(cfg), routes:cfg.routes, first:cfg.first, name:cfg.shop, c:cfg.chan });
const standDrawn = () => qr(standCode(), ['M', 'L']);
async function openStand(){
  wakeSound();
  if (!demo){
    /* The key of this till's counter is made once: the codes on paper depend on it. */
    if (!cfg.key || !cfg.chan){ const key = C.newSalt(); cfg.chan = await C.channelOf(key); cfg.key = key; }
    standUsed();
  }
  show('stand');
  if (demo) setTimeout(() => { if (demo && screen === 'stand') hit(enter({ id:C.newId().replace(/00$/, '01'), cents:'450', to:demoCfg.address, demo:true, seen:{ net:'bnb', cur:'USDT', buyer:'0x' + '12'.repeat(20) } })); }, 6000);
}
function viewStand(){
  if (hits.length) return viewPaid(hits[0], nextHit, 'next');
  const moved = !demo && cfg.changed && Date.now() - cfg.changed < 60 * 24 * HOUR, r = lastStand();
  return [h('section', { class:'ask' }, h('h1', {}, T('stand')),
      demo ? null : h('p', { class:'hint' }, T('standSync')),
      moved ? h('p', { class:'hint bad' }, T('standOld', { t:dayTime(cfg.changed) })) : null,
      h('p', { class: deaf ? 'status bad' : 'status', role:'status' }, deaf ? T('noNet') : r ? T('standLast', { a:usd(r.amount, r.cur), t:clock(r.at) }) : T('waiting'))),
    h('section', { class:'card' }, h('div', { class:'code-box' }, standDrawn()), h('p', {}, T('standScan'))),
    h('section', { class:'acts pairs' }, h('button', { class:'ghost', onclick:printStand }, T('print')), h('button', { class:'ghost', onclick:standPicture }, T('picture')),
      h('button', { class:'ghost', onclick: () => share(standCode(), conf().shop || 'Tavarov Pay') }, T('sendLink')), h('button', { class:'ghost', onclick:toCounter }, T('done')))];
}
/* Payments are shown one after another, a few seconds each. */
function hit(r){ chime(); if (screen !== 'stand'){ toast(T('standCame', { a:usd(r.amount, r.cur) }), 7000); if (screen === 'shop') paint(); return; } hits.push(r); if (hits.length === 1) showHit(); if (conf().autoPrint && !demo) printReceipt(r); }
function showHit(){ clearTimeout(hitT); hitT = setTimeout(nextHit, 7000); paint(); }
function nextHit(){ clearTimeout(hitT); hits.shift(); if (hits.length) showHit(); else if (screen === 'stand') paint(); }
function catchStand(rows){
  if (!cfg || demo) return;
  const have = new Set(book().map(idOf));
  for (const r of rows) if (C.fromStand(r.id) && Date.now() - r.at < HOUR / 4 && !have.has(idOf(r)) && !checking.has(idOf(r)) && C.micro(r.amount) >= 10000n){ checking.add(idOf(r)); settle(r); }
}
async function settle(r){
  const s = { id:idOf(r), to:cfg.address, apt:cfg.apt, sol:cfg.sol, routes:C.ROUTES, cents:String(C.micro(r.amount) / 10000n), at:r.at, seen:{ net:r.net, cur:r.cur, buyer:r.from, version:r.version, tx:r.tx, owner:r.owner } };
  for (let i = 0; i < 40 && cfg && C.payTo(s, r.net) === addressOn(r.net); i++){
    try {
      const c = await C.confirm(s); if (c.gone) break;
      if (c.done){
        const rec = enter(s, { at:r.at, amount:r.amount, received:r.received, fee:r.fee, tx:r.tx }); standUsed();
        /* The cashier is waiting for just such a sum: is it that one? */
        if (screen === 'wait' && sale && !sale.demo && !sale.seen && C.micro(r.amount) >= BigInt(sale.cents) * 10000n){ sale.offer = rec.id; keepOpen(); chime(); offer(); } else hit(rec);
        break;
      }
    } catch (e) { /* the next try */ }
    await new Promise(ok => setTimeout(ok, 1500));
  }
  checking.delete(s.id);                                                  // not settled: the next look brings it again
}
/* He has typed the amount himself (an old app, no internet to our server): the
   payment is in the book already. If the cashier says it is the open sale, it
   gets the goods and the price of that sale. */
function offer(){
  const s = sale, r = s && !s.seen && s.offer && book().find(x => x.id === s.offer);
  if (r) ask(s, r, 'standAsk', () => take(s, r.id), () => { delete s.offer; keepOpen(); });
}
function take(s, id){
  const all = book(), r = all.find(x => x.id === id); r.price = s.price || undefined; r.items = s.items && s.items.length ? s.items : undefined; store.set(K.book, JSON.stringify(all));
  clearTimeout(loopT); store.del(K.open); sale = null; typed = ''; cart = []; lend(null);
  last = r; show('paid'); if (conf().autoPrint) printReceipt(r);
}
/* The same code to hang at the counter: on an ordinary sheet, on the ribbon of a
   receipt printer, or as a picture for a print shop or a chat. lib/card.js draws it. */
const standNets = () => [...new Set(conf().routes.map(r => C.NETS[r.split(':')[0]].name))].join(', ');
const standCard = () => ({ code:dots(standCode(), ['M', 'L']), title:['USDT', 'USDC'].filter(c => conf().routes.some(r => r.endsWith(':' + c))).join(' ' + T('or') + ' '),
  say:T('scanPay'), en:WORDS.en.scanPay, name:conf().shop, nets:standNets(), brand:'pay' });
async function printStand(){
  const o = standCard(); await Card.ready(o);
  paper([Card.svg({ ...o, round:56 }), Card.svg({ ...o, plain:true })], 'page');
}
async function standPicture(){
  const file = new File([await Card.picture(standCard())], 'tavarov-pay-qr.png', { type:'image/png' });
  if (navigator.canShare && matchMedia('(pointer: coarse)').matches && navigator.canShare({ files:[file] })){ try { await navigator.share({ files:[file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  saveFile(file, file.name);
}

/* ---------- 7. Payments ----------
   The shop's whole money on one page, the same on the till and anywhere else.
   What this till has sold is here at once, from its own book. What came from
   other tills, by a link or from the website is read from the networks: the
   last minutes from the nodes, the rest by the list our server keeps. No key,
   no sign-in: the address is enough, there is nothing here but reading. */
let span = 1, pages = 10, turn = 0, allT = null, all = { to:'', key:'', rows:[], state:'' };
const BORN = new Date(2026, 7, 1);              // nothing was paid through Tavarov Pay before this
let late = { to:'', mark:{}, rows:new Map(), busy:false }, seenIds = { key:'', ids:null }, news = new Set();
const viewed = () => String(store.json(K.view, '') || '');               // whoever only looks types one address, of either family
const who = () => demo ? demoCfg.address : cfg ? cfg.address : C.checkAddress(viewed()) || null;
const addressOn = k => FAMILY[k] ? cfg[FAMILY[k].own] : cfg.address;
const whoOn = k => demo ? null : cfg ? addressOn(k) || null : FAMILY[k].read(viewed());
const payee = () => who() || whoOn('aptos') || whoOn('solana');
const idOf = r => String(r.id).toLowerCase(), byStand = r => C.fromStand(r.id), byTill = r => !byStand(r) && (!!r.via || C.fromTill(r.id));
const wayOf = r => T(byStand(r) ? 'stand' : byTill(r) ? 'atTill' : 'online');
/* With a PIN the cashier sees what this till has sold today; the rest is the owner's. */
const limited = () => !demo && !!cfg && !!cfg.pin && !unlocked;
function openShop(){ show(payee() ? 'shop' : 'look'); }
function viewLook(){
  const err = h('p', { class:'hint bad', 'aria-live':'polite' });
  const input = h('input', { type:'text', class:'field', placeholder:T('s1Ph'), 'aria-label':T('s1Ph'), autocomplete:'off', autocapitalize:'off', spellcheck:'false', oninput: () => { err.textContent = ''; } });
  const go = h('button', { class:'big', type:'submit' }, T('shopShow'));
  return h('form', { class:'narrow', onsubmit: async e => { e.preventDefault();
      const raw = input.value.trim(); let a = C.checkAddress(raw); err.textContent = '';
      if (!raw){ input.focus(); return; }
      if (a === false){ err.textContent = T('errTypo'); return; }
      if (!a) a = C.aptAddress(raw) || C.solAddress(raw);
      if (!a){
        const name = raw.toLowerCase().replace(/^@+/, ''); if (!C.NAME_RE.test(name)){ err.textContent = T('errFormat'); return; }
        go.disabled = true;
        try { a = await C.resolveName(name); if (!a) err.textContent = T('errNoName', { n:name }); } catch (x) { err.textContent = T('errNet'); }
        go.disabled = false; if (!a) return;
      }
      store.set(K.view, JSON.stringify(a)); show('shop'); } },
    h('h1', {}, T('shopTitle')), h('p', { class:'lead' }, T('shopLead')), input, err, go,
    h('button', { type:'button', class:'ghost', onclick: () => { startDemo(); show('shop'); } }, T('shopEx')), h('p', { class:'hint center' }, T('shopSafe')));
}
/* From the first day of the oldest month on the page to tonight, by this device's
   clock. A month that has only begun is short, so the one before it follows. */
function range(){
  const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(a); b.setDate(b.getDate() + 1);
  if (!limited()) a.setMonth(a.getMonth() - span + 1, 1);
  return [a, b];
}
/* A sale of this till brings its goods and its price from the till's own book. */
const withOwn = (r, own) => { const m = own.get(idOf(r)); return m ? { ...m, ...r, tx:m.tx || r.tx, at:m.at } : r; };
function rowsNow(){
  const [a, b] = range(), to = [who(), whoOn('aptos'), whoOn('solana')].map(x => String(x).toLowerCase()), mine = demo ? demoBook : book(), own = new Map(mine.map(r => [idOf(r), r])), out = new Map();
  if (!limited()){
    all.rows.forEach(r => out.set(idOf(r), withOwn(r, own)));
    if (late.to === payee()) late.rows.forEach((r, id) => { if (!out.has(id)) out.set(id, withOwn(r, own)); });
  }
  mine.forEach(r => { if (!out.has(idOf(r)) && (demo || to.includes(String(r.to).toLowerCase()))) out.set(idOf(r), r); });
  return [...out.values()].filter(r => r.at >= +a && r.at < +b).sort((x, y) => y.at - x.at);
}
async function loadAll(){
  clearTimeout(allT);
  const to = payee(), [a, b] = range(), key = [who(), whoOn('aptos'), whoOn('solana'), +a].join(), mine = ++turn, here = () => mine === turn && screen === 'shop' && !limited();
  if (!to || limited()) return;
  if (all.to !== to){ span = 1; pages = 10; all = { to, key:'', rows:[], state:'' }; return loadAll(); }
  if (all.key !== key){ all = { to, key, rows:all.rows, state:'load' }; paint(); }
  const done = (rows, state) => { if (!here()) return; const same = JSON.stringify([rows, state]) === JSON.stringify([all.rows, all.state]); all = { to, key, rows, state }; if (!same) paint(); };
  if (demo){ if (span < 2) span = 2; done(sample(range()[0], b), 'ok'); return; }
  const seen = new Map(), from = [[who(), C.payments], [whoOn('aptos'), C.aptPayments], [whoOn('solana'), C.solPayments]].filter(x => x[0]); let more = false, silent = 0, missed = 0, last = Date.now();
  await Promise.all(from.map(async ([addr, read]) => { try {
    let on = true;
    for (let i = 0; on && i < pages; i++){ const p = await read(addr, +a, +b, i * 100); if (!here()) return; p.list.forEach(x => seen.set(x.tx, { ...x, to:addr })); on = p.more; }
    more = more || on;
  } catch (e) { silent++; } }));
  if (!here()) return;
  if (silent === from.length) done(all.rows, 'bad');
  else {
    /* A transaction never changes, so it is read once and kept. */
    const kept = store.json(K.read, {}), at = x => x.tx + x.to.slice(2, 10).toLowerCase();
    const rows = () => [...seen.values()].flatMap(x => (kept[at(x)] || []).map(([id, cur, amount, received, fee, from, tx]) => ({ id, net:x.net, tx:tx || x.tx, cur, amount, received, fee, from, to:x.to, at:x.at })));
    const todo = [...seen.values()].filter(x => !kept[at(x)]);
    if (todo.length) done(rows(), 'load');
    await Promise.all(Array.from({ length:6 }, async () => { for (let x; here() && (x = todo.shift()); ){
      try { kept[at(x)] = (await C.paidIn(x.net, x.tx, x.to)).map(p => [p.id, p.cur, p.amount, p.received, p.fee, p.from, ...(p.tx === x.tx ? [] : [p.tx])]); } catch (e) { missed++; }
      if (Date.now() - last > 700){ last = Date.now(); done(rows(), 'load'); } } }));
    if (!here()) return;
    const keys = Object.keys(kept); keys.slice(0, Math.max(0, keys.length - 2000)).forEach(k => delete kept[k]); store.set(K.read, JSON.stringify(kept));
    if (span === 1 && !missed && !silent && !more && seen.size < 15){ all.rows = rows(); span = 2; loadAll(); return; }
    done(rows(), missed || silent ? 'part' : more ? 'many' : 'ok');
  }
  if (here()) allT = setTimeout(loadAll, ['ok', 'many'].includes(all.state) ? 60000 : 8000);
}
/* The last minutes, from the nodes themselves: while the list or the reusable
   code is on the screen, and behind the keypad of a till that uses that code. */
async function freshen(){
  const to = payee(), evm = who(), apt = whoOn('aptos'), sol = whoOn('solana'), stand = usesStand();
  if (demo || !(screen === 'shop' ? !limited() || stand : stand && ['stand', 'till', 'wait', 'paid'].includes(screen)) || !to || document.hidden || !navigator.onLine) return;
  if (late.to !== to) late = { to, mark:{}, rows:new Map(), busy:false };
  const mine = late; if (mine.busy) return; mine.busy = true;
  const read = JSON.stringify(mine.mark);
  const got = (await Promise.all([evm ? C.fresh(evm, mine.mark) : [], apt ? C.aptFresh(apt, mine.mark).catch(() => []) : [], sol ? C.solFresh(sol, mine.mark).catch(() => []) : []])).flat(); mine.busy = false;
  const add = got.filter(r => !mine.rows.has(r.id)); add.forEach(r => mine.rows.set(r.id, r));
  if (late !== mine) return;
  const silent = !!evm && read === JSON.stringify(mine.mark); if (silent !== deaf){ deaf = silent; if (screen === 'stand' && !hits.length) paint(); }
  if (add.length && screen === 'shop' && !limited()) paint();
  catchStand([...mine.rows.values()]);
}
const label = r => r.items ? r.items.filter(i => i.n !== '+').map(i => i.n + (i.q > 1 ? ' ×' + i.q : '')).join(', ') : r.item || '';
/* What came is never rounded up: the same cent less everywhere. */
const sumOf = (list, k) => { const u = list.reduce((n, r) => n + (C.micro(r[k]) || 0n), 0n); return '$' + num(C.unitsStr(k === 'received' ? u / 10000n * 10000n : u, 6), 2, 2); };
function dayName(d){
  const y = new Date(); if (d.toDateString() === y.toDateString()) return T('today');
  y.setDate(y.getDate() - 1); return d.toDateString() === y.toDateString() ? T('yesterday') : d.toLocaleDateString(LOCALE[lang], { day:'numeric', month:'long' });
}
/* The day in the shop's own money, when every payment of it has such a price. */
const ownSum = list => { const c = list[0] && list[0].price && list[0].price.c; return c && list.every(r => r.price && r.price.c === c) ? money(C.totals(list).price[0][1], c) : ''; };
function saleRow(r){
  return h('li', { class: news.has(idOf(r)) ? 'new' : null }, h('button', { onclick: () => viewSale(r) },
    h('span', {}, label(r) || wayOf(r), h('small', {}, clock(r.at), r.late ? ' · ' + T('late') : '')),
    h('b', {}, r.price ? money(r.price.a, r.price.c) : usd(r.amount, r.cur), r.price ? h('small', {}, usd(r.amount, r.cur)) : '')));
}
/* The year is said only when the bare name of the month could mean two. */
const monthName = d => { const far = Date.now() - d > 330 * 24 * HOUR, m = d.toLocaleDateString(LOCALE[lang], { month:'long', ...(far ? { year:'numeric' } : {}) }).replace(/ г\.$/, ''); return m[0].toUpperCase() + m.slice(1); };
const midline = s => s[0].toLocaleLowerCase(lang) + s.slice(1);          // the same phrase in the middle of a line
function viewPays(){
  const [a] = range(), rows = rowsNow(), few = limited(), state = few ? 'ok' : all.state, now = new Date(), months = [];
  /* A payment that came while somebody was looking glows for a moment. */
  const key = payee() + few; if (seenIds.key !== key) seenIds = { key, ids:null };
  if (seenIds.ids && state !== 'load') rows.forEach(r => { const id = idOf(r); if (!seenIds.ids.has(id)){ seenIds.ids.add(id); if (Date.now() - r.at < HOUR){ news.add(id); setTimeout(() => news.delete(id), 3500); } } });
  else if (['ok', 'many'].includes(state)) seenIds.ids = new Set(rows.map(idOf));
  for (let d = new Date(now.getFullYear(), now.getMonth(), 1); d >= a || !months.length; d = new Date(d.getFullYear(), d.getMonth() - 1, 1)) months.push({ d, rows:[] });
  rows.forEach(r => { const d = new Date(r.at), m = months.find(x => x.d.getMonth() === d.getMonth() && x.d.getFullYear() === d.getFullYear()); if (m) m.rows.push(r); });
  const link = cls => h('a', { class:cls, href:C.SITE + '/invoice', target:'_blank', rel:'noopener' }, T('payLink'));
  const say = { bad:'errNet', part:'errNet', load:'looking' }[state], first = months[0].rows, own = ownSum(first);
  const daysOf = list => { const days = new Map(); list.forEach(r => { const k = new Date(r.at).toDateString(); days.set(k, [...(days.get(k) || []), r]); });
    return [...days].map(([k, l]) => { const d = new Date(k), c = ownSum(l);
      return h('section', { class:'day' }, h('button', { class:'dayhead', onclick: () => viewDay(d, l) }, h('b', {}, dayName(d)), icon('right'), h('span', {}, c ? c + ' · ' : '', sumOf(l, 'amount'))), h('ul', { class:'list' }, l.map(saleRow))); }); };
  const older = state !== 'load' && !few && (state === 'many' || (a > BORN && (rows.length || cfg)));
  return h('section', { class:'pays' },
    h('div', { class:'total' }, h('h1', {}, few ? T('today') : monthName(now)), h('div', { class:'figure', 'data-long':'2' }, own || sumOf(first, 'amount')),
      h('p', { class:'under' }, first.length ? [own ? sumOf(first, 'amount') + ' · ' : '', N('count', first.length), ' · ', midline(T('youGot', { a:sumOf(first, 'received') }))] : say ? '\u00a0' : T(rows.length || few ? 'noPays' : 'willBe'))),
    say ? h('p', { class: say === 'errNet' ? 'hint bad' : 'hint', role:'status' }, T(say)) : null,
    few ? h('button', { class:'ghost', onclick: () => gate(() => show('shop')) }, T('allPays'))
      : rows.length ? h('div', { class:'acts pairs' }, link('ghost'), h('button', { class:'ghost', onclick: () => tableFile(rows, stamp(a).slice(0, 7) + (span > 1 ? '_' + stamp(now).slice(0, 7) : '')) }, T('table'))) : null,
    daysOf(first),
    months.slice(1).filter(m => m.rows.length).map(m => [h('div', { class:'month' }, h('h2', {}, monthName(m.d)), h('b', {}, sumOf(m.rows, 'amount'))), daysOf(m.rows)]),
    !rows.length && !say && !few ? h('div', { class:'ways' }, h('button', { class:'big', onclick:toCounter }, T('wayTillB')), link('ghost'), h('button', { class:'ghost', onclick:viewSite }, T('onSite'))) : null,
    older && rows.length ? h('button', { class:'ghost', onclick: () => { if (state === 'many') pages += 10; else span++; loadAll(); } }, T('more')) : null,
    cfg || demo ? null : h('div', { class:'foot' }, h('p', { class:'hint' }, T('moneyTo')), h('p', { class:'address' }, payee()), h('button', { class:'plain', onclick: () => { store.del(K.view); show('look'); } }, T('change')), langPick()));
}
/* One day: what the till took, what came online, and a slip of paper about it. */
function viewDay(d, list){
  const t = daySums(list);
  sheet(h('h2', {}, dayName(d)), h('div', { class:'figure', 'data-long':'2' }, ownSum(list) || sumOf(list, 'amount')), t.map(x => pair(x[0], x[1])),
    h('div', { class:'acts pairs' }, h('button', { class:'ghost', onclick: () => printDay(d, t) }, T('printDay')), h('button', { class:'ghost', onclick:closeSheet }, T('close'))));
}
function daySums(list){
  const till = list.filter(byTill), stand = list.filter(byStand), net = list.filter(r => !byTill(r) && !byStand(r)), own = ownSum(till);
  return [[T('pays'), num(list.length, 0, 0)], till.length && [T('atTill'), (own ? own + ' · ' : '') + sumOf(till, 'amount')], stand.length && [T('stand'), sumOf(stand, 'amount')], net.length && [T('online'), sumOf(net, 'amount')],
    [T('fee'), sumOf(list, 'fee')], [T('received'), sumOf(list, 'received')]].filter(Boolean);
}
/* Shops that sell on a website: the module and the same address. */
function viewSite(){
  const site = (t, p) => h('a', { href:'https://tavarov.com/en/' + p, target:'_blank', rel:'noopener' }, t);
  sheet(h('h2', {}, T('onSite')), h('p', { class:'hint' }, T('waySiteT')), h('p', { class:'links' }, site('WooCommerce', 'woocommerce'), site('PrestaShop', 'prestashop'), site('OpenCart', 'opencart'), site('Shopify', 'shopify')),
    who() ? h('p', { class:'address' }, who()) : null, h('div', { class:'acts pairs' }, who() ? h('button', { class:'ghost', onclick: () => copy(who()) }, T('copy')) : null, h('button', { class:'ghost', onclick:closeSheet }, T('close'))));
}
const stamp = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function tableFile(list, name){
  saveFile(new Blob([C.csv(list.slice().reverse(), T('csv').split('|'))], { type:'text/csv;charset=utf-8' }), `tavarov-pay-${name}.csv`);
}
function saveFile(blob, name){ const a = h('a', { href:URL.createObjectURL(blob), download:name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }
/* An example for whoever wants to look first: a small shop, the same every time. */
function sample(a, b){
  const out = [], now = Date.now(), nets = [['bnb', 'USDT'], ['bnb', 'USDT'], ['base', 'USDC'], ['bnb', 'USDC'], ['eth', 'USDT'], ['solana', 'USDC'], ['aptos', 'USDT']];
  for (let d = new Date(a); d < b; d.setDate(d.getDate() + 1)){
    const seed = d.getDate() * 7 + d.getMonth() * 31;
    for (let i = 0; i < 1 + seed % 4; i++){
      const at = +d + (10 + (seed * 3 + i * 37) % 11) * HOUR + ((seed + i * 13) % 60) * 60e3; if (at > now) continue;
      const c = BigInt(450 + (seed * 263 + i * 1777) % 11200), [net, cur] = nets[(seed + i) % nets.length], way = ['5'.repeat(32), '0'.repeat(32), '0'.repeat(30) + '01'][(seed + i) % 3];
      out.push({ id:'0x' + String(seed * 100 + i).padStart(32, '7') + way, net, cur, tx:null, at, amount:C.centsStr(c), received:C.unitsStr(c * 9900n, 6), fee:C.unitsStr(c * 100n, 6), from:'0x' + '12'.repeat(20) });
    }
  }
  return out;
}
const pair = (k, ...v) => h('div', { class:'pair' }, h('span', {}, k), h('b', {}, ...v));
function viewSale(r){
  const net = C.NETS[r.net] || {}, url = r.tx && net.explorer ? C.txUrl(r.net, r.tx) : null, given = h('div', { hidden:true });
  if (!demo && r.via !== 'transfer' && net.pay && /^0x[0-9a-f]{64}$/i.test(r.id || '')) C.givenBack(r).then(x => { if (x){ given.append(pair(T('refunded'), usd(x, r.cur))); given.hidden = false; } }).catch(() => {});
  const back = h('div', { hidden:true }, h('p', { class:'hint' }, T('refundHow', { a:usd(r.amount, r.cur), n:net.name })), h('p', { class:'address' }, r.from || ''), h('button', { class:'ghost', onclick: () => copy(r.from) }, T('copy')));
  sheet(h('h2', {}, T('sale', { n:r.no || '' })), h('div', { class:'figure', 'data-long':'2' }, r.price ? money(r.price.a, r.price.c) : usd(r.amount, r.cur)),
    label(r) ? h('p', { class:'hint' }, label(r)) : null,
    pair(T('when'), dayTime(r.at)), r.price ? pair(T('toPay'), usd(r.amount, r.cur)) : null, pair(T('received'), usd(r.received, r.cur)), pair(T('fee'), usd(r.fee, r.cur)), pair(T('network'), net.name || r.net), r.from ? pair(T('from'), tail(r.from)) : null,
    given, url ? h('p', {}, h('a', { href:url, target:'_blank', rel:'noopener' }, T('explorer'))) : null,
    h('div', { class:'acts pairs' }, h('button', { class:'ghost', onclick: () => printReceipt(r) }, T('receipt')), r.from && !demo ? h('button', { class:'ghost', onclick: e => { back.hidden = !back.hidden; e.target.setAttribute('aria-expanded', String(!back.hidden)); } }, T('refund')) : null), back,
    h('button', { class:'plain', onclick:closeSheet }, T('close')));
}

/* ---------- paper ---------- */
function paper(kids, size){ const p = $('paper'); p.dataset.mm = size || (conf() || {}).paper || '80'; p.replaceChildren(...kids.flat(3).filter(Boolean)); requestAnimationFrame(() => window.print()); }
const line = (a, b, strong) => h('div', { class:'ln' + (strong ? ' strong' : '') }, h('span', {}, a), h('span', {}, b));
function printReceipt(r){
  const c = conf() || {}, net = C.NETS[r.net] || {};
  paper([h('h3', {}, c.shop || 'Tavarov Pay'), h('p', {}, T('rcNo', { n:r.no || '' }), ' · ', dayTime(r.at)), h('hr'),
    (r.items || []).map(i => line((i.n === '+' ? '' : i.n) + (i.q > 1 ? ' ×' + i.q : ''), money(C.centsStr(C.cents(i.p) * BigInt(i.q)), r.price && r.price.c))), r.items ? h('hr') : null,
    r.price ? line(T('total'), money(r.price.a, r.price.c), true) : null, line(T('paid'), usd(r.amount, r.cur), !r.price), r.price ? line(T('rate'), '1 $ = ' + num(r.price.r, 2, 4) + ' ' + r.price.c) : null, line(T('network'), net.name || r.net),
    r.tx ? [h('div', { class:'mini' }, qr(C.txUrl(r.net, r.tx), ['M', 'L'])), h('p', { class:'fine' }, r.tx)] : null, h('hr'),
    c.foot ? h('p', {}, c.foot) : null, h('p', { class:'fine' }, demo ? T('trainingOn') : T('notFiscal')), h('p', { class:'fine' }, 'Tavarov Pay · tavarov.com')]);
}
function printDay(d, t){
  paper([h('h3', {}, (conf() || {}).shop || 'Tavarov Pay'), h('p', {}, d.toLocaleDateString(LOCALE[lang], { day:'numeric', month:'long', year:'numeric' })), h('hr'), t.map((x, i) => line(x[0], x[1], i === t.length - 1)), h('hr'), h('p', { class:'fine' }, 'Tavarov Pay · tavarov.com')]);
}

/* ---------- 8. Settings ---------- */
const openSettings = () => gate(() => { opened = ''; show('set'); });
function gate(then){
  if (demo || !cfg || !cfg.pin || unlocked){ then(); return; }
  const inp = pinField(), err = h('p', { class:'hint bad', 'aria-live':'polite' });
  inp.setAttribute('autocomplete', 'off');
  sheet(h('form', { onsubmit: async e => { e.preventDefault();
      const tr = store.json(K.tries, { n:0, t:0 }), wait = Math.ceil((tr.t - Date.now()) / 1000);
      if (wait > 0){ err.textContent = T('pinWait', { s:wait }); return; }
      if (await C.pinHash(inp.value, cfg.pin.s) === cfg.pin.h){ store.del(K.tries); unlocked = true; then(); return; }
      const n = tr.n + 1; store.set(K.tries, JSON.stringify({ n, t: n % 5 ? 0 : Date.now() + Math.min(3600, 30 * 2 ** (n / 5 - 1)) * 1000 }));
      err.textContent = T('pinBad'); inp.value = ''; inp.focus(); } },
    h('h2', {}, T('pinAsk')), inp, err, h('button', { class:'big', type:'submit' }, T('ok')),
    h('button', { class:'plain', type:'button', onclick: () => sheet(h('p', {}, T('resetAsk')), h('button', { class:'ghost', onclick:reset }, T('reset')), h('button', { class:'big', onclick:closeSheet }, T('cancel'))) }, T('pinForgot'))));
  inp.focus();
}
function reset(){ store.set(K.was, cfg.address); owns.forEach(f => store.set(f.was, cfg[f.own] || '-')); store.del(K.cfg); store.del(K.tries); cfg = null; unlocked = false; show('s1'); }
function installCard(){ return h('div', { class:'box install' }, h('b', {}, T('install')), h('p', { class:'hint' }, T('installText')), h('button', { class:'ghost', onclick: async () => { const i = installer; installer = null; try { await i.prompt(); } catch (e) {} paint(); } }, T('installBtn'))); }
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let opened = '';
/* One line per subject with its present value; a tap opens it in place. */
function viewSettings(){
  const group = (key, title, value, ...body) => h('details', { class:'box', name:'set', open: opened === key, ontoggle: e => { if (e.target.open) opened = key; else if (opened === key) opened = ''; } },
    h('summary', {}, h('b', {}, title), h('span', {}, value || ''), icon('right')), h('div', { class:'inner' }, body));
  const text = (key, k, ph, max) => h('label', { class:'row' }, h('span', { class:'label' }, T(k)), h('input', { type:'text', class:'field', maxlength:max, value:cfg[key] || '', placeholder:ph || '', onchange: e => { cfg[key] = e.target.value.trim(); save(); paint(); } }));
  const tick = (key, k, on) => h('label', { class:'tick' }, h('input', { type:'checkbox', checked: on, onchange: e => { cfg[key] = e.target.checked; save(); } }), h('span', {}, T(k)));
  const seg = (key, k, opts, now) => h('div', { class:'row' }, h('span', { class:'label' }, T(k)), h('div', { class:'seg', role:'group', 'aria-label':T(k) }, opts.map(([v, t]) => h('button', { 'aria-pressed': String(v === now), onclick: () => { cfg[key] = v; save(); paint(); } }, t))));
  const today = shopCur() && rates && rates.rates[shopCur()], way = r => r.split(':')[1] + ' · ' + C.NETS[r.split(':')[0]].name;
  const gn = h('input', { type:'text', class:'field', maxlength:32, placeholder:T('goodName'), 'aria-label':T('goodName') }), gp = h('input', { type:'text', class:'field', inputmode:'decimal', maxlength:12, placeholder:T('goodPrice'), 'aria-label':T('goodPrice') });
  const addNew = e => { e.preventDefault(); const p = C.cents(gp.value.trim().replace(',', '.')); if (!gn.value.trim() || !p){ (gn.value.trim() ? gp : gn).focus(); return; }
    cfg.goods = [...(cfg.goods || []), { n:gn.value.trim(), p:C.centsStr(p) }].slice(0, 60); save(); paint(); const f = document.querySelector('.good-add input'); if (f) f.focus(); };
  const np = pinField(), pe = h('p', { class:'hint bad', 'aria-live':'polite' });
  const newPin = async e => { e.preventDefault(); if (!/^\d{4,8}$/.test(np.value)){ pe.textContent = T('errPin'); return; } await setPin(np.value); save(); toast(T('pinOn')); paint(); };
  const row = (k, el) => h('label', { class:'row' }, h('span', { class:'label' }, T(k)), el);
  const go = (title, value, onclick) => h('button', { class:'set-link', onclick }, h('b', {}, title), h('span', {}, value || ''), icon('right'));
  return h('section', { class:'narrow settings' }, h('h1', {}, T('settings')),
    group('money', T('moneyTo'), cfg.name || tail(cfg.address), h('p', { class:'address' }, cfg.name ? h('b', {}, cfg.name + ' ') : '', cfg.address), h('button', { class:'ghost', onclick: () => show('s1') }, T('change')),
      Object.entries(FAMILY).map(([k, f]) => cfg[f.own] ? [h('p', { class:'label' }, C.NETS[k].name), h('p', { class:'address' }, cfg[f.own]), h('div', { class:'acts pairs' }, h('button', { class:'ghost', onclick: () => askOwn(k) }, T('change')), h('button', { class:'ghost', onclick: () => setOwn(k, null) }, T('remove')))]
        : h('button', { class:'ghost', onclick: () => askOwn(k) }, T('ownAdd', { n:C.NETS[k].name })))),
    group('shop', T('s2Title'), [cfg.shop, cfg.cur].filter(Boolean).join(' · '), text('shop', 'shop', T('shopPh'), 40),
      row('pricesIn', curPick(v => { cfg.cur = v; delete cfg.ownRate; cart = []; typed = ''; save(); loadRates(true).then(() => { if (screen === 'set') paint(); }); paint(); })),
      shopCur() ? row('ownRate', h('input', { type:'text', class:'field', inputmode:'decimal', maxlength:14, value:cfg.ownRate || '', placeholder: today ? T('rateAuto', { r:num(today, 2, 4) }) : '', onchange: e => { const v = e.target.value.trim().replace(',', '.'); if (v && C.micro(v)) cfg.ownRate = v; else delete cfg.ownRate; save(); paint(); } })) : null,
      row('language', langPick())),
    group('ways', T('ways'), [...new Set(cfg.routes.map(r => C.NETS[r.split(':')[0]].short))].join(', '), h('p', { class:'hint' }, T('waysHint')),
      h('div', {}, C.ROUTES.map(r => h('label', { class:'tick' }, h('input', { type:'checkbox', checked: cfg.routes.includes(r), onchange: e => setWay(r, e.target) }), h('span', {}, way(r))))),
      cfg.routes.length > 1 ? row('best', h('select', { class:'field', onchange: e => { cfg.first = e.target.value; save(); } }, cfg.routes.filter(r => !isOwn(r)).map(r => h('option', { value:r, selected: r === cfg.first }, way(r))))) : null),
    group('goods', T('goods'), (cfg.goods || []).length || '', h('p', { class:'hint' }, T('goodsHint')), h('div', {}, (cfg.goods || []).map((g, i) => h('div', { class:'pair' }, h('span', {}, g.n), h('b', {}, money(g.p, shopCur())), h('button', { type:'button', class:'round small', 'aria-label':T('remove') + ' ' + g.n, onclick: () => { cfg.goods.splice(i, 1); save(); paint(); } }, icon('x'))))),
      h('form', { class:'good-add', onsubmit:addNew }, gn, gp, h('button', { class:'ghost', type:'submit' }, T('add')))),
    group('pin', T('pin'), cfg.pin ? '••••' : '', h('p', { class:'hint' }, T(cfg.pin ? 'pinOn' : 'pinHint')), h('form', { class:'two', onsubmit:newPin }, np, h('button', { class:'ghost', type:'submit' }, T(cfg.pin ? 'pinNew' : 'pinSet'))), pe,
      cfg.pin ? h('button', { class:'plain', type:'button', onclick: () => { delete cfg.pin; save(); paint(); } }, T('pinOff')) : null),
    group('paper', T('receipt'), T('mm', { n:cfg.paper || '80' }), text('foot', 'foot', T('footPh'), 80), tick('autoPrint', 'autoPrint', !!cfg.autoPrint), seg('paper', 'paper', ['58', '80'].map(m => [m, T('mm', { n:m })]), cfg.paper || '80')),
    group('look', T('screenSound'), '', seg('look', 'look', ['auto', 'light', 'dark'].map(v => [v, T(v)]), cfg.look || 'auto'), tick('sound', 'sound', cfg.sound !== false), h('button', { class:'ghost', onclick: () => { const s = cfg.sound; cfg.sound = true; chime(); cfg.sound = s; } }, T('listen')),
      document.fullscreenEnabled ? h('button', { class:'ghost', onclick: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); } }, T('full')) : null),
    'BroadcastChannel' in window && matchMedia('(min-width:900px)').matches ? group('second', T('screen2'), '', h('p', { class:'hint' }, T('screen2Text')), h('button', { class:'ghost', onclick:openSecond }, T('open'))) : null,
    go(T('onSite'), '', viewSite),
    group('training', T('training'), '', h('p', { class:'hint' }, T('trainingText')), h('button', { class:'ghost', onclick:startDemo }, T('tryIt'))),
    installed() ? null : installer ? installCard() : group('install', T('install'), '', h('p', { class:'hint' }, T('installText')), h('p', {}, T('installHow'))),
    h('p', { class:'hint' }, T('about')), h('p', { class:'hint' }, T('version', { n:C.VERSION }), ' · ', h('a', { href:'https://tavarov.com/pay', target:'_blank', rel:'noopener' }, 'tavarov.com')));
}
async function setWay(r, box){
  const net = r.split(':')[0];
  if (isOwn(r) && !cfg[FAMILY[net].own]){ box.checked = false; askOwn(net); return; }
  if (box.checked && !isOwn(r) && !cfg.routes.some(x => x.startsWith(net + ':'))){
    /* The same 0x address on another network is the same wallet only if it is an
       ordinary one: a contract there may belong to somebody else. */
    box.disabled = true;
    try { if (await C.isContract(C.NETS[net], cfg.address)){ box.checked = false; toast(T('netContract', { n:C.NETS[net].name })); return; } }
    catch (e) { box.checked = false; toast(T('errNet')); return; } finally { box.disabled = false; }
  }
  const now = C.ROUTES.filter(x => x === r ? box.checked : cfg.routes.includes(x));
  if (!now.some(x => !isOwn(x))){ box.checked = true; return; }             // the code always starts with a way that every wallet knows
  cfg.routes = now; save(); paint();
}
/* The seller's address on a network of another family. */
function setOwn(k, a){
  const f = FAMILY[k], was = store.get(f.was), mine = r => netOf(r) === k;
  if (a){
    if (was && was !== a){ cfg.changed = Date.now(); cfg.changedTo = a; }     // the owner sees a line about it, a new till does not
    store.set(f.was, a); cfg[f.own] = a;
    cfg.routes = C.ROUTES.filter(r => mine(r) || cfg.routes.includes(r));
  } else { delete cfg[f.own]; cfg.routes = cfg.routes.filter(r => !mine(r)); }
  save(); closeSheet(); paint();
}
function askOwn(k){
  const f = FAMILY[k], n = C.NETS[k].name; let got = null, turn = 0, wait = null;
  const err = h('p', { class:'hint bad', 'aria-live':'polite' }), box = h('div', { hidden:true }), addr = h('p', { class:'address' }), empty = h('p', { class:'warn', hidden:true }, T('ownNew'));
  const own = h('input', { type:'checkbox', onchange: () => { go.disabled = !(got && own.checked); } }), go = h('button', { class:'big', type:'submit', disabled:true }, T('add'));
  const check = () => {
    const raw = input.value.trim(), mine = ++turn; got = f.read(raw); own.checked = false; go.disabled = true; box.hidden = !got; empty.hidden = true;
    err.textContent = got || !raw ? '' : T(/^0x[0-9a-f]{40}$/i.test(raw) ? 'ownOther' : 'ownBad', { n });
    if (!got) return;
    addr.replaceChildren(h('span', {}, got.slice(0, 6)), got.slice(6, -6), h('span', {}, got.slice(-6)));
    f.used(got).then(is => { if (mine === turn) empty.hidden = is; }).catch(() => {});
  };
  const input = h('input', { type:'text', class:'field', placeholder:f.ph, 'aria-label':T('ownAdd', { n }), autocomplete:'off', autocapitalize:'off', spellcheck:'false', oninput: () => { clearTimeout(wait); wait = setTimeout(check, 350); } });
  box.append(h('p', { class:'label' }, T('s1Found')), addr, empty, h('label', { class:'tick' }, own, h('span', {}, T('s1Own'))));
  sheet(h('form', { onsubmit: e => { e.preventDefault(); if (got && own.checked) setOwn(k, got); else check(); } },
    h('h2', {}, T('ownAdd', { n })), h('p', { class:'hint' }, T('ownHow', { n })), input, err, box, go, h('button', { class:'plain', type:'button', onclick:closeSheet }, T('cancel'))));
  input.focus();
}

/* ---------- training ---------- */
function startDemo(){ demo = true; demoBook = []; hits = []; deaf = false; demoCfg.shop = cfg && cfg.shop || ''; demoCfg.cur = cfg && cfg.cur || ''; demoCfg.ownRate = cfg && cfg.ownRate; demoCfg.goods = cfg && cfg.goods || []; demoCfg.look = cfg && cfg.look; demoCfg.sound = !cfg || cfg.sound !== false; typed = ''; cart = []; wakeSound(); show('till'); }
function endDemo(){ const at = screen; demo = false; hits = []; typed = ''; cart = []; sale = null; last = null; clearTimeout(loopT); all = { to:'', key:'', rows:[], state:'' }; if (at === 'shop') openShop(); else show(cfg ? 'till' : 's1'); }

/* ---------- the customer's screen: a second window that only listens ---------- */
const bus = 'BroadcastChannel' in window ? new BroadcastChannel('tavarov-till') : null;
function tell(){
  if (!bus || customer) return;
  const v = { lang, look: document.documentElement.dataset.look, shop: conf() ? conf().shop || '' : '', state:'idle' };
  if (screen === 'wait' && sale) Object.assign(v, { state: sale.seen ? 'seen' : 'wait', big:bigOf(sale), small:smallOf(sale), link:linkOf(sale) });
  else if (screen === 'paid' && last) Object.assign(v, { state:'paid', big: last.price ? money(last.price.a, last.price.c) : usd(last.amount, last.cur) });
  else if (screen === 'stand') Object.assign(v, hits.length ? { state:'paid', big:usd(hits[0].amount, hits[0].cur) } : { state:'stand', link:standCode() });
  else if (screen === 'till' && conf() && bill().price > 0n) Object.assign(v, { state:'sum', big:money(C.centsStr(bill().price), shopCur()), lines:cart.map(i => [i.n + (i.q > 1 ? ' ×' + i.q : ''), money(C.centsStr(C.cents(i.p) * BigInt(i.q)), shopCur())]) });
  bus.postMessage(v);
}
async function openSecond(){
  let at = 'width=1000,height=720';
  try { if (window.getScreenDetails && window.screen.isExtended){ const d = await window.getScreenDetails(), o = d.screens.find(s => s !== d.currentScreen); if (o) at = `left=${o.availLeft},top=${o.availTop},width=${o.availWidth},height=${o.availHeight}`; } } catch (e) {}
  window.open('./#customer', 'tavarov-customer', 'popup,' + at);
}
function customerStart(){
  document.body.dataset.screen = 'cust'; document.body.addEventListener('click', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); });
  let shown = '';
  const draw = v => {
    const key = JSON.stringify([v.state, v.big, v.shop, v.lang, v.lines, v.state === 'wait' ? v.link.slice(0, 80) : v.link]); if (key === shown) return; shown = key;
    lang = WORDS[v.lang] ? v.lang : lang; document.documentElement.dataset.look = v.look || 'auto'; document.body.dataset.state = v.state === 'stand' ? 'wait' : v.state;
    const long = v.big ? (v.big.length > 13 ? '3' : v.big.length > 9 ? '2' : '1') : '1';
    $('view').replaceChildren(...(v.state === 'idle' ? [h('section', { class:'hello' }, h('h1', {}, v.shop || 'Tavarov Pay'), h('p', { class:'lead' }, T('hello')))]
      : v.state === 'sum' ? [h('section', { class:'hello' }, v.lines.length ? h('div', { class:'bill' }, v.lines.map(l => pair(l[0], l[1]))) : null, h('p', { class:'label' }, T('toPay')), h('div', { class:'figure', 'data-long':long }, v.big))]
      : v.state === 'paid' ? [h('section', { class:'done' }, h('div', { class:'ring' }, icon('check')), h('h1', {}, T('paid')), h('div', { class:'figure', 'data-long':long }, v.big), h('p', { class:'lead' }, T('thanks')))]
      : v.state === 'stand' ? [h('section', { class:'ask' }, h('h1', {}, v.shop || 'Tavarov Pay'), h('p', { class:'lead' }, T('hello'))), h('section', { class:'card' }, h('div', { class:'code-box' }, qr(v.link, ['M', 'L'])), h('p', {}, T('standScan')))]
      : [h('section', { class:'ask' }, h('p', { class:'label' }, T('toPay')), h('div', { class:'figure', 'data-long':long }, v.big), v.small ? h('p', { class:'under' }, v.small) : null), h('section', { class:'card' }, h('div', { class:'code-box' }, v.state === 'seen' ? h('div', { class:'spin' }) : qr(v.link)), h('p', {}, T(v.state === 'seen' ? 'seen' : 'scan')))]));
  };
  bus.onmessage = e => { if (e.data && e.data.state) draw(e.data); };
  draw({ state:'idle', lang, shop:'' }); bus.postMessage({ ask:true });
}

/* ---------- keyboard ---------- */
document.addEventListener('keydown', e => {
  if (customer || sheetEl || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (screen === 'paid' && /^[0-9]$/.test(e.key)) toTill();             // the next customer: just start typing
  if (screen === 'till'){
    if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === '.' || e.key === ',') press('.'); else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Escape' || e.key === 'Delete'){ typed = ''; cart = []; paintAmount(); }
    else if (e.key === 'Enter' && !(e.target.closest && e.target.closest('.goods, .lines, .side, #top, #bars'))){ e.preventDefault(); startSale(); } else return;
    if (e.key !== 'Enter' && document.activeElement && document.activeElement.closest('.keys')) document.activeElement.blur();
  }
  else if (screen === 'wait' && e.key === 'Escape') cancelSale();
  else if (screen === 'stand' && hits.length && (e.key === 'Enter' || e.key === 'Escape') && e.target === document.body){ e.preventDefault(); nextHit(); }
  else if (screen === 'stand' && e.key === 'Escape') toCounter();
  else if (screen === 'paid' && (e.key === 'Enter' || e.key === 'Escape') && e.target === document.body){ e.preventDefault(); toTill(); }
  else if (conf() && ['set', 'shop'].includes(screen) && e.key === 'Escape') toTill();
});

/* ---------- life of the page ---------- */
let lock = null;
async function awake(){ try { if (navigator.wakeLock && document.visibilityState === 'visible' && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen'); } catch (e) {} }
function updates(){
  if (!('serviceWorker' in navigator) || !HOME) return;
  /* A new version waits until the counter is empty: never in the middle of a sale. */
  const calm = () => (screen === 'till' && !typed && !cart.length) || ['s1', 'shop', 'look'].includes(screen) || (screen === 'stand' && !hits.length && !checking.size);
  let ready = null, had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const seen = w => { if (!w) return; const f = () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ready = w; }; f(); w.addEventListener('statechange', f); };
    seen(reg.waiting); seen(reg.installing); reg.addEventListener('updatefound', () => seen(reg.installing));
    setInterval(() => reg.update().catch(() => {}), 2 * HOUR);
    setInterval(() => { if (ready && calm()) ready.postMessage('go'); }, 5000);
  }).catch(() => {});
}
if (customer){ if (bus) customerStart(); return; }
if (bus) bus.onmessage = e => { if (e.data && e.data.ask) tell(); };
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; if (['till', 'set'].includes(screen) && !typed) paint(); });
window.addEventListener('appinstalled', () => { installer = null; if (screen === 'set' || screen === 'till') paint(); });
window.addEventListener('online', () => { if (screen !== 'wait') paint(); else watch(100); loadRates(); });
window.addEventListener('offline', () => { if (screen !== 'wait') paint(); else status('noNet', true); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible'){ awake(); if (sale) watch(100); if (screen === 'shop') loadAll(); freshen(); } });
document.addEventListener('pointerdown', () => { wakeSound(); awake(); }, { once:true });
const toShop = HOME && /^\/shop\/?$/.test(location.pathname);
if (cfg){
  const open = store.json(K.open, null);
  if (open && open.id && open.routes && open.to === cfg.address && Date.now() - open.at < 24 * HOUR){ sale = open; show('wait'); watch(300); if (!sale.seen) lend(sale); } else { store.del(K.open); show('till'); if (toShop) openShop(); else if (standNow) openStand(); }
  if (cfg.name) C.resolveName(cfg.name).then(a => { if (a && a !== cfg.address){ movedName = true; if (screen === 'till') paint(); } }).catch(() => {});
  loadRates();
} else if (toShop) openShop(); else show('s1');
if (tryNow && !sale){ startDemo(); if (toShop) show('shop'); }
/* Another tab or window of the same till: a sale or a setting changed there shows here at once. */
window.addEventListener('storage', e => {
  if (e.key === K.book && screen === 'shop') paint();
  if (e.key === K.cfg && !demo && screen !== 'wait'){ cfg = readCfg(); if (!cfg) show('s1'); else if (!screen.startsWith('s1')) paint(); }
});
let beat = 0;
setInterval(() => { if (++beat % (['stand', 'wait'].includes(screen) ? 2 : 3) === 0) freshen(); }, 4000);          // every 8 seconds while somebody is paying, every 12 otherwise
setInterval(loadRates, HOUR); setInterval(checkLeft, 20000); setTimeout(checkLeft, 4000); awake(); updates();
})();
