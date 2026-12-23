/* Донаты: сообщения к оплатам.

   ЗАЧЕМ. Деньги доната идут через тот же контракт оплаты, что и покупка:
   зритель → блогер, 1% в казну, всё видно в сети. Но в операцию нельзя
   положить текст — а «спасибо за стрим» и ник и есть смысл доната.
   Поэтому текст лежит здесь, рядом с номером счёта операции.

   ГЛАВНОЕ ПРАВИЛО. Сообщение показывается блогеру ТОЛЬКО если по его номеру
   счёта в контракте записана настоящая оплата именно этому блогеру. Пока
   оплаты нет, сообщение лежит в «ожидании» два часа и потом исчезает само.
   Значит, написать блогеру гадость бесплатно нельзя: каждое видимое
   сообщение стоило отправителю денег, а блогеру их принесло.

   ЧТО ХРАНИТСЯ И СКОЛЬКО:
     ожидание  — ник, текст, номер счёта; 2 часа;
     донат     — то же плюс сумма, валюта и адрес плательщика из контракта;
                 180 дней. Сумма и плательщик и так публичны в блокчейне.
   Ничего о зрителе сверх того, что он сам написал, здесь нет.

   KV тот же, что у кассы (TILL); ключи начинаются с don. */

const NETS = {
  bnb:        { rpcs: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.binance.org',
                       'https://bsc-dataseed1.bnbchain.org'],
                pays: ['0x1Fc681FA250A17e66B57B7150F2EeD4e71D1Ca35',    // v3
                       '0xCa4FE6e5dF7159910b2165Acfa9BB8b19810D65c'],   // v2
                tokens: { USDT: { a:'0x55d398326f99059fF775485246999027B3197955', d:18 },
                          USDC: { a:'0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', d:18 },
                          TVR:  { a:'0x8Baa77344Fc122967902651D0C3193cdF4c48503', d:18 } },
                blockSec: 0.45, logStep: 5000, goalStep: 4700, confirm: 12, depth: 9500 },
  bnbTestnet: { rpcs: ['https://bsc-testnet-rpc.publicnode.com'],
                pays: ['0x3A3Ba9776ea9c48AE6C69Ae6153d9bBc892ed6e6'],
                tokens: { USDT: { a:'0xb4ac75E8CF7c768FFd9fAfeAF1bF77B48209524e', d:6  },
                          TVR:  { a:'0x74536e79b374CCFa0123035B28f7a3b7333f323a', d:18 } },
                blockSec: 0.45, logStep: 5000, goalStep: 4700, confirm: 12, depth: 9500 },
  /* Ethereum и Base — тот же контракт оплаты (v3), выпущен 1 октября 2026.
     Доллары там с шестью знаками. На Base только USDC: USDT там нет. */
  eth:        { rpcs: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
                pays: ['0x5046399643c387d93e1467bad3fd7edf3fb459da'],
                tokens: { USDT: { a:'0xdAC17F958D2ee523a2206206994597C13D831ec7', d:6 },
                          USDC: { a:'0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', d:6 } },
                blockSec: 12, logStep: 5000, goalStep: 5000, confirm: 3, depth: 9500 },
  base:       { rpcs: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'],
                pays: ['0x5046399643c387d93e1467bad3fd7edf3fb459da'],
                tokens: { USDC: { a:'0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', d:6 } },
                blockSec: 0.2, logStep: 9000, goalStep: 45000, confirm: 60, depth: 400000 },
  /* Solana — без контракта: одна операция переводит 99% автору и 1% в
     казну, а номер счёта лежит в ней меткой (reference). Проверка — в
     functions/api/_sol.js, той же, что у страницы оплаты. */
  solana:        { sol: true }
};
const isSol = net => !!(NETS[net] && NETS[net].sol);
/* Адрес как ключ: в EVM регистр букв ничего не значит, в Solana (base58)
   — значит всё. Приводить base58 к строчным нельзя: два разных кошелька
   могли бы стать одним ключом. */
const ak = (net, to) => isSol(net) ? String(to) : String(to).toLowerCase();
function okTo(net, v){
  if (!isSol(net)) return okAddr(v);
  /* Только настоящий кошелёк (точка на кривой): у адреса программы нет
     ключа, донаты на него было бы некому забрать. */
  if (!SOL.isAddress(v)) return false;
  try{ return SOL.isOnCurve(SOL.b58dec(v, 32)); } catch(e){ return false; }
}
function parseNet(v){ return Object.prototype.hasOwnProperty.call(NETS, v) ? v : 'bnb'; }

const PENDING_TTL = 2 * 3600;
const DONE_TTL    = 180 * 86400;
const MAX_BODY    = 2048;
const MAX_MSG     = 200;
const MAX_NICK    = 32;
const SALE_OF = '0x38d56afe';

const okAddr = v => /^0x[0-9a-fA-F]{40}$/.test(v || '');
const okHash = v => /^0x[0-9a-fA-F]{64}$/.test(v || '');
/* Тот же запрет, что у кассы: управляющие, невидимые, разворот текста. Плюс
   переносы строк — сообщение однострочное, иначе на экране стрима им можно
   нарисовать что угодно. */
const BAD_CHARS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;
const okText = (v, max) => typeof v === 'string' && [...v].length <= max && !BAD_CHARS.test(v);

