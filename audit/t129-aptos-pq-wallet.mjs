/* t129: post-quantum key of the Aptos account in NoN Wallet, 24 Dec 2026.
   The wallet runs in a real browser; the Aptos node is fake but strict: it
   checks every signature (ed25519 with TweetNaCl, SLH-DSA with the library the
   wallet ships), knows which key is on the account and answers with the same
   words the real network does (compared with devnet and mainnet on 24 Dec).
   1. no APT: explains, offers no button;   2. tick, password, four steps, done;
   3. before the change the network itself has accepted a signature by the new key;
   4. payments are signed with the key the account has now, on this phone and after
      restoring from the 12 words elsewhere;   5. back to the ordinary key;
   6. refusals, lies, lost connections: nothing is signed that we would regret;
   7. a stranger's key on the account: warning, no sending;   8. no workers: still signs;
   9. seven languages have every text;   10. no warning about names, which Aptos does not have.
   Run: cd audit && AUDIT_WWW=$PWD/../www node t129-aptos-pq-wallet.mjs */
import { boot, reporter, answerConfirm } from './boot.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), HERE = path.dirname(fileURLToPath(import.meta.url)), www = f => path.resolve(HERE, '../www/lib', f);
const APT = require(www('aptcore.js')), nacl = require(www('nacl-fast.min.js'));
const ctx = vm.createContext({ Uint8Array, console }); vm.runInContext(fs.readFileSync(www('slh-dsa.min.js'), 'utf8'), ctx); const SLH = vm.runInContext('SLH', ctx);
const R = reporter();

