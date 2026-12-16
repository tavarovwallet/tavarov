/* Shopify: заказ сам становится оплаченным (16 декабря 2026).

   С 1 января 2026 Shopify не выдаёт в админке постоянный ключ доступа.
   Продавец создаёт своё приложение в панели разработчика (dev.shopify.com),
   ставит его в свой магазин и даёт нам Client ID и Client secret. По ним мы
   сами берём у Shopify ключ на сутки (client credentials grant) — когда он
   нужен, и держим его в кэше дата-центра, не в хранилище.

   Права приложению нужны два: read_orders (найти заказ и узнать его сумму)
   и write_orders (отметить оплату). Больше ничего: ни покупатели, ни товары.

   Секрет храним зашифрованным (AES-GCM). Ключ шифра выводится из токена
   бота, как и секрет вебхука Telegram: второго секрета в Cloudflare не
   нужно. Цена: сменили токен бота — продавцам придётся подключиться заново
   (заказы при этом не ломаются, просто снова отмечаются руками).

   ЧТО ПРОВЕРЯЕМ, ПРЕЖДЕ ЧЕМ ОТМЕТИТЬ «ОПЛАЧЕН». Счёт оплачен полностью
   (это решает сеть), и сумма счёта выведена ровно из той суммы и валюты,
   что ещё не оплачены в заказе. Не совпало — не отмечаем, а пишем продавцу:
   иначе поправленная в ссылке сумма закрыла бы дорогой заказ дешёвой
   оплатой. */

export const SHOPIFY_API = '2026-10';
export const SHOPIFY_SCOPES = ['read_orders', 'write_orders'];
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/* «mystore», «mystore.myshopify.com», «https://mystore.myshopify.com/…»,
   «admin.shopify.com/store/mystore/…» → mystore.myshopify.com. Свой домен
   магазина (shop.example.com) не годится: API отвечает только на myshopify. */
export function normShop(v){
  let s = String(v || '').trim().toLowerCase();
  const adm = s.match(/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]{0,62})/);
  if (adm) s = adm[1];
  s = s.replace(/^https?:\/\//, '').replace(/[\/?#].*$/, '');
  if (s.endsWith('.myshopify.com')) s = s.slice(0, -'.myshopify.com'.length);
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(s)) return null;
  return s + '.myshopify.com';
}

async function cipherKey(env){
  const base = String(env.SHOPIFY_KEY || env.TG_BOT_TOKEN || '');
  if (!base) throw new Error('no key');
  const raw = await crypto.subtle.digest('SHA-256', enc.encode('tavarov-shopify-v1:' + base));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealSecret(env, text){
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipherKey(env), enc.encode(text)));
  return b64(iv) + '.' + b64(ct);
}
export async function openSecret(env, sealed){
  const [iv, ct] = String(sealed || '').split('.');
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await cipherKey(env), unb64(ct)));
}

const cache = () => (typeof caches !== 'undefined' && caches.default) || null;
async function sha(text){
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* Ключ доступа на сутки. Ответ Shopify разбираем в понятные продавцу причины. */
export async function shopToken(env, api, fresh){
  const secret = api.secret !== undefined ? api.secret : await openSecret(env, api.enc);
  const c = cache();
  const ck = new Request('https://wallet.tavarov.com/__shoptok/' + await sha(api.shop + ':' + api.cid + ':' + secret));
  if (c && !fresh){ try{ const hit = await c.match(ck); if (hit) return { ok: true, token: await hit.text() }; } catch(e){} }
  let res, j = {};
  try{
    res = await fetch('https://' + api.shop + '/admin/oauth/access_token', { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: api.cid, client_secret: secret }).toString() });
  } catch(e){ return { ok: false, why: 'network' }; }
  try{ j = await res.json(); } catch(e){}
  if (!res.ok || !j.access_token){
    const err = String(j.error || j.errors || '').toLowerCase();
    if (res.status === 404) return { ok: false, why: 'shop' };
    if (/shop_not_permitted/.test(err)) return { ok: false, why: 'org' };
    if (/invalid_client|unauthorized|invalid/.test(err) || res.status === 400 || res.status === 401) return { ok: false, why: 'creds' };
    return { ok: false, why: 'http_' + res.status };
  }
  const scopes = String(j.scope || '').split(',').map(s => s.trim());
  const missing = SHOPIFY_SCOPES.filter(s => !scopes.includes(s) && !(s === 'read_orders' && scopes.includes('write_orders')));
  if (missing.length) return { ok: false, why: 'scopes', missing };
  if (c){ try{ await c.put(ck, new Response(j.access_token, { headers: { 'cache-control': 'max-age=' + Math.max(60, Math.min(82800, (j.expires_in || 86399) - 600)) } })); } catch(e){} }
  return { ok: true, token: j.access_token };
}

