/* POST /api/v1/connect: магазин подключается по адресу кошелька, без кабинета.

   Проверяется то, что стоит денег или чужих данных:
   — опечатка, адрес монеты, контракт, «ничей» адрес — отказ;
   — подключение по ЧУЖОМУ адресу не даёт власти над кабинетом хозяина:
     ни ключа, ни вебхука, ни списка счетов, ни его номеров заказов;
   — два магазина на одном адресе не видят и не ломают друг друга;
   — ключом магазина нельзя выставить счёт на другой адрес;
   — «оплачено» приходит на вебхук того магазина, что выставил счёт, с его
     подписью, один раз;
   — старые ключи из кабинета работают как прежде.
   Запуск: cd audit && node t127-connect.mjs   (без сети и браузера) */
import crypto from 'node:crypto';
import { newDB } from './payment-db.mjs';
const API = await import('../functions/api/v1/[[path]].js');
const { shops } = await import('../functions/api/_payment-store.js');
let ok = 0, bad = 0;
const t = (n, c, d) => { if (c) ok++; else bad++; console.log((c ? 'OK   ' : 'ПРОВАЛ ') + n + (c ? '' : '  [' + String(d === undefined ? '' : typeof d === 'string' ? d : JSON.stringify(d)).slice(0, 400) + ']')); };

const map = new Map(); let puts = 0;
const env = { PAYMENTS_DB: newDB(), CRON_SECRET: 'cron', V1_NO_THROTTLE: 1,
  TILL: { get: async k => map.has(k) ? map.get(k) : null, put: async (k, v) => { puts++; map.set(k, v); }, delete: async k => { map.delete(k); } } };

/* ---------- сеть ---------- */
const V3 = '0x1fc681fa250a17e66b57b7150f2eed4e71d1ca35', USDT = '0x55d398326f99059ff775485246999027b3197955';
const PAID = '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861';
const w = v => BigInt(v).toString(16).padStart(64, '0'), wa = a => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const BUYER = '0x' + '33'.repeat(20);
const sales = {}, logs = [], hooks = [], code = {};
let block = 5_000_000, dead = false, asked = [], hookCode = 200;
globalThis.fetch = async (url, init) => {
  const u = String(url), host = new URL(u).hostname;
  if (/^(a|b|owner)\.shop\.example$/.test(host)){ hooks.push({ url: u, h: init.headers, body: init.body }); return new Response('', { status: hookCode }); }
  if (dead) throw new Error('узел молчит');
  const q = JSON.parse(init.body); asked.push(host + ' ' + q.method);
  const bnb = /bsc/.test(host); let result = '0x';
  if (q.method === 'eth_blockNumber') result = '0x' + block.toString(16);
  else if (q.method === 'eth_getCode') result = code[host + ' ' + q.params[0].toLowerCase()] || code[q.params[0].toLowerCase()] || '0x';
  else if (q.method === 'eth_getBlockByNumber') result = { timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) };
  else if (q.method === 'eth_getLogs'){ const f = q.params[0]; const a = parseInt(f.fromBlock, 16), b = parseInt(f.toBlock, 16);
    result = !bnb ? [] : logs.filter(l => l.b >= a && l.b <= b && (f.topics || []).every((x, i) => !x || l.topics[i] === x.toLowerCase()))
      .map((l, i) => ({ address: V3, topics: l.topics, data: l.data, transactionHash: l.tx, blockNumber: '0x' + l.b.toString(16), logIndex: '0x' + i.toString(16) })); }
  else if (q.method === 'eth_call'){ const d = q.params[0].data.replace(/^0x/, ''); const s = bnb && d.startsWith('38d56afe') ? sales['0x' + d.slice(8)] : null;
    result = s ? '0x' + wa(s.m) + w(s.a) + wa(BUYER) + w(0) + wa(USDT) + w(0) + w(0) : '0x' + '0'.repeat(448); }
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
};
function pay(h, m, a){ sales[h] = { m, a }; const tx = '0x' + crypto.randomBytes(32).toString('hex');
  logs.push({ b: block - 20, tx, topics: [PAID, '0x' + wa(m), '0x' + wa(BUYER), '0x' + wa(USDT)], data: '0x' + w(a * 99n / 100n) + w(a / 100n) + w(0) + h.slice(2) }); return tx; }

const waits = [];
const call = async (method, path, body, key, headers) => {
  const r = await API.handle(new Request('https://wallet.tavarov.com/api/v1' + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}), ...(headers || {}) } }), env, p => waits.push(p));
  await Promise.all(waits.splice(0)); let j = null; try{ j = await r.json(); } catch(e){} return { s: r.status, j };
};
const err = r => r.j && r.j.error && r.j.error.code;
const cron = () => call('POST', '/cron', {}, 'cron');