// ---------- a strict fake node ----------
function readTx(b){
  let i = 0; const take = n => b.slice(i, i += n), u = n => { let v = 0n; take(n).forEach((x, k) => { v |= BigInt(x) << BigInt(8 * k); }); return v; };
  const uleb = () => { let v = 0, s = 0, x; do { x = b[i++]; v |= (x & 127) << s; s += 7; } while (x & 128); return v; }, str = () => Buffer.from(take(uleb())).toString();
  const tag = () => { const k = uleb(); if (k === 7){ take(32); str(); str(); for (let n = uleb(); n--;) tag(); } else if (k === 6) tag(); };
  const t = { sender: APT.hex(take(32)), seq: u(8) }; if (uleb() !== 2) throw new Error('payload');
  take(32); t.fn = str() + '::' + str(); for (let n = uleb(); n--;) tag(); t.args = []; for (let n = uleb(); n--;) t.args.push(take(uleb()));
  t.maxGas = u(8); t.price = u(8); t.exp = u(8); t.chain = Number(u(1)); t.raw = b.slice(0, i);
  const top = uleb();
  if (top === 0){ take(1); t.pub = take(32); take(1); t.sig = take(64); t.kind = 'ed'; t.key = APT.addressOf(t.pub); t.good = nacl.sign.detached.verify(APT.signingMessage(t.raw), t.sig, t.pub); }
  else { const h = [uleb(), uleb(), uleb()].join(); if (top !== 4 || h !== '2,5,32') throw new Error('authenticator ' + top + ':' + h); t.pub = take(32); if (uleb() !== 4) throw new Error('signature kind'); t.sig = take(uleb()); t.kind = 'pq'; t.key = APT.pqAuthKey(t.pub); t.good = t.sig.length === 7856 && SLH.verify(t.sig, APT.signingMessage(t.raw), t.pub); }
  if (i !== b.length) throw new Error('tail');
  return t;
}
const net = { me: null, key: null, seq: 3n, apt: 0n, log: [], done: new Map(), mode: null };
const node = page => page.route(/https:\/\/[a-z.]*aptoslabs\.com\/.*/, async route => {
  const q = route.request(), p = new URL(q.url()).pathname.replace(/^\/v1/, ''), J = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
  if (net.mode === 'down') return route.abort('internetdisconnected');
  const no = code => J({ message: 'Invalid transaction: Type: Validation Code: ' + code, error_code: 'vm_error' }, 400);
  if (p === '/graphql') return J({ data: { fungible_asset_activities: [] } });
  if (p === '/view'){ const b = JSON.parse(q.postData()); return J([b.function === '0x1::coin::balance' ? String(net.apt) : '5000000']); }
  if (p.startsWith('/accounts/')){ const a = p.split('/')[2]; return J(a === net.me ? { sequence_number: String(net.seq), authentication_key: net.key } : { sequence_number: '0', authentication_key: a }); }
  if (p === '/estimate_gas_price') return J({ gas_estimate: 100 });
  if (p.startsWith('/transactions/by_hash/')){ const d = net.done.get(p.split('/').pop()); return d ? J({ type: 'user_transaction', success: true, vm_status: 'Executed successfully' }) : J({}, 404); }
  if (q.method() !== 'POST' || !/^\/transactions/.test(p)) return J({ chain_id: 1 });                       // the diagnostics ping
  const t = readTx(new Uint8Array(q.postDataBuffer())), key = t.sender === net.me ? net.key : t.sender, have = t.sender === net.me ? net.apt : 0n;
  const next = t.fn === 'account::rotate_authentication_key_call' ? APT.hex(t.args[0].slice(1)) : null;
  if (p === '/transactions/simulate'){
    net.log.push({ sim: true, ...t });
    if (t.sig.some(x => x)) return J({ message: 'Simulated transactions must not have a valid signature' }, 400);
    if (t.key !== key) return J([{ success: false, vm_status: 'INVALID_AUTH_KEY', gas_used: '0' }]);
    const says = net.mode === 'liar' ? '0x' + '66'.repeat(32) : next;
    return J([{ success: true, vm_status: 'Executed successfully', gas_used: t.kind === 'pq' ? '293' : '62', changes: next ? [{ type: 'write_resource', address: '0x1', data: { type: '0x1::x::Y', data: {} } }, { type: 'write_resource', address: t.sender, data: { type: '0x1::account::Account', data: { authentication_key: says } } }] : [] }]);
  }
  net.log.push(t);
  if (net.mode === 'refuse' && t.kind === 'pq') return no('INVALID_SIGNATURE');
  if (!t.good) return no('INVALID_SIGNATURE');
  if (t.key !== key) return no('INVALID_AUTH_KEY');
  if (t.sender === net.me && t.seq !== net.seq) return no(t.seq < net.seq ? 'SEQUENCE_NUMBER_TOO_OLD' : 'SEQUENCE_NUMBER_TOO_NEW');
  if (t.maxGas * t.price > have) return no('INSUFFICIENT_BALANCE_FOR_TRANSACTION_FEE');
  if (net.mode === 'lost before' && next) return route.abort('connectionreset');
  net.seq++; if (next) net.key = next;
  const hash = '0x' + crypto.createHash('sha256').update(Buffer.from(q.postDataBuffer())).digest('hex'); net.done.set(hash, true);
  if (net.mode === 'lost after' && next) return route.abort('connectionreset');
  return J({ hash }, 202);
});