const json = (o, code) => new Response(JSON.stringify(o), {
  status: code || 200,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

function netConfig(net, env){
  const base = NETS[net];
  const e = env || {};
  if (base.sol){
    const sn = SOLNETS[net], tokens = {};
    for (const k of Object.keys(sn.tokens)) tokens[k] = { a: sn.tokens[k].mint, d: sn.tokens[k].d };
    return { sol: true, net, env, tokens, treasury: sn.treasury, feeBps: sn.feeBps };
  }
  return {
    rpcs: e.TAVAROV_RPC ? [e.TAVAROV_RPC] : base.rpcs,
    pays: e.TAVAROV_PAY ? [e.TAVAROV_PAY] : base.pays,
    tokens: base.tokens,
    blockSec: base.blockSec, logStep: base.logStep, goalStep: base.goalStep, confirm: base.confirm, depth: base.depth
  };
}

async function rpc(urls, method, params){
  let last = null;
  for (const url of urls){
    try{
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      if (!r.ok){ last = 'node answered ' + r.status; continue; }
      const d = await r.json();
      if (d.error){ last = d.error.message || 'node error'; continue; }
      if (d.result !== undefined && d.result !== null) return d.result;
    } catch(e){ last = String(e && e.message || e); }
  }
  throw new Error(last || 'no node answered');
}

import { recordVerified } from './_admin-events.js';
import * as store from './_payment-store.js';
import { solBinding, partnerAtaFor } from './_solref.js';
import { messageHash, recoverAddress } from './_crypto.js';
import { overLimit, tooMany } from './_limit.js';
import { readBoundedBody } from './_bounded-body.js';
import { tgCall, esc } from './_tg.js';
import { SOL, SOLNETS, solRpc, solRefSigs, solTxBatches } from './_sol.js';

const PAID_TOPIC = '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861';
const hexN = n => '0x' + Math.max(0, n).toString(16);
const padA = a => '0x' + '0'.repeat(24) + a.toLowerCase().replace(/^0x/, '');

/* Контракт тестовой сети — первой версии: saleOf в нём нет, он отказывает.
   Там оплату ищем в журнале: событие Paid несёт номер счёта, продавца,
   плательщика, монету и сумму. Ищем только ПОСЛЕ того, как сообщение
   легло сюда (since), — так и в журнале соблюдается главное правило:
   сначала сообщение, потом оплата. Чужой старый донат без сообщения
   этим путём не присвоить. */
async function paidFromLog(cfg, hub, h, to, since){
  const latest = parseInt(await rpc(cfg.rpcs, 'eth_blockNumber', []), 16);
  const step = cfg.logStep || 5000;
  const back = Math.min(step * 4, Math.ceil((Math.floor(Date.now() / 1000) - since + 60) / (cfg.blockSec || 0.45)) + 50);
  const from = Math.max(0, latest - back);
  for (let hi = latest; hi >= from; hi -= step){
    const lo = Math.max(from, hi - step + 1);
    const logs = await rpc(cfg.rpcs, 'eth_getLogs', [{ address: hub, fromBlock: hexN(lo), toBlock: hexN(hi),
      topics: [PAID_TOPIC, padA(to)] }]);
    for (const l of (logs || [])){
      const d = String(l.data || '').replace(/^0x/, '');
      if (('0x' + d.slice(192, 256)).toLowerCase() !== h.toLowerCase()) continue;
      const amount = BigInt('0x' + d.slice(0, 64)) + BigInt('0x' + d.slice(64, 128));
      if (amount === 0n) continue;
      return { amount, buyer: '0x' + l.topics[2].slice(-40), refunded: 0n, token: '0x' + l.topics[3].slice(-40) };
    }
  }
  return null;
}

/* Solana: операции с меткой счёта, где этому автору пришли USDC или USDT,
   а в казну — её 1%. Сумма доната — всё, что заплатил зритель (автору плюс
   комиссия), как и в контракте других сетей. Узел молчит — ошибка, а не
   «не оплачено». */
async function solPaid(cfg, h, to){
  const reference = SOL.refFromInvoice(h);
  const owner = SOL.b58dec(to, 32), treasury = SOL.b58dec(cfg.treasury, 32);
  const sigs = await solRefSigs(cfg.net, reference, cfg.env);
  for await (const [s, tx] of solTxBatches(cfg.net, sigs, cfg.env)){
    if (!tx) continue;
    for (const k of Object.keys(cfg.tokens)){
      const mint = cfg.tokens[k].a;
      const mb = SOL.b58dec(mint, 32);
      const merchantAta = SOL.b58enc(await SOL.ata(owner, mb));
      const treasuryAta = SOL.b58enc(await SOL.ata(treasury, mb));
      /* Сначала узнаём, сколько пришло автору, потом проверяем, что 1% в
         казну тоже есть: для этого «счёт» — это ровно уплаченная сумма. */
      let partnerAta = null;
      try{ const b = await solBinding(cfg.env, to); if (b) partnerAta = await partnerAtaFor(b, mint); } catch(e){ partnerAta = null; }
      const probe = SOL.checkPayment(tx, { reference, mint, merchantAta, treasuryAta, partnerAta, units: 1n, feeBps: 0 });
      if (!probe.ok) continue;
      const toM = BigInt(probe.toMerchant), toT = BigInt(probe.fee);
      if (toM === 0n) continue;
      /* Сумма доната — то, что пришло автору, плюс положенный с этого 1%
         (а не всё, что ушло в казну: один перевод в казну мог быть общим на
         несколько переводов). И 1% должен быть со всех переводов операции. */
      const bps = BigInt(cfg.feeBps);
      const feeOwn = (toM * bps + (10000n - bps) - 1n) / (10000n - bps);
      const total = toM + feeOwn;
      if (SOL.split(total, cfg.feeBps).fee > toT) continue;
      const all = BigInt(probe.toAll || probe.toMerchant);
      if (toT * (10000n - bps) + BigInt(probe.transfersAll || 1) * 10000n < all * bps) continue;
      await recordVerified(cfg.env,cfg.net,h,{paid:true,tx:s.signature,paidAt:tx.blockTime || s.blockTime});
      return { amount: total, buyer: probe.payer || '', refunded: 0n, token: mint };
    }
  }
  return null;
}

/* Оплата по номеру счёта — в любом из контрактов оплаты, но только этому
   блогеру. Чужая оплата с тем же номером не в счёт. */
async function paidSale(cfg, h, to, since){
  if (cfg.sol) return solPaid(cfg, h, to);
  let silent = 0;
  for (const hub of cfg.pays){
    let raw = null;
    try{ raw = await rpc(cfg.rpcs, 'eth_call', [{ to: hub, data: SALE_OF + h.slice(2) }, 'latest']); }
    catch(e){
      if (/revert/i.test(String(e && e.message))){
        try{
          const s = await paidFromLog(cfg, hub, h, to, since || Math.floor(Date.now() / 1000));
          if (s) return s;
          continue;
        } catch(err){ silent++; continue; }
      }
      silent++; continue;
    }
    const d = String(raw || '').replace(/^0x/, '');
    if (d.length < 64 * 5) continue;
    const w = n => d.slice(n * 64, (n + 1) * 64);
    const merchant = '0x' + w(0).slice(24);
    const amount = BigInt('0x' + w(1));
    const buyer = '0x' + w(2).slice(24);
    const refunded = BigInt('0x' + w(3));
    const token = '0x' + w(4).slice(24);
    if (merchant.toLowerCase() !== to.toLowerCase() || amount === 0n) continue;
    return { amount, buyer, refunded, token };
  }
  /* «Не знаю» — не то же самое, что «не оплачено». Если хоть один контракт
     не ответил, решать нельзя: вызывающий получит ошибку. */
  if (silent) throw new Error('network is not answering');
  return null;
}

function fmtUnits(units, dec){
  const s = BigInt(units).toString().padStart(dec + 1, '0');
  return (s.slice(0, s.length - dec) + '.' + s.slice(s.length - dec)).replace(/\.?0+$/, '') || '0';
}
function tokenOf(cfg, addr){
  for (const k of Object.keys(cfg.tokens))
    if (cfg.tokens[k].a.toLowerCase() === String(addr).toLowerCase()) return { sym: k, d: cfg.tokens[k].d };
  return null;
}

const pKey = (net, to, h) => 'donp:' + net + ':' + ak(net, to) + ':' + h.toLowerCase();
const hKey = h => 'donh:' + h.toLowerCase();
/* Список донатов автора — одним значением. Раньше список собирался
   перебором ключей (list), а перебор на бесплатном KV — тысяча в сутки на
   всех: пятьсот запросов с чужими адресами, и лента донатов лежит до
   полуночи. Одно чтение ключа таких ограничений почти не знает. */
const iKey = (net, to) => 'donidx:' + net + ':' + ak(net, to);
const INDEX_MAX = 500;
async function readIndex(env, net, to){
  const key = iKey(net,to);
  const db = await store.database(env);
  const recent = await db.prepare('SELECT meta FROM pay_donations WHERE recipient=? AND stamp>=? ORDER BY stamp DESC LIMIT ?')
    .bind(key,Date.now()-DONE_TTL*1000,INDEX_MAX).all();
  const entries = recent.results.map(row=>JSON.parse(row.meta));
  const raw = await env.TILL.get(key);
  const seen = new Set(entries.map(e=>e.h.toLowerCase()));
  if (raw) try{
    for (const m of JSON.parse(raw)){
      if (!seen.has(m.h.toLowerCase()) && m.ts >= Date.now()-DONE_TTL*1000) entries.push(m);
    }
  }catch { /* corrupt legacy index must not hide new donations */ }
  return entries.sort((a,b)=>b.ts-a.ts).slice(0,INDEX_MAX);
}
// One durable feed row and one notification per confirmed donation.
// No message text or recipient credentials are duplicated in the job.
async function addToIndex(env, net, to, meta){
  const db = await store.database(env);
  const key = iKey(net,to), h = meta.h.toLowerCase();
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO pay_jobs(kind,id,due,payload) SELECT 'alert',?,?,? WHERE NOT EXISTS (SELECT 1 FROM pay_donations WHERE recipient=? AND h=?)")
      .bind(h,Math.floor(Date.now()/1000),JSON.stringify({net,to}),key,h),
    db.prepare('INSERT OR IGNORE INTO pay_donations(recipient,h,stamp,meta) VALUES(?,?,?,?)')
      .bind(key,h,meta.ts,JSON.stringify(meta))
  ]);
}
async function sendAlerts(env,now){
  return store.runJobs(env,'alert',now,8,async job=>{
    const {net,to} = job.payload;
    const db = await store.database(env);
    const row = await db.prepare('SELECT meta FROM pay_donations WHERE recipient=? AND h=?').bind(iKey(net,to),job.id).first();
    if (!row) return null;
    const result = await notifyDonation(env,net,to,JSON.parse(row.meta));
    if (!result || result.ok || [400,403].includes(result.code)) return null;
    if (job.tries >= 8){ console.error('Donation notification retries exhausted'); return null; }
    return now+Math.min(3600,60*2**(job.tries-1));
  });
}
/* Сообщение на экран стрима — только за настоящие деньги: USDT или USDC и
   не меньше 10 центов. Иначе любой выпустит свою пустую монету, «заплатит»
   ею миллион единиц за копейки комиссии и выведет на чужой стрим что
   угодно. */
