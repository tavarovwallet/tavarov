/* Which public blockchain nodes the server asks, and how.

   Why this file exists (23 December 2026). Free nodes count requests by
   address, and thousands of sites share Cloudflare's addresses. The same
   question that was answered 12 times out of 12 from a desk was refused more
   than half of the time from our server: on Base both nodes said "429" and a
   payment check failed, on BNB Chain the contract's log was unreachable six
   times out of seven. Asking the list one by one also cost seconds for every
   node that preferred to stay silent.

   So: more nodes, each asked for what it is good at.
     call   state, blocks and receipts;
     wide   logs over thousands of blocks;
     narrow logs too, but no more than 100 blocks at a time.
   The next node starts as soon as the previous one fails or stays silent for
   HEDGE_MS, the first real answer wins, and the rest are hung up on. A node that
   has just refused or kept silent is asked last for the next REST_MS: refusals
   come in waves, and there is no point in hearing the same one on every question.

   Trust. A node could lie, or be wrong for hours. The ones added here for spare
   capacity (SPARE) are asked about payments only after our usual nodes, or while
   those rest, and are not taken at their word when the answer is worth money: "this invoice is paid"
   counts only when a second, independent provider says exactly the same, or one
   of the usual nodes does (those run by the networks themselves, by Cloudflare,
   which hosts us, and by PublicNode and dRPC, which we have used from the start). */

import { recoverAddress } from './_crypto.js';

export const NODES = {
  bnb: {
    call: ['https://bsc-dataseed.binance.org', 'https://bsc-dataseed1.bnbchain.org', 'https://bsc-dataseed2.bnbchain.org',
           'https://bsc-rpc.publicnode.com', 'https://bsc.drpc.org'],
    wide: ['https://bsc-rpc.publicnode.com'],
    narrow: ['https://rpc.sentio.xyz/bsc', 'https://bsc-mainnet.gateway.tatum.io', 'https://bsc.drpc.org']
  },
  bnbTestnet: {
    call: ['https://bsc-testnet-rpc.publicnode.com', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545'],
    wide: ['https://bsc-testnet-rpc.publicnode.com', 'https://data-seed-prebsc-1-s1.bnbchain.org:8545'],
    narrow: []
  },
  eth: {
    call: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://cloudflare-eth.com',
           'https://ethereum.public.blockpi.network/v1/rpc/public', 'https://eth-mainnet.public.blastapi.io'],
    wide: ['https://ethereum-rpc.publicnode.com', 'https://rpc.flashbots.net', 'https://ethereum.public.blockpi.network/v1/rpc/public'],
    narrow: ['https://eth.drpc.org', 'https://cloudflare-eth.com']
  },
  base: {
    call: ['https://mainnet.base.org', 'https://base.drpc.org', 'https://base-rpc.publicnode.com',
           'https://base.rpc.blxrbdn.com', 'https://base.public.blockpi.network/v1/rpc/public', 'https://base-public.nodies.app'],
    wide: ['https://base-rpc.publicnode.com', 'https://base.rpc.blxrbdn.com', 'https://base.public.blockpi.network/v1/rpc/public'],
    narrow: ['https://base.drpc.org', 'https://rpc.sentio.xyz/base', 'https://base-mainnet.gateway.tatum.io']
  },
  /* 100 blocks is the limit of all four: callers read X Layer in such pieces. */
  xlayer: {
    call: ['https://rpc.xlayer.tech', 'https://xlayer.drpc.org', 'https://xlayerrpc.okx.com', 'https://rpc.sentio.xyz/xlayer-mainnet'],
    wide: ['https://rpc.xlayer.tech', 'https://xlayer.drpc.org', 'https://xlayerrpc.okx.com', 'https://rpc.sentio.xyz/xlayer-mainnet'],
    narrow: []
  }
};
/* Local tests replace every node with one of their own. */
export const nodesFor = (net, env) => (env && env.TAVAROV_RPC)
  ? { call: [env.TAVAROV_RPC], wide: [env.TAVAROV_RPC], narrow: [] } : NODES[net];

