/* t116: Tron on the payment page (www/pay.html). Built on t107 (X Layer).

   1. As committed (TRON_PAY = null): a Tron invoice is refused like any
      unknown network; nothing else changes.
   2. With an address (the test serves the page with a fake one):
      - the invoice shows "Tron", 10 USDT and the merchant's T… address;
      - NoN Wallet's button is hidden (the wallet does not know Tron yet);
        the QR and "copy link" are the page's own https link;
      - a typo in the merchant's T… (bad checksum) is refused;
      - a 7th decimal is refused (Tron USDT has 6);
      - with no Tron wallet in the browser the sheet says so (TronLink);
        on a phone it offers TronLink and Trust Wallet (coin 195);
      - with a fake TronLink: the page asks for accounts, approves exactly
        10 USDT to the payment contract on Tether's USDT, then calls
        pay(merchant, USDT, 10, invoice) — byte for byte the same call data
        as on EVM, with the merchant in hex; both operations carry a fee
        limit; reads go to TronGrid only;
      - TronLink on another Tron network: the page says so, signs nothing.
      - texts speak of Tron and TRX, not BNB.

   Run: cd audit && node t116-tron-pay.mjs */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { reporter } from './boot.mjs';
const require = createRequire(import.meta.url);
const EL = require('../www/lib/ethers.umd.min.js');
const E = EL.ethers || EL;
const T = await import('../functions/api/_tron.js');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.resolve(HERE, '../www'), PORT = 8836;
const R = reporter();

