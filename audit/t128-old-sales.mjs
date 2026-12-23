/* Возврат за покупку, которой больше часа (23.12.2026).

   Узлы BNB Chain помнят журнал контракта только за 10 000 блоков — час с
   небольшим. Список оплат для возврата поэтому брал лишь последний час или
   показывал ошибку. Теперь номера операций подсказывает наш сервер, а сумму,
   покупателя и контракт кошелёк читает из самой операции. Проверяем и пользу
   (старая покупка на месте, деньги уходят тому, кто платил), и недоверие:
   чужая, поддельная или неудачная операция из подсказки в список не попадает. */
import { boot, reporter, answerConfirm } from './boot.mjs';
import { start, state, paidLog, ADDR } from './mocknode.mjs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require((process.env.AUDIT_WWW || '/home/claude/apk/www') + '/lib/ethers.umd.min.js'), E = L.ethers || L;

const srv = await start(8557), R = reporter();
const { browser, page, errors } = await boot({ role: 'seller', lang: 'en', rpc: 'http://localhost:8557' });
await page.evaluate(A => { Object.assign(CONTRACTS.bnbMainnet, A); MAINNET.bnb.tokens.USDT = { contract: A.usdt, decimals: 6 }; delete MAINNET.bnb.tokens.USDC; payVersionCache = {}; }, ADDR);
const me = await page.evaluate(() => wallet.evm.address), HEAD = 141_000_000, DAY = 86400, now = Math.floor(Date.now() / 1000);
state.block = HEAD; state.payVersion = 2; state.balances[me.toLowerCase()] = { native: 1, USDT: 500, TVR: 0 };
const buyer = i => '0x' + (0x1000 + i).toString(16).padStart(40, '7'), inv = i => '0x' + (0xabc000 + i).toString(16).padStart(64, '0'), tx = i => '0x' + (0xf0000 + i).toString(16).padStart(64, '0');
const sale = (i, daysAgo, o = {}) => {
  const block = Math.round(HEAD - daysAgo * DAY / 0.45);
  const l = Object.assign(paidLog({ merchant: o.merchant || me, payer: buyer(i), token: ADDR.usdt, toMerchant: E.utils.parseUnits((9.9 * i).toFixed(6), 6), fee: E.utils.parseUnits((0.1 * i).toFixed(6), 6),
    reward: 0, invoice: inv(i), block }), { transactionHash: tx(i), blockNumber: '0x' + block.toString(16), logIndex: '0x' + i.toString(16) });
  if (o.address) l.address = o.address;
  (state.receipts ||= {})[tx(i)] = o.silent ? null : { transactionHash: tx(i), status: o.status || '0x1', blockNumber: l.blockNumber, logs: [l], gasUsed: '0x5208', cumulativeGasUsed: '0x5208', contractAddress: null,
    from: buyer(i), to: ADDR.pay, transactionIndex: '0x0', blockHash: '0x' + '22'.repeat(32), logsBloom: '0x' + '00'.repeat(256), type: '0x0' };
  return { tx: tx(i), at: Math.round(now - daysAgo * DAY), log: l };
};
/* Узел, как настоящий: старше 10 000 блоков журнала не даёт — просто пусто. */
const hints = []; for (let i = 1; i <= 13; i++) hints.push(sale(i, i));              // по одной покупке в день
const bad = [sale(21, .5, { address: '0x' + '66'.repeat(20) }), sale(22, .6, { merchant: '0x' + '55'.repeat(20) }), sale(23, .7, { status: '0x0' }), sale(24, .8, { silent: true })];
let asked = [], down = false;
await page.route('**/api/sales**', r => {
  const q = new URL(r.request().url()).searchParams; asked.push(Object.fromEntries(q));
  if (down) return r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"storage is not answering"}' });
  const all = [...bad, ...hints], a = all.slice(+q.get('offset'), +q.get('offset') + +q.get('limit'));
  r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sales: a.map(({ tx, at }) => ({ tx, at })), more: all.length > +q.get('offset') + a.length }) });
});
await page.evaluate(() => { tab = 'pay'; setPayMode('kassa'); });
await page.waitForTimeout(400);
const load = async more => { await page.evaluate(m => loadIncoming(m), more); await page.waitForTimeout(300);
  return page.evaluate(() => ({ text: document.getElementById('incomingList').textContent, rows: document.querySelectorAll('#incomingList .tx-item').length, buttons: [...document.querySelectorAll('#incomingList button')].map(b => b.textContent) })); };

