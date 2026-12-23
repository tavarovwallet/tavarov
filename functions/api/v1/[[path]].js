/* Tavarov Pay API, версия 1.

   ЗАЧЕМ. Раньше магазину, чтобы принять оплату, нужно было самому собрать
   ссылку, самому придумать номер счёта и прислать нам адрес для вебхука —
   а мы вписывали его руками. Теперь магазин заходит в кабинет своим
   кошельком, сам берёт ключ, сам вписывает вебхук и выставляет счёт одним
   запросом.

   ЧЕГО ЗДЕСЬ НЕТ И НЕ БУДЕТ. Денег. Деньги по-прежнему идут от покупателя
   продавцу через контракт оплаты; API только выставляет счёт и сообщает,
   что по нему заплатили. Слово «оплачено» берётся из самого контракта, на
   глубине, куда перестройка сети уже не достаёт.

   ЧТО ХРАНИТСЯ (в том же KV, что касса и донаты, ключи начинаются с v1:):
     аккаунт   — кошелёк продавца, отпечатки его ключей, адрес вебхука и
                 секрет подписи вебхука;
     ключ      — отпечаток ключа (SHA-256) → кошелёк. Сам ключ не хранится:
                 его видит только продавец, один раз, в момент выдачи;
     счёт      — то, что продавец выставил, и что про оплату сказала сеть;
                 90 дней;
     сессия    — вход в кабинет, 12 часов.
   О покупателе — только адрес кошелька, с которого заплатили. Он и так
   публичен в сети.

   ЭКОНОМИЯ ЗАПИСЕЙ. Бесплатный KV — тысяча записей в сутки на всё сразу.
   Поэтому страница оплаты берёт счёт не отсюда, а из самой ссылки (как и
   раньше), а «оплачено» таймер находит в журнале контракта, а не перебором
   счетов. Запись в хранилище — только когда что-то на самом деле
   изменилось. */

import { nodesFor, rpc, readLogs, readWindow, asker, signerOf } from '../_nodes.js';
import * as store from '../_payment-store.js';
import { messageHash, keccak256 } from '../_crypto.js';
import { promoteByHash, migrateDonIndex, promoteSolDonations } from '../donate.js';
import { overLimit } from '../_limit.js';
import { fxRate } from '../_fx.js';
import { readBoundedBody } from '../_bounded-body.js';
import { recordInvoiceStat, recordChainPaid, recordVerified } from '../_admin-events.js';
import { syncAdminInvoice } from '../_admin-history.js';
import { notifyPaid, notifyProblem } from '../_tg.js';
import { markOrderPaid } from '../_shopify.js';
import { scanReferrals, readPartner, partnerView } from '../_ref.js';
import { partnerSolMerchants } from '../_solref.js';
import { SOL, SOLNETS, solCheckInvoice, isSolWallet } from '../_sol.js';
import { APTNETS, aptCheckInvoice, isAptAddress, normAddr as aptNorm } from '../_apt.js';