const DONATE_TOKENS = ['USDT', 'USDC'];
const MIN_CENTS = 10;

async function promote(env, cfg, net, to, entry){
  const sale = await paidSale(cfg, entry.h, to, entry.ts || Math.floor(Date.now() / 1000) - PENDING_TTL);
  if (!sale || sale.refunded > 0n) return null;
  const tk = tokenOf(cfg, sale.token);
  if (!tk || !DONATE_TOKENS.includes(tk.sym)) return null;
  if (sale.amount / (10n ** BigInt(Math.max(0, tk.d - 2))) < BigInt(MIN_CENTS)) return null;
  const ts = Date.now();
  const meta = { h: entry.h, n: entry.n, m: entry.m, ts,
                 a: sale.amount.toString(), t: ak(net, sale.token), p: ak(net, sale.buyer),
                 s: tk ? tk.sym : '', d: tk ? tk.d : 18 };
  /* И под номером счёта — чтобы экран стрима находил донат одним чтением,
     без перебора списка (перебор на бесплатном тарифе — тысяча в сутки на
     всех, а экран спрашивает часто). */
  await addToIndex(env, net, to, meta);
  await env.TILL.put(hKey(entry.h), JSON.stringify(Object.assign({ to: ak(net, to), net }, meta)), { expirationTtl: DONE_TTL });
  await env.TILL.delete(pKey(net, to, entry.h));
  try{ await sendAlerts(env,Math.floor(Date.now()/1000)); } catch{ /* retried by cron */ }
  return meta;
}
/* Подтвердить донат по номеру счёта, если он ещё ждёт. Зовут таймер API
   (раз в минуту, по журналу контракта) и страница оплаты сразу после
   «Оплачено» — чтобы донат не пропал, если автор в эти два часа не
   открывал ни приложение, ни экран OBS. */
