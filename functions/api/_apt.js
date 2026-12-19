/* Tavarov Pay on Aptos: checking payments on the server.

   On Aptos the payment is one call to our Move module tavarov::pay::pay
   (aptos/move/sources/pay.move). The module itself moves the payer's coins:
   99% to the merchant, the fee to the treasury (and a fifth of it to a
   partner, if one is named), and records an event `Paid` with the invoice id.

   So a payment is real when, in one SUCCESSFUL transaction, there is a
   `<our module>::pay::Paid` event with
     — this invoice id (32 bytes, the invoice hash itself),
     — this merchant,
     — USDT or USDC (exactly the coin of the invoice),
     — amount not less than billed,
     — the partner we expect (nobody, or the merchant's own binding).
   The event can only come from our module, and our module only emits it
   after the transfers succeeded, so the event is the proof — like the
   contract's saleOf on EVM networks.

   Where we find the transaction:
     1. by its hash, when the payment page tells us (fast path);
     2. otherwise among the merchant's last deposits of that coin, through
        the Aptos indexer (fungible_asset_activities). Every candidate is
        re-read from a full node: we never trust the indexer's word alone.

   No npm packages: plain fetch, works in Cloudflare Pages Functions and
   Node 18+. Tests: audit/t120-aptos.mjs (real localnet transactions). */

const APTNETS = {
  aptos: {
    name: 'Aptos', chainId: 1,
    nodes: ['https://fullnode.mainnet.aptoslabs.com/v1', 'https://api.mainnet.aptoslabs.com/v1'],
    indexer: 'https://api.mainnet.aptoslabs.com/v1/graphql',
    /* The address the module is published at (17 Dec 2026, tx 0x5aeb…bff7;
       the on-chain bytecode is byte-for-byte aptos/move). null = Aptos off. */
    module: '0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647',
    /* Where the fee goes: the owner's own Petra wallet (17 Dec 2026). The
       module is told this address with set_treasury right after publishing. */
    treasury: '0x181928ce8f281ba32482613798d9633d902fcde0db09a1cce46cde90b670bd7d',
    feeBps: 100,
    explorer: 'https://explorer.aptoslabs.com/txn/{tx}?network=mainnet',
    tokens: {
      USDT: { meta: '0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b', d: 6 },
      USDC: { meta: '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b', d: 6 }
    }
  },
  aptos_testnet: {
    name: 'Aptos testnet', chainId: 2,
    nodes: ['https://fullnode.testnet.aptoslabs.com/v1', 'https://api.testnet.aptoslabs.com/v1'],
    indexer: 'https://api.testnet.aptoslabs.com/v1/graphql',
    module: null,
    feeBps: 100,
    explorer: 'https://explorer.aptoslabs.com/txn/{tx}?network=testnet',
    tokens: {}
  }
};

/* "0xa" and "0x0a…" are the same address on Aptos: compare the long form. */
function normAddr(a){
  const s = String(a || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{1,64}$/.test(s)) return null;
  return '0x' + s.slice(2).padStart(64, '0');
}
const ZERO = normAddr('0x0');

/* A wallet address. Explorers sometimes drop leading zeros, so 1–64 hex
   digits are fine; the tiny special addresses (0x0…0xff: the framework,
   0x1, 0xa …) are never a merchant's wallet. */
function isAptAddress(v){
  /* 50–64 hex digits: a 40-digit value is an EVM address (17.12.2026: the
     wallet's till put the EVM address where the Aptos one belongs). */
  const s = String(v || '').trim();
  return /^0x[0-9a-fA-F]{50,64}$/.test(s) && BigInt(normAddr(s)) > 0xffn;
}

function toUnits(amount, decimals){
  const s = String(amount == null ? '' : amount).trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [i, f = ''] = s.split('.');
  if (f.length > decimals) return null;
  return BigInt(i + f.padEnd(decimals, '0'));
}

