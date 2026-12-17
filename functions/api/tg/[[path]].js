/* Telegram-бот Tavarov Pay: продавец пишет сумму — получает ссылку на
   оплату; покупатель платит — продавцу приходит «Оплачено».

   Адреса:
     POST /api/tg        — сюда Telegram присылает сообщения (вебхук).
                           Пускаем только с секретом в заголовке
                           X-Telegram-Bot-Api-Secret-Token.
     POST /api/tg/setup  — один раз после выкладки: сказать Telegram, куда
                           слать сообщения, и записать команды бота. Ничего
                           не принимает от вызывающего, адрес вебхука зашит,
                           поэтому повторный вызов безвреден.
     GET  /api/tg        — имя бота (для ссылки на сайте).
     GET  /api/tg/go     — ссылка «Оплатить» из встроенного режима
                           (@бот 25 кофе в переписке с клиентом). Подписана
                           ботом; счёт создаётся, когда её впервые открыли,
                           и дальше каждое нажатие ведёт на тот же счёт.

   Хранилище (KV TILL, бесплатный план — около тысячи записей в сутки на
   всё): tg:u:<чат> — кошелёк, название и последние счета продавца; сам
   счёт — обычная запись API v1 (v1:inv:<номер>) с полем tg. Итого две
   записи на счёт. Чтение /start, /help, /list — без записей. */
import { tgCall, tgUpload, hasBot, hookSecret, linkSig, sha256hex, langOf, txt, esc, money, appButtons, TG_HOOK_URL, walletButtons, netName, TG_NET_NAMES } from '../_tg.js';
import { SOL } from '../_sol.js';
import { qrPng } from '../_qr.js';
import { createTgInvoice, readTgInvoice, checkTgInvoice, checksumAddress, tgPayUrl, tgAptOn, partnerInfo, TG_TTL } from '../v1/[[path]].js';
import { isAptAddress, normAddr as aptNorm } from '../_apt.js';
import { overLimit } from '../_limit.js';
import { normShop, sealSecret, shopToken, shopName, findOrder, outstanding } from '../_shopify.js';
import { TG_CODE, kTgPend, kTgDon } from '../donate.js';

const okAddr = v => /^0x[0-9a-fA-F]{40}$/.test(v || '');
/* Адрес кошелька Solana: base58, 32 байта, точка на кривой (у адреса
   программы ключа нет — деньги туда некому было бы забрать). */
function okSolWallet(v){
  if (!SOL.isAddress(v || '')) return false;
  try{ return SOL.isOnCurve(SOL.b58dec(v, 32)); } catch(e){ return false; }
}
const userNet = u => (u && TG_NET_NAMES[u.net]) ? u.net : 'bnb';
/* Сеть для нового счёта: выбранная, если для неё есть всё нужное, иначе BNB. */
const netFor = (env, u) => { const n = userNet(u);
  if (n === 'solana' && !okSolWallet(u.sw)) return 'bnb';
  if (n === 'aptos' && (!tgAptOn(env) || !isAptAddress(u.aw))) return 'bnb';
  return n; };
const kUser = chat => 'tg:u:' + chat;
const K_ME = 'tg:me';
const LIST_MAX = 50;
const ICON = 'https://wallet.tavarov.com/tg-icon.png';
const now = () => Math.floor(Date.now() / 1000);

/* Сюда деньги принимать нельзя: скомпрометированный кошелёк и адреса
   контрактов/монет (перевод на них — потеря денег или путаница). */
const BLOCKED = new Set(['0x6ae698fb6e3721577da00f725c586a75e2e2c048']);
const CONTRACTS = new Set([
  '0x1fc681fa250a17e66b57b7150f2eed4e71d1ca35',   // Tavarov Pay V3
  '0x4934f57e6a255f18f6c911a50136879c75bebbff',   // MerchantVaultV2
  '0x55d398326f99059ff775485246999027b3197955',   // USDT (BSC)
  '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',   // USDC (BSC)
  '0x0000000000000000000000000000000000000000'
]);