async function gql(env, api, query, variables){
  for (let attempt = 0; attempt < 2; attempt++){
    const t = await shopToken(env, api, attempt > 0);
    if (!t.ok) return t;
    let res, j = {};
    try{
      res = await fetch('https://' + api.shop + '/admin/api/' + SHOPIFY_API + '/graphql.json', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-shopify-access-token': t.token },
        body: JSON.stringify({ query, variables: variables || {} }) });
    } catch(e){ return { ok: false, why: 'network' }; }
    if (res.status === 401 && attempt === 0) continue;   // ключ отозвали раньше срока — взять новый
    try{ j = await res.json(); } catch(e){}
    if (!res.ok) return { ok: false, why: 'http_' + res.status };
    if (j.errors && j.errors.length){
      const m = JSON.stringify(j.errors);
      return { ok: false, why: /access denied|ACCESS_DENIED/i.test(m) ? 'scopes' : 'gql', detail: m.slice(0, 200) };
    }
    return { ok: true, data: j.data };
  }
  return { ok: false, why: 'creds' };
}

export async function shopName(env, api){
  const r = await gql(env, api, '{ shop { name } }');
  return r.ok ? { ok: true, name: (r.data && r.data.shop && r.data.shop.name) || '' } : r;
}

const ORDER_FIELDS = 'id name displayFinancialStatus cancelledAt ' +
  'totalOutstandingSet { shopMoney { amount currencyCode } presentmentMoney { amount currencyCode } }';

/* Заказ по номеру, как его видит покупатель («#1001»). Поиск Shopify —
   нечёткий, поэтому из найденного берём только точное совпадение. */
export async function findOrder(env, api, name){
  const r = await gql(env, api, 'query($q: String!) { orders(first: 5, query: $q, sortKey: CREATED_AT, reverse: true) { nodes { ' + ORDER_FIELDS + ' } } }',
    { q: 'name:' + JSON.stringify(String(name)) });
  if (!r.ok) return r;
  const nodes = (r.data && r.data.orders && r.data.orders.nodes) || [];
  const o = nodes.find(n => n && n.name === name);
  return o ? { ok: true, order: o } : { ok: false, why: 'not_found' };
}
async function orderById(env, api, id){
  const r = await gql(env, api, 'query($id: ID!) { order(id: $id) { ' + ORDER_FIELDS + ' } }', { id });
  if (!r.ok) return r;
  return r.data && r.data.order ? { ok: true, order: r.data.order } : { ok: false, why: 'not_found' };
}

/* Сколько ещё не оплачено — в центах той валюты, в которой платит
   покупатель (её же показывает письмо), и в валюте магазина. */
const toCents = a => { const m = String(a || '').match(/^(\d+)(?:\.(\d{1,2})\d*)?$/); return m ? parseInt(m[1], 10) * 100 + parseInt((m[2] || '0').padEnd(2, '0'), 10) : null; };
export function outstanding(order){
  const s = order && order.totalOutstandingSet;
  const out = [];
  for (const k of ['presentmentMoney', 'shopMoney']){
    const m = s && s[k];
    const c = m && toCents(m.amount);
    if (c !== null && c !== undefined && m.currencyCode) out.push({ t: c, c: String(m.currencyCode).toUpperCase() });
  }
  return out;
}

/* Отметить оплату. Возвращает { ok, why } для строчки в «Оплачено». */
export async function markOrderPaid(env, api, md){
  let got = md.oid ? await orderById(env, api, md.oid) : await findOrder(env, api, md.o);
  if (!got.ok && md.oid && got.why === 'not_found') got = await findOrder(env, api, md.o);
  if (!got.ok) return got;
  const o = got.order;
  if (o.displayFinancialStatus === 'PAID') return { ok: true, why: 'already', name: o.name };
  if (o.cancelledAt) return { ok: false, why: 'cancelled', name: o.name };
  if (!outstanding(o).some(x => x.t === md.t && x.c === md.c)) return { ok: false, why: 'amount', name: o.name };
  const r = await gql(env, api, 'mutation($input: OrderMarkAsPaidInput!) { orderMarkAsPaid(input: $input) { order { id displayFinancialStatus } userErrors { field message } } }',
    { input: { id: o.id } });
  if (!r.ok) return r;
  const p = r.data && r.data.orderMarkAsPaid;
  if (!p || (p.userErrors && p.userErrors.length)) return { ok: false, why: 'refused', detail: p ? JSON.stringify(p.userErrors).slice(0, 200) : '', name: o.name };
  return { ok: true, why: 'marked', name: o.name };
}