// ---------- the person ----------
const { browser, page, errors } = await boot({ role: 'buyer' });
const words = await page.evaluate(() => wallet.mnemonic);
const seed = new Uint8Array(crypto.pbkdf2Sync(words, 'mnemonic', 2048, 64, 'sha512'));
net.me = net.key = APT.addressOf(nacl.sign.keyPair.fromSeed(await APT.keyFromSeed(seed)).publicKey);
const PQ = APT.pqAuthKey(SLH.publicKey(await APT.pqSeed(seed)));
await node(page); await page.evaluate(() => switchNetwork('aptos')); await page.waitForTimeout(900);
const open = async p => { await p.evaluate(() => { tab = 'settings'; renderWalletState(); }); await p.locator('#pqRow').click(); await p.waitForFunction(() => pqUi && pqUi.key, null, { timeout: 20000 }); };
const buttons = p => p.evaluate(() => [...document.querySelectorAll('#pqSheet button')].map(b => b.textContent));
const chip = p => p.evaluate(() => { tab = 'wallet'; renderWalletState(); const c = document.getElementById('pqChip'); return c.classList.contains('hidden') ? null : c.textContent; });
async function turn(p, mode = null){
  net.mode = mode === 'down' ? null : mode; net.log = []; await open(p);
  if (await p.locator('#pqSheet .check').count()) await p.locator('#pqSheet .check').click();
  await p.locator('#pqSheet .btn').first().click(); if (mode === 'down') net.mode = 'down';
  await answerConfirm(p); await p.waitForFunction(() => pqUi && !pqUi.step && pqUi.note && pqUi.key, null, { timeout: 60000 }); net.mode = null;
  const r = await p.evaluate(() => { const o = { note: pqUi.note, bad: pqUi.bad }; closePqSheet(); return o; }); r.sent = net.log.filter(t => !t.sim); return r;
}
async function pay(p){
  net.log = []; await p.evaluate(() => { tab = 'pay'; setPayMode('transfer'); }); await p.waitForTimeout(200);
  await p.fill('#sendTo', '0x' + '22'.repeat(32)); await p.fill('#sendAmount', '1.5'); await p.selectOption('#sendCurrency', 'USDT');
  await p.evaluate(() => reviewSend()); await p.waitForTimeout(250); p.evaluate(() => doSend()); await answerConfirm(p);
  await p.waitForFunction(() => !document.getElementById('sendResult').classList.contains('hidden') && !document.getElementById('confirmSendBtn').disabled, null, { timeout: 60000 });
  return { text: await p.evaluate(() => document.getElementById('sendResult').innerText), sent: net.log.filter(t => !t.sim) };
}

await open(page);
R.ok('1. no APT: says how much is needed and offers nothing but «Закрыть»', /0\.003 APT/.test(await page.innerText('#pqSheet')) && (await buttons(page)).join() === 'Закрыть', (await buttons(page)).join());
await page.evaluate(() => closePqSheet()); net.seq = 0n; net.apt = 500000n; await open(page);
R.ok('1. a new account: its first transaction costs more, so more is asked for', /0\.008 APT/.test(await page.innerText('#pqSheet')) && (await buttons(page)).join() === 'Закрыть');
await page.evaluate(() => closePqSheet()); net.seq = 3n; net.apt = 50000000n;
let s = await pay(page); R.ok('1. ordinary key: a payment signed with ed25519', s.sent.length === 1 && s.sent[0].kind === 'ed' && s.sent[0].good);
await open(page); R.ok('2. the button waits for the tick', await page.locator('#pqSheet .btn').first().isDisabled());
await page.locator('#pqSheet .check').click(); await page.locator('#pqSheet .btn').first().click(); await page.waitForTimeout(500);
const top = await page.evaluate(() => { const r = document.getElementById('confirmPass').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).id; });
R.ok('2. the password dialog lies on top of the sheet', top === 'confirmPass', top);
await page.evaluate(() => confirmCancel()); await page.waitForTimeout(150); R.ok('2. cancelled: nothing is sent, the key is the same', net.log.filter(t => !t.sim).length === 1 && net.key === net.me); await page.evaluate(() => closePqSheet());

let r = await turn(page, 'down'); R.ok('6. no connection: honest words, nothing changed', r.bad && !r.sent.length && net.key === net.me && /не ответила, ничего не изменилось/.test(r.note), r.note);
r = await turn(page, 'refuse'); R.ok('6. the network does not accept the new key: the change is not even signed', r.bad && r.sent.length === 1 && r.sent[0].sender === PQ && net.key === net.me, r.note);
r = await turn(page, 'liar'); R.ok('6. the trial shows another key: not signed', r.bad && r.sent.length === 1 && net.key === net.me, r.note);
r = await turn(page, 'lost before'); R.ok('6. the change got lost on the way: does not claim success', r.bad && net.key === net.me && /не подтвердила/.test(r.note), r.note);
R.ok('6. after all this the ordinary key still pays', (s = await pay(page)).sent.length === 1 && s.sent[0].kind === 'ed' && s.sent[0].good); R.ok('6. and there is no mark', await chip(page) === null);