export async function promoteByHash(env, net, to, h){
  if (!env || !env.TILL || !Object.prototype.hasOwnProperty.call(NETS, net) || !okTo(net, to) || !okHash(h)) return null;
  if ((await env.TILL.get(hKey(h))) !== '1') return null;
  const raw = await env.TILL.get(pKey(net, to, h));
  let e = null; try{ e = raw ? JSON.parse(raw) : null; } catch(x){}
  if (!e || !okHash(e.h)) return null;
  return promote(env, netConfig(net, env), net, to, e);
}
const view = m => ({ h: m.h, nick: m.n || '', msg: m.m || '', ts: m.ts,
                     amount: fmtUnits(m.a || '0', Number(m.d) || 18), cur: m.s || '', payer: m.p || '' });


/* ---------- Solana: подпись и очередь ---------- */
async function edVerify(addr, sigB58, text){
  if (typeof sigB58 !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sigB58)) throw new Error('format');
  const sig = SOL.b58dec(sigB58, 64);
  if (sig.length !== 64) throw new Error('format');
  const raw = SOL.b58dec(addr, 32), data = new TextEncoder().encode(text);
  /* Стандартное имя алгоритма; старые Workers знали его как NODE-ED25519. */
  try{
    const key = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, data);
  } catch(e){
    const alg = { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' };
    const key = await crypto.subtle.importKey('raw', raw, alg, false, ['verify']);
    return crypto.subtle.verify(alg, key, sig, data);
  }
}

// Import the previous KV queue in bounded chunks, then retire it.
export async function promoteSolDonations(env){
  if (!env?.TILL) return null;
  const now = Math.floor(Date.now()/1000);
  const old = JSON.parse(await env.TILL.get('donsolq') || '[]');
  if (old.length){
    for (const e of old.slice(0,8)) await store.schedule(env,'don',e.h,now,e);
    await env.TILL.put('donsolq',JSON.stringify(old.slice(8)),{expirationTtl:PENDING_TTL+600});
  }
  const alerts = await sendAlerts(env,now);
  if (Math.floor(now/60)%60 === 0) await store.cleanup(env,now,DONE_TTL);
  let promoted = 0;
  const result = await store.runJobs(env,'don',now,8,async ({payload:e})=>{
    if (now-e.ts>=PENDING_TTL) return null;
    const flag = await env.TILL.get(hKey(e.h));
    if (!flag) return now+60;
    if (flag !== '1') return null;
    if (await promoteByHash(env,e.net,e.to,e.h)){ promoted++; return null; }
    return now+60;
  });
  return { ...result, promoted, alerts };
}

/* ===================== страница автора =====================
   Приветствие и цель сбора. Пишет их только сам автор: запрос подписан
   ключом его кошелька (подпись сообщения, денег не двигает). Проверка
   подписи — на двух разных узлах сети, как у кассы.

   Сколько собрано на цель, считаем не из наших записей, а из журнала
   контракта оплаты: все оплаты этому кошельку в долларах (USDT, USDC) с
   того блока, когда цель поставлена. Так число нельзя ни подкрутить, ни
   сбить двумя одновременными запросами: любой пересчёт из сети даёт то же
   самое. Храним только «до какого блока досчитали» и сумму на тот блок. */
const kProf = (net, to) => 'donprof:' + net + ':' + ak(net, to);
export const TG_CODE = /^[A-Za-z0-9_-]{20,32}$/;
export const kTgPend = code => 'tgpend:' + code;
export const kTgDon = chat => 'tgdon:' + chat;
export const kAlert = (net, to) => 'donalert:' + net + ':' + ak(net, to);
const NET_TITLE = { bnb: 'BNB Chain', eth: 'Ethereum', base: 'Base', solana: 'Solana' };
export async function notifyDonation(env, net, to, meta){
  if (!env.TG_BOT_TOKEN) return;
  let a = null;
  try{ a = JSON.parse(await env.TILL.get(kAlert(net, to)) || 'null'); } catch(e){}
  if (!a || !a.c) return;
  const ru = a.l === 'ru';
  const amount = fmtUnits(meta.a || '0', Number(meta.d) || 18);
  const lines = [(ru ? '💜 <b>Донат ' : '💜 <b>Donation ') + esc(amount) + ' ' + esc(meta.s) + '</b> · ' + (NET_TITLE[net] || net)];
  if (meta.n) lines.push((ru ? 'От: ' : 'From: ') + '<b>' + esc(meta.n) + '</b>');
  if (meta.m) lines.push('«' + esc(meta.m) + '»');
  return tgCall(env, 'sendMessage', { chat_id: a.c, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true });
}
const MAX_GREETING = 200, MAX_GOAL_TITLE = 48;
const CONFIRM_BLOCKS = 12;
const GOAL_STEP = 4700;            // сколько блоков журнала спрашиваем за раз
const GOAL_MAX_STEPS = 6;          // и сколько раз за один запрос