const MERCHANT = '0x' + '73'.repeat(20);
const MERCHANT_T = await T.hexToTron(MERCHANT);
const BUYER_HEX41 = '41' + '22'.repeat(20);
const USDT = '0xa614f803b6fd780986a42c78ec9c7f77e6ded13c';
const PAY = '0x' + '99'.repeat(19) + 'b2';
const INVOICE = '0x' + 'ce'.repeat(32);

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/status'){ res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"paid":false}'); }
  let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
  const on = rel === 'pay-on';
  if (on) rel = 'pay';
  if (!path.extname(rel)) rel += '.html';
  const f = path.join(WWW, rel);
  if (!f.startsWith(WWW) || !fs.existsSync(f)){ res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(f);
  if (on){
    const s = body.toString('utf8'), line = /^const TRON_PAY = [^\n]*$/m;
    if (!line.test(s)) throw new Error('TRON_PAY line not found in pay.html');
    body = Buffer.from(s.replace(line, "const TRON_PAY = '" + PAY + "';"), 'utf8');
  }
  res.writeHead(200, { 'content-type': rel.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
  res.end(body);
});
await new Promise(r => srv.listen(PORT, r));

const b64 = o => Buffer.from(JSON.stringify(o), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const inv = { m: MERCHANT_T, a: '10', c: 'USDT', h: INVOICE, net: 'tron', n: 'Coffee', o: 'T-1' };
const OFF = 'http://localhost:' + PORT + '/pay#p=' + b64(inv);
const ON  = 'http://localhost:' + PORT + '/pay-on#p=' + b64(inv);

/* A TronLink as far as the page can see it: window.tronLink with request()
   and window.tronWeb with the default address, the node and the builder. */
const FAKE_TRON = ({ buyer, host }) => {
  window.__tron = [];
  const tronWeb = {
    defaultAddress: { hex: buyer, base58: 'Tbuyer' },
    fullNode: { host },
    transactionBuilder: { triggerSmartContract: async (to, sig, opts, params, from) => {
      window.__tron.push({ to, sig, opts, params, from });
      if (sig.startsWith('approve')) window.__allowance = BigInt('0x' + opts.rawParameter.slice(64)).toString();
      return { result: { result: true }, transaction: { txID: (window.__tron.length).toString(16).padStart(64, 'b') } };
    } },
    trx: {
      sign: async tx => Object.assign({ signature: ['sig'] }, tx),
      sendRawTransaction: async tx => ({ result: true, txid: tx.txID })
    }
  };
  window.tronWeb = tronWeb;
  window.tronLink = { ready: true, tronWeb, request: async ({ method }) => {
    window.__tron.push({ method });
    return { code: 200, message: 'ok' };
  } };
};

const hosts = [];
async function node(page, route){
  const req = route.request();
  let q; try{ q = JSON.parse(req.postData() || '{}'); } catch(e){ q = {}; }
  hosts.push(new URL(req.url()).host);
  const a = await page.evaluate(() => window.__allowance || '0').catch(() => '0');
  const w = v => '0x' + BigInt(v).toString(16).padStart(64, '0');
  let result = '0x', error = null;
  if (q.method === 'eth_getBalance') result = '0x' + (50n * 10n ** 6n).toString(16);   // 50 TRX in sun
  else if (q.method === 'eth_call'){
    if (q.params[1] !== 'latest') error = { code: -32602, message: 'QUANTITY not supported, just support TAG as latest' };
    const d = q.params[0].data, to = String(q.params[0].to).toLowerCase();
    if (d.startsWith('0x55f5e7de')) result = w(to === PAY.toLowerCase() && d.slice(-40).toLowerCase() === USDT.slice(2) ? 1n : 0n);
    else if (d.startsWith('0x38d56afe')) result = '0x' + '0'.repeat(64 * 7);
    else if (d.startsWith('0x70a08231')) result = w(to === USDT ? 100n * 10n ** 6n : 0n);
    else if (d.startsWith('0xdd62ed3e')) result = w(a);
  }
  else if (q.method === 'eth_getTransactionReceipt') result = { status: '0x1' };
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(error ? { jsonrpc: '2.0', id: q.id, error } : { jsonrpc: '2.0', id: q.id, result }) });
}

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
const errors = [];
async function fresh(opts = {}){
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US',
    userAgent: opts.phone ? 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36' : undefined });
  if (opts.tron) await ctx.addInitScript(FAKE_TRON, { buyer: BUYER_HEX41, host: opts.host || 'https://api.trongrid.io' });
  await ctx.addInitScript(() => { window.__copied = []; try{ Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.__copied.push(s); } } }); } catch(e){} });
  const page = await ctx.newPage();
  await ctx.route(u => /trongrid|bsc-dataseed|bnbchain\.org|publicnode\.com|drpc\.org|1rpc\.io|base\.org|xlayer|okx\.com/.test(u.host), route => node(page, route));
  page.on('pageerror', e => errors.push(String(e.message)));
  page.on('dialog', d => d.dismiss().catch(() => {}));
  return { ctx, page };
}
const seen = (page, sel) => page.evaluate(s => { const el = document.querySelector(s);
  return !!el && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none'; }, sel);

// ===== 1. as committed: off =====
let { ctx, page } = await fresh();
await page.goto(OFF); await page.waitForTimeout(400);
R.ok('off: Tron invoice is refused like an unknown network', !(await seen(page, '#main')) && await seen(page, '#err'));
R.ok('off: TRON_PAY null, Tron not in KNOWN_NETS', await page.evaluate(() => TRON_PAY === null && !KNOWN_NETS.includes('tron')));
await ctx.close();

// ===== 2. on =====
({ ctx, page } = await fresh());
await page.goto(ON); await page.waitForTimeout(500);
R.ok('on: invoice shown, network "Tron", 10 USDT, merchant T…', await seen(page, '#main') && (await page.textContent('#net')) === 'Tron'
  && /10 USDT/.test(await page.textContent('#amount')) && (await page.textContent('#to')) === MERCHANT_T);
R.ok('on: merchant hex worked out from T…', await page.evaluate(m => inv.mHex === m, MERCHANT));
R.ok('on: NoN Wallet button hidden, other wallet is the main button', !(await seen(page, '#openWallet'))
  && await page.evaluate(() => document.getElementById('openOther').classList.contains('btn-main')));
R.ok('on: QR is the page link; camera hint hidden', /^https?:\/\//.test(await page.evaluate(() => document.getElementById('qr').title || '')) && !(await seen(page, '#qrHint')));
await page.click('#copyLink');
const copied = await page.evaluate(() => window.__copied[0] || '');
R.ok('on: "copy link" copies the https link with net tron', copied.startsWith('http://localhost:' + PORT + '/pay-on?p=')
  && JSON.parse(Buffer.from(new URL(copied).searchParams.get('p'), 'base64url').toString('utf8')).net === 'tron', copied.slice(0, 60));
const texts = await page.evaluate(() => [t('wSub'), t('wNoGas'), t('sChain')].join(' | '));
R.ok('on: texts speak of Tron and TRX, not BNB', /TRX/.test(texts) && /Tron/.test(texts) && !/BNB/.test(texts), texts);
await page.click('#openOther'); await page.waitForTimeout(300);
R.ok('no Tron wallet here: the sheet says so and names TronLink', /TronLink/.test(await page.textContent('#wFound')), await page.textContent('#wFound'));
R.ok('the sheet tells about the fee in TRX', /TRX/.test(await page.textContent('#wFound')));
await ctx.close();

({ ctx, page } = await fresh());
await page.goto('http://localhost:' + PORT + '/pay-on#p=' + b64(Object.assign({}, inv, { m: MERCHANT_T.slice(0, -1) + (MERCHANT_T.endsWith('7') ? '8' : '7') })));
await page.waitForTimeout(500);
R.ok('on: a T… address with a wrong checksum is refused', !(await seen(page, '#main')) && await seen(page, '#err'));
await ctx.close();

({ ctx, page } = await fresh());
await page.goto('http://localhost:' + PORT + '/pay-on#p=' + b64(Object.assign({}, inv, { a: '1.0000001' })));
await page.waitForTimeout(400);
R.ok('on: a 7th decimal on Tron is refused', !(await seen(page, '#main')) && await seen(page, '#err'));
await ctx.close();

({ ctx, page } = await fresh({ phone: true }));
await page.goto(ON); await page.waitForTimeout(400);
const apps = await page.evaluate(() => walletApps().map(a => a.name + ' ' + a.href));
R.ok('phone: offers TronLink (its DeepLink) and Trust Wallet (coin 195)', apps.length === 2 && /^TronLink tronlinkoutside:\/\/pull\.activity\?param=/.test(apps[0])
  && /coin_id=195&/.test(apps[1]), apps.join(' || ').slice(0, 200));
await ctx.close();

// ===== paying with a fake TronLink =====
({ ctx, page } = await fresh({ tron: true }));
await page.goto(ON); await page.waitForTimeout(500);
await page.click('#openOther'); await page.waitForTimeout(300);
R.ok('TronLink found in the sheet', /TronLink/.test(await page.textContent('#wFound .wrow')));
await page.click('#wFound .wrow:nth-child(1)');
await page.waitForFunction(() => /sent|отправлен/i.test(document.getElementById('wErr').textContent), null, { timeout: 20000 }).catch(() => {});
const calls = await page.evaluate(() => window.__tron);
const sends = calls.filter(c => c.sig);
R.ok('accounts asked from TronLink', calls.some(c => c.method === 'tron_requestAccounts'));
R.ok('two operations: approve, pay', sends.length === 2, sends.length + ' ' + (await page.textContent('#wErr')));
const u10 = E.utils.parseUnits('10', 6);
const erc = new E.utils.Interface(['function approve(address,uint256)']);
const payI = new E.utils.Interface(['function pay(address merchant, address token, uint256 amount, bytes32 invoice)']);
const PAY_T = await T.hexToTron(PAY), USDT_T = await T.hexToTron(USDT), BUYER_T = await T.hexToTron(BUYER_HEX41.slice(2));
R.ok('approve: on Tether USDT (TR7NH…), exactly 10 USDT to the payment contract', sends[0] && sends[0].to === USDT_T && sends[0].sig === 'approve(address,uint256)'
  && '0x095ea7b3' + sends[0].opts.rawParameter === erc.encodeFunctionData('approve', [PAY, u10]).toLowerCase(), sends[0] && JSON.stringify(sends[0]).slice(0, 200));
R.ok('pay(): to the payment contract, the same call data as on EVM, merchant in hex', sends[1] && sends[1].to === PAY_T && sends[1].sig === 'pay(address,address,uint256,bytes32)'
  && '0x3e8bca68' + sends[1].opts.rawParameter === payI.encodeFunctionData('pay', [MERCHANT, USDT, u10, INVOICE]).toLowerCase(), sends[1] && sends[1].opts.rawParameter);
R.ok('both signed by the buyer, with a fee limit and no TRX attached', sends.length === 2 && sends.every(s => s.from === BUYER_T && s.opts.feeLimit > 0 && s.opts.callValue === 0));
R.ok('payer remembered as T…', await page.evaluate(b => inv.payer === b, BUYER_T));
const hs = [...new Set(hosts)];
R.ok('reads went to TronGrid only', hs.length > 0 && hs.every(h => h === 'api.trongrid.io'), hs.join(','));
await ctx.close();

hosts.length = 0;
({ ctx, page } = await fresh({ tron: true, host: 'https://nile.trongrid.io' }));
await page.goto(ON); await page.waitForTimeout(500);
await page.click('#openOther'); await page.waitForTimeout(300);
await page.click('#wFound .wrow:nth-child(1)');
await page.waitForFunction(() => !document.getElementById('wErr').classList.contains('hidden'), null, { timeout: 15000 }).catch(() => {});
const err = await page.textContent('#wErr');
R.ok('TronLink on Nile, invoice on mainnet: told to switch, nothing signed',
  /different Tron network/i.test(err) && (await page.evaluate(() => window.__tron.filter(c => c.sig).length)) === 0, err);
await ctx.close();

await browser.close(); srv.close();
const ok = R.done(errors);
process.exit(ok ? 0 : 1);