function bytesHex(v){
  const s = String(v || '').toLowerCase();
  return /^0x[0-9a-f]*$/.test(s) ? s : null;
}

/* The pure check of one transaction from the REST API
   (/transactions/by_hash or /by_version). o = { module, invoice, merchant,
   meta, units (BigInt), partner (address or null) }. */
function checkAptTx(tx, o){
  if (!tx || tx.type !== 'user_transaction') return { ok: false, why: 'not_found' };
  if (tx.success !== true) return { ok: false, why: 'failed' };
  const want = normAddr(o.module) + '::pay::Paid';
  const inv = bytesHex(o.invoice);
  const merchant = normAddr(o.merchant), meta = normAddr(o.meta);
  const partner = o.partner ? normAddr(o.partner) : ZERO;
  let under = null, wrongPartner = false;
  for (const e of (tx.events || [])){
    const t = String(e && e.type || '');
    const i = t.indexOf('::');
    if (i < 0 || normAddr(t.slice(0, i)) + t.slice(i) !== want) continue;
    const d = e.data || {};
    if (bytesHex(d.invoice) !== inv) continue;
    if (normAddr(d.merchant) !== merchant) continue;
    if (normAddr(d.asset) !== meta) continue;
    if (normAddr(d.partner) !== partner){ wrongPartner = true; continue; }
    let amount, toMerchant, fee;
    try{ amount = BigInt(d.amount); toMerchant = BigInt(d.to_merchant); fee = BigInt(d.fee); }
    catch(e){ continue; }
    if (amount < o.units){ under = { amount }; continue; }
    return { ok: true, payer: normAddr(d.payer), amount: amount.toString(), toMerchant: toMerchant.toString(),
             fee: fee.toString(), toPartner: String(d.to_partner || '0'), paidAt: Math.floor(Number(tx.timestamp) / 1e6) || null, version: String(tx.version), hash: tx.hash };
  }
  if (under) return { ok: false, why: 'underpaid' };
  if (wrongPartner) return { ok: false, why: 'partner' };
  return { ok: false, why: 'no_payment' };
}

function nodesOf(net, env){
  const cfg = APTNETS[net];
  return (env && env.TAVAROV_APT_NODE) ? [env.TAVAROV_APT_NODE].concat(cfg.nodes) : cfg.nodes;
}
function headers(env){
  const h = { 'accept': 'application/json' };
  if (env && env.TAVAROV_APT_KEY) h.authorization = 'Bearer ' + env.TAVAROV_APT_KEY;
  return h;
}
function moduleOf(net, env){
  const m = (env && env.TAVAROV_APT_MODULE) || APTNETS[net].module;
  return m ? normAddr(m) : null;
}

/* One transaction from a full node. null = not there (yet). */
async function aptTx(net, ref, env){
  const path = ref.hash ? '/transactions/by_hash/' + ref.hash : '/transactions/by_version/' + ref.version;
  let last = null;
  for (const base of nodesOf(net, env)){
    try{
      const r = await fetch(base + path, { headers: headers(env) });
      if (r.status === 404) return null;
      if (!r.ok){ last = 'node answered ' + r.status; continue; }
      const j = await r.json();
      if (j && j.type === 'pending_transaction') return null;
      return j;
    } catch(e){ last = String(e && e.message || e); }
  }
  throw new Error(last || 'no node answered');
}