const NETS = {
  bnb: {
    mode: 'live', catchUp: 4500,
    pay: '0x1Fc681FA250A17e66B57B7150F2EeD4e71D1Ca35',
    tokens: { USDT: { a: '0x55d398326f99059fF775485246999027B3197955', d: 18 },
              USDC: { a: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', d: 18 } }
  },
  bnbTestnet: {
    mode: 'test',
    pay: '0x3A3Ba9776ea9c48AE6C69Ae6153d9bBc892ed6e6',
    tokens: { USDT: { a: '0xb4ac75E8CF7c768FFd9fAfeAF1bF77B48209524e', d: 6 } }
  },
  /* Ethereum и Base (1 октября 2026). Адрес контракта вписывается после
     выпуска; пока pay = null, счёт в этой сети не выставить, а таймер её
     не обходит. Знаков у USDT и USDC шесть. USDT в Base нет нарочно — он
     там мостовой. Глубина подтверждения своя у каждой сети: блок в
     Ethereum раз в 12 секунд, в Base — раз в 0,2 (до 5 ноября 2026 — раз в 2;
     замерено 23.12.2026). 60 блоков Base — те же 12 секунд, что раньше.
     scan — сколько блоков таймер читает за раз: больше пяти минут сети. */
  eth: {
    mode: 'live', conf: 3, txLookback: 300, scan: 400,
    pay: '0x5046399643c387d93e1467bad3fd7edf3fb459da',
    tokens: { USDT: { a: '0xdAC17F958D2ee523a2206206994597C13D831ec7', d: 6 },
              USDC: { a: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', d: 6 } }
  },
  base: {
    mode: 'live', conf: 60, txLookback: 18000, logRange: 4500, scan: 2000, catchUp: 9000, depth: 400000,
    pay: '0x5046399643c387d93e1467bad3fd7edf3fb459da',
    tokens: { USDC: { a: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', d: 6 } }
  },
  /* X Layer (OKX, chain 196, газ в OKB; 20 ноября 2026). Контракт оплаты —
     тот же TavarovPay v3, что в BNB Chain (выпущен 19.11.2026, тот же адрес в
     www/pay.html и functions/api/status.js). USDT здесь — USDT0, USDC —
     родной от Circle; у обоих шесть знаков. Блок раз в секунду: 20 блоков
     глубины — 20 секунд, как у Base (60 × 0,2 с) и BNB (12 × 0,45 с) по порядку.
     logRange: узлы OKX отдают eth_getLogs не шире 100 блоков за раз — шире
     они отвечают ошибкой, поэтому журнал здесь читается кусками (getLogsRange).
     Донатов, кассы и партнёрского кабинета в X Layer нет — только счета. */
  xlayer: {
    mode: 'live', conf: 20, txLookback: 600, logRange: 100, scan: 400, depth: 86400, noDonations: true,
    pay: '0x29a318431053127E2fBf3C0Ae9cbaF84Cb6Aa1D4',
    tokens: { USDT: { a: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736', d: 6 },
              USDC: { a: '0xB6CEceAB302E2E4948951eE7843FC24E92933061', d: 6 } }
  }
};
const MODE_NET = { live: 'bnb', test: 'bnbTestnet' };
/* Поле network в запросе: как его пишет магазин → сеть для боевого и
   тестового ключа. Не указано — BNB Chain, как было всегда. Тестовые
   Sepolia, Base Sepolia и Solana devnet убраны 1 октября 2026: тестовый
   ключ работает только в тестовом BNB. */
const NETWORK_PARAM = {
  bnb:      { live: 'bnb',  test: 'bnbTestnet' },
  bsc:      { live: 'bnb',  test: 'bnbTestnet' },
  ethereum: { live: 'eth',  test: null },
  eth:      { live: 'eth',  test: null },
  base:     { live: 'base', test: null },
  xlayer:   { live: 'xlayer', test: null },
  solana:   { live: 'solana', test: null },
  aptos:    { live: 'aptos', test: null }
};
/* Список сетей для сообщений об ошибке — в том порядке, что в документации. */
const NETWORK_NAMES = 'bnb, ethereum, base, xlayer, solana, aptos';
const isSolNet = n => n === 'solana';
/* Aptos (17.12.2026): оплата — вызов модуля tavarov::pay (functions/api/_apt.js).
   Работает, только когда адрес модуля задан (после публикации). */
const isAptNet = n => n === 'aptos';
const aptOn = env => !!((env && env.TAVAROV_APT_MODULE) || (APTNETS.aptos && APTNETS.aptos.module));
/* Сеть без журнала контракта: оплату ищем по каждому счёту (Solana, Aptos). */
const isQueueNet = n => isSolNet(n) || isAptNet(n);
/* Очередь неоплаченных счетов в Solana. В Solana нет журнала контракта,
   который таймер мог бы пролистать: оплату ищут по метке каждого счёта.
   Поэтому неоплаченные счета Solana держим списком и обходим их сами. */
const K_SOLQ = 'v1:solq';
/* Сети этого режима, где контракт уже выпущен, — с их валютами. */
function liveNetworks(mode, env){
  const out = {};
  for (const [name, m] of Object.entries({ bnb: NETWORK_PARAM.bnb, ethereum: NETWORK_PARAM.ethereum, base: NETWORK_PARAM.base,
                                           xlayer: NETWORK_PARAM.xlayer })){
    const n = NETS[m[mode]];
    if (n && n.pay) out[name] = Object.keys(n.tokens);
  }
  /* В Solana контракта нет — касса работает всегда, где задан кошелёк развития. */
  const sn = SOLNETS[NETWORK_PARAM.solana[mode]];
  if (sn && sn.treasury) out.solana = Object.keys(sn.tokens);
  if (mode === 'live' && aptOn(env)) out.aptos = Object.keys(APTNETS.aptos.tokens);
  return out;
}

const PAID_TOPIC = '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861';
const SALE_OF = '0x38d56afe';
const CONFIRMATIONS = 12;      // ~5 секунд в BNB Chain (блок раз в 0,45 с)
const TX_LOOKBACK = 9000;      // где искать номер транзакции для уже оплаченного: час с небольшим в BNB Chain
const SCAN_BLOCKS = 800;       // окно таймера: шесть минут BNB Chain, таймер ходит раз в минуту
/* Старше этого бесплатные узлы BNB Chain и Ethereum журнал не отдают
   («Archive requests require a personal token», замерено 23.12.2026). Простой
   таймера дольше часа раньше запирал обход навсегда: он снова и снова просил
   блоки, которых узел уже не даст. */
const LOG_DEPTH = 9500;

const INV_TTL  = 90 * 86400;
const SESS_TTL = 12 * 3600;
const LOGIN_SLACK = 300;
const MAX_BODY = 8192;
const BACKOFF = [60, 300, 900, 3600, 10800, 21600, 43200, 86400];   // восемь попыток за двое суток
const RATE_PER_MIN = 60;
const LANGS = ['ru', 'en', 'es', 'tr', 'pt'];
const OWN_HOSTS = ['wallet.tavarov.com', 'tavarov-wallet.pages.dev', 'tavarov-wallet.netlify.app'];

/* ===================== мелочи ===================== */

const sec = () => Math.floor(Date.now() / 1000);
const hex = n => '0x' + Math.max(0, n).toString(16);
const pad = a => '0x' + '0'.repeat(24) + a.toLowerCase().replace(/^0x/, '');
const word = (data, n) => '0x' + String(data).replace(/^0x/, '').slice(n * 64, (n + 1) * 64);
const addrAt = (data, n) => '0x' + word(data, n).slice(-40);
const ZERO = '0x' + '0'.repeat(40);
const okAddr = v => /^0x[0-9a-fA-F]{40}$/.test(v || '');
const okHash = v => /^0x[0-9a-f]{64}$/.test(v || '');

function json(o, status, headers){
  const h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
              'x-content-type-options': 'nosniff' };
  return new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign(h, headers || {}) });
}
function safeEqual(a, b){
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

function fail(status, code, message, extra){
  return json({ error: Object.assign({ code, message }, extra || {}) }, status);
}

function b64url(bytes){
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const randomToken = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
const randomHex32 = () => '0x' + [...crypto.getRandomValues(new Uint8Array(32))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

async function sha256hex(text){
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function hmacHex(secret, text){
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const s = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(s)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* Текст, который попадёт на страницу оплаты. Управляющие символы,
   невидимые, разворот текста и переносы строк — нет: ими на чужой странице
   рисуют то, чего продавец не писал. Проверяем по кодам, без регулярных
   выражений с экранированием — так их нельзя сломать при правке файла. */
function badChar(cp){
  return cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || cp === 0x2028 || cp === 0x2029 ||
         (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) ||
         (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff;
}
function cleanText(v, max){
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') return null;
  const cps = [...v];
  if (cps.length > max) return null;
  for (const ch of cps) if (badChar(ch.codePointAt(0))) return null;
  return v.trim();
}

function toUnits(amount, decimals){
  const s = String(amount).trim();
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) return null;
  return BigInt(whole + frac.padEnd(decimals, '0').slice(0, decimals));
}
function fmtUnits(units, dec){
  const s = BigInt(units).toString().padStart(dec + 1, '0');
  const r = (s.slice(0, s.length - dec) + '.' + s.slice(s.length - dec)).replace(/0+$/, '').replace(/\.$/, '');
  return r || '0';
}

function netConfig(net, env){
  const base = NETS[net];
  const e = env || {};
  return { net, mode: base.mode,
           nodes: nodesFor(net, e),
           pay: e.TAVAROV_PAY || base.pay,
           tokens: base.tokens,
           conf: base.conf || CONFIRMATIONS,
           txLookback: base.txLookback || TX_LOOKBACK,
           scan: base.scan || SCAN_BLOCKS,
           depth: base.depth || LOG_DEPTH,
           catchUp: base.catchUp || 0,
           logRange: base.logRange || 0 };
}

/* Журнал контракта за блоки from…to. Где узлы режут промежуток (X Layer: не шире
   100 блоков) — кусками не шире logRange, от новых блоков к старым; stop(кусок)
   === true прекращает поиск, когда нужное уже нашлось. Кусок, на который не
   ответил ни один узел, — ошибка всего поиска: молча пропущенные блоки значили
   бы пропущенную оплату. Кого и как спрашиваем — _nodes.js. */
const getLogsRange = (cfg, filter, from, to, stop) => readLogs(cfg.nodes, filter, from, to, cfg.logRange, stop);
const isSale = raw => /[1-9a-f]/i.test(String(raw || '').slice(2, 66));      // контракт знает этот счёт

/* ===================== хранилище ===================== */

async function kvGet(env, key){
  const v = await env.TILL.get(key);
  if (!v) return null;
  try{ return JSON.parse(v); } catch(e){ return null; }
}
async function kvPut(env, key, obj, ttl){
  await env.TILL.put(key, JSON.stringify(obj), ttl ? { expirationTtl: ttl } : undefined);
}
const kInv  = h => 'v1:inv:' + h;
const kAcct = w => 'v1:acct:' + w.toLowerCase();
const kKey  = hash => 'v1:key:' + hash;
const kSess = hash => 'v1:sess:' + hash;
const kShop = id => 'v1:shop:' + id;
const kRecent = (w, mode) => 'v1:recent:' + w.toLowerCase() + ':' + mode;
const kOrder  = (w, mode, oh) => 'v1:ord:' + w.toLowerCase() + ':' + mode + ':' + oh;
const K_QUEUE = 'v1:q';
/* Чей это заказ. Магазин, подключённый по адресу (connectShop), живёт
   отдельно от кабинета того же кошелька: адрес может вписать кто угодно, и
   чужое подключение не должно занять номера заказов, лимиты или список
   счетов настоящего владельца. */
const scopeOf = who => who.shop ? 'shop:' + who.shop : who.w;

/* ===================== кто спрашивает ===================== */

async function byApiKey(request, env){
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+(tp_(live|test)_[A-Za-z0-9_-]{43})\s*$/);
  if (!m) return null;
  const hash = await sha256hex(m[1]);
  const rec = await kvGet(env, kKey(hash));
  if (!rec || rec.mode !== m[2]) return null;
  if (rec.shop){
    const shop = await kvGet(env, kShop(rec.shop));
    if (!shop || !shop.key || shop.key.hash !== hash) return null;
    return { w: shop.w || ZERO, sm: shop.sm || null, am: shop.am || null, mode: rec.mode, net: MODE_NET[rec.mode], hash, shop: rec.shop };
  }
  if (!okAddr(rec.w)) return null;
  /* Ключ, который уже заменён более новым, не принимаем, даже если его
     запись почему-то осталась (две выдачи ключа разом, запоздавшая копия
     KV): иначе такой ключ жил бы вечно и отозвать его было бы нельзя. */
  const acct = await kvGet(env, kAcct(rec.w.toLowerCase()));
  const cur = acct && acct.keys && acct.keys[rec.mode];
  if (cur && cur.hash !== hash && (cur.ct || 0) >= (rec.ct || 0)) return null;
  return { w: rec.w.toLowerCase(), mode: rec.mode, net: MODE_NET[rec.mode], hash };
}

async function bySession(request, env){
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Session\s+(sess_[A-Za-z0-9_-]{43})\s*$/);
  if (!m) return null;
  const hash = await sha256hex(m[1]);
  const rec = await kvGet(env, kSess(hash));
  if (!rec || !okAddr(rec.w) || !(rec.exp > sec())) return null;
  return { w: rec.w.toLowerCase(), hash };
}

/* Текст, который продавец подписывает, чтобы войти. Слово «login» и адрес
   сайта в нём — чтобы подпись нельзя было выдать за что-то другое. Это
   подпись сообщения, а не операция: денег она не двигает. */
/* Текст входа — в стандартном виде «Sign-In with Ethereum» (EIP-4361).

   ЗАЧЕМ. Прежний текст был просто строчками. Его мог попросить подписать
   любой сайт — кошелёк не отличил бы поддельную страницу от нашей, человек
   подписал бы, а подделка вошла бы в кабинет и увидела секрет вебхука.
   Текст в этом виде кошельки (MetaMask и другие) узнают и сверяют первую
   строку с адресом сайта, который просит подпись: с чужого сайта — красное
   предупреждение. Плюс одноразовый номер (Nonce): одна подпись — один вход.

   Текст строится ТОЛЬКО здесь и побуквенно так же в приложении
   (www/index.html, siweText) — сервер собирает его сам и проверяет подпись
   под ним, поэтому подсунуть другой текст нельзя. */
export const LOGIN_DOMAIN = 'wallet.tavarov.com';
export function checksumAddress(address){
  const a = String(address).toLowerCase().replace(/^0x/, '');
  const h = [...keccak256(new TextEncoder().encode(a))].map(b => b.toString(16).padStart(2, '0')).join('');
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(h[i], 16) >= 8 ? a[i].toUpperCase() : a[i];
  return out;
}
export function loginText(address, nonce, ts){
  return LOGIN_DOMAIN + ' wants you to sign in with your Ethereum account:\n' +
    checksumAddress(address) + '\n\n' +
    'Sign in to the Tavarov Pay developer cabinet.\n\n' +
    'URI: https://' + LOGIN_DOMAIN + '/dev\n' +
    'Version: 1\n' +
    'Chain ID: 56\n' +
    'Nonce: ' + nonce + '\n' +
    'Issued At: ' + new Date(ts * 1000).toISOString();
}
const okNonce = v => typeof v === 'string' && /^[A-Za-z0-9]{16,64}$/.test(v);
const kNonce = n => 'v1:nonce:' + n;


/* ===================== счёт ===================== */

function b64urlText(s){ return b64url(new TextEncoder().encode(s)); }

function payUrl(rec, origin){
  const o = { m: rec.sm || rec.am || rec.w, a: rec.a, c: rec.c, h: rec.h, net: rec.net, api: 1, t: rec.t };
  if (rec.o) o.o = rec.o;
  if (rec.n) o.n = rec.n;
  if (rec.i) o.i = rec.i;
  if (rec.r) o.r = rec.r;
  return origin + '/pay#p=' + b64urlText(JSON.stringify(o)) + (rec.l ? '&lang=' + rec.l : '');
}

function statusOf(rec){
  if (rec.st && rec.st !== 'pending') return rec.st;
  return sec() >= rec.t ? 'expired' : 'pending';
}

function publicInvoice(rec, origin){
  return {
    id: rec.h,
    object: 'invoice',
    status: statusOf(rec),
    livemode: rec.mode === 'live',
    network: rec.net,
    merchant: rec.w === ZERO ? null : rec.w,
    solana_address: rec.sm || undefined,
    aptos_address: rec.am || undefined,
    amount: rec.a,
    currency: rec.c,
    order_id: rec.o || null,
    description: rec.i || null,
    shop_name: rec.n || null,
    metadata: rec.md || {},
    success_url: rec.r || null,
    payment_url: payUrl(rec, origin),
    created_at: rec.ct,
    expires_at: rec.t,
    payment: rec.pay ? {
      payer: rec.pay.payer, amount: rec.pay.amount, currency: rec.pay.cur || rec.c,
      refunded: rec.pay.refunded || '0', tx: rec.pay.tx || null, block: rec.pay.block || null,
      received: rec.pay.got ?? null, confirmed_at: rec.pay.paidAt ?? null,
      paid_after_expiry: rec.pay.late ?? null
    } : null,
    webhook: { delivered: !!(rec.wh && rec.wh.ok), attempts: (rec.wh && rec.wh.n) || 0 }
  };
}

/* ===================== Чек покупателя (RECEIPTS-V1) =====================
   Касса кладёт позиции в metadata.receipt: [["Капучино",2,"4.50"], …].
   Отдаём их, только если всё сходится до цента с суммой счёта: чек, который
   не бьётся с суммой, хуже, чем никакого. Номер счёта случайный (32 байта)
   и есть только у того, кто видел код или ссылку, — как бумажный чек. */
function receiptItems(rec){
  try{
    const raw = rec && rec.md && rec.md.receipt;
    if (typeof raw !== 'string' || raw.length > 500) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr) || !arr.length || arr.length > 50) return null;
    const cents = v => { const [a, b = ''] = String(v).split('.'); return BigInt(a) * 100n + BigInt((b + '00').slice(0, 2)); };
    let total = 0n; const out = [];
    for (const it of arr){
      if (!Array.isArray(it) || it.length !== 3) return null;
      const name = cleanText(it[0], 40), qty = it[1], price = String(it[2]);
      if (!name || !Number.isInteger(qty) || qty < 1 || qty > 999 || !/^\d{1,9}(\.\d{1,2})?$/.test(price)) return null;
      total += cents(price) * BigInt(qty);
      out.push({ name, qty, price });
    }
    const frac = (String(rec.a).split('.')[1] || '').replace(/0+$/, '');
    if (frac.length > 2 || total !== cents(rec.a)) return null;
    return out;
  } catch(e){ return null; }
}
function receiptView(rec){
  return {
    id: rec.h, object: 'receipt', status: statusOf(rec), livemode: rec.mode === 'live',
    network: rec.net, shop_name: rec.n || null, description: rec.i || null,
    amount: rec.a, currency: rec.c, items: receiptItems(rec), created_at: rec.ct,
    payment: rec.pay ? { payer: rec.pay.payer, amount: rec.pay.amount, currency: rec.pay.cur || rec.c,
                         tx: rec.pay.tx || null, received: rec.pay.got ?? null, confirmed_at: rec.pay.paidAt ?? null,
      paid_after_expiry: rec.pay.late ?? null } : null
  };
}

function okReturnUrl(v){
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > 500) return null;
  let u; try{ u = new URL(v); } catch(e){ return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (!/^[a-z0-9.-]+$/i.test(u.hostname)) return null;
  if (OWN_HOSTS.includes(u.hostname.toLowerCase())) return null;
  return u.href;
}

function okWebhookUrl(v){
  if (typeof v !== 'string' || v.length > 300) return null;
  let u; try{ u = new URL(v); } catch(e){ return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(h) || !h.includes('.')) return null;
  if (/^[0-9.]+$/.test(h)) return null;                                  // голый IP — нет
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home)$/.test(h)) return null;
  if (h === 'tavarov.com' || h.endsWith('.tavarov.com') ||
      OWN_HOSTS.some(o => h === o || h.endsWith('.' + o))) return null;      // не на самих себя, и не на наши пробные адреса
  if (u.port !== '') return null;                                         // только обычный порт 443
  return u.href;
}

function okMetadata(v){
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) return null;
  const keys = Object.keys(v);
  if (keys.length > 20) return null;
  const out = {};
  for (const k of keys){
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(k)) return null;
    const x = v[k];
    if (typeof x === 'string'){ if ([...x].length > 500) return null; out[k] = x; }
    else if (typeof x === 'number' && isFinite(x)) out[k] = x;
    else if (typeof x === 'boolean') out[k] = x;
    else return null;
  }
  if (JSON.stringify(out).length > 2000) return null;
  return out;
}

/* ===================== что говорит сеть ===================== */

/* Смотрим контракт на глубине 12 блоков и решаем, что со счётом. Правило то
   же, что у /api/status: «оплачено» только если совпало всё — этот счёт,
   этот продавец, эта валюта и сумма не меньше выставленной. */
async function readChain(env, rec, knownLog, tx){
  if (isAptNet(rec.net)){
    const r = await aptCheckInvoice('aptos', { h: rec.h, merchant: rec.am, amount: rec.a, cur: rec.c, tx: rec.pay?.tx || tx }, env);
    if (r.paid){
      const decimals = APTNETS.aptos.tokens[rec.c].d;
      const paidAt = r.paidAt || (rec.pay?.tx === r.tx && rec.pay.paidAt) || null;
      const pay = { payer: r.payer, amount: fmtUnits(BigInt(r.amount), decimals), cur: rec.c, refunded: '0', tx: r.tx,
                    block: null, got: fmtUnits(BigInt(r.toMerchant), decimals), paidAt,
                    late: paidAt ? paidAt > rec.t : null };
      return { st: 'paid', pay };
    }
    if (r.underpaid) return { st: 'underpaid', pay: rec.pay || null };
    return { st: null };
  }
  if (isSolNet(rec.net)){
    const r = await solCheckInvoice(rec.net, { h: rec.h, merchant: rec.sm, amount: rec.a, cur: rec.c }, env);
    if (r.paid){
      const decimals = SOLNETS[rec.net].tokens[rec.c].d;
      const paidAt = r.paidAt || (rec.pay?.tx === r.tx && rec.pay.paidAt) || null;
      const pay = { payer: r.payer, amount: fmtUnits(BigInt(r.amount), decimals), cur: rec.c, refunded: '0', tx: r.tx,
                    block: null, got: fmtUnits(BigInt(r.toMerchant), decimals), paidAt,
                    late: paidAt ? paidAt > rec.t : null };
      return { st: 'paid', pay };
    }
    if (r.underpaid) return { st: 'underpaid', pay: rec.pay || null };
    return { st: null };
  }
  const cfg = netConfig(rec.net, env);
  const latest = parseInt(await rpc(cfg.nodes.call, 'eth_blockNumber', []), 16);
  const safe = Math.max(0, latest - cfg.conf);
  let raw = null, sale = null;
  try{
    raw = await rpc(cfg.nodes.call, 'eth_call', [{ to: cfg.pay, data: SALE_OF + rec.h.slice(2) }, hex(safe)], isSale);
  } catch(e){
    /* Контракт тестовой сети — первой версии: saleOf в нём нет, он
       отказывает. Тогда оплату ищем в его журнале — событие Paid несёт
       и номер счёта, и продавца, и сумму. Возвратов та версия не знает. */
    if (!/revert/i.test(String(e && e.message))) throw e;
    /* В сетях, где журнал читается кусками (X Layer), контракт — третьей
       версии, и saleOf у него есть. Отказ там — не «старый контракт», а
       что-то не так с узлом или адресом: молчим, а не ищем по журналу. */
    if (cfg.logRange) throw e;
    const log = knownLog || await findPaidLog(cfg, rec, safe);
    if (!log) return { st: null };
    sale = { merchant: ('0x' + log.topics[1].slice(-40)).toLowerCase(),
             amount: BigInt(word(log.data, 0)) + BigInt(word(log.data, 1)),
             buyer: ('0x' + log.topics[2].slice(-40)).toLowerCase(), refunded: 0n,
             token: ('0x' + log.topics[3].slice(-40)).toLowerCase() };
  }
  if (!sale){
    const d = String(raw || '').replace(/^0x/, '');
    if (d.length < 64 * 5) return { st: null };
    sale = { merchant: addrAt(raw, 0).toLowerCase(), amount: BigInt(word(raw, 1)),
             buyer: addrAt(raw, 2).toLowerCase(), refunded: BigInt(word(raw, 3)),
             token: addrAt(raw, 4).toLowerCase() };
  }
  if (sale.merchant === ZERO || sale.merchant !== rec.w.toLowerCase() || sale.amount === 0n) return { st: null };

  const tk = cfg.tokens[rec.c];
  const want = toUnits(rec.a, tk.d);
  let curSym = null, dec = 18;
  for (const k of Object.keys(cfg.tokens))
    if (cfg.tokens[k].a.toLowerCase() === sale.token){ curSym = k; dec = cfg.tokens[k].d; }

  let st;
  if (sale.token !== tk.a.toLowerCase()) st = 'wrong_currency';
  else if (sale.amount < want) st = 'underpaid';
  else if (sale.refunded > 0n && sale.amount - sale.refunded < want) st = 'refunded';
  else st = 'paid';

  /* Номер транзакции, найденный раньше, берём, только если это та же
     оплата: тот же плательщик, та же сумма, та же валюта. */
  const amt = fmtUnits(sale.amount, dec);
  const same = !!(rec.pay && rec.pay.payer === sale.buyer && rec.pay.amount === amt && rec.pay.cur === (curSym || sale.token));
  const pay = { payer: sale.buyer, amount: amt, cur: curSym || sale.token,
                refunded: fmtUnits(sale.refunded, dec),
                tx: (same && rec.pay.tx) || null, block: (same && rec.pay.block) || null,
                got: (same && rec.pay.got) || null,
                late: (same && rec.pay.late) || false };

  /* got — сколько дошло до продавца (первое слово события Paid): для
     сообщения в Telegram «на ваш кошелёк пришло …». */
  if (knownLog){ pay.tx = knownLog.transactionHash; pay.block = parseInt(knownLog.blockNumber, 16);
                 pay.got = fmtUnits(BigInt(word(knownLog.data, 0)), dec); }
  if (!pay.tx){
    try{
      const mine = l => word(l.data, 3).toLowerCase() === rec.h;
      const logs = await getLogsRange(cfg, { address: cfg.pay, topics: [PAID_TOPIC, pad(rec.w)] },
        safe - cfg.txLookback, safe, part => part.some(mine));
      for (const l of (logs || [])){
        if (word(l.data, 3).toLowerCase() !== rec.h) continue;
        pay.tx = l.transactionHash; pay.block = parseInt(l.blockNumber, 16);
        pay.got = fmtUnits(BigInt(word(l.data, 0)), dec); break;
      }
    } catch(e){ /* номер транзакции — для удобства; на «оплачено» не влияет */ }
  }
  pay.paidAt = (same && rec.pay.paidAt) || null;
  if (pay.block && !pay.paidAt) try{
    const block = await rpc(cfg.nodes.call, 'eth_getBlockByNumber', [hex(pay.block), false]);
    pay.paidAt = parseInt(block.timestamp, 16) || null;
  } catch { /* An unavailable timestamp is not evidence of late payment. */ }
  pay.late = pay.paidAt ? pay.paidAt > rec.t : null;
  return { st, pay };
}

/* Поиск события оплаты по номеру счёта — для контракта без saleOf. Ищем с
   момента выставления счёта (раньше оплатить его было нельзя), кусками:
   узлы не отдают журнал за слишком широкий промежуток. */
async function findPaidLog(cfg, rec, safe){
  const back = Math.min(60000, Math.ceil((sec() - rec.ct) / 0.45) + 200);
  const from = Math.max(0, safe - back);
  for (let to = safe; to >= from; to -= 10000){
    const lo = Math.max(from, to - 9999);
    const logs = await rpc(cfg.nodes.wide, 'eth_getLogs', [{ address: cfg.pay, fromBlock: hex(lo), toBlock: hex(to),
      topics: [PAID_TOPIC, pad(rec.w)] }], found => found.length > 0);
    for (const l of (logs || [])) if (word(l.data, 3).toLowerCase() === rec.h) return l;
  }
  return null;
}

/* ===================== вебхук ===================== */

function paidEvent(rec, origin){
  return { id: 'evt_' + rec.h.slice(2, 34), type: 'invoice.paid', created: sec(),
           livemode: rec.mode === 'live', data: publicInvoice(rec, origin) };
}

export async function signPayload(secret, t, body){ return hmacHex(secret, t + '.' + body); }

async function sendWebhook(acct, event){
  const url = acct && acct.webhook && acct.webhook.url;
  if (!url) return { ok: false, none: true };
  const body = JSON.stringify(event);
  const t = sec();
  const sig = await signPayload(acct.webhook.secret, t, body);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  const started = Date.now();
  try{
    const r = await fetch(url, { method: 'POST', redirect: 'manual', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'user-agent': 'TavarovPay-Webhooks/1',
                 'tavarov-signature': 't=' + t + ',v1=' + sig, 'tavarov-event-id': event.id },
      body });
    return { ok: r.status >= 200 && r.status < 300, code: r.status, ms: Date.now() - started };
  } catch(e){
    return { ok: false, code: 0, ms: Date.now() - started, error: ctl.signal.aborted ? 'timeout' : 'connect' };
  } finally { clearTimeout(timer); }
}

