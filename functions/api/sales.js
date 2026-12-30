/* GET /api/sales?net=bnb&to=0x…&offset=0&limit=10
   Payments a merchant has received through our payment contract, newest first:
   { sales: [{ tx, at }], more }.
   GET /api/sales?net=all&to=0x…&since=…&until=…  The same on every network, for
   the shop dashboard: each row also says which network it is on. Seconds.

   Why it exists. A refund is asked for tomorrow or in a week, and the wallet has
   to show that sale. Public nodes keep the contract's log for 10,000 blocks
   only: a little over an hour on BNB Chain. Our timer reads every payment as it
   happens and remembers its transaction, so this is where the wallet asks.

   The answer is a hint, not a proof. The wallet fetches each transaction from
   the chain and takes the amount, the buyer and the contract from there; a wrong
   hash here can only lead to an empty row, never to a wrong refund. Everything
   returned is public on the blockchain anyway. */
import { salesOf, salesBetween } from './_admin-events.js';
import { overLimit, tooMany } from './_limit.js';

const NETS = ['bnb', 'eth', 'base', 'xlayer'];
const ORIGINS = ['https://localhost', 'capacitor://localhost', 'https://tavarov.com', 'https://www.tavarov.com', 'https://till.tavarov.com'];

export async function onRequestGet({ request, env }) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  const origin = request.headers.get('Origin');
  if (ORIGINS.includes(origin)) { headers['access-control-allow-origin'] = origin; headers.vary = 'Origin'; }
  const answer = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers });

  if (await overLimit(request, env, 'sales', 60, 60)) return tooMany();
  const q = new URL(request.url).searchParams;
  const net = q.get('net') || 'bnb', to = q.get('to') || '';
  const whole = (v, min, max, otherwise) => (/^\d{1,4}$/.test(v || '') ? Math.min(max, Math.max(min, Number(v))) : otherwise);
  if (net !== 'all' && !NETS.includes(net)) return answer({ error: 'unknown network' }, 400);
  if (!/^0x[0-9a-fA-F]{40}$/.test(to)) return answer({ error: 'bad merchant address' }, 400);
  const time = (v, otherwise) => (/^\d{1,10}$/.test(v || '') ? Number(v) : otherwise);
  const offset = whole(q.get('offset'), 0, 1000, 0), limit = whole(q.get('limit'), 1, 100, 10);
  try {
    const { list, more } = net === 'all'
      ? await salesBetween(env, to, time(q.get('since'), 0), time(q.get('until'), 9999999999), offset, limit)
      : await salesOf(env, net, to, offset, limit);
    return answer({ sales: list, more });
  } catch (e) {
    console.error('sales:', String(e && e.message || e).slice(0, 200));
    return answer({ error: 'storage is not answering' }, 503);
  }
}