r = await turn(page); const [probe, change] = r.sent;
R.ok('2. switched on', !r.bad && net.key === PQ, r.note);
R.ok('3. first a free check: from the new key\'s own empty account, a fee nobody can pay, a good signature', r.sent.length === 2 && probe.kind === 'pq' && probe.good && probe.sender === PQ && probe.maxGas * probe.price === 2n * 10n ** 16n);
R.ok('3. then one change signed with the ordinary key', change.kind === 'ed' && change.good && change.fn === 'account::rotate_authentication_key_call' && APT.hex(change.args[0].slice(1)) === PQ);
R.ok('4. the mark is on the main screen', /Постквантовый ключ включён/.test(await chip(page) || ''));
s = await pay(page); R.ok('4. a payment signed with the new key', s.sent.length === 1 && s.sent[0].kind === 'pq' && s.sent[0].good && s.sent[0].sender === net.me && /отправлена/.test(s.text), s.text.slice(0, 80));

const two = await boot({ role: 'buyer', raw: true }); await node(two.page);
await two.page.evaluate(() => chooseRole('buyer')); await two.page.evaluate(w => { document.getElementById('importSeedBlock').classList.remove('hidden'); document.getElementById('importSeedInput').value = w; return doImport(); }, words);
await two.page.fill('#newPass', 'testpassword1'); await two.page.fill('#newPass2', 'testpassword1'); await two.page.evaluate(() => savePassword()); await two.page.waitForFunction(() => flowStage === 'ready', null, { timeout: 30000 }); await two.page.waitForTimeout(1200); await two.page.evaluate(() => closeBackupSheet());
await two.page.evaluate(() => switchNetwork('aptos')); await two.page.waitForTimeout(2500);
R.ok('4. restored from the 12 words: the mark appears by itself', !!await chip(two.page));
await two.page.evaluate(() => { window.Worker = function(){ throw new Error('no workers here'); }; });
s = await pay(two.page); R.ok('8. restored, no workers: signs on the page with the same key', s.sent.length === 1 && s.sent[0].kind === 'pq' && s.sent[0].good, s.text.slice(0, 80));
r = await turn(two.page); R.ok('5. back to the ordinary key, signed with the new one, no free check needed', !r.bad && net.key === net.me && r.sent.length === 1 && r.sent[0].kind === 'pq', r.note);
s = await pay(page); R.ok('5. the first phone notices it by itself', s.sent.length === 1 && s.sent[0].kind === 'ed' && s.sent[0].good); R.ok('5. and takes the mark off', await chip(page) === null);
r = await turn(page, 'lost after'); R.ok('6. the change went through but the answer got lost: says «Готово»', !r.bad && net.key === PQ, r.note);
await two.browser.close();

const stranger = APT.addressOf(nacl.sign.keyPair().publicKey); net.key = stranger; await page.evaluate(() => pqAsked.clear()); await page.evaluate(() => { tab = 'wallet'; renderWalletState(); }); await page.waitForTimeout(1500);
R.ok('7. a stranger\'s key: warning on the main screen', /не пополняйте/.test(await chip(page) || ''), await chip(page));
s = await pay(page); R.ok('7. a stranger\'s key: refused before anything is signed', !s.sent.length && /не из вашей фразы/.test(s.text), s.text.slice(0, 110));
await open(page); R.ok('7. and there is nothing to press', (await buttons(page)).join() === 'Закрыть'); await page.evaluate(() => closePqSheet());

const names = await page.evaluate(() => { tab = 'settings'; renderWalletState(); const seen = () => !document.getElementById('myNameGroup').classList.contains('hidden'); const here = seen(); switchNetwork('bnb'); renderWalletState(); const there = seen(); switchNetwork('aptos'); return [here, there]; });
R.ok('10. settings on Aptos: no false alarm about names, which exist elsewhere', names[0] === false && names[1] === true, names.join());

const gaps = await page.evaluate(() => Object.keys(LANGS).flatMap(l => Object.keys(PQ_TXT.ru).filter(k => !(PQ_TXT[l] && PQ_TXT[l][k]) || (/%f/.test(PQ_TXT.ru[k]) !== /%f/.test(PQ_TXT[l][k]))).map(k => l + '.' + k)));
R.ok('9. every language has every text', !gaps.length, gaps.join(' '));
await browser.close();
const pass = R.done(errors.filter(x => !/requestfailed|ERR_|Failed to load resource|net::/.test(x)));
process.exit(pass ? 0 : 1);
