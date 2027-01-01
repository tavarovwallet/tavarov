/* The printed card with a reusable code is drawn by one file in two places: the
   till and the sticker page of NoN Wallet. The copies must stay the same, and
   what is written on the card must exist in every language of the till. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const root = new URL('..', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
let bad = 0; const ok = (name, cond, more = '') => { if (!cond){ bad++; console.log('FAILED', name, more); } };
ok('www/card.js is till/www/lib/card.js', read('www/card.js') === read('till/www/lib/card.js'), 'cp till/www/lib/card.js www/card.js');
const { LANGS, WORDS } = createRequire(import.meta.url)('../till/www/words.js');
const page = read('www/sticker.html'), script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
const pick = name => new Function(`return (${script.slice(script.indexOf('= {', script.indexOf('const ' + name + ' =')) + 2, script.indexOf('};', script.indexOf('const ' + name + ' =')) + 1)})`)();
const CAP = pick('CAP'), UI = pick('WORDS'), keys = Object.keys(UI.en);
for (const l of Object.keys(LANGS)){
  ok(l + ': the same words on both cards', CAP[l] && CAP[l][0] === ['USDT', WORDS[l].or, 'USDC'].join(' ') && CAP[l][1] === WORDS[l].scanPay, JSON.stringify(CAP[l]));
  ok(l + ': every line of the sticker page', UI[l] && keys.every(k => typeof UI[l][k] === 'string' && UI[l][k].trim()) && Object.keys(UI[l]).length === keys.length, l);
}
for (const k of page.matchAll(/data-t="([a-zA-Z]+)"/g)) ok('a word for ' + k[1], keys.includes(k[1]));
console.log(bad ? bad + ' failed' : 'card: all ok'); process.exit(bad ? 1 : 0);