/* Счёт оплачен — сообщаем магазину. Возвращает, когда пробовать снова (или
   ничего). Сам очередь не пишет: этим занимается тот, кто позвал. */
async function syncShop(env,rec){
  let sp;
  try{
    const m = await kvGet(env,'tg:shop:' + rec.md.sh);
    sp = m?.api ? await markOrderPaid(env,m.api,rec.md) : { ok:false, why:'manual' };
  } catch { sp = { ok:false, why:'error' }; }
  const n = (rec.sp?.n || 0)+1;
  rec.sp = { ok:!!sp.ok, why:sp.why || '', at:sec(), n };
  if (!sp.ok && /^(error|network|http_429|http_5\d\d)$/.test(sp.why) && n < BACKOFF.length)
    return sec()+BACKOFF[n-1];
  return null;
}

async function deliver(env, rec, origin){
  /* Счёт из Telegram-бота: вместо вебхука магазину — сообщение в чат
     продавца. Вебхук кабинета для таких счетов не шлём: у магазина с
     сайтом нет такого заказа, и «оплачено» по нему его бы только сбило. */
  let res;
  if (rec.tg && rec.md?.source === 'shopify' && rec.md.sh && !rec.sp){
    const retry = await syncShop(env,rec);
    if (retry) await store.schedule(env,'shopify',rec.h,retry);
  }
  if (rec.tg) res = await notifyPaid(env, rec);
  else res = await sendWebhook(await kvGet(env, rec.shop ? kShop(rec.shop) : kAcct(rec.w)), paidEvent(rec, origin));
  const wh = rec.wh || { n: 0 };
  if (res.none){ rec.wh = { none: true, n: wh.n || 0 }; return null; }
  wh.n = (wh.n || 0) + 1;
  wh.at = sec(); wh.code = res.code;
  if (res.ok){ wh.ok = true; delete wh.next; rec.wh = wh; return null; }
  if (wh.n >= BACKOFF.length){ wh.dead = true; delete wh.next; rec.wh = wh; return null; }
  wh.next = sec() + BACKOFF[wh.n - 1];
  rec.wh = wh;
  return wh.next;
}
/* Для проверок (audit/t119): та же доставка «оплачено», без сети. */
export const deliverPaidForTest = (env, rec) => deliver(env, rec, 'https://wallet.tavarov.com');
const webhookDone = rec => !!(rec.wh && (rec.wh.ok || rec.wh.none || rec.wh.dead));

