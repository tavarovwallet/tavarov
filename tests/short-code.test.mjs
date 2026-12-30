/* The code on the screen is the short line that every released NoN Wallet reads
   (see "Код на экране" in www/pay.html). The same maker stands in four files;
   here: they are one and the same, the line is never longer than a grid of 57
   dots holds, and the scanner of version 1.1.0 understands it. The whole walk
   through the running pages is audit/qr-codes.py. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { codeOf } from '../functions/api/_tg.js';
const read = createRequire(import.meta.url)('./released-scanner.cjs');
const maker = f => { const s = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), i = s.indexOf('function shortCode(o, base){'); assert.ok(i > 0, f); return s.slice(i, s.indexOf('\n}\n', i) + 3); };
const files = ['www/pay.html', 'www/invoice.html', 'www/index.html', 'functions/api/_tg.js'], text = maker(files[0]);
for (const f of files) assert.equal(maker(f), text, f + ': the same maker everywhere');
const make = new Function(text + 'return shortCode')(), W = 'https://wallet.tavarov.com/pay';
const EVM = '0x98AB7AC1e7002288a4Ef58E22f71E66c0E6bA2B2', SOL = '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV', APT = '0x' + '5a'.repeat(32), h = '0x' + 'c4'.repeat(32);
const names = ['', 'Brew & Co', '100% + A&B = C', 'Кофейня на углу «У Анны & Ко»', 'Çiğdem’in Köşe Kahvesi ve Tatlıları', '☕️ '.repeat(20), 'x'.repeat(500), '\ud83d', '<img src=x onerror=alert(1)>', '%E0%A4%A', 'a  \n b', '…'];
let n = 0;
for (const [net, m] of [['bnb', EVM], ['eth', EVM], ['base', EVM], ['xlayer', EVM], ['bnbTestnet', EVM], ['solana', SOL], ['aptos', APT]])
  for (const name of names) for (const a of ['0.01', '12.50', '999999999999.123456']) for (const o of [undefined, 'WC-10457', 'счёт-1798663129885']){
    const c = net === 'base' ? 'USDC' : 'USDT', u = make({ m, net, c, a, h, t: 1999999999, o, n: name, i: 'Капучино × 2', api: 1 }, W);
    assert.ok(u.length <= 268 && /^[\x21-\x7e]+$/.test(u), u.length + ' ' + u);
    const r = read(u); assert.deepEqual([r.m, r.net, r.cur, r.amt, r.inv], [m, net, c, a, h]);
    const clean = String(name).replace(/\s+/g, ' ').trim();
    if (r.name.endsWith('…') && r.name !== clean) assert.ok(clean.startsWith(r.name.slice(0, -1)), r.name); else assert.ok(r.name === clean || r.name === '', JSON.stringify([r.name, clean]));
    n++;
  }
assert.equal(read(make({ m: EVM, net: 'bnb', c: 'USDT', a: '5', h, n: 'A & B 100% + C' }, W)).name, 'A & B 100% + C');
/* The bot starts from the whole link; what it cannot take apart it draws as it is. */
const link = W + '#p=' + Buffer.from(JSON.stringify({ m: EVM, a: '5', c: 'USDT', h, net: 'bnb', n: 'Кофейня' })).toString('base64url') + '&lang=ru';
assert.equal(read(codeOf(link)).name, 'Кофейня'); assert.equal(codeOf('https://example.com/x'), 'https://example.com/x');
/* tavarov.com/pay has its own one-line maker without names. */
const site = fs.readFileSync(new URL('../site/instant.js', import.meta.url), 'utf8').match(/const shortCode = (o => .*);\n/)[1];
assert.equal(new Function('return ' + site)()({ m: EVM, net: 'bnb', c: 'USDT', a: '5', h, t: 1999999999 }), make({ m: EVM, net: 'bnb', c: 'USDT', a: '5', h, t: 1999999999 }, W));
console.log('short-code: ' + n + ' lines, ok');
