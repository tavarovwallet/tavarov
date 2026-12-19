import { newDB } from './payment-db.mjs';
/* Shopify: заказ отмечается оплаченным сам (16 декабря 2026).

   Проверяется: /shopify_auto даёт подписанную ссылку на страницу
   подключения; подключение отвергает чужую/просроченную ссылку, неверный
   адрес, неверные ключи, нехватку прав и «не та организация»; при успехе
   секрет лежит зашифрованным, бот пишет «подключено»; при нажатии кнопки
   сумма берётся из заказа, а не из ссылки; после оплаты заказ отмечается
   оплаченным, а при несовпадении суммы — нет, и продавец предупреждён;
   /shopify_off отключает; /shopify_new сохраняет подключение. */
const R = new URL('../functions/api/',import.meta.url).href;
const BOT = await import(R + 'tg/[[path]].js');
const TG = await import(R + '_tg.js');
const V1 = await import(R + 'v1/[[path]].js');
const SHP = await import(R + '_shopify.js');
let okN = 0, badN = 0;
const ok = (n, c, d) => { if (c) okN++; else badN++; console.log((c ? 'OK   ' : 'ПРОВАЛ ') + n + (d !== undefined && d !== '' ? '  [' + String(d).slice(0, 260) + ']' : '')); };

const map = new Map();
const KV = { async get(k){ const v = map.get(k); return v === undefined ? null : v; }, async put(k, v){ map.set(k, v); }, async delete(k){ map.delete(k); } };
const env = { PAYMENTS_DB: newDB(), TILL: KV, V1_NO_THROTTLE: 1, TG_BOT_TOKEN: '8123456789:AAH_test_token_not_real_000000000000' };
const sent = [];
/* Магазин Shopify — подделка: ключи, права, заказы. */
const SHOP = { domain: 'teststore.myshopify.com', cid: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6', secret: 'test_secret_not_real_0123456789abcd',
  scope: 'read_orders,write_orders', mode: 'ok', tokens: 0, marks: 0,
  orders: { '#1001': { id: 'gid://shopify/Order/1001', name: '#1001', displayFinancialStatus: 'PENDING', cancelledAt: null,
    totalOutstandingSet: { shopMoney: { amount: '45.0', currencyCode: 'EUR' }, presentmentMoney: { amount: '45.0', currencyCode: 'EUR' } } } } };