export function profileText(o){
  return ['Tavarov donation page',
          'wallet: ' + ak(o.net, o.to),
          'network: ' + o.net,
          'greeting: ' + (o.greeting || ''),
          'goal: ' + (o.goal || ''),
          'target: ' + (o.target || ''),
          'restart: ' + (o.restart ? 'yes' : 'no'),
          'time: ' + o.ts].concat(o.telegram ? ['telegram: ' + o.telegram] : []).join('\n');
}
const centsStr = c => { const n = Math.max(0, Math.round(Number(c) || 0)); return (n / 100).toFixed(2).replace(/\.?0+$/, ''); };
function toCents(m){
  if (m.s !== 'USDT' && m.s !== 'USDC') return null;
  const d = Number(m.d) || 18;
  try{ return Number(BigInt(m.a || '0') / (10n ** BigInt(Math.max(0, d - 2)))); } catch(e){ return null; }
}
function parseTarget(v){
  const s = String(v || '').trim().replace(',', '.');
  if (!s) return 0;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(parseFloat(s) * 100);
  return c >= 100 && c <= 100000000 ? c : null;        // от 1 $ до миллиона
}
async function readProfile(env, net, to){
  const v = await env.TILL.get(kProf(net, to));
  if (!v) return null;
  try{ return JSON.parse(v); } catch(e){ return null; }
}
async function recoverByQuorum(urls, hash, sig){
  const answers = [];
  for (const u of urls){
    try{ answers.push(await recoverAddress((m, p) => rpc([u], m, p), hash, sig)); } catch(e){}
    if (answers.length >= 2) break;
  }
  if (!answers.length) throw new Error('no node answered');
  if (urls.length >= 2 && answers.length < 2) throw new Error('only one node answered');
  if (answers.some(a => a !== answers[0])) return null;
  return answers[0];
}

async function saveProfile(env, net, b){
  const to = String(b.to || '');
  if (!okTo(net, to)) return json({ error: 'bad address' }, 400);
  const greeting = b.greeting === undefined ? '' : b.greeting;
  const goal = b.goal === undefined ? '' : b.goal;
  if (!okText(greeting, MAX_GREETING)) return json({ error: 'greeting: up to 200 characters, one line' }, 400);
  if (!okText(goal, MAX_GOAL_TITLE)) return json({ error: 'goal: up to 48 characters, one line' }, 400);
  const target = parseTarget(b.target);
  if (target === null) return json({ error: 'target: a sum from 1 to 1000000 dollars' }, 400);
  if (!!goal.trim() !== target > 0) return json({ error: 'a goal needs both a title and a sum' }, 400);
  const ts = Number(b.ts);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(ts) || Math.abs(now - ts) > 300) return json({ error: 'the signature is too old, sign again' }, 400);
  const telegram = b.telegram === undefined ? '' : b.telegram;
  if (typeof telegram !== 'string' || (telegram && !TG_CODE.test(telegram))) return json({ error: 'bad telegram code' }, 400);
  const text = profileText({ to, net, greeting, goal, target: b.target === undefined ? '' : String(b.target), restart: !!b.restart, ts, telegram });
  if (isSol(net)){
    /* Solana: подпись ed25519 ключом кошелька (base58, 64 байта) — как
       «подписать сообщение» в Phantom. Проверяем здесь, сеть не нужна. */
    let good = false;
    try{ good = await edVerify(to, b.sig, text); }
    catch(e){ return json({ error: 'bad signature format' }, 400); }
    if (!good) return json({ error: 'this page was not signed by its owner' }, 403);
  } else {
    if (typeof b.sig !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(b.sig)) return json({ error: 'bad signature format' }, 400);
    let signer = null;
    try{ signer = await recoverByQuorum(netConfig('bnb', env).rpcs, messageHash(text), b.sig); }
    catch(e){ return json({ error: 'could not check the signature right now, try again' }, 503); }
    if (!signer || signer !== to.toLowerCase()) return json({ error: 'this page was not signed by its owner' }, 403);
  }

  const old = (await readProfile(env, net, to)) || {};
  /* Старую подпись второй раз не принимаем: иначе подсмотренный запрос
     можно было бы отправить снова и вернуть прежний текст. */
  if (old.u && ts <= old.u) return json({ error: 'this change is older than the saved one' }, 409);

  const p = { g: greeting.trim(), u: ts };
  if (target > 0){
    const same = old.goal && old.goal.t === goal.trim() && old.goal.c === target && !b.restart;
    if (same) p.goal = old.goal;
    else {
      const cfg = netConfig(net, env);
      let start = 0;
      if (!cfg.sol){
        try{ start = Math.max(0, parseInt(await rpc(cfg.rpcs, 'eth_blockNumber', []), 16) - cfg.confirm); }
        catch(e){ return json({ error: 'network is not answering, try again' }, 503); }
      }
      p.goal = { t: goal.trim(), c: target, s: now, b: start, x: start, r: 0 };
    }
  }
  /* Уведомления в Telegram (1.11.2026). Код автор получил в кабинете,
     открыл им бота — бот записал, какой чат его открыл. Код стоит в
     подписанном тексте, поэтому привязать чужой кошелёк к своему чату
     нельзя: подписать может только владелец кошелька. */
  let tgOn = false;
  if (telegram){
    let pend = null;
    try{ pend = JSON.parse(await env.TILL.get(kTgPend(telegram)) || 'null'); } catch(e){}
    if (!pend || !/^-?\d{1,20}$/.test(String(pend.c))) return json({ error: 'open the Telegram bot link again, the code has expired', code: 'telegram_expired' }, 410);
    await env.TILL.put(kAlert(net, to), JSON.stringify({ c: String(pend.c), l: pend.l === 'ru' ? 'ru' : 'en' }));
    let mine = [];
    try{ mine = JSON.parse(await env.TILL.get(kTgDon(pend.c)) || '[]'); } catch(e){}
    const key = net + ':' + ak(net, to);
    if (!mine.includes(key)){ mine.push(key); await env.TILL.put(kTgDon(pend.c), JSON.stringify(mine.slice(-20))); }
    tgOn = true;
  }
  await env.TILL.put(kProf(net, to), JSON.stringify(p));
  return json({ ok: true, telegram: tgOn || undefined, profile: { greeting: p.g, goal: p.goal ? { title: p.goal.t, target: centsStr(p.goal.c), raised: centsStr(p.goal.r), since: p.goal.s } : null } });
}

