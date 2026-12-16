/* t117: Tron on the invoice page (www/invoice.html).

   1. As committed (TRON_PAY = null): no Tron button, nothing changes.
   2. With an address (served with a fake one):
      - the Tron button is shown; choosing it asks for a "T…" address and
        allows only USDT;
      - a valid T… address and 5 USDT give an invoice for net tron, USDT,
        merchant T…; the link opens pay.html with the same invoice;
      - a T… address with a wrong checksum is refused with the Tron text;
      - a 0x address is refused for Tron;
      - the 0x wallet remembered for BNB Chain stays where it was.
   3. The "direct to wallet" code is not offered for Tron (it would bypass the
      contract, and wallets read no tron: code from us).

   Run: cd audit && node t117-tron-invoice.mjs */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reporter } from './boot.mjs';
const T = await import('../functions/api/_tron.js');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.resolve(HERE, '../www'), PORT = 8837;
const R = reporter();
const PAY = '0x' + '99'.repeat(19) + 'b2';
const MERCHANT_T = await T.hexToTron('0x' + '73'.repeat(20));
const EVM = '0x73BBaAbB4c9Ee01e3Bf7C9D0Fd5C0b3f0D1eF432';

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')){ res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"paid":false}'); }
  let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
  const on = rel === 'invoice-on';
  if (on) rel = 'invoice';
  if (!path.extname(rel)) rel += '.html';
  const f = path.join(WWW, rel);
  if (!f.startsWith(WWW) || !fs.existsSync(f)){ res.writeHead(404); return res.end(); }
  let body = fs.readFileSync(f);
  if (on){
    const s = body.toString('utf8'), line = /^const TRON_PAY = [^\n]*$/m;
    if (!line.test(s)) throw new Error('TRON_PAY line not found in invoice.html');
    body = Buffer.from(s.replace(line, "const TRON_PAY = '" + PAY + "';"), 'utf8');
  }
  res.writeHead(200, { 'content-type': rel.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
  res.end(body);
});
await new Promise(r => srv.listen(PORT, r));

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
const errors = [];
async function fresh(){
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: 'en-US' });
  await ctx.addInitScript(evm => { try{ localStorage.setItem('__seeded', '1'); } catch(e){} }, EVM);
  const page = await ctx.newPage();
  await ctx.route(u => /trongrid|publicnode|binance|drpc|base\.org|coingecko/.test(u.host), route => {
    const w = '0x' + '1'.padStart(64, '0');
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: w }) });
  });
  page.on('pageerror', e => errors.push(String(e.message)));
  return { ctx, page };
}
async function setWallet(page, v){
  if (await seen(page, '#whoBar')) await page.click('#whoEdit');
  await page.fill('#wallet', v);
}
const seen = (page, sel) => page.evaluate(s => { const el = document.querySelector(s);
  return !!el && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none'; }, sel);

// 1. off
let { ctx, page } = await fresh();
await page.goto('http://localhost:' + PORT + '/invoice'); await page.waitForTimeout(400);
R.ok('off: no Tron button', !(await seen(page, '#netSeg button[data-v="tron"]')));
R.ok('off: NETS without tron', await page.evaluate(() => TRON_PAY === null && !NETS.includes('tron')));
await ctx.close();

// 2. on
({ ctx, page } = await fresh());
await page.goto('http://localhost:' + PORT + '/invoice-on'); await page.waitForTimeout(400);
// remember an EVM wallet first
await page.fill('#wallet', EVM); await page.dispatchEvent('#wallet', 'change');
R.ok('on: Tron button shown', await seen(page, '#netSeg button[data-v="tron"]'));
await page.click('#netSeg button[data-v="tron"]'); await page.waitForTimeout(200);
R.ok('Tron chosen: wallet field empty and asks for T…', (await page.inputValue('#wallet')) === '' && (await page.getAttribute('#wallet', 'placeholder')) === 'T…');
R.ok('Tron hint names TronLink and TRX', /TronLink/.test(await page.textContent('#netHint')) && /TRX/.test(await page.textContent('#netHint')));
R.ok('only USDT can be chosen', await page.evaluate(() => {
  const b = v => document.querySelector('#curSeg button[data-v="' + v + '"]');
  return b('USDC').disabled && !b('USDT').disabled && document.getElementById('cur').value === 'USDT'; }));

await setWallet(page, EVM); await page.fill('#amount', '5');
await page.click('#makeBtn'); await page.waitForTimeout(300);
R.ok('a 0x address is refused for Tron', /Tron wallet address/.test(await page.textContent('#formErr')) && await seen(page, '#formErr'));

await setWallet(page, MERCHANT_T.slice(0, -1) + (MERCHANT_T.endsWith('7') ? '8' : '7'));
await page.click('#makeBtn'); await page.waitForTimeout(300);
R.ok('a T… address with a wrong checksum is refused', /Tron wallet address/.test(await page.textContent('#formErr')) && await page.evaluate(() => inv === null));

await setWallet(page, MERCHANT_T);
await page.click('#makeBtn'); await page.waitForTimeout(500);
const made = await page.evaluate(() => inv && { m: inv.m, net: inv.net, c: inv.c, a: inv.a, h: inv.h, s: inv.s, url: payUrl() });
R.ok('invoice made: net tron, USDT, 5, merchant T…', !!made && made.net === 'tron' && made.c === 'USDT' && made.a === '5' && made.m === MERCHANT_T, JSON.stringify(made));
const back = made ? JSON.parse(Buffer.from(made.url.split('#p=')[1], 'base64url').toString('utf8')) : {};
R.ok('the link opens pay.html with the same invoice', made && /\/pay\.html#p=/.test(made.url) && back.net === 'tron' && back.m === MERCHANT_T && back.h === made.h && back.s > 0);
R.ok('no "direct to wallet" code for Tron', !(await seen(page, '#qrSeg')) && (await page.evaluate(() => walletUrl())) === null);
R.ok('the BNB Chain wallet is still remembered', await page.evaluate(e => walletBy.evm === e && walletBy.tron !== e, EVM));
await ctx.close();

await browser.close(); srv.close();
process.exit(R.done(errors) ? 0 : 1);