const orderNode = o => JSON.parse(JSON.stringify(o));
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith('https://api.telegram.org/')){
    sent.push({ method: u.split('/').pop(), body: JSON.parse(init.body || '{}') });
    return { status: 200, ok: true, json: async () => ({ ok: true, result: true }) };
  }
  if (u.startsWith('https://api.frankfurter.app/')) return { ok: true, status: 200, json: async () => ({ rates: { USD: 1.1 } }) };
  const m = u.match(/^https:\/\/([a-z0-9-]+\.myshopify\.com)\/admin\/(.*)$/);
  if (m){
    const resp = (status, j) => ({ ok: status < 300, status, json: async () => j });
    if (m[1] !== SHOP.domain) return resp(404, { errors: 'Not Found' });
    if (m[2] === 'oauth/access_token'){
      const b = new URLSearchParams(init.body);
      if (b.get('grant_type') !== 'client_credentials') return resp(400, { error: 'unsupported_grant_type' });
      if (SHOP.mode === 'org') return resp(400, { error: 'shop_not_permitted' });
      if (b.get('client_id') !== SHOP.cid || b.get('client_secret') !== SHOP.secret) return resp(400, { error: 'invalid_client' });
      SHOP.tokens++;
      return resp(200, { access_token: 'shpat_test_' + SHOP.tokens, scope: SHOP.scope, expires_in: 86399 });
    }
    if (m[2] === 'api/' + SHP.SHOPIFY_API + '/graphql.json'){
      if (!/^shpat_test_/.test(init.headers['x-shopify-access-token'] || '')) return resp(401, {});
      const { query, variables } = JSON.parse(init.body);
      if (/shop \{ name \}/.test(query)) return resp(200, { data: { shop: { name: 'Test Store' } } });
      if (/orderMarkAsPaid/.test(query)){
        const o = Object.values(SHOP.orders).find(x => x.id === variables.input.id);
        SHOP.marks++;
        o.displayFinancialStatus = 'PAID';
        o.totalOutstandingSet = { shopMoney: { amount: '0.0', currencyCode: 'EUR' }, presentmentMoney: { amount: '0.0', currencyCode: 'EUR' } };
        return resp(200, { data: { orderMarkAsPaid: { order: { id: o.id, displayFinancialStatus: 'PAID' }, userErrors: [] } } });
      }
      if (/orders\(/.test(query)){
        const name = JSON.parse(variables.q.slice(5));
        const o = SHOP.orders[name];
        return resp(200, { data: { orders: { nodes: o ? [orderNode(o)] : [] } } });
      }
      if (/order\(id/.test(query)){
        const o = Object.values(SHOP.orders).find(x => x.id === variables.id);
        return resp(200, { data: { order: o ? orderNode(o) : null } });
      }
    }
    return resp(404, {});
  }
  throw new Error('no net ' + u);
};
await KV.put('tg:me', JSON.stringify({ username: 'tavarov_pay_bot' }));
const SECRET = await TG.hookSecret(env);
let upd = 1;
const CHAT = 555000333;
const post = body => BOT.handle(new Request('https://wallet.tavarov.com/api/tg', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': SECRET }, body: JSON.stringify(body) }), env, () => {});
const msg = (text, lang) => post({ update_id: upd++, message: { message_id: 1, text, chat: { id: CHAT, type: 'private' }, from: { id: CHAT, first_name: 'A', language_code: lang || 'ru' } } });
const cb = data => post({ update_id: upd++, callback_query: { id: 'q' + upd, data, from: { id: CHAT, language_code: 'ru' }, message: { chat: { id: CHAT } } } });
const msgs = () => sent.filter(x => x.method === 'sendMessage');
const last = () => msgs().slice(-1)[0] || { body: {} };
const user = () => JSON.parse(map.get('tg:u:' + CHAT));
const shopRec = () => JSON.parse(map.get('tg:shop:' + user().sh));
const get = url => BOT.handle(new Request(url), env, () => {});
const invOf = loc => JSON.parse(Buffer.from(loc.split('#p=')[1].split('&')[0], 'base64url').toString());
const EVM = '0x9B68E34De911333310188C5fAcC0fe8ABc1d5dD1';

await msg('/shopify_auto');
ok('/shopify_auto без кошелька — просит кошелёк', /кошел/i.test(last().body.text) && /shopify_auto/.test(last().body.text));
await msg('/start'); await msg(EVM); await cb('skip');
await msg('/shopify');
const sh = user().sh;
await msg('/shopify_auto');
let btn = last().body.reply_markup && last().body.reply_markup.inline_keyboard[0][0];
ok('/shopify_auto — кнопка «Подключить магазин» на страницу подключения', btn && btn.text === 'Подключить магазин' && btn.url.startsWith('https://wallet.tavarov.com/shopify-connect#k=' + sh + '.') && /&lang=ru$/.test(btn.url), btn && btn.url);
const K = btn.url.split('#k=')[1].split('&')[0];
const connect = body => BOT.handle(new Request('https://wallet.tavarov.com/api/tg/shop/' + sh + '/connect', { method: 'POST', body: JSON.stringify(body) }), env, () => {});
const good = { k: K, shop: 'https://admin.shopify.com/store/teststore/orders', cid: SHOP.cid, secret: SHOP.secret };
let r, j;
r = await connect(Object.assign({}, good, { k: K.replace(/.$/, c => c === '0' ? '1' : '0') })); j = await r.json();
ok('подделанная подпись ссылки — отказ', r.status === 403 && j.code === 'link');
const [a0, a1] = K.split('.');
r = await connect(Object.assign({}, good, { k: a0 + '.' + (Math.floor(Date.now() / 1000) - 5) + '.' + K.split('.')[2] })); j = await r.json();
ok('чужой срок в ссылке — отказ', r.status === 403 && j.code === 'link');
r = await connect(Object.assign({}, good, { shop: 'shop.example.com' })); j = await r.json();
ok('свой домен вместо myshopify — просим адрес …myshopify.com', j.code === 'shop_format', JSON.stringify(j));
r = await connect(Object.assign({}, good, { shop: 'nosuchshop' })); j = await r.json();
ok('магазина с таким адресом нет — shop', j.code === 'shop', JSON.stringify(j));
r = await connect(Object.assign({}, good, { shop: 'плохо!' })); j = await r.json();
ok('мусор вместо адреса — shop_format', j.code === 'shop_format');
r = await connect(Object.assign({}, good, { secret: 'test_wrong_secret_not_real_00000000' })); j = await r.json();
ok('неверный секрет — creds', j.code === 'creds', JSON.stringify(j));
SHOP.scope = 'read_orders';
r = await connect(good); j = await r.json();
ok('нет write_orders — scopes', j.code === 'scopes' && j.missing.includes('write_orders'), JSON.stringify(j));
SHOP.scope = 'read_orders,write_orders'; SHOP.mode = 'org';
r = await connect(good); j = await r.json();
ok('не та организация — org', j.code === 'org');
SHOP.mode = 'ok';
ok('после ошибок магазин не подключён', !shopRec().api);
const n0 = msgs().length;
r = await connect(good); j = await r.json();
ok('ПОДКЛЮЧЕНО: адрес из админки понят, имя магазина получено', r.status === 200 && j.ok && j.name === 'Test Store' && shopRec().api.shop === SHOP.domain, JSON.stringify(j));
const stored = map.get('tg:shop:' + sh);
ok('секрет хранится зашифрованным, открытым его нет', !stored.includes(SHOP.secret) && shopRec().api.enc && await SHP.openSecret(env, shopRec().api.enc) === SHOP.secret);
ok('бот написал «подключён»', msgs().length === n0 + 1 && /подключён/.test(last().body.text) && /Test Store/.test(last().body.text));
await msg('/shopify_auto');
ok('/shopify_auto теперь говорит «подключён» и даёт «Подключить заново»', /подключён/.test(last().body.text) && last().body.reply_markup.inline_keyboard[0][0].text === 'Подключить заново');

/* Покупатель нажал, но сумму в ссылке поправил: 1.00 вместо 45.00. */
r = await get(BOT.SHOP_BASE + sh + '?o=%231001&t=100&c=EUR');
let inv = r.status === 302 && invOf(r.headers.get('location'));
ok('СУММА ИЗ ЗАКАЗА, а не из ссылки: 45 EUR → 49.50 USDT', inv && inv.a === '49.5' && inv.i === 'Shopify #1001 · 45.00 EUR', JSON.stringify(inv));
let rec = JSON.parse(map.get('v1:inv:' + inv.h));
ok('в счёте — заказ, сумма, валюта и номер заказа в Shopify', rec.md.sh === sh && rec.md.o === '#1001' && rec.md.t === 4500 && rec.md.c === 'EUR' && rec.md.oid === 'gid://shopify/Order/1001', JSON.stringify(rec.md));
r = await get(BOT.SHOP_BASE + sh + '?o=%231001&t=4500&c=EUR');
ok('честная ссылка на тот же заказ — тот же счёт', invOf(r.headers.get('location')).h === inv.h);

/* Оплачено. */
rec.st = 'paid'; rec.pay = { got: rec.a, tx: '0x' + 'cd'.repeat(32) };
sent.length = 0;
await V1.deliverPaidForTest(env, rec);
ok('ЗАКАЗ ОТМЕЧЕН ОПЛАЧЕННЫМ в Shopify', SHOP.marks === 1 && SHOP.orders['#1001'].displayFinancialStatus === 'PAID' && rec.sp && rec.sp.ok && rec.sp.why === 'marked');
ok('в «Оплачено» — «отмечен оплаченным, ничего делать не нужно»', /Заказ #1001 в Shopify отмечен оплаченным/.test(last().body.text), last().body.text);
await V1.deliverPaidForTest(env, rec);
ok('повтор доставки заказ второй раз не трогает', SHOP.marks === 1);
r = await get(BOT.SHOP_BASE + sh + '?o=%231001&t=4500&c=EUR');
ok('кнопка в письме после оплаты — тот же (оплаченный) счёт, нового нет', r.status === 302 && invOf(r.headers.get('location')).h === inv.h);
SHOP.orders['#1009'] = { id: 'gid://shopify/Order/1009', name: '#1009', displayFinancialStatus: 'PAID', cancelledAt: null, totalOutstandingSet: { shopMoney: { amount: '0.0', currencyCode: 'EUR' }, presentmentMoney: { amount: '0.0', currencyCode: 'EUR' } } };
r = await get(BOT.SHOP_BASE + sh + '?o=%231009&t=900&c=EUR');
ok('заказ уже оплачен картой — счёта нет, «already paid»', r.status === 200 && /already paid/.test(await r.text()));
SHOP.orders['#1010'] = { id: 'gid://shopify/Order/1010', name: '#1010', displayFinancialStatus: 'PENDING', cancelledAt: '2026-12-16T10:00:00Z', totalOutstandingSet: { shopMoney: { amount: '9.0', currencyCode: 'EUR' }, presentmentMoney: { amount: '9.0', currencyCode: 'EUR' } } };
r = await get(BOT.SHOP_BASE + sh + '?o=%231010&t=900&c=EUR');
ok('заказ отменён — счёта нет', r.status === 400 && /cancelled/.test(await r.text()));

/* Несовпадение суммы: заказ изменили после выставления счёта. */
SHOP.orders['#1002'] = { id: 'gid://shopify/Order/1002', name: '#1002', displayFinancialStatus: 'PENDING', cancelledAt: null,
  totalOutstandingSet: { shopMoney: { amount: '20.0', currencyCode: 'EUR' }, presentmentMoney: { amount: '20.0', currencyCode: 'EUR' } } };
r = await get(BOT.SHOP_BASE + sh + '?o=%231002&t=2000&c=EUR');
let rec2 = JSON.parse(map.get('v1:inv:' + invOf(r.headers.get('location')).h));
SHOP.orders['#1002'].totalOutstandingSet.presentmentMoney.amount = '80.0'; SHOP.orders['#1002'].totalOutstandingSet.shopMoney.amount = '80.0';
rec2.st = 'paid'; rec2.pay = { got: rec2.a, tx: '0x' + 'ef'.repeat(32) };
await V1.deliverPaidForTest(env, rec2);
ok('СУММА НЕ СОВПАЛА — заказ НЕ отмечен', SHOP.marks === 1 && SHOP.orders['#1002'].displayFinancialStatus === 'PENDING' && rec2.sp.why === 'amount');
ok('продавец предупреждён «не отмечен»', /не<\/b> отмечен/.test(last().body.text), last().body.text);

/* Не подключённый магазин — подсказка вручную и про /shopify_auto. */
SHOP.orders['#1003'] = { id: 'gid://shopify/Order/1003', name: '#1003', displayFinancialStatus: 'PENDING', cancelledAt: null,
  totalOutstandingSet: { shopMoney: { amount: '10.0', currencyCode: 'USD' }, presentmentMoney: { amount: '10.0', currencyCode: 'USD' } } };
await msg('/shopify_off');
ok('/shopify_off — отключено, ключей нет', !shopRec().api && /отключён/.test(last().body.text));
r = await get(BOT.SHOP_BASE + sh + '?o=%231003&t=1000&c=USD');
let rec3 = JSON.parse(map.get('v1:inv:' + invOf(r.headers.get('location')).h));
rec3.st = 'paid'; rec3.pay = { got: rec3.a, tx: '0x' + '12'.repeat(32) };
await V1.deliverPaidForTest(env, rec3);
ok('без подключения — «отметьте вручную… /shopify_auto»', rec3.sp.why === 'manual' && /Collect payment → Mark as paid/.test(last().body.text) && /shopify_auto/.test(last().body.text) && SHOP.orders['#1003'].displayFinancialStatus === 'PENDING');

/* /shopify_new сохраняет подключение. */
btn = (await msg('/shopify_auto'), last().body.reply_markup.inline_keyboard[0][0]);
r = await connect(Object.assign({}, good, { k: btn.url.split('#k=')[1].split('&')[0] }));
ok('подключился снова', (await r.json()).ok);
await msg('/shopify_new');
ok('/shopify_new — новая ссылка, подключение переехало', user().sh !== sh && shopRec().api && shopRec().api.shop === SHOP.domain);

/* Shopify отозвал ключ раньше срока: берём новый и повторяем. */
const api = shopRec().api;
const before = SHOP.tokens;
const realFetch = globalThis.fetch; let once = true;
globalThis.fetch = async (url, init) => {
  if (once && /graphql\.json$/.test(String(url))){ once = false; return { ok: false, status: 401, json: async () => ({}) }; }
  return realFetch(url, init);
};
const nm = await SHP.shopName(env, api);
ok('ключ отозван (401) — новый ключ и повтор', nm.ok && nm.name === 'Test Store' && SHOP.tokens === before + 2 && !once);
globalThis.fetch = realFetch;

// Transient shop failure must retry even after Telegram acknowledged delivery.
const retryRec={...rec,h:'0x'+'5e'.repeat(32),md:{...rec.md,sh:user().sh},sp:null,wh:null};
env.CRON_SECRET='cron-test-only';
globalThis.fetch=async (url,init)=>/graphql\.json$/.test(String(url))
  ? {status:503,ok:false,json:async()=>({})} : realFetch(url,init);
await V1.deliverPaidForTest(env,retryRec);
await KV.put('v1:inv:'+retryRec.h,JSON.stringify(retryRec));
ok('сбой Shopify поставлен на повтор, Telegram доставлен',retryRec.sp.why==='http_503' && retryRec.wh.ok);
const notices=sent.length, marked=SHOP.marks;
globalThis.fetch=realFetch;
env.PAYMENTS_DB.sql.exec("UPDATE pay_jobs SET due=0 WHERE kind='shopify'");
const retryRun=await V1.handle(new Request('https://wallet.tavarov.com/api/v1/cron?phase=retry',
  {headers:{authorization:'Bearer '+env.CRON_SECRET}}),env,()=>{});
const recovered=JSON.parse(await KV.get('v1:inv:'+retryRec.h));
ok('повтор проверил уже оплаченный заказ без дубля выдачи и сообщения',
  retryRun.ok && recovered.sp?.ok && recovered.sp.why==='already' && SHOP.marks===marked && sent.length===notices);

console.log('\n' + okN + ' ok, ' + badN + ' провалов');
process.exit(badN ? 1 : 0);