/* Сумма подтверждённых донатов автору с указанного времени, в центах. */
async function tipsSince(env, net, to, since){
  let r = 0;
  for (const m of await readIndex(env, net, to)){
    if (!m || m.ts < since * 1000) continue;
    const c = toCents(m);
    if (c !== null) r += c;
  }
  return r;
}
/* Досчитать цель по журналу контракта от последнего посчитанного блока.
   Запись — только если нашлись новые оплаты или отставание стало большим:
   бесплатный KV — тысяча записей в сутки на всё сразу. */
async function refreshGoal(env, cfg, net, to, p){
  const g = p.goal;
  /* Solana: журнала контракта нет — считаем подтверждённые донаты этому
     автору с момента, когда цель поставлена. Каждый из них проверен в сети
     (см. solPaid), так что и это число не подкрутить. Записей не нужно. */
  if (cfg.sol){ g.r = await tipsSince(env, net, to, g.s); return; }
  const latest = parseInt(await rpc(cfg.rpcs, 'eth_blockNumber', []), 16);
  const safe = latest - (cfg.confirm || CONFIRM_BLOCKS);
  const origX = g.x, depth = cfg.depth || 9500;
  /* Бесплатные узлы BNB Chain и Ethereum отдают журнал только за последние
     10 000 блоков (в BNB это час с небольшим; замерено 23.12.2026). Если
     страницу не открывали дольше, старый курсор уже не прочитать никогда:
     раньше цель на этом застывала. Читаем то, что узел ещё даёт, а
     пропущенное ниже добираем по подтверждённым донатам. */
  if (safe - g.x > depth) g.x = safe - depth;
  let from = g.x + 1, added = 0, steps = 0;
  const stable = {};
  for (const k of ['USDT', 'USDC']) if (cfg.tokens[k]) stable[cfg.tokens[k].a.toLowerCase()] = cfg.tokens[k].d;
  const gstep = cfg.goalStep || GOAL_STEP;
  while (from <= safe && steps < GOAL_MAX_STEPS){
    const to2 = Math.min(safe, from + gstep - 1);
    const logs = await rpc(cfg.rpcs, 'eth_getLogs', [{ address: cfg.pays[0], fromBlock: hexN(from), toBlock: hexN(to2),
      topics: [PAID_TOPIC, padA(to)] }]);
    for (const l of (logs || [])){
      const tok = ('0x' + String(l.topics[3]).slice(-40)).toLowerCase();
      if (!(tok in stable)) continue;
      const d = String(l.data || '').replace(/^0x/, '');
      const units = BigInt('0x' + d.slice(0, 64)) + BigInt('0x' + d.slice(64, 128));
      added += Number(units / (10n ** BigInt(Math.max(0, stable[tok] - 2))));
    }
    g.x = to2; from = to2 + 1; steps++;
  }
  if (added > 0) g.r += added;
  /* Подтверждённые донаты — часть тех же оплат, поэтому это нижняя граница:
     добрать по ней пропуск можно, посчитать лишнее — нет. */
  const tips = await tipsSince(env, net, to, g.s).catch(() => 0);
  if (tips > g.r){ g.r = tips; added = tips; }
  if (added > 0 || g.x - origX >= Math.min(gstep * 2.5, depth)){
    const cur = await readProfile(env, net, to);
    /* Пока считали, автор мог поменять цель — тогда наш пересчёт уже ни к чему. */
    if (cur && cur.goal && cur.goal.s === g.s && cur.goal.b === g.b && (cur.goal.x || 0) < g.x){
      cur.goal.x = g.x; cur.goal.r = g.r;
      await env.TILL.put(kProf(net, to), JSON.stringify(cur));
    }
  }
}