const SPARE = /^https?:\/\/([^/]+\.)?(blockpi\.network|blxrbdn\.com|nodies\.app|blastapi\.io|tatum\.io|sentio\.xyz|flashbots\.net)(\/|$)/;
const HEDGE_MS = 700, GIVE_UP_MS = 6000, REST_MS = 20000, BREATH_MS = 600, NARROW = 100, AT_ONCE = 3;
export const NARROW_MAX = 1000;
const hostOf = url => url.replace(/^https?:\/\//, '').split(/[/:]/)[0];
/* Who runs the node: bnbchain.org and binance.org are the same hands. */
const ownerOf = url => { const o = hostOf(url).split('.').slice(-2).join('.'); return o === 'bnbchain.org' ? 'binance.org' : o; };
const hex = n => '0x' + Math.max(0, n).toString(16);
/* What this isolate remembers: the usual node of a list that answered last, and until when a node rests. */
const lastGood = new Map(), resting = new Map();
function inOrder(urls, logs){
  const good = lastGood.get(urls.join()), now = Date.now();
  const rank = u => (resting.get(logs + u) > now ? 4 : 0) + (logs ? 0 : SPARE.test(u) ? 2 : u === good ? 0 : 1);
  return urls.map((u, i) => [rank(u), i, u]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}

/* One question to one node: a promise of the answer, and a way to hang up. */
function ask(url, method, params){
  const host = hostOf(url), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), GIVE_UP_MS);
  const answer = (async () => {
    let r, d;
    try{
      r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      if (r.ok === false) throw new Error('answered ' + r.status);
      d = await r.json();
    } catch(e){ throw new Error(host + ': ' + (ctl.signal.aborted ? 'silent' : String(e && e.message || e))); }
    finally { clearTimeout(timer); }
    if (d && d.error) throw new Error(host + ': ' + (d.error.message || 'node error'));
    if (!d || d.result === undefined || d.result === null || (method === 'eth_getLogs' && !Array.isArray(d.result)))
      throw new Error(host + ': empty answer');
    return d.result;
  })();
  return { answer, hangUp: () => { clearTimeout(timer); ctl.abort(); } };
}

/* One question to a list of nodes: logs in the order given, everything else as
   Trust above says. worth(result) === true marks an answer that is worth money.
   A contract's refusal ("revert") is an answer too, other nodes would only
   repeat it — unless a spare node says so. When everybody refused because of too
   many questions, all are asked once more after a breath (logs have their own ways). */
export async function rpc(urls, method, params, worth){
  try{ return await round(urls, method, params, worth); }
  catch(e){
    if (method === 'eth_getLogs' || !/ 429|limit|too many|second opinion/i.test(e.message)) throw e;
    await breath();
    return round(urls, method, params, worth);
  }
}
const breath = () => new Promise(r => setTimeout(r, BREATH_MS));
function round(urls, method, params, worth){
  const logs = method === 'eth_getLogs' ? 'logs ' : '', order = inOrder(urls, logs);
  return new Promise((resolve, reject) => {
    const errs = [], votes = new Map(), asked = [];
    let open = 0, done = false, timer = null;
    const finish = (how, what) => {
      if (done) return;
      done = true; clearTimeout(timer);
      for (const a of asked) a.hangUp();
      how(what);
    };
    const next = () => {
      clearTimeout(timer);
      if (done || asked.length >= order.length) return;
      const url = order[asked.length], spare = SPARE.test(url), a = ask(url, method, params);
      const rest = () => resting.set(logs + url, Date.now() + REST_MS);
      asked.push(a); open++;
      a.answer.then(result => {
        if (worth && spare && worth(result)){
          const same = JSON.stringify(result), who = votes.get(same) || new Set();
          who.add(ownerOf(url)); votes.set(same, who);
          if (who.size < 2) throw new Error(hostOf(url) + ': a payment needs a second opinion');
        }
        if (!done){ resting.delete(logs + url); if (!spare && !logs) lastGood.set(urls.join(), url); }
        finish(resolve, result);
      }).catch(e => {
        open--;
        if (done) return;
        const m = String(e && e.message || e), refused = /revert/i.test(m);
        if (refused && !spare) return finish(reject, new Error(m));
        errs.push(refused ? hostOf(url) + ': refused' : m);
        if (!/second opinion/.test(m)) rest();
        if (asked.length < order.length) next();
        else if (!open) finish(reject, new Error(errs.join(' | ')));
      });
      if (asked.length < order.length) timer = setTimeout(() => { rest(); next(); }, HEDGE_MS);
    };
    if (!order.length) return reject(new Error('no node answered'));
    next();
  });
}

const over = (filter, lo, hi) => Object.assign({}, filter, { fromBlock: hex(lo), toBlock: hex(hi) });

/* eth_getLogs over from…to, oldest first. span: the widest piece the network's
   nodes accept (0: all at once). Pieces go from new blocks to old ones, and
   stop(piece) === true ends the walk once what we look for is found. When the wide
   nodes refuse or keep silent, up to NARROW_MAX blocks are read through the narrow
   ones: the whole piece if it is that short, or, when there is something to look
   for, its newest part. A piece nobody answered fails the whole read: a silent gap
   would mean a lost payment. */