/* Обновить счёт по сети и, если он только что стал оплаченным (или вебхук
   ждёт повтора, и время пришло), сообщить магазину. */
async function refresh(env, rec, origin, opts){
  const o = opts || {};
  const before = JSON.stringify([rec.st || 'pending', rec.pay || null, rec.wh || null, rec.tgw || 0, rec.sp || null]);
  const chain = await readChain(env, rec, o.log, o.tx);
  if (chain.st){ rec.st = chain.st; rec.pay = chain.pay; }
  if (rec.tg && (rec.st === 'underpaid' || rec.st === 'wrong_currency') && !rec.tgw){
    try{ if (await notifyProblem(env, rec)) rec.tgw = 1; } catch(e){ /* повторим при следующей проверке */ }
  }
  let retryAt = null;
  if (o.noDeliver){
    /* Чтение магазином вебхук не шлёт. Иначе обработчик вебхука, который
       сам спрашивает у нас статус (так делать правильно), запускал бы
       следующий вебхук — и так по кругу. Неотправленный — в очередь,
       отправит таймер. */
    if (rec.st === 'paid' && !webhookDone(rec) && !(rec.wh && rec.wh.next)) retryAt = sec();
  }
  else if (rec.st === 'paid' && !webhookDone(rec) && (o.force || !(rec.wh && rec.wh.next > sec())))
    retryAt = await deliver(env, rec, origin);
  else if (rec.st === 'paid' && rec.wh && rec.wh.next) retryAt = rec.wh.next;
  const after = JSON.stringify([rec.st || 'pending', rec.pay || null, rec.wh || null, rec.tgw || 0, rec.sp || null]);
  if (after !== before) {
    await kvPut(env, kInv(rec.h), rec, INV_TTL);
    if (chain.st) await syncAdminInvoice(env, rec);
  }
  if (chain.st === 'paid'){
    if (rec.o) await store.markPaid(env,kOrder(scopeOf(rec),rec.mode,await sha256hex(rec.o)),rec.h);
    if (rec.mode === 'live') await recordVerified(env,rec.net,rec.h,{...rec.pay,paid:true});
    await recordInvoiceStat(env, rec, 'paid');
  }
  return { retryAt };
}

async function enqueue(env, h, at){
  await store.schedule(env,'retry',h,at);
}

/* Вторая дорога к оплате в BNB Chain, Ethereum, Base и X Layer (23.12.2026).
   Обычно таймер узнаёт об оплатах из журнала контракта — один запрос на все
   счета сети. Но журнал бесплатные узлы отдают нехотя, и если покупатель
   закрыл страницу сразу, магазин ждал бы, пока узел смилостивится. Поэтому
   каждый счёт ещё и лежит в очереди: его состояние спрашиваем прямо у
   контракта — это узлы дают всегда. Чем старше счёт, тем реже: через три
   минуты, потом с шагом в половину его возраста, но не реже раза в три часа,
   и так до суток после срока. Не записалось — не беда: первая дорога цела. */
const recheckAt = (ct, now) => now + Math.min(10800, Math.max(180, Math.floor((now - ct) / 2)));
async function recheck(env, rec, at){
  if (rec.mode !== 'live' || isQueueNet(rec.net) || rec.st === 'paid') return;
  try{ await store.schedule(env,'evm',rec.h,at,{expires:rec.t,ct:rec.ct,net:rec.net}); }
  catch { console.error('Second look was not scheduled'); }
}
/* Знает ли контракт этот счёт. Сам счёт из KV здесь нарочно не читаем: площадка
   ещё минуту отдавала бы прочитанное «не оплачен» всем, кто спросит, и магазин
   узнал бы об одной оплате дважды. */
async function onChain(env, net, h){
  const cfg = netConfig(net, env);
  const latest = parseInt(await rpc(cfg.nodes.call, 'eth_blockNumber', []), 16);
  return isSale(await rpc(cfg.nodes.call, 'eth_call', [{ to: cfg.pay, data: SALE_OF + h.slice(2) }, hex(latest - cfg.conf)], isSale));
}

// Drain pre-upgrade queues once. Duplicate imports are harmless.
async function importQueue(env,key,kind){
  const old = await kvGet(env,key);
  if (!Array.isArray(old) || !old.length) return;
  const db = await store.database(env);
  const batch = old.slice(0,25);
  await db.batch(batch.map(e=>db.prepare('INSERT OR IGNORE INTO pay_jobs(kind,id,due,payload) VALUES(?,?,?,?)')
    .bind(kind,e.h,e.n || sec(),JSON.stringify({expires:e.t}))));
  await kvPut(env,key,old.slice(batch.length));
}

/* ===================== обработчики ===================== */

async function readBody(request){
  const input = await readBoundedBody(request, MAX_BODY);
  if (input.bad || input.tooBig) return input;
  const { text } = input;
  if (!text.trim()) return { body: {} };
  try{
    const b = JSON.parse(text);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return { bad: true };
    return { body: b };
  } catch(e){ return { bad: true }; }
}

/* Грубый предохранитель от засыпания хранилища счетами: 60 в минуту на
   ключ. Считается в кэше площадки, а не в KV — счётчик в KV сам съел бы
   весь запас записей. Не точный, но и задача его — не бухгалтерия. */
async function rateLimited(origin, keyHash){
  if (typeof caches === 'undefined' || !caches.default) return false;
  try{
    const minute = Math.floor(Date.now() / 60000);
    const req = new Request(origin + '/__v1/rl/' + keyHash + '/' + minute);
    const hit = await caches.default.match(req);
    const n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
    if (n >= RATE_PER_MIN) return true;
    await caches.default.put(req, new Response(String(n + 1), { headers: { 'cache-control': 'max-age=90' } }));
  } catch(e){}
  return false;
}

