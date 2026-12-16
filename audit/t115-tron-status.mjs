/* t115: Tron in /api/status (functions/api/status.js, functions/api/_tron.js).

   No browser, no network: fetch is replaced by a fake TronGrid that answers
   eth_* the way Tron's JSON-RPC does (eth_call refuses anything but
   "latest").

   1. "T…" addresses: the right one becomes hex, a typo is refused (400).
   2. pay is null as committed: 503, nothing is asked.
   3. Deployed (TAVAROV_PAY): eth_call goes to TronGrid with "latest";
      an unknown invoice is not paid.
   4. A sale whose Paid log is 5 blocks deep: not yet ("confirming").
   5. The same log 100 blocks deep: paid; payer and token come back as "T…",
      the transaction id without 0x.
   6. A sale with no Paid log in the window (older than an hour): paid.
   7. Logs refused: "don't know" (502), never "paid".
   8. TRONGRID_KEY is sent as the TRON-PRO-API-KEY header.
   9. A plain USDT transfer to the merchant (for example from an exchange),
      invoice time given: paid, marked uncertain, payer as "T…".

   Run: cd audit && node t115-tron-status.mjs */
import { reporter } from './boot.mjs';
const R = reporter();
const STATUS = await import('../functions/api/status.js');
const T = await import('../functions/api/_tron.js');

const MERCHANT_T = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';   // any valid address will do; this one is Tether's
const MERCHANT = await T.tronToHex(MERCHANT_T);
const BUYER = '0x' + '11'.repeat(20);
const USDT = '0xa614f803b6fd780986a42c78ec9c7f77e6ded13c';
const PAY = '0x' + '99'.repeat(19) + 'a1';
const INVOICE = '0x' + 'cd'.repeat(32);
const PAID_TOPIC = '0x5862fc5c885dd22d0d12c28144427d16ae076a4ce245f7525c310fcc15d08861';
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const HEAD = 0x4000000;
const w = x => BigInt(x).toString(16).padStart(64, '0');
const wa = a => '0'.repeat(24) + a.replace(/^0x/, '').toLowerCase();

let world = {};
const asked = [];
globalThis.fetch = async (url, init) => {
  const q = JSON.parse(init.body);
  asked.push({ url: String(url), method: q.method, params: q.params, headers: init.headers });
  const reply = result => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) });
  const fail = msg => ({ ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: msg } }) });
  if (q.method === 'eth_blockNumber') return reply('0x' + HEAD.toString(16));
  if (q.method === 'eth_call'){
    if (q.params[1] !== 'latest') return fail('QUANTITY not supported, just support TAG as latest');
    return reply(world.sale ? '0x' + wa(MERCHANT) + w(10_000_000n) + wa(BUYER) + w(0) + wa(USDT) + w(0) + w(0)
                            : '0x' + '0'.repeat(64 * 7));
  }
  if (q.method === 'eth_getLogs'){
    if (world.logsFail) return fail('exceed max block range: 5000');
    const f = q.params[0];
    const from = parseInt(f.fromBlock, 16), to = parseInt(f.toBlock, 16);
    if (to - from + 1 > 5000) return fail('exceed max block range: 5000');
    const out = [];
    if (f.topics[0] === PAID_TOPIC && world.paidAt != null && world.paidAt >= from && world.paidAt <= to)
      out.push({ transactionHash: '0x' + 'ab'.repeat(32), blockNumber: '0x' + world.paidAt.toString(16),
                 topics: [PAID_TOPIC, '0x' + wa(MERCHANT), '0x' + wa(BUYER), '0x' + wa(USDT)],
                 data: '0x' + w(9_900_000n) + w(100_000n) + w(0) + INVOICE.slice(2) });
    if (f.topics[0] === TRANSFER_TOPIC && world.transferAt != null && world.transferAt >= from && world.transferAt <= to)
      out.push({ transactionHash: '0x' + 'ef'.repeat(32), blockNumber: '0x' + world.transferAt.toString(16),
                 topics: [TRANSFER_TOPIC, '0x' + wa(BUYER), '0x' + wa(MERCHANT)], data: '0x' + w(10_000_000n) });
    return reply(out);
  }
  if (q.method === 'eth_getTransactionReceipt') return reply({ status: '0x1', logs: [] });
  return fail('unexpected ' + q.method);
};