async function onPost({ request, env }){
  if (!env || !env.TILL) return json({ error: 'storage is not configured' }, 503);
  const input = await readBoundedBody(request, MAX_BODY);
  if (input.tooBig) return json({ error: 'too large' }, 413);
  if (input.bad) return json({ error: 'bad body' }, 400);
  let b; try{ b = JSON.parse(input.text); } catch(e){ return json({ error: 'bad json' }, 400); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ error: 'bad json' }, 400);

  const net = parseNet(b.net);
  if (b.action === 'profile'){
    if (await overLimit(request, env, 'donprof', 10, 600)) return tooMany();
    return saveProfile(env, net, b);
  }
  if (await overLimit(request, env, 'donpost', 20, 600)) return tooMany();
  /* Номер доната выдаёт сервер: страница присылает случайное число, номер —
     его хэш. Раньше страница присылала сам номер, и чужой человек мог
     привязать свой текст к чужой покупке у кассы (номер счёта кассы виден
     всем) — после оплаты текст выходил на стрим (аудит 7.10.2026). */
  const nonce = String(b.nonce || '').toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(nonce)) return json({ error: 'bad nonce' }, 400);
  const h = await donationId(nonce);
  const to = String(b.to || '');
  const nick = b.nick === undefined ? '' : b.nick, msg = b.msg === undefined ? '' : b.msg;
  if (!okTo(net, to)) return json({ error: 'bad address' }, 400);
  if (!okHash(h))  return json({ error: 'bad invoice id' }, 400);
  if (!okText(nick, MAX_NICK)) return json({ error: 'bad nick' }, 400);
  if (!okText(msg, MAX_MSG))   return json({ error: 'bad message' }, 400);

  /* Один счёт — одно сообщение. Иначе к чужой оплате можно было бы
     дописать своё. */
  if (await env.TILL.get(hKey(h))) return json({ error: 'message for this invoice already exists' }, 409);

  /* И сообщение — только ДО оплаты. Номер счёта оплаченного доната виден
     всем в сети; разреши мы писать после — любой прочитал бы номер чужого
     доната без сообщения и приписал бы к нему свой текст от чужого имени.
     Наша страница всегда отправляет текст до того, как человек платит. */
  let already = null;
  try{ already = await paidSale(netConfig(net, env), h, to); }
  catch(e){ return json({ error: 'network is not answering, try again' }, 503); }
  if (already) return json({ error: 'this invoice is already paid, a message can only come before payment' }, 409);

  await env.TILL.put(hKey(h), '1', { expirationTtl: DONE_TTL });
  const entry = { h, n: nick.trim(), m: msg.trim(), ts: Math.floor(Date.now() / 1000) };
  await env.TILL.put(pKey(net, to, h), JSON.stringify(entry), { expirationTtl: PENDING_TTL, metadata: entry });
  /* В Solana нет журнала контракта, по которому таймер находит оплаты, —
     поэтому кладём счёт в короткую очередь, её таймер и проверяет. */
  if (isSol(net)){
    await store.schedule(env,'don',h.toLowerCase(),entry.ts,{net,to,h:h.toLowerCase(),ts:entry.ts});
  }
  return json({ ok: true, h });
}

/* Номер доната из случайного числа страницы. Подобрать число под чужой
   номер нельзя — это обратить SHA-256. */
async function donationId(nonce){
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tavarov-donate:' + nonce)));
  return '0x' + Array.from(d).map(x => x.toString(16).padStart(2, '0')).join('');
}