let v = await load();
if (process.env.SHOT){ await page.evaluate(() => document.getElementById('incomingPanel').scrollIntoView()); await page.waitForTimeout(400); await page.screenshot({ path: process.env.SHOT }); }
R.ok('покупка недельной давности в списке', /\+70 USDT/.test(v.text), v.text.replace(/\n/g, ' ').slice(0, 200));
R.ok('поддельный контракт, чужой продавец, неудачная и ненайденная операции — не показаны', !/\+2[1-4]0 USDT/.test(v.text));
R.ok('у каждой покупки есть время', (v.text.match(/\d\d:\d\d/g) || []).length === v.rows, v.rows + ' строк');
R.ok('у сервера спрашиваем только свой адрес и свою сеть', asked.every(q => q.net === 'bnb' && q.to === me), JSON.stringify(asked[0]));
R.ok('есть ещё более ранние — кнопка внизу', v.buttons.at(-1) === 'Show earlier payments', v.buttons.at(-1));
v = await load(true);
R.ok('«более ранние» показали все тринадцать, новые сверху', v.rows === 13 && v.text.indexOf('+10 USDT') < v.text.indexOf('+130 USDT'), v.rows + ' строк');
R.ok('больше показывать нечего — кнопки нет', !v.buttons.includes('Show earlier payments'));

/* Свежая оплата, которой сервер ещё не видел, — из журнала сети, без повтора. */
state.logs = [Object.assign(sale(31, 0.001).log), hints[0].log];
v = await load();
R.ok('свежая оплата видна до того, как о ней узнал сервер', /\+310 USDT/.test(v.text));
R.ok('одна и та же оплата из двух источников — одна строка', (v.text.match(/\+10 USDT/g) || []).length === 1);

/* Возврат за покупку семидневной давности: через контракт и тому, кто платил. */
page.on('dialog', d => d.accept());
state.sent.length = 0;
const i7 = await page.evaluate(() => incoming.findIndex(it => ethers.utils.formatUnits(it.gross, it.decimals) === '70.0'));
const going = page.evaluate(i => doRefund(i), i7).catch(() => {});
await answerConfirm(page).catch(() => {}); await going; await page.waitForTimeout(6000);
const iR = new E.utils.Interface(['function refund(bytes32 invoice, uint256 amount)']), rf = state.sent.find(x => x.data.startsWith(iR.getSighash('refund')));
const a = rf && iR.decodeFunctionData('refund', rf.data);
R.ok('ВОЗВРАТ ЗА СТАРУЮ ПОКУПКУ: тот же счёт, вся сумма, наш контракт', !!a && a[0] === inv(7) && a[1].toString() === '70000000' && rf.to.toLowerCase() === ADDR.pay.toLowerCase(), a ? a[0].slice(-6) + ' ' + a[1] : 'не отправлен');

/* Сервер молчит — остаётся то, что даёт сеть; ошибки вместо списка нет. */
down = true; v = await load();
R.ok('сервер молчит — видны оплаты из сети', v.rows === 1 && /\+310 USDT/.test(v.text), v.text.replace(/\n/g, ' ').slice(0, 120));
const good = R.done(errors.filter(e => !/ERR_TUNNEL|coingecko|Failed to load resource|net::ERR_/i.test(e)));
await browser.close(); srv.close(); process.exit(good ? 0 : 1);