/* ---------- адреса ---------- */
const W = '0x52908400098527886E0F7030069857D2E4169EE7';                 // из примеров EIP-55 (все заглавные)
const M = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';                 // смешанный регистр, верная сумма
const SOLW = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', APTW = '0x' + 'a1'.repeat(32);
const A = o => Object.assign({ address: M, webhook_url: 'https://a.shop.example/?wc-api=tavarov_pay', app: 'woocommerce/1.5.0' }, o);

let r;
r = await call('POST', '/connect', {}); t('пустой запрос — отказ', r.s === 400 && err(r) === 'no_address', r);
r = await call('POST', '/connect', { address: 5 }); t('адрес числом — отказ', r.s === 400, r);
r = await call('POST', '/connect', A({ address: M.slice(0, -1) })); t('короткий адрес — отказ', err(r) === 'bad_address', r);
r = await call('POST', '/connect', A({ address: M.replace('5aAeb', '5aAeB') })); t('опечатка в регистре — отказ по контрольной сумме', err(r) === 'bad_checksum', r);
r = await call('POST', '/connect', A({ address: M.slice(0, 40) + 'cD' })); t('опечатка в последних знаках — отказ', err(r) === 'bad_checksum', r);
for (const [n, a, c] of [['ноль', '0x' + '0'.repeat(40), 'bad_address'], ['dEaD', '0x000000000000000000000000000000000000dEaD', 'bad_address'], ['USDT в BNB', '0x55d398326f99059fF775485246999027B3197955', 'contract_address'],
  ['USDC в Base', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'contract_address'], ['наш контракт', '0x1Fc681FA250A17e66B57B7150F2EeD4e71D1Ca35', 'contract_address']]){
  r = await call('POST', '/connect', A({ address: a })); t('адрес «' + n + '» — отказ', err(r) === c, r); }