async function createInvoice(request, env, who, origin){
  if (await rateLimited(origin, who.hash)) return fail(429, 'rate_limited', 'Too many invoices per minute for this key.');
  const rb = await readBody(request);
  if (rb.tooBig) return fail(413, 'too_large', 'Request body is larger than 8 KB.');
  if (rb.bad) return fail(400, 'bad_json', 'Body must be a JSON object.');
  const b = rb.body;
  let net = who.net;
  if (b.network !== undefined && b.network !== null && b.network !== ''){
    const m = Object.prototype.hasOwnProperty.call(NETWORK_PARAM, String(b.network).toLowerCase())
      ? NETWORK_PARAM[String(b.network).toLowerCase()] : null;
    if (!m) return fail(400, 'bad_network', 'network: one of ' + NETWORK_NAMES + '.');
    net = m[who.mode];
    if (!net) return fail(400, 'network_unavailable', 'Test keys work on the BNB testnet only. Use a live key for ' + b.network + '.');
    if (isAptNet(net) && !aptOn(env))
      return fail(400, 'network_unavailable', 'Payments on aptos are not live yet. Available: ' + Object.keys(liveNetworks(who.mode, env)).join(', ') + '.');
    if (!isQueueNet(net) && (!NETS[net] || (!NETS[net].pay && !(env && env.TAVAROV_PAY))))   // TAVAROV_PAY — только для проверок
      return fail(400, 'network_unavailable', 'Payments on ' + b.network + ' are not live yet. Available: ' + Object.keys(liveNetworks(who.mode, env)).join(', ') + '.');
  }
  /* Solana: адрес кошелька Solana продавца — в запросе. Вход в кабинет и
     ключ — по кошельку сети Ethereum, а деньги в Solana приходят на адрес
     Solana; связать их за продавца мы не можем, поэтому он называет его сам. */
  let sm = null;
  if (isSolNet(net)){
    sm = String(b.solana_address || who.sm || '').trim();
    if (!isSolWallet(sm)) return fail(400, 'bad_solana_address', 'solana_address: your Solana wallet address (base58) is required for network "solana".');
  }
  /* Aptos: так же — адрес кошелька Aptos продавца в запросе. */
  let am = null;
  if (isAptNet(net)){
    const given = b.aptos_address || who.am;
    if (!isAptAddress(given)) return fail(400, 'bad_aptos_address', 'aptos_address: your Aptos wallet address (0x…) is required for network "aptos".');
    am = aptNorm(given);
  }
  /* Ключ магазина, подключённого по адресу, выставляет счета только на свои
     адреса: украденным ключом чужой адрес в счёт не подставить. */
  if (who.shop){
    if ((sm && sm !== who.sm) || (am && am !== who.am))
      return fail(400, 'address_mismatch', 'This key only takes payments to the addresses the shop was connected with. Connect the shop again to change them.');
    if (!sm && !am && who.w === ZERO)
      return fail(400, 'no_address', 'This shop was connected without an EVM address, so it cannot take payments on ' + (b.network || 'bnb') + '. Connect it again with a 0x… address.');
  }
  const cfg = isSolNet(net)
    ? { net, mode: who.mode, tokens: Object.fromEntries(Object.entries(SOLNETS[net].tokens).map(([k, v]) => [k, { a: v.mint, d: v.d }])) }
    : isAptNet(net)
    ? { net, mode: who.mode, tokens: Object.fromEntries(Object.entries(APTNETS.aptos.tokens).map(([k, v]) => [k, { a: v.meta, d: v.d }])) }
    : netConfig(net, env);

  const c = String(b.currency || 'USDT').toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(cfg.tokens, c))
    return fail(400, 'bad_currency', 'Currency must be one of: ' + Object.keys(cfg.tokens).join(', ') + '.');
  const units = toUnits(b.amount === undefined ? '' : String(b.amount), cfg.tokens[c].d);
  if (units === null || units <= 0n)
    return fail(400, 'bad_amount', 'amount must be a positive decimal string like "12.50", with at most ' + cfg.tokens[c].d + ' decimals.');
  const a = fmtUnits(units, cfg.tokens[c].d);

  const o = cleanText(b.order_id, 64);
  if (o === null) return fail(400, 'bad_order_id', 'order_id: up to 64 characters, one line.');
  const i = cleanText(b.description, 64);
  if (i === null) return fail(400, 'bad_description', 'description: up to 64 characters, one line.');
  const n = cleanText(b.shop_name, 48);
  if (n === null) return fail(400, 'bad_shop_name', 'shop_name: up to 48 characters, one line.');
  const r = okReturnUrl(b.success_url);
  if (r === null) return fail(400, 'bad_success_url', 'success_url must be an https:// address of your site.');
  const md = okMetadata(b.metadata);
  if (md === null) return fail(400, 'bad_metadata', 'metadata: up to 20 keys, values are strings (≤500), numbers or booleans, 2 KB in total.');
  let ttl = b.expires_in === undefined ? 3600 : Number(b.expires_in);
  if (!Number.isInteger(ttl) || ttl < 300 || ttl > 7 * 86400)
    return fail(400, 'bad_expires_in', 'expires_in: whole seconds from 300 to 604800.');
  const l = b.lang === undefined || b.lang === null || b.lang === '' ? '' : String(b.lang);
  if (l && !LANGS.includes(l)) return fail(400, 'bad_lang', 'lang: one of ' + LANGS.join(', ') + '.');

  /* Повтор того же заказа (магазин не дождался ответа и спросил ещё раз) —
     отдаём тот же счёт, а не второй. */
  let orderKey = null, reservation = null;
  if (o){
    orderKey = kOrder(scopeOf(who), who.mode, await sha256hex(o));
    reservation = await store.orderRecord(env,orderKey);
    const prevH = reservation?.h || await env.TILL.get(orderKey);
    if (reservation?.paid) return fail(409,'order_paid','This order_id is already paid.',{ invoice:prevH });
    if (prevH && okHash(prevH)){
      const prev = await kvGet(env, kInv(prevH));
      if (!prev) return fail(503,'order_pending','The previous invoice is unavailable. Retry the same order_id.');
      if (prev){
        const st = statusOf(prev);
        if (st === 'paid') return fail(409, 'order_paid', 'This order_id is already paid.', { invoice: prev.h });
        if (st === 'pending'){
          if (prev.a !== a || prev.c !== c || (prev.net || who.net) !== net || (prev.sm || null) !== sm || (prev.am || null) !== am)
            return fail(409, 'order_exists', 'A pending invoice with this order_id exists with a different amount, currency, network or recipient.', { invoice: prev.h });
          if (isQueueNet(prev.net)) await store.schedule(env,'scan',prev.h,sec(),{expires:prev.t});
          return json(publicInvoice(prev, origin), 200, { 'tavarov-idempotent-replay': 'true' });
        }
      }
    }
  }

  const now = sec();
  const rec = { h: randomHex32(), w: who.w, mode: who.mode, net, a, c,
                o, i, n, r, md, l, ct: now, t: now + ttl, st: 'pending' };
  if (sm) rec.sm = sm;
  if (am) rec.am = am;
  if (who.shop) rec.shop = who.shop;
  await kvPut(env, kInv(rec.h), rec, INV_TTL);
  // Write the candidate before the atomic claim. Never expose a losing URL.
  if (orderKey && !await store.claimOrder(env,orderKey,reservation?.h,rec.h,now+INV_TTL)){
    const winner = await store.orderRecord(env,orderKey);
    const existing = winner && await kvGet(env,kInv(winner.h));
    if (winner?.paid || existing?.st === 'paid') return fail(409,'order_paid','Order already paid.');
    if (!existing) return fail(503,'order_pending','Retry the same order_id.');
    if (existing.a !== a || existing.c !== c || existing.net !== net ||
        (existing.sm || null) !== sm || (existing.am || null) !== am)
      return fail(409,'order_exists','The payment details differ.',{invoice:winner.h});
    if (isQueueNet(existing.net)) await store.schedule(env,'scan',existing.h,now,{expires:existing.t});
    return json(publicInvoice(existing,origin),200,{'tavarov-idempotent-replay':'true'});
  }
  if (sm || am) await store.schedule(env,'scan',rec.h,now,{expires:rec.t});
  else await recheck(env,rec,now+180);
  try{ await store.remember(env,await sha256hex(kRecent(scopeOf(who),who.mode)),rec.h,rec.ct); }
  catch{ console.error('Invoice history update failed'); }
  await syncAdminInvoice(env, rec);
  await recordInvoiceStat(env, rec, 'invoice');
  return json(publicInvoice(rec, origin), 201);
}

async function getInvoice(env, who, id, origin, waitUntil){
  if (!okHash(id)) return fail(404, 'not_found', 'No such invoice.');
  const rec = await kvGet(env, kInv(id));
  const mine = rec && rec.mode === who.mode && (who.shop ? rec.shop === who.shop : rec.w === who.w);
  if (!mine) return fail(404, 'not_found', 'No such invoice.');
  try{
    const { retryAt } = await refresh(env, rec, origin, { noDeliver: true });
    if (retryAt) waitUntil(enqueue(env, rec.h, retryAt));
  } catch(e){
    return json(Object.assign(publicInvoice(rec, origin), { stale: true }), 200);
  }
  return json(publicInvoice(rec, origin));
}

/* Страница оплаты зовёт это сразу после «Оплачено» — чтобы магазин узнал
   через секунды, а не через минуту. Без ключа: ответ — только статус, а
   решает всё равно сеть. */
async function checkInvoice(env, id, origin, waitUntil, tx){
  if (!okHash(id)) return fail(404, 'not_found', 'No such invoice.');
  const rec = await kvGet(env, kInv(id));
  if (!rec) return fail(404, 'not_found', 'No such invoice.');
  let silent = false;
  try{
    const { retryAt } = await refresh(env, rec, origin, { tx });
    if (retryAt) waitUntil(enqueue(env, rec.h, retryAt));
  } catch(e){ silent = true; }
  /* Деньги ещё не видны, а покупатель сейчас закроет страницу. Спросим сеть
     сами, как только пройдут подтверждения. */
  waitUntil(recheck(env, rec, sec()+45));
  if (silent) return fail(503, 'network', 'The network is not answering, try again.');
  return json({ id: rec.h, status: statusOf(rec) });
}

/* Таймер. Воркер tavarov-api-cron зовёт это раз в минуту. Смотрит журнал
   контракта за последние минуты и повторяет вебхуки, которые не дошли.

   15.10.2026: работа разбита на части (?phase=…). На бесплатном тарифе
   Cloudflare у одного запроса всего 10 мс процессора, и обход всех сетей
   разом в них не влезал — Cloudflare обрывал таймер на середине (письмо
   «Workers CPU limit exceeded», 100+ раз в сутки). Теперь таймер зовёт
   каждую часть отдельным запросом, и у каждой свои 10 мс. Без phase
   работает всё сразу, как раньше: так старый таймер не ломается, пока
   новый не выложен, и так же зовут проверки.

   20.11.2026: часть 'xlayer'. Воркер таймера сам её не знает — её надо
   дописать в его список частей, иначе X Layer обходится только при вызове
   без phase. Обход X Layer — шесть запросов к узлу (номер блока и пять
   кусков журнала: окно в 401 блок по 100), плюс по два на каждую найденную
   оплату. */