function json(o, status){
  return new Response(JSON.stringify(o), { status: status || 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
function safeEqual(a, b){
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
async function kvGet(env, key){
  const v = await env.TILL.get(key);
  if (!v) return null;
  try{ return JSON.parse(v); } catch(e){ return null; }
}
const kvPut = (env, key, obj) => env.TILL.put(key, JSON.stringify(obj));

/* Ограничитель по номеру чата: все запросы приходят с адресов Telegram,
   поэтому по адресу считать нельзя. Счётчик — в кэше дата-центра. */
async function chatLimited(env, chat, bucket, max, winSec){
  if (env.V1_NO_THROTTLE || typeof caches === 'undefined' || !caches.default) return false;
  try{
    const slot = Math.floor(Date.now() / 1000 / winSec);
    const key = new Request('https://wallet.tavarov.com/__tglimit/' + bucket + '/' + chat + '/' + slot);
    const hit = await caches.default.match(key);
    const n = hit ? (parseInt(await hit.text(), 10) || 0) : 0;
    if (n >= max) return true;
    await caches.default.put(key, new Response(String(n + 1), { headers: { 'cache-control': 'max-age=' + winSec } }));
  } catch(e){}
  return false;
}

/* Текст от человека — на страницу оплаты: одна строка, без управляющих и
   невидимых знаков, не длиннее max. Лишнее обрезаем, а не отказываем. */
function cleanMemo(v, max){
  let out = '';
  for (const ch of String(v || '')){
    const cp = ch.codePointAt(0);
    if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || cp === 0x2028 || cp === 0x2029 ||
        (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff){
      out += ' '; continue;
    }
    out += ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  return [...out].slice(0, max).join('').trim();
}

/* «25», «12.5», «12,5 USDC кофе», «USDC 12.5 кофе», «$25 кофе», «1 000».
   «1,000» — неоднозначно (тысяча или единица?), такое не угадываем, а
   переспрашиваем: ошибка здесь — счёт в тысячу раз меньше. */
const NUM = '(\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d{1,9})([.,]\\d{1,6})?';
export function parseAmount(text){
  const s = String(text || '').trim();
  let m = s.match(new RegExp('^\\$?\\s*' + NUM + '\\s*(usdt|usdc|\\$)?(?:\\s+([\\s\\S]*))?$', 'i'));
  let cur = 'USDT', whole, frac, memo;
  if (m){ whole = m[1]; frac = m[2] || ''; if (m[3] && /usdc/i.test(m[3])) cur = 'USDC'; memo = m[4] || ''; }
  else {
    m = s.match(new RegExp('^(usdt|usdc)\\s*' + NUM + '(?:\\s+([\\s\\S]*))?$', 'i'));
    if (!m) return null;
    cur = m[1].toUpperCase(); whole = m[2]; frac = m[3] || ''; memo = m[4] || '';
  }
  whole = whole.replace(/[ \u00a0]/g, '');
  if (/^,\d{3}$/.test(frac)) return { ambiguous: true };
  const amt = (whole.replace(/^0+(?=\d)/, '') + frac.replace(',', '.'));
  const n = Number(amt);
  if (!isFinite(n) || whole.length > 9) return null;
  return { amount: amt, value: n, cur, memo: cleanMemo(memo, 64) };
}

const send = (env, chat, text, extra) => tgCall(env, 'sendMessage',
  Object.assign({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {}));

/* Имя бота — для подсказок «@бот 25 кофе». Берём из того, что записала
   настройка; пока её не было — нейтральное слово. */
async function botInfo(env){ return (await kvGet(env, K_ME)) || {}; }
const fillBot = (text, me) => String(text).split('{bot}').join(me && me.username ? me.username : 'tavarov_pay_bot');

function statusLine(L, st){
  return { paid: L.stPaid, pending: L.stPending, expired: L.stExpired, underpaid: L.stUnder,
           wrong_currency: L.stCur, refunded: L.stRefunded }[st] || L.stPending;
}

function b64url(s){
  const bytes = new TextEncoder().encode(s);
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s){
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
const rememberInvoice = (u, h) => { u.list = [h].concat((u.list || []).filter(x => x !== h)).slice(0, LIST_MAX); };

async function saveWallet(env, chat, u, addr, L){
  const low = addr.toLowerCase();
  if (BLOCKED.has(low)) return send(env, chat, L.walletBlocked);
  if (CONTRACTS.has(low)) return send(env, chat, L.walletContract);
  const w = checksumAddress(addr);
  const first = !(u && u.w);
  const nu = Object.assign({ list: [], ct: now() }, u || {}, { w });
  /* Первое знакомство: сразу спросим, как подписать продавца на странице
     оплаты, — иначе покупатель видит безликое «Оплата» и не понимает, кому платит. */
  if (first && !nu.n) nu.step = 'name';
  await kvPut(env, kUser(chat), nu);
  await send(env, chat, L.walletSaved(w), { reply_markup: appButtons(L, 'open') });
  if (nu.refBy && nu.refBy.toLowerCase() !== w.toLowerCase()) await refInvite(env, chat, nu.refBy, L);
  if (nu.step === 'name') return send(env, chat, L.askName, { reply_markup: { inline_keyboard: [[{ text: L.btnSkip, callback_data: 'skip' }]] } });
}

/* Продавец пришёл по ссылке партнёра. Закрепить партнёра может только он
   сам, подписью своего кошелька, — бот лишь ведёт его на страницу, где это
   делается любым кошельком. */
async function refInvite(env, chat, by, L){
  return send(env, chat, L.refInvite(by), { reply_markup: { inline_keyboard: [[{ text: L.btnRefBind, url: 'https://wallet.tavarov.com/ref?by=' + by }]] } });
}

/* Кабинет партнёра: ссылки и сколько заработано. */
async function partnerCabinet(env, chat, u, L, lang){
  if (!u || !u.w) return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
  const me = await botInfo(env);
  const bot = me && me.username ? me.username : 'tavarov_pay_bot';
  let info = null;
  try{ info = await partnerInfo(env, u.w); } catch(e){}
  const earned = info && Object.keys(info.earned).length
    ? Object.keys(info.earned).map(sym => money(info.earned[sym], lang) + ' ' + sym).join(' + ') : '0';
  const n = info ? info.merchants.length : 0;
  const page = 'https://wallet.tavarov.com/ref?by=' + u.w;
  const tg = 'https://t.me/' + bot + '?start=r_' + u.w;
  return send(env, chat, L.refCabinet(n, earned, page, tg), { reply_markup: { inline_keyboard: [
    [{ text: L.btnRefShare, url: 'https://t.me/share/url?url=' + encodeURIComponent(tg) + '&text=' + encodeURIComponent(L.refShareText) }],
    [{ text: L.btnRefAbout, url: 'https://tavarov.com/' + (lang === 'ru' ? '' : 'en/') + 'partners' }]
  ] } });
}

function invoiceKeyboard(L, rec, url){
  const share = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(L.shareText(rec.a, rec.c, rec.i));
  return { inline_keyboard: [
    [{ text: L.btnOpen, url }],
    walletButtons(rec.net || 'bnb', url),
    [{ text: L.btnShare, url: share }],
    [{ text: L.btnCheck, callback_data: 'c:' + rec.h.slice(2, 42) }, { text: L.btnAgain, callback_data: 'r:' + rec.h.slice(2, 42) }]
  ] };
}

async function makeInvoice(env, chat, u, p, L, lang){
  if (!(p.value >= 0.1 && p.value <= 100000)) return send(env, chat, L.amountRange);
  if (await chatLimited(env, chat, 'inv', 20, 600)) return send(env, chat, L.tooMany);
  const net = userNet(u);
  if (net === 'solana' && !okSolWallet(u.sw)){
    u.step = 'sol'; await kvPut(env, kUser(chat), u);
    return send(env, chat, L.solAsk);
  }
  if (net === 'aptos' && !tgAptOn(env)) return send(env, chat, L.aptOff, { reply_markup: netKeyboard('bnb', env) });
  if (net === 'aptos' && !isAptAddress(u.aw)){
    u.step = 'apt'; await kvPut(env, kUser(chat), u);
    return send(env, chat, L.aptAsk);
  }
  const made = await createTgInvoice(env, { w: u.w, a: p.amount, c: p.cur, i: p.memo, n: u.n || '', tl: lang, chat, net, sm: u.sw, am: u.aw });
  if (!made) return send(env, chat, L.amountBad);
  const { rec, url } = made;
  rememberInvoice(u, rec.h);
  delete u.step;
  await kvPut(env, kUser(chat), u);
  const text = L.invoice(rec.a, rec.c, rec.i, Math.round(TG_TTL / 3600)) + '\n' + L.netLine(rec.net || 'bnb') +
               '\n\n<a href="' + esc(url) + '">' + esc(L.btnOpen) + '</a>';
  const kb = invoiceKeyboard(L, rec, url);
  /* Счёт — картинкой с QR-кодом: у прилавка продавец просто показывает
     экран. Не вышло с картинкой — тот же счёт текстом. */
  try{
    const png = await qrPng(url, 8, 4);
    const r = await tgUpload(env, 'sendPhoto', { chat_id: chat, caption: text + '\n\n' + L.qrCaption, parse_mode: 'HTML',
      reply_markup: kb }, 'photo', png, 'invoice-qr.png');
    if (r.ok) return r;
  } catch(e){ /* ниже — текстом */ }
  return send(env, chat, text, { reply_markup: kb });
}

async function listInvoices(env, chat, u, L, lang){
  const hs = (u && u.list || []).slice(0, 10);
  if (!hs.length) return send(env, chat, L.listEmpty);
  const rows = [];
  const t0 = now();
  for (const h of hs){
    const got = await readTgInvoice(env, h);
    if (!got) continue;
    const r = got.rec;
    const mark = { paid: '✅ ' + L.lPaid, pending: '⏳ ' + L.lPending, expired: '⌛ ' + L.lExpired, underpaid: '⚠️ ' + L.lUnder,
                   wrong_currency: '⚠️ ' + L.lCur, refunded: '↩️ ' + L.lRefunded }[got.st] || got.st;
    const left = got.st === 'pending' ? ' (' + Math.max(1, Math.ceil((r.t - t0) / 3600)) + (lang === 'ru' ? ' ч' : ' h') + ')' : '';
    rows.push('• <b>' + money(r.a, lang) + ' ' + r.c + '</b>' + (r.i ? ' — ' + esc(r.i) : '') + ' · ' + mark + left);
  }
  return send(env, chat, L.listHead + '\n\n' + (rows.join('\n') || L.listEmpty));
}

/* Сколько оплатили: сегодня (UTC), за 7 и за 30 дней — по последним счетам. */
async function stats(env, chat, u, L, lang){
  const hs = (u && u.list || []).slice(0, LIST_MAX);
  if (!hs.length) return send(env, chat, L.listEmpty);
  const t0 = now(), day0 = t0 - (t0 % 86400);
  const buckets = [[L.statsToday, day0], [L.statsWeek, t0 - 7 * 86400], [L.statsMonth, t0 - 30 * 86400]].map(([label, from]) => ({ label, from, n: 0, sum: {} }));
  let waiting = 0;
  for (const h of hs){
    const got = await readTgInvoice(env, h);
    if (!got) continue;
    const r = got.rec;
    if (got.st === 'pending'){ waiting++; continue; }
    if (got.st !== 'paid') continue;
    const at = r.wh && r.wh.at || r.ct;
    for (const b of buckets) if (at >= b.from){ b.n++; b.sum[r.c] = (b.sum[r.c] || 0) + Number(r.a); }
  }
  const fmt = sum => Object.keys(sum).map(c => money(String(Math.round(sum[c] * 100) / 100), lang) + ' ' + c).join(' + ');
  const lines = buckets.map(b => L.statsLine(b.label, b.n, fmt(b.sum)));
  return send(env, chat, L.statsHead + '\n\n' + lines.join('\n') + L.statsWaiting(waiting) + L.statsNote, { reply_markup: appButtons(L, 'open') });
}

function netKeyboard(cur, env){
  const b = n => ({ text: (n === cur ? '✓ ' : '') + netName(n), callback_data: 'n:' + n });
  const rows = [[b('bnb'), b('eth')], [b('base'), b('solana')]];
  /* Aptos — только когда модуль опубликован. */
  if (tgAptOn(env)) rows.push([b('aptos')]);
  return { inline_keyboard: rows };
}
async function saveAptAddress(env, chat, u, addr, L){
  if (!isAptAddress(addr)) return send(env, chat, L.aptBad);
  const on = !!(u.step === 'apt' || u.net === 'aptos');
  u.aw = aptNorm(addr);
  if (on){ u.net = 'aptos'; }
  if (u.step === 'apt') delete u.step;
  await kvPut(env, kUser(chat), u);
  return send(env, chat, L.aptSaved(u.aw, on));
}
async function saveSolAddress(env, chat, u, addr, L){
  if (!okSolWallet(addr)) return send(env, chat, L.solBad);
  const on = !!(u.step === 'sol' || u.net === 'solana');
  u.sw = addr;
  if (on){ u.net = 'solana'; }
  if (u.step === 'sol') delete u.step;
  await kvPut(env, kUser(chat), u);
  return send(env, chat, L.solSaved(addr, on));
}

async function onMessage(env, m){
  if (!m || !m.chat || typeof m.text !== 'string') return;
  const chat = String(m.chat.id);
  const lang = langOf(m.from && m.from.language_code);
  const L = txt(lang);
  const text = m.text.trim();
  if (m.chat.type !== 'private'){
    if (text.startsWith('/')) await send(env, chat, L.groups);
    return;
  }
  const cm = text.match(/^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  const cmd = cm ? cm[1].toLowerCase() : null;
  const arg = cm ? (cm[2] || '').trim() : '';
  const u = await kvGet(env, kUser(chat));

  if (cmd === 'start' && /^dn_/.test(arg)){
    /* Уведомления о донатах: кабинет автора дал код и ссылку
       t.me/бот?start=dn_<код>. Запоминаем на 15 минут, какой чат её
       открыл; привяжет кошелёк уже подписанное сохранение в кабинете. */
    const code = arg.slice(3);
    if (!TG_CODE.test(code)) return send(env, chat, lang === 'ru' ? 'Ссылка неполная. Откройте её из кабинета автора ещё раз.' : 'This link is incomplete. Open it again from the creator dashboard.');
    if (await overLimit(new Request(TG_HOOK_URL), env, 'tgdon', 10, 600, 'tg' + chat))
      return send(env, chat, lang === 'ru' ? 'Слишком часто. Попробуйте через несколько минут.' : 'Too many attempts. Try again in a few minutes.');
    await env.TILL.put(kTgPend(code), JSON.stringify({ c: chat, l: lang }), { expirationTtl: 900 });
    return send(env, chat, lang === 'ru'
      ? '🔔 Почти готово. Вернитесь в кабинет автора и нажмите <b>«Сохранить»</b> — после подписи сюда будут приходить донаты.\n\nОтключить: /donoff'
      : '🔔 Almost done. Go back to the creator dashboard and press <b>Save</b> — once you sign, donations will arrive here.\n\nTurn off: /donoff');
  }
  if (cmd === 'donoff'){
    let mine = [];
    try{ mine = JSON.parse(await env.TILL.get(kTgDon(chat)) || '[]'); } catch(e){}
    for (const k of mine) await env.TILL.delete('donalert:' + k);
    if (mine.length) await env.TILL.delete(kTgDon(chat));
    return send(env, chat, mine.length
      ? (lang === 'ru' ? '🔕 Уведомления о донатах отключены.' : '🔕 Donation notifications are off.')
      : (lang === 'ru' ? 'Уведомления о донатах и так не включены.' : 'Donation notifications were not on.'));
  }
  if (cmd === 'start'){
    /* Ссылка партнёра: t.me/бот?start=r_0x… — запоминаем, кто привёл. */
    const r = arg.match(/^r_(0x[0-9a-fA-F]{40})$/);
    if (r){
      const by = checksumAddress(r[1]);
      if (!(u && u.w && u.w.toLowerCase() === by.toLowerCase())){
        const nu = Object.assign({ list: [], ct: now() }, u || {}, { refBy: by });
        await kvPut(env, kUser(chat), nu);
        if (u && u.w){ await send(env, chat, L.helloBack(u.w), { reply_markup: appButtons(L, 'open') }); return refInvite(env, chat, by, L); }
        return send(env, chat, L.hello(m.from && m.from.first_name), { reply_markup: appButtons(L, 'get') });
      }
    }
    const a = arg.match(/0x[0-9a-fA-F]{40}/);
    if (a) return saveWallet(env, chat, u, a[0], L);
    if (arg === 'shopify') return shopifyCmd(env, chat, u, '', L, lang);
    if (arg === 'help' && u && u.w) return send(env, chat, fillBot(L.help, await botInfo(env)), { reply_markup: appButtons(L, 'get') });
    return send(env, chat, u && u.w ? L.helloBack(u.w) : L.hello(m.from && m.from.first_name), { reply_markup: appButtons(L, u && u.w ? 'open' : 'get') });
  }
  if (cmd === 'help') return send(env, chat, fillBot(L.help, await botInfo(env)), { reply_markup: appButtons(L, 'get') });
  if (cmd === 'wallet'){
    const a = arg.match(/^0x[0-9a-fA-F]{40}$/);
    if (a) return saveWallet(env, chat, u, a[0], L);
    return send(env, chat, u && u.w ? L.walletNow(u.w) : L.needWallet, u && u.w ? undefined : { reply_markup: appButtons(L, 'get') });
  }
  if (cmd === 'network' || cmd === 'net'){
    if (!u || !u.w) return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
    return send(env, chat, L.netAsk(userNet(u)), { reply_markup: netKeyboard(userNet(u), env) });
  }
  if (cmd === 'aptos'){
    if (!u || !u.w) return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
    if (!tgAptOn(env)) return send(env, chat, L.aptOff);
    if (!arg){ u.step = 'apt'; await kvPut(env, kUser(chat), u); return send(env, chat, L.aptAsk); }
    return saveAptAddress(env, chat, u, arg, L);
  }
  if (cmd === 'solana'){
    if (!u || !u.w) return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
    if (!arg){ u.step = 'sol'; await kvPut(env, kUser(chat), u); return send(env, chat, L.solAsk); }
    return saveSolAddress(env, chat, u, arg, L);
  }
  if (cmd === 'shopify_auto' || (cmd === 'shopify' && /^auto$/i.test(arg))) return shopifyAuto(env, chat, u, L, lang);
  if (cmd === 'shopify_off' || (cmd === 'shopify' && /^off$/i.test(arg))) return shopifyOff(env, chat, u, L, lang);
  if (cmd === 'shopify_new') return shopifyCmd(env, chat, u, 'new', L, lang);
  if (cmd === 'shopify') return shopifyCmd(env, chat, u, arg, L, lang);
  if (cmd === 'list') return listInvoices(env, chat, u, L, lang);
  if (cmd === 'stats') return stats(env, chat, u, L, lang);
  if (cmd === 'ref' || cmd === 'partner' || cmd === 'partners') return partnerCabinet(env, chat, u, L, lang);
  if (cmd === 'name'){
    if (!u || !u.w) return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
    if (!arg) return send(env, chat, L.nameAsk);
    const n = arg === '-' ? '' : cleanMemo(arg, 48);
    if (arg !== '-' && (!n || [...arg].length > 48)) return send(env, chat, L.nameBad);
    u.n = n; delete u.step;
    await kvPut(env, kUser(chat), u);
    return send(env, chat, L.nameSaved(n));
  }
  if (cmd) return send(env, chat, L.other);

  /* Адрес кошелька — целиком или внутри короткого сообщения. */
  const addr = text.length <= 120 && text.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);
  if (addr) return saveWallet(env, chat, u, addr[0], L);
  /* Адрес Aptos — 0x и до 64 знаков: длиннее адреса BNB Chain. */
  if (u && u.w && tgAptOn(env) && /^0x[0-9a-fA-F]{41,64}$/.test(text)) return saveAptAddress(env, chat, u, text, L);
  if (u && u.w && u.step === 'apt' && !parseAmount(text)) return send(env, chat, L.aptBad);
  if (/0x[0-9a-fA-F]{20,}/.test(text)) return send(env, chat, L.walletBad);
  /* Адрес Solana — когда мы его ждём или когда сообщение целиком похоже на него. */
  if (u && u.w && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return saveSolAddress(env, chat, u, text, L);
  if (u && u.w && u.step === 'sol' && !parseAmount(text)) return send(env, chat, L.solBad);

  const p = parseAmount(text);
  /* Ждём название магазина: всё, что не похоже на сумму, — это оно.
     «25» или «12,5 кофе» — это уже счёт, спрашивать название перестаём. */
  if (u && u.w && u.step === 'name' && !(p && !p.ambiguous)){
    const n = cleanMemo(text, 48);
    if (!n || [...text].length > 48) return send(env, chat, L.nameBad);
    u.n = n; delete u.step;
    await kvPut(env, kUser(chat), u);
    return send(env, chat, L.nameSaved(n) + '\n\n' + L.ready);
  }
  if (p && p.ambiguous) return send(env, chat, L.amountAmbiguous);
  if (!p) return u && u.w ? send(env, chat, L.amountBad) : send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
  if (!u || !u.w) return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') });
  return makeInvoice(env, chat, u, p, L, lang);
}

async function onCallback(env, q){
  if (!q || !q.id) return;
  const chat = String(q.message && q.message.chat && q.message.chat.id || (q.from && q.from.id) || '');
  const lang = langOf(q.from && q.from.language_code);
  const L = txt(lang);
  const answer = t => tgCall(env, 'answerCallbackQuery', { callback_query_id: q.id, text: t });
  const data = String(q.data || '');
  const nm = data.match(/^n:(bnb|eth|base|solana|aptos)$/);
  if (nm){
    const u = await kvGet(env, kUser(chat));
    if (!u || !u.w){ await answer(''); return send(env, chat, L.needWallet, { reply_markup: appButtons(L, 'get') }); }
    if (nm[1] === 'solana' && !okSolWallet(u.sw)){
      u.step = 'sol'; await kvPut(env, kUser(chat), u);
      await answer('');
      return send(env, chat, L.solAsk);
    }
    if (nm[1] === 'aptos' && !tgAptOn(env)){ await answer(''); return send(env, chat, L.aptOff); }
    if (nm[1] === 'aptos' && !isAptAddress(u.aw)){
      u.step = 'apt'; await kvPut(env, kUser(chat), u);
      await answer('');
      return send(env, chat, L.aptAsk);
    }
    u.net = nm[1]; await kvPut(env, kUser(chat), u);
    await answer(netName(nm[1]));
    return send(env, chat, L.netSaved(nm[1]));
  }
  if (data === 'skip'){
    const u = await kvGet(env, kUser(chat));
    if (u && u.step){ delete u.step; await kvPut(env, kUser(chat), u); }
    await answer('');
    return send(env, chat, L.skipped);
  }
  const m = data.match(/^([cr]):([0-9a-f]{40})$/);
  if (!m || !chat) return answer(L.stNotFound);
  if (await chatLimited(env, chat, 'chk', 20, 60)) return answer(L.tooMany);
  const u = await kvGet(env, kUser(chat));
  const h = (u && u.list || []).find(x => x.slice(2, 42) === m[2]);
  if (!h) return answer(L.stNotFound);
  if (m[1] === 'r'){
    const got = await readTgInvoice(env, h);
    if (!got || !u.w) return answer(L.stNotFound);
    await answer('');
    return makeInvoice(env, chat, u, { amount: got.rec.a, value: Number(got.rec.a), cur: got.rec.c, memo: got.rec.i || '' }, L, lang);
  }
  let res = null;
  try{ res = await checkTgInvoice(env, h, chat); } catch(e){ return answer(L.stNet); }
  if (!res) return answer(L.stNotFound);
  return answer(statusLine(L, res.st));
}

/* Встроенный режим: продавец в переписке с клиентом пишет «@бот 25 кофе» —
   в чат уходит счёт с кнопкой «Оплатить». Счёт в хранилище не пишем, пока
   ссылку не открыли: иначе каждая набранная буква тратила бы запись. */
async function onInline(env, q){
  if (!q || !q.id || !q.from) return;
  const lang = langOf(q.from.language_code);
  const L = txt(lang);
  const answer = (results, button) => tgCall(env, 'answerInlineQuery', Object.assign({ inline_query_id: q.id, results,
    cache_time: 0, is_personal: true }, button ? { button } : {}));
  const me = await botInfo(env);
  if (!me.inline){ try{ await kvPut(env, K_ME, Object.assign({}, me, { inline: true })); } catch(e){} }
  const u = await kvGet(env, kUser(String(q.from.id)));
  if (!u || !u.w) return answer([], { text: L.inlineNoWallet, start_parameter: 'inline' });
  const p = parseAmount(q.query);
  if (!p || p.ambiguous || !(p.value >= 0.1 && p.value <= 100000)) return answer([], { text: fillBot(L.inlineHelp, me), start_parameter: 'help' });
  const nonce = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  const net = netFor(env, u);
  const d = b64url(JSON.stringify({ u: String(q.from.id), a: p.amount, c: p.cur, i: p.memo, t: now(), l: lang, n: nonce, k: net }));
  const go = 'https://wallet.tavarov.com/api/tg/go?d=' + d + '&s=' + await linkSig(env, d);
  return answer([{ type: 'article', id: nonce, title: L.inlineTitle(p.amount, p.cur, p.memo), description: L.inlineDesc,
    thumbnail_url: ICON, input_message_content: { message_text: L.inlineMsg(p.amount, p.cur, p.memo, u.n), parse_mode: 'HTML',
      link_preview_options: { is_disabled: true } },
    reply_markup: { inline_keyboard: [[{ text: L.btnPay(p.amount, p.cur), url: go }], walletButtons(net, go)] } }]);
}

function page(title, text, status){
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(title) + '</title></head><body style="font-family:system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;color:#222">' +
    '<h2>Tavarov Pay</h2><p>' + esc(text) + '</p></body></html>';
  return new Response(html, { status: status || 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

/* Первое открытие ссылки «Оплатить» из встроенного режима: проверить
   подпись, завести счёт (номер выводится из ссылки — повторное открытие
   найдёт тот же) и отправить на страницу оплаты. */
async function go(request, env){
  const q = new URL(request.url).searchParams;
  const d = q.get('d') || '', s = q.get('s') || '';
  let o = null;
  const ok = d.length < 1500 && /^[0-9a-f]{32}$/.test(s) && safeEqual(s, await linkSig(env, d));
  if (ok){ try{ o = JSON.parse(unb64url(d)); } catch(e){} }
  const L0 = txt(o && o.l);
  if (!o || !/^\d{1,16}$/.test(String(o.u)) || !Number.isInteger(o.t)) return page('Tavarov Pay', L0.goBad, 400);
  const h = '0x' + await sha256hex('tg-inline:' + s + ':' + d);
  const got = await readTgInvoice(env, h);
  if (got) return Response.redirect(tgPayUrl(got.rec), 302);
  if (await overLimit(request, env, 'tggo', 60, 600)) return page('Tavarov Pay', 'Too many requests, try again in a few minutes.', 429);
  const u = await kvGet(env, kUser(String(o.u)));
  if (!u || !u.w) return page('Tavarov Pay', L0.goNoWallet, 404);
  const net = TG_NET_NAMES[o.k] ? o.k : 'bnb';
  const made = await createTgInvoice(env, { w: u.w, a: String(o.a), c: o.c === 'USDC' ? 'USDC' : 'USDT', i: cleanMemo(o.i, 64),
    n: u.n || '', tl: o.l, chat: String(o.u), h, ct: o.t, src: 'telegram-inline', net, sm: u.sw, am: u.aw });
  if (!made) return page('Tavarov Pay', L0.goBad, 400);
  rememberInvoice(u, h);
  try{ await kvPut(env, kUser(String(o.u)), u); } catch(e){ /* счёт уже есть — уведомление дойдёт и без списка */ }
  return Response.redirect(made.url, 302);
}

/* ===================== Shopify без приложения (16 декабря 2026) =====================

   Свой способ оплаты в форму Shopify пускает только одобренных платёжных
   партнёров, а приложение, которое отмечает заказ оплаченным в обход формы,
   в магазин приложений не пропустят. Поэтому так, как магазины принимают
   банковский перевод:
     1. продавец заводит в Shopify «ручной способ оплаты» «USDT / USDC»;
     2. в письмо «Заказ подтверждён» вставляет наш кусок кода — у покупателя
        в письме кнопка «Оплатить» с номером заказа и суммой;
     3. покупатель нажал — здесь заводится счёт (номер выводится из ссылки:
        второе нажатие найдёт тот же), оплата уходит прямо продавцу;
     4. бот пишет продавцу «Оплачено», и он сам жмёт в заказе «Отметить как
        оплаченный» — как при банковском переводе.

   Сумма приходит из ссылки, и покупатель может её поправить. Поэтому сумма
   и номер заказа стоят в «Оплачено» рядом: продавец сверяет их с заказом,
   прежде чем отметить оплату. Другая сумма — другой счёт, а не тот же.

   В ссылке нет ни номера чата, ни кошелька: только случайный номер
   магазина. /shopify new выдаёт новый, старый перестаёт работать. */
const kShop = sh => 'tg:shop:' + sh;
const SHOP_TTL = 7 * 24 * 3600;
export const SHOP_BASE = 'https://wallet.tavarov.com/api/tg/shop/';
const okShopId = v => /^[0-9a-f]{24}$/.test(v || '');
const hexRand = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');

export function shopSnippet(sh){
  return '{% comment %} Tavarov Pay: USDT / USDC {% endcomment %}\n' +
    '{% assign tavarov_pay = false %}\n' +
    '{% for t in transactions %}{% if t.gateway_display_name contains \'USDT\' or t.gateway contains \'usdt\' %}{% assign tavarov_pay = true %}{% endif %}{% endfor %}\n' +
    '{% if tavarov_pay and financial_status != \'paid\' %}\n' +
    '<table role="presentation" width="100%" style="margin:24px 0"><tr><td align="center">\n' +
    '<a href="' + SHOP_BASE + sh + '?o={{ order_name | url_encode }}&amp;t={{ total_price }}&amp;c={{ currency }}" ' +
    'style="display:inline-block;background:#4B1FE8;color:#ffffff;font-weight:bold;font-size:16px;padding:14px 26px;border-radius:10px;text-decoration:none">' +
    'Pay {{ total_price | money }} in USDT / USDC</a>\n' +
    '<p style="color:#777777;font-size:13px;margin:10px 0 0">Any crypto wallet: MetaMask, Trust Wallet, OKX, Phantom and others.</p>\n' +
    '</td></tr></table>\n' +
    '{% endif %}';
}

const SHOP_TXT = {
  ru: {
    steps: (n) => '🛍 <b>Оплата в USDT и USDC для Shopify</b> — без приложения, минут за 10.\n\n' +
      '<b>1.</b> Shopify → <b>Settings → Payments → Manual payment methods → Create custom payment method</b>.\n' +
      'Название: <code>USDT / USDC (crypto)</code> — слово USDT в названии обязательно.\n' +
      'Additional details: <code>After you place the order, we will email you a link to pay in USDT or USDC from any crypto wallet.</code>\n\n' +
      '<b>2.</b> <b>Settings → Notifications → Customer notifications → Order confirmation → Edit code</b>. Найдите <code>{{ email_body }}</code> (поиск: Ctrl+F или ⌘F) и сразу после строки с ним вставьте код из следующего сообщения. Если такой строки нет — вставьте сразу после <code>&lt;body&gt;</code>. Нажмите <b>Save</b>.\n\n' +
      '<b>3.</b> Сделайте пробный заказ на 1–2 доллара, выберите «USDT / USDC» и оплатите по кнопке из письма. Сюда придёт «Оплачено».\n\n' +
      '<b>4.</b> Дальше так: пришло «Оплачено» — сверьте номер заказа и сумму и в заказе нажмите <b>Collect payment → Mark as paid</b>.\n\n' +
      '⚡️ <b>Чтобы заказы отмечались оплаченными сами</b> — /shopify_auto (ещё минут 10, один раз).\n\n' +
      'Деньги приходят на ваш кошелёк в той сети, что выбрана в /network. Цены не в долларах (EUR, GBP…) пересчитываются в доллары по текущему курсу (с округлением вверх до цента), оплата — в USDT или USDC.' +
      (n ? '' : '\n\nНазвание магазина на странице оплаты: /name') +
      '\nСсылка из кода утекла или больше не нужна — /shopify_new (старая перестанет работать).\nПодробно: tavarov.com/en/shopify',
    renewed: '🔁 Выдана новая ссылка. Старая больше не работает — замените код в письме Shopify на этот:',
  },
  en: {
    steps: (n) => '🛍 <b>USDT and USDC payments for Shopify</b> — no app, about 10 minutes.\n\n' +
      '<b>1.</b> Shopify → <b>Settings → Payments → Manual payment methods → Create custom payment method</b>.\n' +
      'Name: <code>USDT / USDC (crypto)</code> — the word USDT must be in the name.\n' +
      'Additional details: <code>After you place the order, we will email you a link to pay in USDT or USDC from any crypto wallet.</code>\n\n' +
      '<b>2.</b> <b>Settings → Notifications → Customer notifications → Order confirmation → Edit code</b>. Find <code>{{ email_body }}</code> (Ctrl+F or ⌘F) and paste the code from the next message right after that line. If there is no such line, paste it right after <code>&lt;body&gt;</code>. Press <b>Save</b>.\n\n' +
      '<b>3.</b> Place a $1–2 test order, choose "USDT / USDC" and pay with the button in the email. You will get "Paid" here.\n\n' +
      '<b>4.</b> From then on: when "Paid" arrives, check the order number and amount, then open the order and press <b>Collect payment → Mark as paid</b>.\n\n' +
      '⚡️ <b>To have orders marked as paid automatically</b>: /shopify_auto (about 10 more minutes, once).\n\n' +
      'The money goes to your wallet on the network set in /network. Prices in other currencies (EUR, GBP…) are converted to US dollars at the current daily rate (rounded up to the cent); the customer pays in USDT or USDC.' +
      (n ? '' : '\n\nShop name on the payment page: /name') +
      '\nIf the link leaked or you no longer need it: /shopify_new (the old one stops working).\nDetails: tavarov.com/en/shopify',
    renewed: '🔁 New link issued. The old one no longer works — replace the code in your Shopify email with this one:',
  }
};

async function ensureShop(env, chat, u, lang, api){
  const l = lang === 'ru' ? 'ru' : 'en';
  if (!u.sh){
    u.sh = hexRand(12);
    const m = { c: chat, l, ct: now() };
    if (api) m.api = api;
    await kvPut(env, kShop(u.sh), m);
    await kvPut(env, kUser(chat), u);
    return m;
  }
  /* Язык уведомлений — тот, на котором продавец говорит с ботом сейчас. */
  const m = (await kvGet(env, kShop(u.sh))) || { c: chat, l, ct: now() };
  if (m.l !== l){ m.l = l; await kvPut(env, kShop(u.sh), m); }
  return m;
}

/* Подключение магазина: ссылка на страницу с полями живёт 30 минут и
   подписана ботом — подключить чужой магазин к чужому чату по ней нельзя. */
const CONNECT_TTL = 1800;
async function connectLink(env, sh, lang){
  const d = sh + '.' + (now() + CONNECT_TTL);
  return 'https://wallet.tavarov.com/shopify-connect#k=' + d + '.' + await linkSig(env, 'shop-connect:' + d) + '&lang=' + (lang === 'ru' ? 'ru' : 'en');
}
async function shopifyAuto(env, chat, u, L, lang){
  if (!u || !u.w) return send(env, chat, L.needWallet + (lang === 'ru' ? '\n\nПотом снова отправьте /shopify_auto.' : '\n\nThen send /shopify_auto again.'), { reply_markup: appButtons(L, 'get') });
  if (await chatLimited(env, chat, 'shopify', 10, 3600))
    return send(env, chat, lang === 'ru' ? 'Слишком часто. Попробуйте через час.' : 'Too many attempts. Try again in an hour.');
  const m = await ensureShop(env, chat, u, lang, null);
  const url = await connectLink(env, u.sh, lang);
  const ru = lang === 'ru';
  const on = m.api && m.api.shop;
  const text = on
    ? (ru ? '⚡️ Магазин <b>' + esc(m.api.name || m.api.shop) + '</b> подключён: оплаченные заказы отмечаются в Shopify сами.\n\nПодключить другой магазин или новые ключи — по кнопке (ссылка работает 30 минут). Отключить: /shopify_off'
          : '⚡️ Shop <b>' + esc(m.api.name || m.api.shop) + '</b> is connected: paid orders are marked in Shopify automatically.\n\nTo connect another shop or new keys, use the button (the link works for 30 minutes). Disconnect: /shopify_off')
    : (ru ? '⚡️ <b>Заказы будут отмечаться оплаченными сами.</b>\n\nВ Shopify нужно один раз создать маленькое приложение для своего магазина и вставить два ключа на нашей странице — там всё по шагам, минут 10. Доступ — только к заказам: найти заказ и отметить оплату.\n\nСначала сделайте /shopify, если ещё не делали. Ссылка работает 30 минут.'
          : '⚡️ <b>Orders will be marked as paid automatically.</b>\n\nIn Shopify you create a small app for your own shop once and paste two keys on our page — step by step, about 10 minutes. Access is to orders only: find the order and mark it paid.\n\nDo /shopify first if you have not yet. The link works for 30 minutes.');
  return send(env, chat, text, { reply_markup: { inline_keyboard: [[{ text: on ? (ru ? 'Подключить заново' : 'Reconnect') : (ru ? 'Подключить магазин' : 'Connect my shop'), url }]] } });
}
async function shopifyOff(env, chat, u, L, lang){
  const ru = lang === 'ru';
  const m = u && u.sh ? await kvGet(env, kShop(u.sh)) : null;
  if (!m || !m.api) return send(env, chat, ru ? 'Магазин и так не подключён. Кнопка в письме работает, заказы отмечаются вручную.' : 'No shop is connected. The email button works; orders are marked by hand.');
  delete m.api;
  await kvPut(env, kShop(u.sh), m);
  return send(env, chat, ru ? '🔌 Магазин отключён, ключи удалены. Кнопка в письме работает как раньше, заказы отмечайте вручную. Удалите и приложение «Tavarov Pay» в Shopify: dev.shopify.com → Apps.'
                            : '🔌 Shop disconnected, keys deleted. The email button keeps working; mark orders by hand. Also delete the "Tavarov Pay" app in Shopify: dev.shopify.com → Apps.');
}

const CONNECT_ERR = {
  link: 'link', shop: 'shop', creds: 'creds', org: 'org', scopes: 'scopes', network: 'network'
};
/* Страница подключения прислала ключи. */
async function shopConnect(request, env, sh){
  if (await overLimit(request, env, 'tgshopc', 10, 600)) return json({ ok: false, code: 'busy' }, 429);
  let b = null;
  try{ const t = await request.text(); if (t.length > 4096) throw 0; b = JSON.parse(t); } catch(e){ return json({ ok: false, code: 'bad' }, 400); }
  const k = String(b && b.k || '').split('.');
  if (k.length !== 3 || k[0] !== sh || !okShopId(sh) || !/^\d{9,11}$/.test(k[1]) || !/^[0-9a-f]{32}$/.test(k[2]) ||
      !safeEqual(k[2], await linkSig(env, 'shop-connect:' + k[0] + '.' + k[1])) || parseInt(k[1], 10) < now())
    return json({ ok: false, code: 'link' }, 403);
  const m = await kvGet(env, kShop(sh));
  if (!m) return json({ ok: false, code: 'link' }, 403);
  const shop = normShop(b.shop);
  const cid = String(b.cid || '').trim(), secret = String(b.secret || '').trim();
  if (!shop) return json({ ok: false, code: 'shop_format' }, 400);
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(cid) || !/^[A-Za-z0-9_-]{16,120}$/.test(secret) || cid === secret) return json({ ok: false, code: 'creds_format' }, 400);
  const api = { shop, cid, secret };
  const t = await shopToken(env, api, true);
  if (!t.ok) return json({ ok: false, code: CONNECT_ERR[t.why] || 'other', missing: t.missing || [], detail: t.why }, 400);
  const nm = await shopName(env, api);
  if (!nm.ok) return json({ ok: false, code: CONNECT_ERR[nm.why] || 'other', detail: nm.why }, 400);
  m.api = { shop, cid, enc: await sealSecret(env, secret), name: cleanMemo(nm.name, 64), ct: now() };
  await kvPut(env, kShop(sh), m);
  const ru = m.l === 'ru';
  try{
    await send(env, String(m.c), ru
      ? '✅ Магазин <b>' + esc(m.api.name || shop) + '</b> подключён. Теперь оплаченные заказы отмечаются в Shopify сами, а в «Оплачено» я напишу, что заказ отмечен.\n\nСделайте пробный заказ на 1–2 доллара, чтобы увидеть это. Отключить: /shopify_off'
      : '✅ Shop <b>' + esc(m.api.name || shop) + '</b> is connected. Paid orders are now marked in Shopify automatically, and the "Paid" message will say so.\n\nPlace a $1–2 test order to see it. Disconnect: /shopify_off');
  } catch(e){}
  return json({ ok: true, name: m.api.name || shop, shop });
}

async function shopifyCmd(env, chat, u, arg, L, lang){
  if (!u || !u.w) return send(env, chat, L.needWallet + (lang === 'ru' ? '\n\nПотом снова отправьте /shopify — пришлю инструкцию и код.' : '\n\nThen send /shopify again and I will send the steps and the code.'), { reply_markup: appButtons(L, 'get') });
  const S = SHOP_TXT[lang === 'ru' ? 'ru' : 'en'];
  const renew = /^(new|новая|новый)$/i.test(arg);
  if (await chatLimited(env, chat, 'shopify', 10, 3600))
    return send(env, chat, lang === 'ru' ? 'Слишком часто. Попробуйте через час.' : 'Too many attempts. Try again in an hour.');
  let keep = null;
  if (renew && u.sh){
    /* Новая ссылка — подключение к магазину (если было) переезжает к ней:
       утекла ссылка, а не ключ магазина. */
    const old = await kvGet(env, kShop(u.sh));
    keep = old && old.api ? old.api : null;
    await env.TILL.delete(kShop(u.sh)); delete u.sh;
  }
  await ensureShop(env, chat, u, lang, keep);
  if (renew) await send(env, chat, S.renewed);
  else await send(env, chat, S.steps(u.n));
  return send(env, chat, '<pre>' + esc(shopSnippet(u.sh)) + '</pre>');
}

/* Курс к доллару: два источника (оба на курсах центробанков), час в кэше
   дата-центра. Нет ответа — нет счёта: угадывать курс нельзя. */
const FX_SOURCES = [
  cur => ['https://api.frankfurter.app/latest?from=' + cur + '&to=USD', j => j && j.rates && j.rates.USD],
  cur => ['https://open.er-api.com/v6/latest/' + cur, j => j && j.result === 'success' && j.rates && j.rates.USD]
];
export async function fxRate(cur){
  const cache = typeof caches !== 'undefined' && caches.default;
  const key = new Request('https://wallet.tavarov.com/__fx/' + cur);
  if (cache){ try{ const hit = await cache.match(key); if (hit){ const r = parseFloat(await hit.text()); if (r > 0) return r; } } catch(e){} }
  for (const src of FX_SOURCES){
    const [url, pick] = src(cur);
    try{
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) continue;
      const r = Number(pick(await res.json()));
      if (!(r > 1e-6 && r < 1e4)) continue;
      if (cache){ try{ await cache.put(key, new Response(String(r), { headers: { 'cache-control': 'max-age=3600' } })); } catch(e){} }
      return r;
    } catch(e){}
  }
  return null;
}

const SHOP_PAGE = {
  bad: 'This payment link is incomplete. Please contact the shop.',
  gone: 'This payment link is no longer active. Please contact the shop.',
  fx: 'We could not get the exchange rate right now. Please try again in a minute.',
  range: 'This amount cannot be paid with USDT or USDC here. Please contact the shop.',
  busy: 'Too many requests, please try again in a few minutes.',
  paid: 'This order is already paid. Thank you!',
  cancelled: 'This order was cancelled. Please contact the shop.'
};
const cents2 = n => (Math.floor(n / 100)) + '.' + String(n % 100).padStart(2, '0');

/* Покупатель нажал кнопку в письме Shopify. */
async function shop(request, env, sh){
  const q = new URL(request.url).searchParams;
  const order = cleanMemo(q.get('o') || '', 32);
  const t = q.get('t') || '', cur = String(q.get('c') || '').trim().toUpperCase();
  if (!okShopId(sh) || !order || !/^\d{1,11}$/.test(t) || !/^[A-Z]{3}$/.test(cur)) return page('Tavarov Pay', SHOP_PAGE.bad, 400);
  const h = '0x' + await sha256hex('tg-shop:' + sh + ':' + order + ':' + t + ':' + cur);
  const got = await readTgInvoice(env, h);
  if (got) return Response.redirect(tgPayUrl(got.rec), 302);
  if (await overLimit(request, env, 'tgshop', 30, 600)) return page('Tavarov Pay', SHOP_PAGE.busy, 429);
  const m = await kvGet(env, kShop(sh));
  if (!m || !/^\d{1,16}$/.test(String(m.c))) return page('Tavarov Pay', SHOP_PAGE.gone, 404);
  const u = await kvGet(env, kUser(String(m.c)));
  if (!u || !u.w || u.sh !== sh) return page('Tavarov Pay', SHOP_PAGE.gone, 404);
  /* Магазин подключён — сумму и валюту берём из самого заказа, а не из
     ссылки: поправить их в ссылке тогда бесполезно. Shopify не ответил —
     берём из ссылки, а сверка перед отметкой «оплачен» всё равно будет. */
  let T = t, C = cur, oid = '';
  if (m.api){
    let f = null;
    try{ f = await findOrder(env, m.api, order); } catch(e){}
    if (f && f.ok){
      const o = f.order;
      if (o.displayFinancialStatus === 'PAID') return page('Tavarov Pay', SHOP_PAGE.paid, 200);
      if (o.cancelledAt) return page('Tavarov Pay', SHOP_PAGE.cancelled, 400);
      const out = outstanding(o)[0];
      if (out){
        if (out.t <= 0) return page('Tavarov Pay', SHOP_PAGE.paid, 200);
        T = String(out.t); C = out.c; oid = o.id;
      }
    }
  }
  let hh = h;
  if (T !== t || C !== cur){
    hh = '0x' + await sha256hex('tg-shop:' + sh + ':' + order + ':' + T + ':' + C);
    const again = await readTgInvoice(env, hh);
    if (again) return Response.redirect(tgPayUrl(again.rec), 302);
  }
  const cents = parseInt(T, 10);
  const curX = C;
  let usd = cents;
  if (curX !== 'USD'){
    const r = await fxRate(curX);
    if (!r) return page('Tavarov Pay', SHOP_PAGE.fx, 503);
    /* Вверх до цента: недоплата из-за округления продавцу не нужна. */
    usd = Math.ceil(cents * r - 1e-7);
  }
  if (!(usd >= 50 && usd <= 10000000)) return page('Tavarov Pay', SHOP_PAGE.range, 400);
  const memo = 'Shopify ' + order + (curX !== 'USD' ? ' · ' + cents2(cents) + ' ' + curX : '');
  const net = netFor(env, u);
  const made = await createTgInvoice(env, { w: u.w, a: cents2(usd), c: 'USDT', i: cleanMemo(memo, 64), n: u.n || '',
    tl: m.l === 'ru' ? 'ru' : 'en', pl: '', chat: String(m.c), h: hh, src: 'shopify', net, sm: u.sw, am: u.aw, ttl: SHOP_TTL,
    md: Object.assign({ sh, o: order, t: cents, c: curX }, oid ? { oid } : {}) });
  if (!made) return page('Tavarov Pay', SHOP_PAGE.bad, 400);
  rememberInvoice(u, hh);
  try{ await kvPut(env, kUser(String(m.c)), u); } catch(e){ /* счёт уже есть — уведомление дойдёт и без списка */ }
  return Response.redirect(made.url, 302);
}

/* Команды и описание бота — на двух языках. */
async function setup(env){
  const me = await tgCall(env, 'getMe', {});
  if (!me.ok) return { ok: false, step: 'getMe', code: me.code, error: me.desc || 'token rejected' };
  const hook = await tgCall(env, 'setWebhook', { url: TG_HOOK_URL, secret_token: await hookSecret(env),
    allowed_updates: ['message', 'callback_query', 'inline_query'], max_connections: 20 });
  const cmds = {
    ru: [{ command: 'start', description: 'Начать' }, { command: 'list', description: 'Последние счета' },
         { command: 'stats', description: 'Сколько оплатили' },
         { command: 'network', description: 'Сеть счетов: BNB, Ethereum, Base, Solana, Aptos' },
         { command: 'ref', description: 'Партнёрская программа: 20% нашей комиссии' },
         { command: 'shopify', description: 'Оплата USDT в магазине Shopify' },
         { command: 'shopify_auto', description: 'Shopify: заказы отмечаются оплаченными сами' },
         { command: 'wallet', description: 'Кошелёк для оплат' }, { command: 'name', description: 'Название на странице оплаты' },
         { command: 'help', description: 'Как пользоваться' }],
    en: [{ command: 'start', description: 'Start' }, { command: 'list', description: 'Recent invoices' },
         { command: 'stats', description: 'How much was paid' },
         { command: 'network', description: 'Invoice network: BNB, Ethereum, Base, Solana, Aptos' },
         { command: 'ref', description: 'Partner program: 20% of our fee' },
         { command: 'shopify', description: 'USDT payments in a Shopify store' },
         { command: 'shopify_auto', description: 'Shopify: mark orders paid automatically' },
         { command: 'wallet', description: 'Wallet for payments' }, { command: 'name', description: 'Name on the payment page' },
         { command: 'help', description: 'How it works' }]
  };
  await tgCall(env, 'setMyCommands', { commands: cmds.en });
  await tgCall(env, 'setMyCommands', { commands: cmds.ru, language_code: 'ru' });
  await tgCall(env, 'setMyShortDescription', { short_description: 'Invoices in USDT & USDC. Money goes straight to your wallet, 1% fee. tavarov.com' });
  await tgCall(env, 'setMyShortDescription', { short_description: 'Счета в USDT и USDC. Деньги сразу на ваш кошелёк, комиссия 1%. tavarov.com', language_code: 'ru' });
  await tgCall(env, 'setMyDescription', { description: 'Send an amount — get a payment link and a QR code. Your customer pays in USDT or USDC from any wallet, the money lands in your wallet right away, and I tell you "Paid". 1% fee, no subscription.' });
  await tgCall(env, 'setMyDescription', { description: 'Напишите сумму — получите ссылку и QR-код для оплаты. Покупатель платит в USDT или USDC с любого кошелька, деньги сразу приходят на ваш кошелёк, а я пишу «Оплачено». Комиссия 1%, без абонплаты.', language_code: 'ru' });
  const username = me.result && me.result.username;
  const inline = !!(me.result && me.result.supports_inline_queries);
  try{ await kvPut(env, K_ME, { username, id: me.result && me.result.id, inline }); } catch(e){}
  return { ok: hook.ok, bot: username ? '@' + username : null, link: username ? 'https://t.me/' + username : null,
           webhook: hook.ok ? 'set' : (hook.desc || 'failed'), inline };
}

export async function handle(request, env, waitUntil){
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/tg\/?/, '').split('/').filter(Boolean);
  const method = request.method;
  if (!env || !env.TILL) return json({ error: 'no storage' }, 503);

  if (!parts.length && method === 'GET'){
    const me = await kvGet(env, K_ME);
    return json({ bot: me && me.username ? '@' + me.username : null, link: me && me.username ? 'https://t.me/' + me.username : null });
  }
  if (parts[0] === 'go' && !parts[1] && method === 'GET'){
    if (!hasBot(env)) return page('Tavarov Pay', 'Not found', 404);
    try{ return await go(request, env); }
    catch(e){ console.log('tg go error', e && e.stack || e); return page('Tavarov Pay', 'Something went wrong, try again.', 500); }
  }
  if (parts[0] === 'shop' && parts[1] && parts[2] === 'connect' && !parts[3] && method === 'POST'){
    if (!hasBot(env)) return json({ ok: false, code: 'other' }, 404);
    try{ return await shopConnect(request, env, parts[1]); }
    catch(e){ console.log('tg shop connect error', e && e.stack || e); return json({ ok: false, code: 'other' }, 500); }
  }
  if (parts[0] === 'shop' && parts[1] && !parts[2] && method === 'GET'){
    if (!hasBot(env)) return page('Tavarov Pay', 'Not found', 404);
    try{ return await shop(request, env, parts[1]); }
    catch(e){ console.log('tg shop error', e && e.stack || e); return page('Tavarov Pay', 'Something went wrong, try again.', 500); }
  }
  if (parts[0] === 'setup' && !parts[1] && method === 'POST'){
    if (!hasBot(env)) return json({ ok: false, error: 'TG_BOT_TOKEN is not set on this deployment' }, 503);
    if (await overLimit(request, env, 'tgsetup', 5, 600)) return json({ ok: false, error: 'too many requests' }, 429);
    return json(await setup(env));
  }
  if (!parts.length && method === 'POST'){
    if (!hasBot(env)) return json({ error: 'not found' }, 404);
    const got = request.headers.get('x-telegram-bot-api-secret-token') || '';
    if (!safeEqual(got, await hookSecret(env))) return json({ error: 'not found' }, 404);
    let upd = null;
    try{
      const t = await request.text();
      if (t.length > 65536) return json({ ok: true });
      upd = JSON.parse(t);
    } catch(e){ return json({ ok: true }); }
    /* Отвечаем Telegram «200» всегда: иначе он повторит то же сообщение, и
       продавец получит второй счёт на ту же сумму. */
    try{
      if (upd.message) await onMessage(env, upd.message);
      else if (upd.callback_query) await onCallback(env, upd.callback_query);
      else if (upd.inline_query) await onInline(env, upd.inline_query);
    } catch(e){
      console.log('tg error', e && e.stack || e);
      try{
        const chat = upd.message && upd.message.chat && upd.message.chat.id;
        if (chat) await send(env, String(chat), txt(langOf(upd.message.from && upd.message.from.language_code)).off);
      } catch(e2){}
    }
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

export const onRequest = ctx => handle(ctx.request, ctx.env, p => ctx.waitUntil(p));