async function onGet({ request, env }){
  if (!env || !env.TILL) return json({ error: 'storage is not configured' }, 503);
  const url = new URL(request.url);
  const net = parseNet(url.searchParams.get('net'));
  const to = url.searchParams.get('to') || '';
  if (!okTo(net, to)) return json({ error: 'bad address' }, 400);
  const cfg = netConfig(net, env);

  /* Solana, экран OBS: адреса долларовых счетов автора. По ним экран сам
     видит в сети новые поступления и только тогда спрашивает нас. */
  if (cfg.sol && url.searchParams.get('atas') === '1'){
    const owner = SOL.b58dec(to, 32), atas = {};
    for (const k of Object.keys(cfg.tokens)) atas[k] = SOL.b58enc(await SOL.ata(owner, SOL.b58dec(cfg.tokens[k].a, 32)));
    return json({ atas });
  }
  /* Solana, экран OBS увидел поступление: проверяем ждущие донаты этого
     автора и отдаём подтверждённые после since (мс). */
  if (cfg.sol && url.searchParams.get('recent') === '1'){
    if (await overLimit(request, env, 'donrecent', 40, 60)) return tooMany();
    const db = await store.database(env);
    const waiting = await db.prepare("SELECT id FROM pay_jobs WHERE kind='don' AND json_extract(payload,'$.to')=? AND json_extract(payload,'$.net')=? ORDER BY due LIMIT 5").bind(to,net).all();
    for (const e of waiting.results) try{ await promoteByHash(env,net,to,e.id); }catch{ /* cron retries */ }
    const since = Number(url.searchParams.get('since')) || (Date.now() - 600000);
    const items = [];
    for (const m of await readIndex(env, net, to)){
      if (!m || m.ts < since) break;
      items.push(view(m));
      if (items.length >= 20) break;
    }
    return json({ items });
  }

  /* Один донат по номеру счёта — так спрашивает экран стрима (alert.html):
     он сам видит оплату в сети и за текстом приходит сюда. Без перебора
     списков: одно-два чтения. */
  const one = url.searchParams.get('h');
  if (one !== null){
    if (!okHash(one)) return json({ error: 'bad invoice id' }, 400);
    /* Здесь бывают запись в KV и запросы к узлам — без счётчика их можно жечь
       перебором номеров (аудит 7.10.2026). Экран стрима спрашивает редко. */
    if (await overLimit(request, env, 'donone', 120, 60)) return tooMany();
    const v = await env.TILL.get(hKey(one));
    if (!v) return json({ item: null });
    if (v !== '1'){
      let m = null; try{ m = JSON.parse(v); } catch(e){}
      if (!m || m.to !== ak(net, to) || m.net !== net) return json({ item: null });
      return json({ item: view(m) });
    }
    const raw = await env.TILL.get(pKey(net, to, one));
    let e = null; try{ e = raw ? JSON.parse(raw) : null; } catch(x){}
    if (!e || !okHash(e.h)) return json({ item: null });
    try{
      const m = await promote(env, cfg, net, to, e);
      return json(m ? { item: view(m) } : { item: null, pending: true });
    } catch(x){ return json({ item: null, pending: true }); }
  }

  /* Страница автора: приветствие и цель сбора. Её читают зрители на
     странице доната и экран OBS — часто, поэтому никаких перечислений:
     одно чтение и, если в сети появились новые оплаты, одна запись. */
  if (url.searchParams.get('profile') === '1'){
    if (await overLimit(request, env, 'donprofget', 120, 60)) return tooMany();
    const p = await readProfile(env, net, to);
    let goal = null;
    if (p && p.goal){
      try{ await refreshGoal(env, cfg, net, to, p); } catch(e){ /* сеть молчит — отдадим сохранённое */ }
      goal = { title: p.goal.t, target: centsStr(p.goal.c), raised: centsStr(p.goal.r), since: p.goal.s };
    }
    return json({ profile: { greeting: (p && p.g) || '', goal, telegram: !!(await env.TILL.get(kAlert(net, to))) } });
  }

  /* Итоги для автора: суммы по часам за 30 дней. Спрашивает только
     приложение автора, поэтому здесь можно и перечислить записи. */
  if (url.searchParams.get('stats') === '1'){
    if (await overLimit(request, env, 'donlist', 60, 60)) return tooMany();
    const since = Date.now() - 30 * 86400 * 1000;
    const hours = {}, seenS = new Set();
    let count = 0;
    for (const m of await readIndex(env, net, to)){
      if (!m || m.ts < since) continue;
      const hh = String(m.h).toLowerCase();
      if (seenS.has(hh)) continue;
      seenS.add(hh);
      const c = toCents(m);
      if (c === null) continue;
      const hr = Math.floor(m.ts / 3600000);
      hours[hr] = (hours[hr] || 0) + c;
      count++;
    }
    return json({ stats: { hours, count } });
  }

  /* Ожидания здесь больше не перебираем: их подтверждают таймер API (раз в
     минуту по журналу контракта), страница оплаты сразу после «Оплачено» и
     экран стрима. */
  const lim = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
  /* Живая стена (www/wall.html, 13.10.2026): одну стену смотрят десятки
     людей разом, и каждый спрашивает список раз в 15 секунд. Без кэша это
     десятки чтений KV в минуту на одну стену — бесплатные сто тысяч в сутки
     кончились бы за вечер. Поэтому список держим в кэше дата-центра
     10 секунд: сколько бы зрителей ни было, KV читается не чаще раза в 10 с.
     Список публичный (то же видно в сети), поэтому кэш общий для всех. */
  const ck = (typeof caches !== 'undefined' && caches.default)
    ? new Request(url.origin + '/__donlist/' + net + '/' + encodeURIComponent(ak(net, to)) + '/' + lim) : null;
  if (ck){
    try{ const hit = await caches.default.match(ck); if (hit) return json(JSON.parse(await hit.text())); } catch(e){}
  }
  if (await overLimit(request, env, 'donlist', 60, 60)) return tooMany();
  const items = [], seenH = new Set();
  for (const m of await readIndex(env, net, to)){
    if (items.length >= lim) break;
    if (!m) continue;
    /* Один донат могли подтвердить два запроса разом (экран стрима и
       страница оплаты) — в списке он всё равно один. */
    if (seenH.has(String(m.h).toLowerCase())) continue;
    seenH.add(String(m.h).toLowerCase());
    items.push(view(m));
  }
  if (ck){
    try{ await caches.default.put(ck, new Response(JSON.stringify({ items }), { headers: { 'cache-control': 'max-age=10' } })); } catch(e){}
  }
  return json({ items });
}

const APP_ORIGINS = ['https://localhost', 'capacitor://localhost', 'https://creator.tavarov.com'];
function cors(request, res){
  const o = request.headers.get('origin');
  if (o && APP_ORIGINS.includes(o)){
    res.headers.set('access-control-allow-origin', o);
    res.headers.set('vary', 'origin');
  }
  return res;
}

export const onRequestGet  = async ctx => cors(ctx.request, await onGet(ctx));
export const onRequestPost = async ctx => cors(ctx.request, await onPost(ctx));
export const onRequestOptions = ctx => cors(ctx.request, new Response(null, { status: 204, headers: {
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600'
} }));

/* Один раз после выкладки: перенести донаты, записанные до списка одним
   значением (по ключу на донат), в списки авторов. Зовёт таймер API; после
   успеха ставит отметку и больше не перебирает ничего. */
export async function migrateDonIndex(env){
  if (!env || !env.TILL) return null;
  if (await env.TILL.get('donidx:migrated')) return null;
  const groups = {};
  let cursor, pages = 0;
  do{
    const res = await env.TILL.list({ prefix: 'don:', limit: 1000, cursor });
    for (const k of (res.keys || [])){
      const m = k.metadata; if (!m || !m.h) continue;
      const p = k.name.split(':');                     // don:net:to:rts:h
      if (p.length < 5 || !NETS[p[1]] || NETS[p[1]].sol || !okAddr(p[2])) continue;
      (groups[p[1] + ':' + p[2]] = groups[p[1] + ':' + p[2]] || []).push(m);
    }
    cursor = res.list_complete ? null : res.cursor;
  } while (cursor && ++pages < 20);
  let n = 0;
  for (const g of Object.keys(groups)){
    const [net, to] = g.split(':');
    const have = await readIndex(env, net, to);
    const seen = new Set(have.map(m => String(m.h).toLowerCase()));
    const all = have.concat(groups[g].filter(m => !seen.has(String(m.h).toLowerCase())));
    all.sort((a, b) => b.ts - a.ts);
    await env.TILL.put(iKey(net, to), JSON.stringify(all.slice(0, INDEX_MAX)), { expirationTtl: DONE_TTL });
    n++;
  }
  await env.TILL.put('donidx:migrated', String(Date.now()));
  return { authors: n };
}