r = await call('POST', '/connect', { solana_address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' }); t('Solana: адрес монеты USDT — отказ', err(r) === 'bad_solana_address', r);
r = await call('POST', '/connect', { solana_address: M }); t('Solana: адрес EVM — отказ', err(r) === 'bad_solana_address', r);
r = await call('POST', '/connect', { aptos_address: M }); t('Aptos: адрес EVM — отказ', err(r) === 'bad_aptos_address', r);
r = await call('POST', '/connect', { aptos_address: '0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647' }); t('Aptos: адрес нашего модуля — отказ', err(r) === 'bad_aptos_address', r);
r = await call('POST', '/connect', A({ address: M, solana_address: 'мимо' })); t('верный EVM и кривой Solana — отказ целиком', err(r) === 'bad_solana_address', r);
code[M.toLowerCase()] = '0x6080604052';
r = await call('POST', '/connect', A()); t('смарт-контракт вместо кошелька — отказ', err(r) === 'contract_address' && r.j.error.networks.length === 4, r);
delete code[M.toLowerCase()]; code['rpc.xlayer.tech ' + M.toLowerCase()] = '0x6080604052';
r = await call('POST', '/connect', A()); t('контракт только в X Layer — отказ и названа сеть', err(r) === 'contract_address' && r.j.error.networks.join() === 'xlayer', r);
code['rpc.xlayer.tech ' + M.toLowerCase()] = '0xef0100' + '12'.repeat(20);
r = await call('POST', '/connect', A()); t('кошелёк с делегированием (EIP-7702) — можно', r.s === 201, r);
delete code['rpc.xlayer.tech ' + M.toLowerCase()];
t('отказы ничего не записали, удачное — две записи', puts === 2, puts);

r = await call('POST', '/connect', A()); const a = r.j;
t('подключение: ключ, секрет, адрес с верным регистром', r.s === 201 && /^tp_live_[\w-]{43}$/.test(a.api_key) && /^whsec_[\w-]{43}$/.test(a.webhook.secret) && a.address === M && a.livemode === true, r);
t('сети — только те, куда есть адрес', Object.keys(a.networks).join() === 'bnb,ethereum,base,xlayer', a.networks);
t('ключа в хранилище в открытом виде нет', ![...map.values(), ...map.keys()].some(v => v.includes(a.api_key)));
r = await call('POST', '/connect', A({ address: M.toLowerCase() })); t('адрес строчными принимаем и отдаём с верным регистром', r.s === 201 && r.j.address === M, r);
r = await call('POST', '/connect', A({ address: W })); t('адрес заглавными принимаем', r.s === 201, r);
dead = true; r = await call('POST', '/connect', A()); t('узлы молчат — обычный адрес подключается', r.s === 201, r);
r = await call('POST', '/connect', A({ address: USDT })); t('узлы молчат — адрес монеты всё равно отказ', err(r) === 'contract_address', r); dead = false;
for (const u of ['http://a.shop.example/', 'https://localhost/x', 'https://10.0.0.1/x', 'https://wallet.tavarov.com/x', 'https://a.shop.example:8443/x', 'чушь']){
  r = await call('POST', '/connect', A({ webhook_url: u })); t('вебхук ' + u + ' — подключаем без вебхука', r.s === 201 && r.j.webhook === null, r); }

/* ---------- изоляция ---------- */
r = await call('POST', '/connect', A({ webhook_url: 'https://b.shop.example/hook' })); const b = r.j;
t('второй магазин на том же адресе — свой ключ и секрет', b.api_key !== a.api_key && b.webhook.secret !== a.webhook.secret && b.id !== a.id);
r = await call('GET', '/me', undefined, a.api_key); t('/me: свой магазин и адрес', r.s === 200 && r.j.merchant === M.toLowerCase() && r.j.shop === a.id && !r.j.networks.solana, r);
const ownerKey = 'tp_live_' + 'k'.repeat(43), hash = crypto.createHash('sha256').update(ownerKey).digest('hex');
const acct = JSON.stringify({ w: M.toLowerCase(), ct: 1, keys: { live: { hash, tail: 'kkkk', ct: 1 } }, webhook: { url: 'https://owner.shop.example/h', secret: 'whsec_owner', ct: 1 } });
map.set('v1:acct:' + M.toLowerCase(), acct); map.set('v1:key:' + hash, JSON.stringify({ w: M.toLowerCase(), mode: 'live', ct: 1 }));
await call('POST', '/connect', A({ webhook_url: 'https://b.shop.example/evil' }));
t('подключение по адресу хозяина не тронуло его кабинет', map.get('v1:acct:' + M.toLowerCase()) === acct);
for (const p of ['/dev/account', '/dev/invoices']){ r = await call('GET', p, undefined, a.api_key); t('ключом магазина в кабинет нельзя: ' + p, r.s === 401, r); }
r = await call('POST', '/dev/webhook', { url: 'https://b.shop.example/evil' }, a.api_key); t('ключом магазина вебхук кабинета не сменить', r.s === 401, r);

const inv = o => Object.assign({ amount: '12.5', currency: 'USDT', order_id: 'wc1', metadata: { wc_order_id: '1' } }, o);
r = await call('POST', '/invoices', inv(), a.api_key); const ia = r.j; t('магазин A выставил счёт', r.s === 201 && ia.merchant === M.toLowerCase() && ia.network === 'bnb', r);
const link = JSON.parse(Buffer.from(ia.payment_url.split('#p=')[1].split('&')[0], 'base64url'));
t('в ссылке на оплату — адрес магазина', link.m.toLowerCase() === M.toLowerCase() && link.h === ia.id, link);
r = await call('POST', '/invoices', inv({ amount: '99' }), b.api_key); const ib = r.j; t('тот же номер заказа у магазина B — свой счёт', r.s === 201 && ib.id !== ia.id, r);
r = await call('POST', '/invoices', inv({ amount: '7' }), ownerKey); const io = r.j; t('и у хозяина кабинета — свой', r.s === 201 && io.id !== ia.id, r);
r = await call('POST', '/invoices', inv(), a.api_key); t('повтор заказа — тот же счёт', r.s === 200 && r.j.id === ia.id, r);
r = await call('GET', '/invoices/' + ia.id, undefined, b.api_key); t('магазин B не видит счёт A', r.s === 404, r);
r = await call('GET', '/invoices/' + io.id, undefined, a.api_key); t('магазин A не видит счёт кабинета', r.s === 404, r);
r = await call('GET', '/invoices/' + ia.id, undefined, ownerKey); t('хозяин кошелька видит счета на свой адрес', r.s === 200, r);
r = await call('POST', '/invoices', inv({ order_id: 'x1', network: 'solana', solana_address: SOLW }), a.api_key); t('A подключён без Solana — счёт в Solana нельзя', err(r) === 'address_mismatch', r);
r = await call('POST', '/invoices', inv({ order_id: 'x2', network: 'aptos', aptos_address: APTW }), a.api_key); t('и в Aptos на чужой адрес нельзя', err(r) === 'address_mismatch', r);

/* ---------- только Solana и Aptos ---------- */
r = await call('POST', '/connect', { solana_address: SOLW, aptos_address: APTW, app: 'x' }); const s = r.j;
t('магазин без EVM: сети solana и aptos', r.s === 201 && Object.keys(s.networks).join() === 'solana,aptos' && s.address === null, r);
r = await call('POST', '/invoices', inv({ order_id: 's1' }), s.api_key); t('без EVM — счёт в BNB нельзя (не на нулевой адрес!)', err(r) === 'no_address', r);
r = await call('POST', '/invoices', inv({ order_id: 's1', network: 'ethereum' }), s.api_key); t('и в Ethereum нельзя', err(r) === 'no_address', r);
r = await call('POST', '/invoices', inv({ order_id: 's2', network: 'solana' }), s.api_key); t('Solana: адрес берётся из подключения', r.s === 201 && r.j.solana_address === SOLW && r.j.merchant === null, r);
t('и он же — в ссылке', JSON.parse(Buffer.from(r.j.payment_url.split('#p=')[1].split('&')[0], 'base64url')).m === SOLW);
r = await call('POST', '/invoices', inv({ order_id: 's3', network: 'aptos' }), s.api_key); t('Aptos: адрес из подключения', r.s === 201 && r.j.aptos_address === APTW, r);

/* ---------- оплата и вебхук ---------- */
const tx = pay(ia.id, M, 125n * 10n ** 17n); block += 5; hooks.length = 0;
r = await call('GET', '/invoices/' + ia.id, undefined, a.api_key); t('оплачено — видно магазину', r.j.status === 'paid' && r.j.payment.tx === tx, r);
await cron(); await cron();
t('вебхук пришёл один раз и только магазину A', hooks.length === 1 && hooks[0].url === 'https://a.shop.example/?wc-api=tavarov_pay', hooks.map(h => h.url));
const sg = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(hooks[0].h['tavarov-signature']);
t('подписан секретом магазина A', sg && crypto.createHmac('sha256', a.webhook.secret).update(sg[1] + '.' + hooks[0].body).digest('hex') === sg[2]);
t('в событии — этот счёт', JSON.parse(hooks[0].body).data.id === ia.id && JSON.parse(hooks[0].body).data.metadata.wc_order_id === '1');
r = await call('POST', '/invoices', inv(), a.api_key); t('оплаченный заказ второй раз не выставить', err(r) === 'order_paid', r);
r = await call('POST', '/invoices', inv({ amount: '99' }), b.api_key); t('на заказ магазина B это не повлияло', r.s === 200 && r.j.id === ib.id, r);
pay(io.id, M, 7n * 10n ** 18n); block += 5; hooks.length = 0; await cron(); await cron();
t('счёт из кабинета — вебхук кабинета, его секретом', hooks.length === 1 && hooks[0].url === 'https://owner.shop.example/h', hooks.map(h => h.url));
pay(ib.id, M, 99n * 10n ** 18n); block += 5; hooks.length = 0; hookCode = 500; await cron();
t('магазин B лежит — попытка была', hooks.length >= 1 && hooks[0].url === 'https://b.shop.example/hook', hooks.map(h => h.url));
hookCode = 200; const real = Date.now; Date.now = () => real() + 120e3; hooks.length = 0; await cron(); Date.now = real;
t('и повтор дошёл', hooks.length === 1 && hooks[0].url === 'https://b.shop.example/hook', hooks.map(h => h.url));

/* ---------- прочее ---------- */
r = await call('POST', '/connect', A(), a.api_key); t('ключом готового магазина адрес не сменить: выходит новый магазин', r.s === 201 && r.j.id !== a.id && r.j.api_key !== a.api_key, r);
r = await call('GET', '/me', undefined, a.api_key); t('старое подключение работает как было', r.s === 200 && r.j.shop === a.id, r);
r = await call('GET', '/connect'); t('GET /connect — 404', r.s === 404, r);
r = await call('POST', '/connect', { address: M, app: 'x\ny' }); t('перевод строки в app — отказ', err(r) === 'bad_app', r);
const list = await shops(env, 0); t('хозяину сервиса видно, кто подключился', list.total > 5 && list.entries.some(x => x.host === 'a.shop.example' && x.app === 'woocommerce/1.5.0'), list);
t('ключей в этом списке нет', !JSON.stringify(list).includes('tp_live_'));

/* ограничитель: 20 в час с адреса, опечатки не считаются */
const cache = new Map(); globalThis.caches = { default: { match: async q => cache.has(q.url) ? new Response(cache.get(q.url)) : undefined, put: async (q, v) => { cache.set(q.url, await v.text()); } } };
delete env.V1_NO_THROTTLE; const ip = { 'cf-connecting-ip': '5.5.5.5' };
for (let i = 0; i < 25; i++) await call('POST', '/connect', A({ address: '0x12' }), null, ip);
let good = 0; for (let i = 0; i < 25; i++) if ((await call('POST', '/connect', A(), null, ip)).s === 201) good++;
t('с одного адреса — 20 в час, опечатки не в счёт', good === 20, good);
t('с другого — можно', (await call('POST', '/connect', A(), null, { 'cf-connecting-ip': '6.6.6.6' })).s === 201);

console.log(`\nИТОГО: ${ok} хорошо, ${bad} плохо`); process.exit(bad ? 1 : 0);
