export function statsStart(env) {
  const start = Date.parse(env.ADMIN_STATS_START || '');
  return Number.isFinite(start) ? Math.floor(start / 1000) : null;
}

export async function writeStat(env, kind, id, merchant = null, time = Math.floor(Date.now() / 1000)) {
  const start = statsStart(env);
  if (!env.ADMIN_STATS || start === null || time < start) return;
  await env.ADMIN_STATS.prepare(
    'INSERT OR IGNORE INTO admin_events (id, kind, merchant, occurred) VALUES (?, ?, ?, ?)'
  ).bind(id, kind, merchant, time).run();
}

async function merchantId(env, address) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.ADMIN_STATS_SALT),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const data = await crypto.subtle.sign('HMAC', key, encoder.encode(address.toLowerCase()));
  return Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, '0')).join('');
}

/* Кому платят. У магазина, подключённого только с адресом Solana или Aptos,
   адреса EVM нет (в счёте — нули): без этого все они слились бы в одного. */
const payee = invoice => (/^0x0{40}$/.test(invoice.w || '0x' + '0'.repeat(40)) ? invoice.sm || invoice.am : invoice.w) || '';

export async function recordInvoiceStat(env, invoice, stage) {
  if (!env.ADMIN_STATS || !env.ADMIN_STATS_SALT || statsStart(env) === null) return;
  if (invoice.mode !== 'live' && invoice.mode !== 'test') return;
  if (invoice.ct < statsStart(env)) return;
  try {
    const merchant = await merchantId(env, payee(invoice));
    const kind = stage + '_' + invoice.mode;
    await writeStat(env, kind, kind + ':' + invoice.h, merchant, stage === 'invoice' ? invoice.ct : undefined);
  } catch {
    console.error('Admin invoice counter write failed');
  }
}

/* 25.11.2026: оплаты, которые сервер не выписывал (платёжная ссылка,
   касса, донат), до этого в сводке не было. Таймер и так читает журнал
   Paid контракта оплаты; каждую запись основной сети считаем здесь один
   раз (id — сеть, транзакция и номер записи). Это все оплаты через
   контракт, включая счета API; Solana сюда не попадает: там нет журнала. */
export async function recordChainPaid(env, net, log) {
  if (!env.ADMIN_STATS || !env.ADMIN_STATS_SALT || statsStart(env) === null) return;
  try {
    const id = 'paid_chain:' + net + ':' + String(log.transactionHash).toLowerCase() + ':' + parseInt(log.logIndex, 16);
    /* Окно таймера — 400 блоков, одна и та же запись попадает в него
       много раз (в Ethereum — до 80). Метка в кэше на час избавляет от
       повторных подписей и записей: у части таймера всего 10 мс. */
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const mark = cache ? new Request('https://admin-stats.invalid/' + encodeURIComponent(id)) : null;
    if (mark && await cache.match(mark)) return;
    const merchant = await merchantId(env, '0x' + String(log.topics[1]).slice(-40));
    await writeStat(env, 'paid_chain', id, merchant);
    if (mark) await cache.put(mark, new Response('1', { headers: { 'cache-control': 'max-age=3600' } }));
  } catch {
    console.error('Admin chain payment counter write failed');
  }
}

// Only verified payments. Never count polling or a client-side "submitted"
// event as a settlement. Use the same key for checkout and background scans.
export async function recordVerified(env,net,h,payment){
  if (!env.ADMIN_STATS || !['aptos','solana'].includes(net) || !payment?.paid || !payment.tx) return;
  try {
    const id = 'paid_chain:' + net + ':' + payment.tx + ':' + h.toLowerCase();
    await writeStat(env,'paid_chain',id,null,payment.paidAt || undefined);
  } catch { console.error('Verified payment counter write failed'); }
}

/* 23.12.2026: оплаты одному продавцу, новые сверху, — для списка, из которого
   он возвращает деньги (functions/api/sales.js). Отдаём только номер операции
   и когда таймер её увидел: всё остальное кошелёк читает из сети сам. */
export async function salesOf(env, net, address, offset, limit) {
  if (!env.ADMIN_STATS || !env.ADMIN_STATS_SALT) return { list: [], more: false };
  const prefix = 'paid_chain:' + net + ':';
  const rows = await env.ADMIN_STATS.prepare(
    "SELECT id, occurred FROM admin_events WHERE kind = 'paid_chain' AND merchant = ? AND id >= ? AND id < ? ORDER BY occurred DESC, id DESC LIMIT ? OFFSET ?"
  ).bind(await merchantId(env, address), prefix, prefix + '~', limit + 1, offset).all();
  const found = rows.results || [];
  return {
    list: found.slice(0, limit).map(r => ({ tx: r.id.slice(prefix.length).split(':')[0], at: r.occurred })),
    more: found.length > limit
  };
}

/* 31.12.2026: the same for every network at once and for a stretch of time,
   for the shop dashboard (till.tavarov.com/shop). */
export async function salesBetween(env, address, since, until, offset, limit) {
  if (!env.ADMIN_STATS || !env.ADMIN_STATS_SALT) return { list: [], more: false };
  const rows = await env.ADMIN_STATS.prepare(
    "SELECT id, occurred FROM admin_events WHERE kind = 'paid_chain' AND merchant = ? AND occurred >= ? AND occurred < ? ORDER BY occurred DESC, id DESC LIMIT ? OFFSET ?"
  ).bind(await merchantId(env, address), since, until, limit + 1, offset).all();
  const found = rows.results || [];
  return {
    list: found.slice(0, limit).map(r => { const [, net, tx] = r.id.split(':'); return { net, tx, at: r.occurred }; }),
    more: found.length > limit
  };
}