export const CRON_PHASES = ['bnb', 'bnbTestnet', 'eth', 'base', 'xlayer', 'sol', 'retry', 'don', 'ref', 'ref2'];
async function runCron(env, origin, phase){
  if (phase && !CRON_PHASES.includes(phase)) return fail(400, 'bad_phase', 'Unknown phase.');
  const want = p => !phase || phase === p;
  if (typeof caches !== 'undefined' && caches.default && !env.V1_NO_THROTTLE){
    try{
      const req = new Request(origin + '/__v1/cron-lock/' + (phase || 'all'));
      if (await caches.default.match(req)) return json({ skipped: true });
      await caches.default.put(req, new Response('1', { headers: { 'cache-control': 'max-age=25' } }));
    } catch(e){}
  }
  const out = { phase: phase || 'all', scanned: {}, delivered: 0, retried: 0 };
  const now = sec();
  for (const net of Object.keys(NETS)){
    if (!want(net)) continue;
    if (!NETS[net].pay && !env.TAVAROV_PAY) continue;     // контракт в сети ещё не выпущен
    try{
      const cfg = netConfig(net, env);
      const latest = parseInt(await rpc(cfg.nodes.call, 'eth_blockNumber', []), 16);
      const safe = Math.max(0, latest - cfg.conf);
      const cursorKey = net + ':' + cfg.pay;
      const range = await store.scanWindow(env,cursorKey,safe,cfg.scan,cfg.depth,cfg.catchUp);
      const { logs, end } = await readWindow(cfg.nodes, { address: cfg.pay, topics: [PAID_TOPIC] }, range, cfg.logRange);
      let complete = true;
      out.scanned[net] = (logs || []).length;
      const seen = new Set();
      for (const l of (logs || [])){
        if (!/testnet/i.test(net)) await recordChainPaid(env, net, l);
        const h = word(l.data, 3).toLowerCase();
        if (seen.has(h)) continue;
        seen.add(h);
        /* Донат, который ещё ждёт подтверждения, — подтверждаем здесь же:
           иначе, не открой автор приложение или экран OBS за два часа,
           сообщение зрителя пропало бы. */
        if (!NETS[net].noDonations) try{
          if ((await env.TILL.get('donh:' + h)) === '1'){
            if (await promoteByHash(env, net, '0x' + String(l.topics[1]).slice(-40), h)) out.donations = (out.donations || 0) + 1;
          }
        } catch(e){ complete = false; }
        const rec = await kvGet(env, kInv(h));
        if (!rec || rec.net !== net) continue;
        if (rec.st === 'paid' && webhookDone(rec)) continue;
        if (rec.wh && rec.wh.next > now){ await enqueue(env,h,rec.wh.next); continue; }
        const had = !!(rec.wh && rec.wh.ok);
        try{
          const { retryAt } = await refresh(env, rec, origin, { log:l });
          if (!had && rec.wh && rec.wh.ok) out.delivered++;
          if (retryAt) await enqueue(env,h,retryAt);
        } catch { await enqueue(env,h,now+60); }
      }
      if (complete) await store.advance(env,cursorKey,end);
    } catch(e){ out.scanned[net] = 'error'; console.log('cron ' + net + ':', String(e && e.message || e).slice(0, 300)); }
  }

  if (want('sol')){
    await importQueue(env,K_SOLQ,'scan');
    out.scanned.queue = await store.runJobs(env,'scan',now,phase ? 10 : 20,async job=>{
      if (job.payload.expires < now-86400) return null;
      const rec = await kvGet(env,kInv(job.id));
      if (!rec) return now+60;
      if (!isQueueNet(rec.net) || (rec.st === 'paid' && webhookDone(rec))) return null;
      const { retryAt } = await refresh(env,rec,origin);
      if (retryAt) await enqueue(env,rec.h,retryAt);
      return rec.st === 'paid' ? null : now+60;
    });
  }
  if (want('retry')){
    await importQueue(env,K_QUEUE,'retry');
    const attempts = await store.runJobs(env,'retry',now,phase ? 5 : 10,async job=>{
      const rec = await kvGet(env,kInv(job.id));
      if (!rec) return job.tries < 8 ? now+60 : null;
      if (webhookDone(rec)) return null;
      if (rec.wh?.next > now) return rec.wh.next;
      const result = await refresh(env,rec,origin,{force:true});
      return result.retryAt || (rec.st !== 'paid' && now < rec.t+86400 ? now+60 : null);
    });
    out.rechecked = (await store.runJobs(env,'evm',now,phase ? 4 : 8,async job=>{
      const { expires, ct, net } = job.payload, later = now + (job.tries < 4 ? 60 : 300);
      if (expires < now-86400) return null;
      try{
        if (!await onChain(env,net,job.id)) return recheckAt(ct,now);
        const rec = await kvGet(env,kInv(job.id));
        if (!rec) return job.tries < 8 ? later : null;
        if (rec.st === 'paid' && webhookDone(rec)) return null;
        const { retryAt } = await refresh(env,rec,origin);
        if (retryAt) await enqueue(env,rec.h,retryAt);
        return rec.st === 'paid' ? null : recheckAt(ct,now);
      } catch { return later; }
    })).checked;
    out.retried = attempts.checked;
    out.failed = attempts.failed;
    out.shopify = await store.runJobs(env,'shopify',now,3,async job=>{
      const rec = await kvGet(env,kInv(job.id));
      if (!rec) return job.tries < 8 ? now+60 : null;
      if (rec.st !== 'paid' || rec.sp?.ok) return null;
      const retry = await syncShop(env,rec);
      await kvPut(env,kInv(rec.h),rec,INV_TTL);
      return retry;
    });
  }
  if (want('don')){
    try{ const mig = await migrateDonIndex(env); if (mig) out.migrated = mig; } catch(e){ /* в следующую минуту */ }
    /* Донаты в Solana: журнала контракта нет, ждущие лежат в своей очереди. */
    try{ const sd = await promoteSolDonations(env); if (sd) out.solDonations = sd; } catch(e){ /* в следующую минуту */ }
  }
  /* Партнёрская программа: дочитываем журнал контракта оплаты. BNB Chain —
     каждую минуту; Ethereum и Base — по очереди, через минуту (8.10.2026):
     так обход не упирается в предел запросов таймера. */
  if (want('ref')) try{
    const cfg = netConfig('bnb', env);
    const latest = parseInt(await rpc(cfg.nodes.call, 'eth_blockNumber', []), 16);
    out.referrals = await scanReferrals(env, asker(cfg.nodes), cfg.pay, Math.max(0, latest - CONFIRMATIONS), refTokens('bnb'), 'bnb');
  } catch(e){ out.referrals = 'error'; console.log('cron ref bnb:', String(e && e.message || e).slice(0, 200)); }
  if (want('ref2')) try{
    const net = (Math.floor(Date.now() / 60000) % 2) ? 'base' : 'eth';
    const cfg = netConfig(net, env);
    if (cfg.pay){
      const latest = parseInt(await rpc(cfg.nodes.call, 'eth_blockNumber', []), 16);
      out['referrals_' + net] = await scanReferrals(env, asker(cfg.nodes), cfg.pay,
        Math.max(0, latest - (NETS[net].conf || CONFIRMATIONS)), refTokens(net), net);
    }
  } catch(e){ out.referrals_other = 'error'; console.log('cron ref2:', String(e && e.message || e).slice(0, 200)); }
  return json(out);
}

/* ===================== партнёрская программа ===================== */

function refTokens(net){
  const out = {};
  const t = NETS[net || 'bnb'].tokens;
  for (const sym of Object.keys(t)) out[t[sym].a.toLowerCase()] = { sym, d: t[sym].d };
  return out;
}
/* X Layer в кабинете партнёра пока нет (20.11.2026). Правило партнёрки в
   контракте там то же, но журнал партнёрки читается кусками по
   5000 блоков (_ref.js), а узлы X Layer отдают не шире 100, и блок, с
   которого читать, для X Layer не выверен. Добавлять — вместе с _ref.js. */
export async function partnerInfo(env, w){
  const __nets = {};
  for (const net of ['bnb', 'eth', 'base']) __nets[net] = { rec: await readPartner(env, w, net), tokens: refTokens(net) };
  const v = partnerView({ __nets }, null, Number(await env.TILL.get('ref:cur')) || null);
  /* Solana: продавцы, закрепившие партнёра связкой (см. _solref.js). Доля
     там приходит обычными поступлениями на его адрес в Solana. */
  try{
    const sm = await partnerSolMerchants(env, w);
    if (sm.length){ v.merchants = v.merchants.concat(sm); v.networks.solana = { earned: {}, merchants: sm.length }; }
  } catch(e){}
  return v;
}

/* ===================== для Telegram-бота ===================== */

/* Бот выставляет счёт той же записью, что и API: таймер и страница оплаты
   находят оплату одинаково, а вместо вебхука бот пишет продавцу в чат.
   Сеть — только основная, валюта — USDT или USDC. */
export const TG_TTL = 24 * 3600;
/* Счёт из Telegram-бота. Сеть — та, что продавец выбрал в боте (/network):
   BNB, Ethereum, Base или Solana. В Base нет USDT — счёт будет в USDC
   (доллар есть доллар); в Solana деньги приходят на его адрес Solana.
   X Layer в боте нет: у бота нет ни выбора этой сети, ни её обозревателя —
   счета в X Layer выставляются через API и плагин WooCommerce. */
const TG_NETS = ['bnb', 'eth', 'base', 'solana', 'aptos'];
export async function createTgInvoice(env, o){
  const net = TG_NETS.includes(o.net) ? o.net : 'bnb';
  const sol = isSolNet(net), apt = isAptNet(net);
  if (apt && !aptOn(env)) return null;
  if (!sol && !apt && !(NETS[net] && (NETS[net].pay || (env && env.TAVAROV_PAY)))) return null;
  const tokens = sol ? Object.fromEntries(Object.entries(SOLNETS[net].tokens).map(([k, v]) => [k, { a: v.mint, d: v.d }]))
               : apt ? Object.fromEntries(Object.entries(APTNETS.aptos.tokens).map(([k, v]) => [k, { a: v.meta, d: v.d }]))
                     : netConfig(net, env).tokens;
  const c = (o.c === 'USDT' || o.c === 'USDC') && tokens[o.c] ? o.c : (tokens.USDC ? 'USDC' : null);
  const tk = c && tokens[c];
  if (!tk || !okAddr(o.w)) return null;
  if (sol && !isSolWallet(o.sm || '')) return null;
  if (apt && !isAptAddress(o.am || '')) return null;
  const units = toUnits(o.a, tk.d);
  if (units === null || units <= 0n) return null;
  /* h и ct можно задать: счёт из встроенного режима (@бот 25 в чужом чате)
     создаётся, когда покупатель впервые открыл ссылку, а номер у него
     выведен из подписанной ссылки — второе нажатие найдёт тот же счёт. */
  const now = o.ct || sec();
  if (o.h && !okHash(o.h)) return null;
  const rec = { h: o.h || randomHex32(), w: checksumAddress(o.w), mode: 'live', net, a: fmtUnits(units, tk.d), c,
                o: '', i: o.i || '', n: o.n || '', r: '', md: Object.assign({}, o.md || {}, { source: o.src || 'telegram' }),
                /* pl: язык страницы оплаты. Пусто — страница возьмёт язык браузера покупателя
                   (магазин Shopify: покупатель не тот, кто пишет боту). */
                l: o.pl !== undefined ? String(o.pl) : (o.tl === 'en' ? 'en' : 'ru'),
                ct: now, t: now + (o.ttl || TG_TTL), st: 'pending', tg: String(o.chat), tl: o.tl === 'en' ? 'en' : 'ru' };
  if (sol) rec.sm = o.sm;
  if (apt) rec.am = aptNorm(o.am);
  await kvPut(env, kInv(rec.h), rec, INV_TTL);
  /* В Solana и Aptos нет журнала контракта — таймер находит оплату по очереди. */
  if (sol || apt) await store.schedule(env,'scan',rec.h,now,{expires:rec.t});
  else await recheck(env,rec,sec()+180);
  await syncAdminInvoice(env, rec);
  await recordInvoiceStat(env, rec, 'invoice');
  return { rec, url: payUrl(rec, 'https://wallet.tavarov.com') };
}
export const tgPayUrl = rec => payUrl(rec, 'https://wallet.tavarov.com');
/* Для бота: включён ли Aptos (модуль опубликован). */
export const tgAptOn = env => aptOn(env);
export async function readTgInvoice(env, h){
  if (!okHash(h)) return null;
  const rec = await kvGet(env, kInv(h));
  return rec && rec.tg ? { rec, st: statusOf(rec) } : null;
}
/* Кнопка «Проверить оплату»: сверить с сетью; если оплачено — уведомление
   уйдёт тем же путём, что и из таймера. */
export async function checkTgInvoice(env, h, chat){
  const got = await readTgInvoice(env, h);
  if (!got || got.rec.tg !== String(chat)) return null;
  const { retryAt } = await refresh(env, got.rec, 'https://wallet.tavarov.com');
  if (retryAt) await enqueue(env, got.rec.h, retryAt);
  return { rec: got.rec, st: statusOf(got.rec) };
}

/* ===================== магазин по адресу кошелька ===================== */