export async function readLogs(nodes, filter, from, to, span, stop){
  from = Math.max(0, from);
  if (to < from) return [];
  const step = span || (to - from + 1);
  let out = [];
  for (let hi = to; hi >= from; hi -= step){
    const lo = Math.max(from, hi - step + 1);
    const near = Math.max(lo, hi - NARROW_MAX + 1), newest = near > lo;
    const wide = rpc(nodes.wide, 'eth_getLogs', [over(filter, lo, hi)]);
    const part = !nodes.narrow.length || (newest && !stop) ? await wide : await either(wide, async () => {
      const got = await readNarrow(nodes.narrow, filter, near, hi, stop);
      if (newest && !(got.length && stop(got))) throw new Error('not in the newest blocks');
      return got;
    }, stop && nodes.wide.length === 1 ? 0 : HEDGE_MS);     // one wide node (BNB Chain): nobody to fall back on, look for a sale both ways at once
    out = part.concat(out);
    if (stop && part.length && stop(part)) break;
  }
  return out;
}
/* The first way; the second one joins as soon as the first fails or is silent for
   `patience`. If neither works out, the first one's reason is the one to tell. */
function either(first, second, patience){
  return new Promise((resolve, reject) => {
    let why = null, failed = 0, joined = false;
    const lost = () => { if (++failed === 2) reject(why); };
    const join = () => { if (joined) return; joined = true; second().then(resolve, lost); };
    const timer = setTimeout(join, patience);
    first.then(v => { clearTimeout(timer); joined = true; resolve(v); },
               e => { clearTimeout(timer); why = e; join(); lost(); });
  });
}
/* The narrow nodes also count requests per second: every piece starts with its own
   node, and one that everybody refused is asked for once more after a breath. */
async function readNarrow(urls, filter, from, to, stop){
  const piece = async (i, lo, hi) => {
    const mine = urls.map((_, k) => urls[(k + i) % urls.length]), ask = () => rpc(mine, 'eth_getLogs', [over(filter, lo, hi)]);
    try{ return await ask(); }
    catch(e){ await breath(); return ask(); }
  };
  let out = [];
  for (let hi = to; hi >= from; hi -= NARROW * AT_ONCE){
    const pieces = [];
    for (let i = AT_ONCE - 1; i >= 0; i--){
      const top = hi - i * NARROW;
      if (top >= from) pieces.push(piece(i, Math.max(from, top - NARROW + 1), top));
    }
    const got = (await Promise.all(pieces)).flat();
    out = got.concat(out);
    if (stop && got.length && stop(got)) break;
  }
  return out;
}

/* The minute timer's reading: the whole window (_payment-store.js, scanWindow)
   through the wide nodes; when they all refuse, only what nobody has read yet, and
   a little before it, through the narrow ones. end: the last block really read. */
export async function readWindow(nodes, filter, range, span){
  try{ return { logs: await readLogs({ ...nodes, narrow: [] }, filter, range.from, range.to, span), end: range.to }; }
  catch(e){
    if (!nodes.narrow.length) throw e;
    const from = Math.max(range.from, range.next - NARROW), end = Math.min(range.to, from + NARROW_MAX - 1);
    return { logs: await readNarrow(nodes.narrow, filter, from, end), end };
  }
}

/* rpc(method, params) for code that reads both state and logs. */
export const asker = nodes => (method, params) => method === 'eth_getLogs'
  ? readLogs(nodes, params[0], parseInt(params[0].fromBlock, 16), parseInt(params[0].toBlock, 16), 0)
  : rpc(nodes.call, method, params);

/* Who signed this. The check runs on a node (the built-in ecrecover), and a node
   that lies could "confirm" a signature that is not there: someone else's price
   on a till, someone else's profile. So two nodes must say the same, and two
   machines of one owner would only agree with themselves: different owners go
   first, spare nodes do not vote. If the two differ, there is no signature. One
   answer is enough only where there is one node (local tests). */
export async function signerOf(nodes, hash, sig){
  const urls = byOwner(nodes), answers = [];
  for (const u of urls){
    try{ answers.push(await recoverAddress((method, params) => rpc([u], method, params), hash, sig)); } catch(e){}
    if (answers.length >= 2) break;
  }
  if (!answers.length) throw new Error('no node answered');
  if (urls.length >= 2 && answers.length < 2) throw new Error('only one node answered');
  return answers.some(a => a !== answers[0]) ? null : answers[0];
}
function byOwner(nodes){
  const own = nodes.call.filter(u => !SPARE.test(u)), seen = new Set(), first = [], rest = [];
  for (const u of own){ const o = ownerOf(u); (seen.has(o) ? rest : first).push(u); seen.add(o); }
  return first.concat(rest);
}