async function ask(query, env, w2){
  world = w2 || {}; asked.length = 0;
  const res = await STATUS.onRequestGet({ request: new Request('https://wallet.tavarov.com/api/status?' + query), env: env || {} });
  return { status: res.status, body: await res.json() };
}
const base = 'h=' + INVOICE + '&m=' + MERCHANT_T + '&net=tron&a=10&c=USDT';

// 1
R.ok('_tron: USDT TR7NH… is 0xa614f8…', MERCHANT === USDT, MERCHANT);
R.ok('_tron: round trip back to T…', await T.hexToTron(MERCHANT) === MERCHANT_T);
let r = await ask(base.replace(MERCHANT_T, MERCHANT_T.slice(0, -1) + 'u'), { TAVAROV_PAY: PAY });
R.ok('a mistyped T… address is refused (400)', r.status === 400 && /merchant/.test(r.body.error), JSON.stringify(r));
r = await ask(base.replace(MERCHANT_T, MERCHANT), { TAVAROV_PAY: PAY });
R.ok('a hex merchant for Tron is refused too: shops write T…', r.status === 400, r.status);

// 2
r = await ask(base);
R.ok('pay null as committed: 503 and no node asked', r.status === 503 && asked.length === 0, JSON.stringify(r));

// 3
r = await ask(base, { TAVAROV_PAY: PAY });
R.ok('deployed: unknown invoice is not paid', r.status === 200 && r.body.paid === false, JSON.stringify(r));
R.ok('asks TronGrid only', asked.length > 0 && asked.every(a => a.url === 'https://api.trongrid.io/jsonrpc'));
R.ok('eth_call with "latest", to the Tron contract',
  asked.some(a => a.method === 'eth_call' && a.params[1] === 'latest' && a.params[0].to === PAY));

// 4
r = await ask(base, { TAVAROV_PAY: PAY }, { sale: true, paidAt: HEAD - 5 });
R.ok('Paid log 5 blocks deep: not yet, confirming', r.body.paid === false && r.body.confirming === true, JSON.stringify(r.body));

// 5
r = await ask(base, { TAVAROV_PAY: PAY }, { sale: true, paidAt: HEAD - 100 });
R.ok('Paid log 100 blocks deep: paid', r.body.paid === true && r.body.source === 'sale', JSON.stringify(r.body));
R.ok('payer comes back as T…', r.body.payer === await T.hexToTron(BUYER), r.body.payer);
R.ok('token comes back as TR7NH…', r.body.token === 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', r.body.token);
R.ok('tx without 0x, as Tronscan shows it', r.body.tx === 'ab'.repeat(32), r.body.tx);
R.ok('logs read in ranges TronGrid accepts', asked.filter(a => a.method === 'eth_getLogs').every(a =>
  parseInt(a.params[0].toBlock, 16) - parseInt(a.params[0].fromBlock, 16) < 5000));

// 6
r = await ask(base, { TAVAROV_PAY: PAY }, { sale: true });
R.ok('sale older than the log window: paid', r.body.paid === true, JSON.stringify(r.body));

// 7
r = await ask(base, { TAVAROV_PAY: PAY }, { sale: true, logsFail: true });
R.ok('logs refused: 502 unknown, not paid', r.status === 502 && r.body.paid === false && r.body.unknown === true, JSON.stringify(r));

// 8
r = await ask(base, { TAVAROV_PAY: PAY, TRONGRID_KEY: 'k-123' });
R.ok('TRONGRID_KEY goes as TRON-PRO-API-KEY', asked.length > 0 && asked.every(a => a.headers['TRON-PRO-API-KEY'] === 'k-123'));

// 9
const since = Math.floor(Date.now() / 1000) - 120;
r = await ask(base + '&s=' + since, { TAVAROV_PAY: PAY }, { transferAt: HEAD - 30 });
R.ok('plain transfer from an exchange: paid, uncertain', r.body.paid === true && r.body.direct === true && r.body.uncertain === true, JSON.stringify(r.body));
R.ok('plain transfer: payer as T…', r.body.payer === await T.hexToTron(BUYER), r.body.payer);

// BNB untouched
r = await ask('h=' + INVOICE + '&m=0x73BBaAbB4c9Ee01e3Bf7C9D0Fd5C0b3f0D1eF432&net=bnb&a=10&c=USDT', {}, {});
R.ok('BNB Chain still asks with a block height, not "latest"',
  asked.some(a => a.method === 'eth_call' && /^0x[0-9a-f]+$/.test(a.params[1])), JSON.stringify(asked.filter(a => a.method === 'eth_call').map(a => a.params[1])));

R.done();