/* POST /connect (23.12.2026): магазин подключается без кабинета — присылает
   адрес, на который хочет получать деньги, и сразу получает ключ и секрет
   вебхука.

   ПОЧЕМУ БЕЗ ПОДПИСИ МОЖНО. Подпись доказывала, что кошелёк его. Но деньги
   и так уходят только на этот адрес: вписав чужой, человек собирал бы деньги
   хозяину адреса. Опасно было бы другое — получить через чужой адрес власть
   над чужим кабинетом: ключ, вебхук, список счетов. Поэтому подключение по
   адресу НЕ касается кабинета этого кошелька (v1:acct): у магазина своя
   запись, свой ключ, свой вебхук и видит он только свои счета (scopeOf).

   АДРЕСА НЕ МЕНЯЮТСЯ. Сменить адрес у готового подключения нельзя, даже с
   ключом: иначе украденный ключ переводил бы выручку магазина на вора. Новый
   адрес — новое подключение и новый ключ.

   ЧТО ПРОВЕРЯЕМ. Опечатку (контрольная сумма в заглавных буквах), «нулевые»
   адреса, адреса монет и наших контрактов, и что по адресу не лежит чужой
   контракт: отправленное туда не вернуть. */
const DEAD = ['0x000000000000000000000000000000000000dead', '0xdeaddeaddeaddeaddeaddeaddeaddeaddeaddead',
              '0xffffffffffffffffffffffffffffffffffffffff', '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'];
const EVM_LIVE = Object.keys(NETS).filter(n => NETS[n].mode === 'live');
function knownContract(a){
  return EVM_LIVE.some(n => [NETS[n].pay].concat(Object.values(NETS[n].tokens).map(t => t.a))
    .some(x => x && x.toLowerCase() === a));
}
/* Что лежит по адресу в сети. null — узлы не ответили: это не повод отказать,
   адреса монет и наших контрактов уже проверены по списку. */
async function codeAt(urls, address){
  try{
    const code = String(await rpc(urls, 'eth_getCode', [address, 'latest']));
    return /^0x([0-9a-f]{2})*$/i.test(code) ? code.toLowerCase() : null;
  } catch(e){ return null; }
}
/* Обычный кошелёк — пусто. Кошелёк с делегированием (EIP-7702) несёт ровно
   0xef0100 и адрес: ключ у человека, получать можно. */
const isWalletCode = code => code === null || code === '0x' || /^0xef0100[0-9a-f]{40}$/.test(code);

function shopNetworks(who, env){
  const all = liveNetworks('live', env), out = {};
  for (const n of Object.keys(all))
    if (n === 'solana' ? who.sm : n === 'aptos' ? who.am : who.w !== ZERO) out[n] = all[n];
  return out;
}

