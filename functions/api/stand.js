/* The amount for a printed code of the web till (till.tavarov.com).

   WHAT THIS IS FOR. The reusable code hangs at the counter and never changes, so
   there is no amount in it. The cashier types the amount on the till, the
   customer points a camera at the paper, and for these seconds the amount lies
   here. functions/api/till.js does the same for the till inside NoN Wallet; that
   one is signed by the seller's wallet, and the web till has no wallet and must
   never ask for one.

   WHO MAY WRITE. The till makes up a random key when the code is first drawn and
   never shows it. In the printed code there is only a fingerprint of that key,
   sixteen signs. To change the amount one has to send the key itself: whoever
   has merely seen the paper cannot. The key can name a price and nothing else;
   where the money goes is written in the code on the paper, not here.

   WHAT IS KEPT. The fingerprint, the amount, the number of the sale and the time.
   The till erases them when the sale is over; a till that was switched off in
   the middle of one is believed for fifteen minutes, and the hourly cleaning
   (cleanup in _payment-store.js) erases the rest. Neither the seller's address
   nor anything about the customer comes here. If this file is down, the customer
   types the amount himself, as before.

   D1 and not KV: a customer may come seconds after the previous one, and KV goes
   on showing an old value for up to a minute. */
import { database } from './_payment-store.js';
import { readBoundedBody } from './_bounded-body.js';
import { overLimit, tooMany } from './_limit.js';

const TTL = 900, KEEP = 86400;                      // seconds: an amount lives for fifteen minutes, the order of messages is remembered for a day
const HEAD = { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'access-control-allow-origin':'*' };
const reply = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: HEAD });
const open = res => { const r = new Response(res.body, res); r.headers.set('access-control-allow-origin', '*'); return r; };

/* The fingerprint of a key: eighty bits in the signs a QR code packs tightly.
   till/www/core.js makes the same one. */
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export async function channelOf(key){
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tavarov-stand:' + key)));
  let out = '', bits = 0, n = 0;
  for (const b of h){ bits = (bits << 8) | b; n += 8; while (n >= 5 && out.length < 16){ out += SIGNS[(bits >> (n - 5)) & 31]; n -= 5; } bits &= (1 << n) - 1; }
  return out;
}

export async function onRequestGet({ request, env }){
  if (await overLimit(request, env, 'standread', 240, 60)) return open(tooMany());
  const c = new URL(request.url).searchParams.get('c') || '', now = Math.floor(Date.now() / 1000);
  if (!/^[A-Z2-7]{16}$/.test(c)) return reply({ error:'bad code' }, 400);
  try {
    const r = await (await database(env)).prepare('SELECT a, i, until FROM till_stand WHERE c = ?').bind(c).first();
    return reply(r && r.a && r.until > now ? { a: r.a, i: r.i, left: r.until - now } : { empty:true });
  } catch (e) { return reply({ error:'storage is not answering' }, 503); }
}

export async function onRequestPost({ request, env }){
  /* A sale is two messages. A hundred and fifty in ten minutes is several busy tills
     behind one address, and too few to eat up the day's free writes of the database. */
  if (await overLimit(request, env, 'standwrite', 150, 600)) return open(tooMany());
  const input = await readBoundedBody(request, 512); let o = null;
  if (input.tooBig) return reply({ error:'request too large' }, 413);
  try { o = JSON.parse(input.text); } catch (e) { /* below */ }
  if (!o || typeof o !== 'object' || !/^[0-9a-f]{32}$/.test(o.k || '')) return reply({ error:'bad key' }, 400);
  const now = Math.floor(Date.now() / 1000), n = Number(o.n), clear = !o.a && !o.i;
  /* n orders the writes of one till: an amount that got stuck on the way must not
     come back after the sale is over. It is the till's clock, so a far future is
     refused: it would lock the code. */
  if (!Number.isSafeInteger(n) || n <= 0 || n > (now + KEEP) * 1000) return reply({ error:'bad time', clock: now }, 400);
  if (!clear && (!/^\d{1,9}\.\d\d$/.test(o.a || '') || !(parseFloat(o.a) > 0))) return reply({ error:'bad amount' }, 400);
  if (!clear && !/^0x[0-9a-f]{32}0{32}$/.test(o.i || '')) return reply({ error:'bad sale number' }, 400);
  try {
    const db = await database(env), c = await channelOf(o.k);
    const r = await db.prepare('INSERT INTO till_stand (c, a, i, n, until) VALUES (?, ?, ?, ?, ?) ON CONFLICT(c) DO UPDATE SET a = excluded.a, i = excluded.i, n = excluded.n, until = excluded.until WHERE excluded.n > till_stand.n')
      .bind(c, clear ? '' : o.a, clear ? '' : o.i, n, now + TTL).run();
    if (!r.meta || r.meta.changes !== 0) return reply({ ok:true, left: clear ? 0 : TTL });
    return reply({ ok:false, late:true, n: ((await db.prepare('SELECT n FROM till_stand WHERE c = ?').bind(c).first()) || {}).n });
  } catch (e) { return reply({ error:'storage is not answering' }, 503); }
}

export const onRequestOptions = () => new Response(null, { status:204, headers: { 'access-control-allow-origin':'*', 'access-control-allow-methods':'GET, POST, OPTIONS', 'access-control-allow-headers':'content-type', 'access-control-max-age':'86400' } });
