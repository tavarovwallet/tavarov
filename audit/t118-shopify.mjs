/* Shopify без приложения (16 декабря 2026).

   Проверяется: /shopify без кошелька и с кошельком (инструкция + код для
   письма); код Liquid в письме: кнопка есть только при способе «USDT» и
   неоплаченном заказе; ссылка из письма заводит счёт с номером заказа и
   суммой, повторное нажатие — тот же счёт; другая сумма — другой счёт;
   EUR пересчитывается по курсу вверх до цента; нет курса — нет счёта;
   /shopify new гасит старую ссылку; «Оплачено» показывает заказ и сумму. */
import { Liquid } from 'liquidjs';
const R = '/home/claude/wallet-wt/functions/api/';
const BOT = await import(R + 'tg/[[path]].js');
const TG = await import(R + '_tg.js');
let okN = 0, badN = 0;
const ok = (n, c, d) => { if (c) okN++; else badN++; console.log((c ? 'OK   ' : 'ПРОВАЛ ') + n + (d !== undefined && d !== '' ? '  [' + String(d).slice(0, 240) + ']' : '')); };

const map = new Map();
const KV = { async get(k){ const v = map.get(k); return v === undefined ? null : v; }, async put(k, v){ map.set(k, v); }, async delete(k){ map.delete(k); } };
const env = { TILL: KV, V1_NO_THROTTLE: 1, TG_BOT_TOKEN: '8123456789:AAH_test_token_not_real_000000000000' };
const sent = [];
let fx = { frank: 1.0832, er: 1.08, fail: false }, fxCalls = 0;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith('https://api.telegram.org/')){
    const method = u.split('/').pop();
    sent.push({ method, body: JSON.parse(init.body || '{}') });
    return { status: 200, ok: true, json: async () => ({ ok: true, result: true }) };
  }
  if (u.startsWith('https://api.frankfurter.app/')){
    fxCalls++;
    if (fx.fail) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ rates: { USD: fx.frank } }) };
  }
  if (u.startsWith('https://open.er-api.com/')){
    fxCalls++;
    if (fx.fail) throw new Error('down');
    return { ok: true, status: 200, json: async () => ({ result: 'success', rates: { USD: fx.er } }) };
  }
  throw new Error('no net ' + u);
};
await KV.put('tg:me', JSON.stringify({ username: 'tavarov_pay_bot' }));
const SECRET = await TG.hookSecret(env);
let upd = 1;
const CHAT = 555000222;
const post = body => BOT.handle(new Request('https://wallet.tavarov.com/api/tg', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': SECRET }, body: JSON.stringify(body) }), env, () => {});
const msg = (text, lang) => post({ update_id: upd++, message: { message_id: 1, text, chat: { id: CHAT, type: 'private' }, from: { id: CHAT, first_name: 'A', language_code: lang || 'ru' } } });
const cb = data => post({ update_id: upd++, callback_query: { id: 'q' + upd, data, from: { id: CHAT, language_code: 'ru' }, message: { chat: { id: CHAT } } } });
const msgs = () => sent.filter(x => x.method === 'sendMessage');
const last = () => msgs().slice(-1)[0] || { body: {} };
const user = () => JSON.parse(map.get('tg:u:' + CHAT));
const get = url => BOT.handle(new Request(url), env, () => {});
const invOf = loc => JSON.parse(Buffer.from(loc.split('#p=')[1].split('&')[0], 'base64url').toString());
const EVM = '0x9B68E34De911333310188C5fAcC0fe8ABc1d5dD1';

await msg('/shopify');
ok('/shopify без кошелька — просит кошелёк', /кошел/i.test(last().body.text) && !map.has('tg:shop:'), last().body.text);

await msg('/start'); await msg(EVM); await cb('skip');
let n0 = msgs().length;
await msg('/shopify');
let two = msgs().slice(n0);
const sh = user().sh;
ok('/shopify — две записи: инструкция и код', two.length === 2 && /Manual payment methods/.test(two[0].body.text) && /Mark as paid/.test(two[0].body.text) && /^<pre>/.test(two[1].body.text), two.map(x => x.body.text.slice(0, 60)).join(' | '));
ok('номер магазина — 24 знака, в хранилище указывает на чат', /^[0-9a-f]{24}$/.test(sh) && JSON.parse(map.get('tg:shop:' + sh)).c === String(CHAT));
ok('в ссылке нет ни чата, ни кошелька', !two[1].body.text.includes(String(CHAT)) && !two[1].body.text.toLowerCase().includes(EVM.toLowerCase().slice(2)));
await msg('/shopify');
ok('повторный /shopify — та же ссылка', user().sh === sh);

/* Код из письма — настоящим движком Liquid, как в Shopify. */
const snippet = BOT.shopSnippet(sh);
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
ok('в сообщении бота — ровно этот код', unesc(last().body.text.replace(/^<pre>|<\/pre>$/g, '')) === snippet);
const liquid = new Liquid();
liquid.registerFilter('money', v => '€' + (v / 100).toFixed(2));
const render = vars => liquid.parseAndRender(snippet, vars);
const crypto1 = { transactions: [{ gateway: 'usdt_usdc_crypto', gateway_display_name: 'USDT / USDC (crypto)' }], financial_status: 'pending', order_name: '#1001', total_price: 4500, currency: 'USD' };
let html = await render(crypto1);
const hrefOf = h => { const m = h.match(/href="([^"]+)"/); return m && m[1].replace(/&amp;/g, '&'); };
ok('письмо: способ USDT, не оплачен — есть кнопка', /Pay €45\.00 in USDT/.test(html) && !!hrefOf(html), html.slice(0, 200));
ok('ссылка в письме: номер заказа закодирован', hrefOf(html) === BOT.SHOP_BASE + sh + '?o=%231001&t=4500&c=USD', hrefOf(html));
ok('письмо: оплата картой — кнопки нет', !/href=/.test(await render(Object.assign({}, crypto1, { transactions: [{ gateway: 'shopify_payments', gateway_display_name: 'Shopify Payments' }] }))));
ok('письмо: уже оплачен — кнопки нет', !/href=/.test(await render(Object.assign({}, crypto1, { financial_status: 'paid' }))));

/* Покупатель нажал. */
let r = await get(hrefOf(html));
const loc1 = r.headers.get('location') || '';
let inv = loc1 && invOf(loc1);
ok('нажал — переход на страницу оплаты', r.status === 302 && loc1.startsWith('https://wallet.tavarov.com/pay#p='), r.status + ' ' + loc1.slice(0, 80));
ok('счёт: 45 USDT, заказ в описании, кошелёк продавца', inv && Number(inv.a) === 45 && inv.c === 'USDT' && inv.i === 'Shopify #1001' && inv.m.toLowerCase() === EVM.toLowerCase(), JSON.stringify(inv));
ok('язык страницы не навязан (возьмёт язык браузера покупателя)', !/[&#]lang=/.test(loc1), loc1.slice(-30));
let rec = JSON.parse(map.get('v1:inv:' + inv.h));
ok('счёт — в чате продавца, живёт 7 дней, источник shopify', rec.tg === String(CHAT) && rec.t - rec.ct === 7 * 86400 && rec.md.source === 'shopify' && user().list[0] === inv.h);
const invCount = () => [...map.keys()].filter(k => k.startsWith('v1:inv:')).length;
let c0 = invCount();
r = await get(hrefOf(html));
ok('второе нажатие — тот же счёт, нового нет', r.headers.get('location') === loc1 && invCount() === c0);
r = await get(BOT.SHOP_BASE + sh + '?o=%231001&t=100&c=USD');
ok('сумму в ссылке поправили — это другой счёт, на 1 USDT', r.status === 302 && invOf(r.headers.get('location')).h !== inv.h && Number(invOf(r.headers.get('location')).a) === 1);

/* Евро. */
html = await render(Object.assign({}, crypto1, { order_name: '#1002', currency: 'EUR' }));
r = await get(hrefOf(html));
let e = r.status === 302 && invOf(r.headers.get('location'));
ok('EUR 45.00 по курсу 1.0832 → 48.75 USDT (вверх до цента)', e && e.a === '48.75' && e.i === 'Shopify #1002 · 45.00 EUR', JSON.stringify(e));
fx.fail = true;
r = await get(BOT.SHOP_BASE + sh + '?o=%231003&t=4500&c=GBP');
ok('нет курса — счёта нет, понятная страница', r.status === 503 && /exchange rate/.test(await r.text()));
fx.fail = false; fx.frank = null;
r = await get(BOT.SHOP_BASE + sh + '?o=%231004&t=10000&c=CHF');
ok('первый источник без курса — берём второй', r.status === 302 && invOf(r.headers.get('location')).a === '108', r.status);

/* Плохие ссылки. */
ok('без суммы — 400', (await get(BOT.SHOP_BASE + sh + '?o=%231001&c=USD')).status === 400);
ok('сумма с точкой — 400', (await get(BOT.SHOP_BASE + sh + '?o=%231001&t=45.00&c=USD')).status === 400);
ok('без валюты — 400', (await get(BOT.SHOP_BASE + sh + '?o=%231001&t=4500')).status === 400);
ok('меньше 50 центов — 400', (await get(BOT.SHOP_BASE + sh + '?o=%231009&t=20&c=USD')).status === 400);
ok('чужой номер магазина — 404', (await get(BOT.SHOP_BASE + 'aaaaaaaaaaaaaaaaaaaaaaaa?o=%231001&t=4500&c=USD')).status === 404);
ok('кривой номер магазина — 400', (await get(BOT.SHOP_BASE + 'zz?o=%231001&t=4500&c=USD')).status === 400);

/* «Оплачено» — с заказом и суммой. */
sent.length = 0;
rec.pay = { got: rec.a, tx: '0x' + 'ab'.repeat(32) };
await TG.notifyPaid(env, rec);
const paid = last().body;
ok('«Оплачено» приходит продавцу с номером заказа и суммой', paid.chat_id === String(CHAT) && /Shopify #1001/.test(paid.text) && /45/.test(paid.text), paid.text);

/* /shopify new */
await msg('/shopify new');
const sh2 = user().sh;
ok('/shopify new — новая ссылка, старая погашена', sh2 && sh2 !== sh && !map.has('tg:shop:' + sh) && /больше не работает/.test(msgs().slice(-2)[0].body.text));
ok('старая ссылка на новый заказ — 404', (await get(BOT.SHOP_BASE + sh + '?o=%231010&t=4500&c=USD')).status === 404);
ok('новая работает', (await get(BOT.SHOP_BASE + sh2 + '?o=%231010&t=4500&c=USD')).status === 302);

/* По-английски. */
await msg('/shopify', 'en');
ok('/shopify по-английски', /Manual payment methods/.test(msgs().slice(-2)[0].body.text) && /Find <code>/.test(msgs().slice(-2)[0].body.text));

console.log('\n' + okN + ' ok, ' + badN + ' провалов');
process.exit(badN ? 1 : 0);