async function connectShop(request, env){
  const rb = await readBody(request);
  if (rb.tooBig) return fail(413, 'too_large', 'Request body is larger than 8 KB.');
  if (rb.bad) return fail(400, 'bad_json', 'Body must be a JSON object.');
  const b = rb.body, str = v => typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : null;
  const evm = str(b.address), sol = str(b.solana_address), apt = str(b.aptos_address);
  if (!evm && !sol && !apt)
    return fail(400, evm === null || sol === null || apt === null ? 'bad_address' : 'no_address',
      'Send at least one wallet address: address (0x…), solana_address or aptos_address.');

  let w = null, sm = null, am = null;
  if (evm){
    if (!okAddr(evm)) return fail(400, 'bad_address', 'address: an EVM wallet address is 0x and 40 characters.');
    w = evm.toLowerCase();
    const mixed = evm.slice(2) !== evm.slice(2).toLowerCase() && evm.slice(2) !== evm.slice(2).toUpperCase();
    if (mixed && checksumAddress(w) !== '0x' + evm.slice(2))
      return fail(400, 'bad_checksum', 'address: there is a typo in this address, its checksum does not match. Copy it from your wallet again.');
    if (BigInt(w) < 0x10000n || DEAD.includes(w)) return fail(400, 'bad_address', 'address: nobody owns this address, money sent to it is lost.');
    if (knownContract(w)) return fail(400, 'contract_address', 'address: this is the address of a coin or a payment contract, not of a wallet. Money sent to it is lost.');
  }
  if (sol){
    if (!isSolWallet(sol) || Object.values(SOLNETS.solana.tokens).some(x => x.mint === sol))
      return fail(400, 'bad_solana_address', 'solana_address: this is not a Solana wallet address.');
    sm = sol;
  }
  if (apt){
    if (!isAptAddress(apt)) return fail(400, 'bad_aptos_address', 'aptos_address: an Aptos wallet address is 0x and 64 characters.');
    am = aptNorm(apt);
    if ([APTNETS.aptos.module, APTNETS.aptos.treasury].concat(Object.values(APTNETS.aptos.tokens).map(x => x.meta)).some(x => x && aptNorm(x) === am))
      return fail(400, 'bad_aptos_address', 'aptos_address: this is the address of a coin or of the payment module, not of a wallet.');
  }
  const app = cleanText(b.app, 40);
  if (app === null) return fail(400, 'bad_app', 'app: up to 40 characters, one line.');

  /* Вебхук необязателен: сайт без https или на локальной машине всё равно
     подключаем — оплату он узнает, спросив нас сам. */
  const hook = b.webhook_url === undefined || b.webhook_url === null || b.webhook_url === '' ? '' : okWebhookUrl(b.webhook_url);

  /* Ограничитель — после проверки полей: опечатка в адресе попыткой не
     считается. Каждое подключение — две записи в KV. */
  if (await overLimit(request, env, 'v1connect', 20, 3600))
    return fail(429, 'rate_limited', 'Too many shops connected from this server. Try again in an hour.');

  if (w){
    const codes = await Promise.all(EVM_LIVE.map(n => codeAt(netConfig(n, env).nodes.call, w)));
    const bad = EVM_LIVE.filter((n, i) => !isWalletCode(codes[i]));
    if (bad.length) return fail(400, 'contract_address',
      'address: this is a smart contract, not a regular wallet. Payments on other networks sent to it could be lost. Use a regular wallet address.', { networks: bad });
  }

  const id = 'sh_' + [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
  const key = 'tp_live_' + randomToken(32), hash = await sha256hex(key), ct = sec();
  const shop = { id, w, sm, am, mode: 'live', ct, app: app || null,
                 key: { hash, tail: key.slice(-4), ct },
                 webhook: hook ? { url: hook, secret: 'whsec_' + randomToken(32), ct } : null };
  await kvPut(env, kShop(id), shop);
  await kvPut(env, kKey(hash), { shop: id, mode: 'live', ct });
  /* Для сводки хозяина сервиса: какой сайт подключился и чем. */
  let host = '';
  try{ host = new URL(hook || str(b.site) || '').hostname.toLowerCase().slice(0, 200); } catch(e){}
  try{ await store.rememberShop(env, id, app || 'api', host, ct); }
  catch(e){ console.error('Shop list update failed'); }
  return json({ object: 'shop', id, livemode: true, api_key: key,
                address: w ? checksumAddress(w) : null, solana_address: sm, aptos_address: am,
                networks: shopNetworks({ w: w || ZERO, sm, am }, env),
                webhook: shop.webhook ? { url: hook, secret: shop.webhook.secret } : null,
                created_at: ct }, 201);
}

/* ===================== кабинет ===================== */

async function login(request, env){
  const rb = await readBody(request);
  if (rb.tooBig || rb.bad) return fail(400, 'bad_json', 'Body must be a JSON object.');
  const { address, ts, sig, nonce } = rb.body;
  if (!okAddr(address)) return fail(400, 'bad_address', 'Bad wallet address.');
  if (nonce === undefined)
    return fail(400, 'login_outdated', 'Sign-in has changed. Reload this page, or update NoN Wallet and sign in again.');
  if (!okNonce(nonce)) return fail(400, 'bad_nonce', 'Bad nonce.');
  if (!Number.isInteger(ts) || Math.abs(sec() - ts) > LOGIN_SLACK)
    return fail(400, 'bad_time', 'The signature is too old or the clock is off. Sign again.');
  if (typeof sig !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(sig)) return fail(400, 'bad_signature', 'Bad signature format.');
  let signer = null;
  try{
    signer = await signerOf(netConfig('bnb', env).nodes, messageHash(loginText(address, nonce, ts)), sig);
  } catch(e){ return fail(503, 'network', 'Could not check the signature right now, try again.'); }
  if (!signer || signer !== address.toLowerCase()) return fail(403, 'wrong_signer', 'This login was not signed by that wallet.');
  /* Одна подпись — один вход: подсмотренную подпись второй раз не примем. */
  if (await env.TILL.get(kNonce(nonce))) return fail(409, 'nonce_used', 'This signature was already used. Sign in again.');
  await env.TILL.put(kNonce(nonce), '1', { expirationTtl: 1800 });
  const token = 'sess_' + randomToken(32);
  await kvPut(env, kSess(await sha256hex(token)), { w: signer, exp: sec() + SESS_TTL }, SESS_TTL);
  return json({ session: token, wallet: signer, expires_at: sec() + SESS_TTL });
}

function accountView(acct, w){
  const a = acct || {};
  const k = m => a.keys && a.keys[m] ? { tail: a.keys[m].tail, created_at: a.keys[m].ct } : null;
  return { wallet: w, keys: { live: k('live'), test: k('test') },
           /* Секрет целиком — только один раз, когда он создан (new_secret в
              ответе). Потом — лишь хвост: кто завладел сессией, не должен
              получить секрет и слать магазину поддельные «оплачено». */
           webhook: a.webhook ? { url: a.webhook.url, secret_tail: String(a.webhook.secret || '').slice(-4) } : null };
}

async function devRoute(parts, request, env, origin, waitUntil){
  const method = request.method;
  /* Текст для подписи — чтобы страница кабинета не собирала его сама (ей
     пришлось бы тащить keccak ради заглавных букв в адресе). Ничего не
     пишет и ничего не открывает: подпись всё равно проверяется при входе. */
  if (parts[0] === 'login-message' && method === 'GET'){
    const q = new URL(request.url).searchParams;
    const address = q.get('address') || '';
    if (!okAddr(address)) return fail(400, 'bad_address', 'Bad wallet address.');
    const nonce = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
    const ts = sec();
    return json({ message: loginText(address, nonce, ts), nonce, ts });
  }
  if (parts[0] === 'login' && method === 'POST'){
    if (await overLimit(request, env, 'v1login', 10, 600)) return fail(429, 'rate_limited', 'Too many sign-ins. Try again in a few minutes.');
    return login(request, env);
  }

  const who = await bySession(request, env);
  if (!who) return fail(401, 'no_session', 'Sign in again.');
  const acct = (await kvGet(env, kAcct(who.w))) || { w: who.w, ct: sec(), keys: {} };
  acct.keys = acct.keys || {};

  if (parts[0] === 'logout' && method === 'POST'){
    await env.TILL.delete(kSess(who.hash));
    return json({ ok: true });
  }
  if (parts[0] === 'account' && method === 'GET') return json(accountView(acct, who.w));

  /* До любых изменений, включая выдачу/отзыв ключей: каждая выдача
     расходует общую квоту KV. Лимит по кошельку сохраняется при смене IP. */
  if (method === 'POST' && (
      await overLimit(request, env, 'v1dev', 30, 600) ||
      await overLimit(request, env, 'v1devacct', 30, 600, who.w)))
    return fail(429, 'rate_limited', 'Too many changes. Try again in a few minutes.');

  if (parts[0] === 'keys' && method === 'POST'){
    const rb = await readBody(request);
    if (rb.tooBig || rb.bad) return fail(400, 'bad_json', 'Body must be a JSON object.');
    const mode = rb.body.mode;
    if (mode !== 'live' && mode !== 'test') return fail(400, 'bad_mode', 'mode: live or test.');
    const old = acct.keys[mode];
    if (parts[1] === 'revoke'){
      if (old) await env.TILL.delete(kKey(old.hash));
      delete acct.keys[mode];
      await kvPut(env, kAcct(who.w), acct);
      return json(accountView(acct, who.w));
    }
    const key = 'tp_' + mode + '_' + randomToken(32);
    const hash = await sha256hex(key);
    await kvPut(env, kKey(hash), { w: who.w, mode, ct: sec() });
    if (old) await env.TILL.delete(kKey(old.hash));
    acct.keys[mode] = { hash, tail: key.slice(-4), ct: sec() };
    await kvPut(env, kAcct(who.w), acct);
    return json(Object.assign(accountView(acct, who.w), { new_key: key }));
  }

  if (parts[0] === 'webhook' && parts[1] === 'test' && method === 'POST'){
    if (!acct.webhook) return fail(400, 'no_webhook', 'Set a webhook URL first.');
    if (await overLimit(request, env, 'v1whtest', 5, 60)) return fail(429, 'rate_limited', 'At most 5 test events a minute.');
    const res = await sendWebhook(acct, { id: 'evt_test_' + randomToken(9), type: 'ping', created: sec(),
      livemode: false, data: { message: 'Tavarov Pay webhook test. If you see this, your endpoint works.' } });
    return json({ ok: !!res.ok, status_code: res.code || 0, ms: res.ms || 0, error: res.error || null });
  }

  if (parts[0] === 'webhook' && method === 'POST'){
    const rb = await readBody(request);
    if (rb.tooBig || rb.bad) return fail(400, 'bad_json', 'Body must be a JSON object.');
    const b = rb.body;
    let fresh = null;
    if (b.url === null || b.url === ''){ acct.webhook = null; }
    else {
      const url = okWebhookUrl(b.url);
      if (!url) return fail(400, 'bad_url', 'Webhook URL must be https:// on your own domain (no IP addresses, no localhost).');
      /* Новый адрес — новый секрет. Иначе тот, кто перевёл вебхук на свой
         сервер, получал бы подписи, годные и для настоящего адреса. */
      const keep = acct.webhook && acct.webhook.secret && !b.rotate_secret && acct.webhook.url === url;
      const secret = keep ? acct.webhook.secret : 'whsec_' + randomToken(32);
      acct.webhook = { url, secret, ct: keep ? acct.webhook.ct : sec() };
      if (!keep) fresh = secret;
    }
    await kvPut(env, kAcct(who.w), acct);
    return json(Object.assign(accountView(acct, who.w), fresh ? { new_secret: fresh } : {}));
  }

  if (parts[0] === 'invoices' && !parts[1] && method === 'GET'){
    const mode = new URL(request.url).searchParams.get('mode') === 'test' ? 'test' : 'live';
    const key = kRecent(who.w,mode);
    const recent = await store.recent(env,await sha256hex(key));
    const list = [...new Set([...recent,...(await kvGet(env,key) || [])])];
    const items = [];
    for (const h of list.slice(0, 30)){
      const rec = await kvGet(env, kInv(h));
      if (rec && rec.w === who.w && rec.mode === mode) items.push(publicInvoice(rec, origin));
    }
    return json({ items });
  }

  if (parts[0] === 'invoices' && okHash(parts[1]) && parts[2] === 'resend' && method === 'POST'){
    const rec = await kvGet(env, kInv(parts[1]));
    if (!rec || rec.w !== who.w) return fail(404, 'not_found', 'No such invoice.');
    try{ await readChain(env, rec).then(ch => { if (ch.st){ rec.st = ch.st; rec.pay = ch.pay; } }); }
    catch(e){ return fail(503, 'network', 'The network is not answering, try again.'); }
    if (rec.st !== 'paid') return fail(409, 'not_paid', 'Only a paid invoice can be re-sent.');
    rec.wh = { n: 0 };
    const retryAt = await deliver(env, rec, origin);
    await kvPut(env, kInv(rec.h), rec, INV_TTL);
    await syncAdminInvoice(env, rec);
    if (retryAt) waitUntil(enqueue(env, rec.h, retryAt));
    return json(publicInvoice(rec, origin));
  }

  return fail(404, 'not_found', 'No such method.');
}

/* ===================== вход ===================== */

export async function handle(request, env, waitUntil){
  const wait = waitUntil || (() => {});
  const url = new URL(request.url);
  /* Ссылки на оплату и документацию — всегда на основной адрес, даже если
     спросили через запасной (tavarov-wallet.pages.dev): туда ходит таймер. */
  const origin = OWN_HOSTS.includes(url.hostname) ? 'https://wallet.tavarov.com' : url.origin;
  const parts = url.pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean);
  const method = request.method;

  if (!parts.length && method === 'GET')
    return json({ name: 'Tavarov Pay API', version: 1, docs: origin + '/dev' });
  if (!env || !env.TILL) return fail(503, 'no_storage', 'Storage is not configured on this deployment.');

  try{
    if (parts[0] === 'cron' && (method === 'GET' || method === 'POST')){
      /* Таймер — только с секретом. Без него любой мог бы дёргать обход
         сети и повторы вебхуков сколько угодно раз и параллельно. */
      const cronSecret = String(env.CRON_SECRET || '').trim();
      if (!cronSecret) return fail(503, 'cron_not_configured', 'Scheduled processing is not configured.');
      if (!safeEqual((request.headers.get('authorization') || '').trim(), 'Bearer ' + cronSecret))
        return fail(404, 'not_found', 'No such method. See ' + origin + '/dev');
      return await runCron(env, origin, url.searchParams.get('phase') || '');
    }
    if (parts[0] === 'dev') return await devRoute(parts.slice(1), request, env, origin, wait);
    if (parts[0] === 'connect' && !parts[1] && method === 'POST') return await connectShop(request, env);
    /* Кабинет партнёра: кого привёл и сколько заработал. Всё это и так
       открыто в сети — здесь только собрано вместе. */
    if (parts[0] === 'partners' && okAddr(parts[1]) && !parts[2] && method === 'GET'){
      if (await overLimit(request, env, 'v1ref', 60, 600)) return fail(429, 'rate_limited', 'Too many requests. Try again in a few minutes.');
      return json(await partnerInfo(env, parts[1]), 200, { 'access-control-allow-origin': '*' });
    }
    if (parts[0] === 'invoices' && okHash(parts[1]) && parts[2] === 'check' && method === 'POST'){
      if (await overLimit(request, env, 'v1check', 30, 60)) return fail(429, 'rate_limited', 'Too many checks. Try again in a minute.');
      return await checkInvoice(env, parts[1], origin, wait, url.searchParams.get('tx'));
    }

    /* Чек покупателя (RECEIPTS-V1): без ключа, только чтение. Кошелёк
       покупателя и страница оплаты спрашивают его сразу после оплаты. */
    if (parts[0] === 'receipts' && okHash(parts[1]) && !parts[2] && method === 'GET'){
      const cors = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
      if (await overLimit(request, env, 'v1rcpt', 30, 60)) return json({ error: { code: 'rate_limited', message: 'Too many requests. Try again in a minute.' } }, 429, cors);
      const rec = await kvGet(env, kInv(parts[1]));
      if (!rec) return json({ error: { code: 'not_found', message: 'No such receipt.' } }, 404, cors);
      if (statusOf(rec) === 'pending'){
        try{
          const { retryAt } = await refresh(env, rec, origin, { noDeliver: true });
          if (retryAt) wait(enqueue(env, rec.h, retryAt));
        } catch(e){ /* сеть молчит — отдаём, что знаем */ }
        /* Кошелёк спрашивает чек сразу после оплаты, раньше подтверждений. */
        wait(recheck(env, rec, sec()+60));
      }
      return json(receiptView(rec), 200, cors);
    }

    if (parts[0] === 'invoices' || parts[0] === 'me' || parts[0] === 'rate'){
      const who = await byApiKey(request, env);
      if (!who) return fail(401, 'bad_key', 'Missing or wrong API key. Send it as: Authorization: Bearer tp_live_…');
      if (parts[0] === 'me' && method === 'GET')
        return json({ merchant: who.w === ZERO ? null : who.w, livemode: who.mode === 'live', network: who.net,
                      currencies: Object.keys(NETS[who.net].tokens),
                      networks: who.shop ? shopNetworks(who, env) : liveNetworks(who.mode, env),
                      shop: who.shop, solana_address: who.sm || undefined, aptos_address: who.am || undefined });
      /* Курс валюты магазина к доллару: по нему плагин считает сумму счёта.
         Нет ответа — ошибка, а не догадка. */
      if (parts[0] === 'rate' && parts[1] && !parts[2] && method === 'GET'){
        const cur = String(parts[1]).toUpperCase();
        if (!/^[A-Z]{3}$/.test(cur)) return fail(400, 'bad_currency', 'Three-letter currency code, like EUR.');
        if (await overLimit(request, env, 'v1rate', 120, 600)) return fail(429, 'rate_limited', 'Too many requests. Try again later.');
        const usd = cur === 'USD' ? 1 : await fxRate(cur);
        if (!usd) return fail(503, 'no_rate', 'No exchange rate for ' + cur + ' right now.');
        return json({ currency: cur, usd: String(usd) });
      }
      if (parts[0] === 'invoices' && !parts[1] && method === 'POST'){
        /* Каждый счёт — три записи в KV, а их в сутки около тысячи на всех.
           Без счётчика один ключ (или украденный ключ) мог сжечь их за минуты,
           и встали бы касса, донаты и вебхуки у всех (аудит 7.10.2026). */
        if (await overLimit(request, env, 'v1inv', 120, 600) ||
            await overLimit(request, env, 'v1invacc', 300, 3600, who.mode + ':' + scopeOf(who)))
          return fail(429, 'rate_limited', 'Too many invoices. Try again later.');
        return await createInvoice(request, env, who, origin);
      }
      if (parts[0] === 'invoices' && parts[1] && !parts[2] && method === 'GET')
        return await getInvoice(env, who, String(parts[1]).toLowerCase(), origin, wait);
    }
    return fail(404, 'not_found', 'No such method. See ' + origin + '/dev');
  } catch(e){
    console.log('v1 error', parts.join('/'), e && e.stack || e);
    return fail(500, 'internal', 'Something went wrong on our side. Try again.');
  }
}

export const onRequest = ctx => handle(ctx.request, ctx.env, p => ctx.waitUntil(p));