/* The merchant's last deposits of the coin: candidate transaction versions. */
const APT_SCAN_MAX = 200;
async function aptDeposits(net, merchant, meta, env){
  const cfg = APTNETS[net];
  const q = 'query($o:String!,$a:String!,$n:Int!){ fungible_asset_activities(where:{owner_address:{_eq:$o}, asset_type:{_eq:$a}, '
          + 'type:{_eq:"0x1::fungible_asset::Deposit"}, is_transaction_success:{_eq:true}}, limit:$n, order_by:{transaction_version:desc}){ transaction_version } }';
  const url = (env && env.TAVAROV_APT_INDEXER) || cfg.indexer;
  const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers(env)),
    body: JSON.stringify({ query: q, variables: { o: normAddr(merchant), a: normAddr(meta), n: APT_SCAN_MAX } }) });
  if (!r.ok) throw new Error('indexer answered ' + r.status);
  const j = await r.json();
  if (j.errors) throw new Error('indexer: ' + String(j.errors[0] && j.errors[0].message || 'error').slice(0, 100));
  const seen = new Set(), out = [];
  for (const x of (j.data && j.data.fungible_asset_activities) || []){
    const v = String(x.transaction_version);
    if (!seen.has(v)){ seen.add(v); out.push(v); }
  }
  return out;
}

/* Is the invoice paid. Same answer shape as solCheckInvoice and /api/status.
   o = { h, merchant, amount, cur, partner?, tx? } */
async function aptCheckInvoice(net, o, env){
  const cfg = APTNETS[net];
  const mod = moduleOf(net, env);
  if (!cfg || !mod) return { paid: false, unknown: true, error: 'Aptos payments are not switched on yet' };
  const tk = Object.prototype.hasOwnProperty.call(cfg.tokens, o.cur) ? cfg.tokens[o.cur] : null;
  if (!tk) return { paid: false, unknown: true, error: 'currency ' + o.cur + ' is unknown on this network' };
  if (!isAptAddress(o.merchant)) return { error: 'bad merchant address', bad: true };
  const units = toUnits(o.amount, tk.d);
  if (units === null || units <= 0n) return { error: 'bad invoice amount', bad: true };
  const want = { module: mod, invoice: o.h, merchant: o.merchant, meta: tk.meta, units, partner: o.partner || null };

  const ok = r => ({ paid: true, currency: o.cur, decimals: tk.d, paidAt: r.paidAt, tx: r.hash, version: r.version, payer: r.payer, token: tk.meta, amount: r.amount,
                     toMerchant: r.toMerchant, fee: r.fee, source: 'aptos' });
  let last = null;
  if (o.tx && /^0x[0-9a-fA-F]{64}$/.test(o.tx)){
    const r = checkAptTx(await aptTx(net, { hash: o.tx }, env), want);
    if (r.ok) return ok(r);
    last = r;
  }
  const versions = await aptDeposits(net, o.merchant, tk.meta, env);
  for (const v of versions){
    const tx = await aptTx(net, { version: v }, env);
    const r = checkAptTx(tx, want);
    if (r.ok) return ok(r);
    if (r.why === 'underpaid' || r.why === 'partner') last = r;
  }
  if (last && last.why === 'underpaid') return { paid: false, underpaid: true, error: 'paid less than billed' };
  return { paid: false };
}

/* What the payment page sends to the wallet (Aptos wallet standard / Petra). */
function aptPayPayload(net, o, env){
  const cfg = APTNETS[net];
  const mod = moduleOf(net, env);
  const tk = cfg && cfg.tokens[o.cur];
  if (!mod || !tk) return null;
  const units = toUnits(o.amount, tk.d);
  if (units === null || units <= 0n) return null;
  return {
    function: mod + '::pay::pay',
    typeArguments: [],
    /* vector<u8> as 32 numbers: a "0x…" string is read as text by wallets
       (the TS SDK encodes it as 66 bytes of UTF-8), and the module refuses. */
    functionArguments: [tk.meta, normAddr(o.merchant), units.toString(), o.partner ? normAddr(o.partner) : '0x0',
                        Array.from({ length: 32 }, (_, i) => parseInt(String(o.h).slice(2 + 2 * i, 4 + 2 * i), 16))]
  };
}

export { APTNETS, normAddr, isAptAddress, toUnits, checkAptTx, aptTx, aptDeposits, aptCheckInvoice, aptPayPayload };
