/* Telegram bot: Aptos (17 Dec 2026). Off until the module is published
   (no button, /aptos says "coming soon"); then /network shows Aptos, the bot
   asks for the Aptos address, the invoice is on Aptos with Petra/OKX buttons,
   and the "paid" message links the Aptos explorer. */
import fs from 'node:fs';
const BOT = await import(new URL('../functions/api/tg/[[path]].js', import.meta.url).href);
const TG = await import(new URL('../functions/api/_tg.js', import.meta.url).href);
const AP = await import(new URL('../functions/api/_apt.js', import.meta.url).href);
AP.APTNETS.aptos.module = null;   // "off" = no module address; "on" comes from TAVAROV_APT_MODULE
let okN = 0, badN = 0;
const ok = (n, c, d) => { if (c) okN++; else badN++; console.log((c ? 'OK   ' : 'FAIL ') + n + (d !== undefined && d !== '' ? '  [' + String(d).slice(0, 200) + ']' : '')); };
const fx = JSON.parse(fs.readFileSync(new URL('../aptos/fixtures/localnet-pay-tx.json', import.meta.url), 'utf8'));
const MOD = fx.payload.function.split('::')[0];

const map = new Map();
const KV = { async get(k){ const v = map.get(k); return v === undefined ? null : v; }, async put(k, v){ map.set(k, v); }, async delete(k){ map.delete(k); } };
const { newDB } = await import('./payment-db.mjs');      // счета и очереди с октября лежат в D1
const envOff = { TILL: KV, PAYMENTS_DB: newDB(), V1_NO_THROTTLE: 1, TG_BOT_TOKEN: '8123456789:AAH_test_token_not_real_000000000000' };
const env = Object.assign({}, envOff, { TAVAROV_APT_MODULE: MOD });
const sent = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith('https://api.telegram.org/')){
    sent.push({ method: u.split('/').pop(), body: JSON.parse(init.body || '{}') });
    return { status: 200, ok: true, json: async () => ({ ok: true, result: true }) };
  }
  throw new Error('no net ' + u);
};
await KV.put('tg:me', JSON.stringify({ username: 'tavarov_pay_bot' }));
const SECRET = await TG.hookSecret(envOff);
let upd = 1;
const CHAT = 777000222;
const post = (e, body) => BOT.handle(new Request('https://wallet.tavarov.com/api/tg', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': SECRET }, body: JSON.stringify(body) }), e, () => {});
const msg = (e, text) => post(e, { update_id: upd++, message: { message_id: 1, text, chat: { id: CHAT, type: 'private' }, from: { id: CHAT, first_name: 'A', language_code: 'ru' } } });
const cb = (e, data) => post(e, { update_id: upd++, callback_query: { id: 'q' + upd, data, from: { id: CHAT, language_code: 'ru' }, message: { chat: { id: CHAT } } } });
const last = () => sent.filter(x => x.method === 'sendMessage').slice(-1)[0] || { body: {} };
const user = () => JSON.parse(map.get('tg:u:' + CHAT));
const buttons = m => ((m.reply_markup && m.reply_markup.inline_keyboard) || []).flat();
const EVM = '0x9B68E34De911333310188C5fAcC0fe8ABc1d5dD1';
const AW = '0x' + '5d'.repeat(32);

await msg(envOff, '/start'); await msg(envOff, EVM); await cb(envOff, 'skip');
await msg(envOff, '/network');
ok('off: no Aptos button', !buttons(last().body).some(b => b.callback_data === 'n:aptos'), JSON.stringify(buttons(last().body).map(b => b.text)));
await msg(envOff, '/aptos');
ok('off: /aptos says coming soon', /скоро/.test(last().body.text), last().body.text);
await cb(envOff, 'n:aptos');
ok('off: a forged n:aptos does not switch', user().net !== 'aptos', user().net);

await msg(env, '/network');
ok('on: Aptos button shown', buttons(last().body).some(b => b.callback_data === 'n:aptos'));
await cb(env, 'n:aptos');
ok('choosing Aptos asks for the Aptos address', /адрес в Aptos/.test(last().body.text) && user().step === 'apt', last().body.text);
await msg(env, 'hello');
ok('not an address: explained', /не адрес кошелька Aptos/.test(last().body.text), last().body.text);
await msg(env, AW);
ok('address saved, invoices on Aptos', user().aw === AW && user().net === 'aptos' && /Aptos/.test(last().body.text), JSON.stringify(user()));
ok('the BNB wallet is untouched', user().w === EVM);
await msg(env, '25 кофе');
const m = last().body;
ok('invoice is on Aptos', /Aptos/.test(m.text), m.text);
const bs = buttons(m);
ok('Petra and OKX buttons under the invoice', bs.some(b => /Petra/.test(b.text) && /wallet\.tavarov\.com\/pay\?p=/.test(b.url)) && bs.some(b => /okx\.com/.test(b.url || '')), JSON.stringify(bs.map(b => b.text)));
const recKey = [...map.keys()].find(k => /^v1:inv:/.test(k) && JSON.parse(map.get(k)).net === 'aptos');
const rec = recKey && JSON.parse(map.get(recKey));
ok('invoice record: Aptos merchant address, 25 USDT', rec && rec.am === AW && rec.a === '25' && rec.c === 'USDT', JSON.stringify(rec).slice(0, 160));
ok('it waits in the timer queue', env.PAYMENTS_DB.pending().some(e => e.h === rec.h));
ok('explorer link for Aptos', TG.txUrl('aptos', '0xabc') === 'https://explorer.aptoslabs.com/txn/0xabc?network=mainnet');

// module switched off again later: the bot falls back to BNB, never a dead invoice
await msg(envOff, '10');
ok('off again: invoice goes to BNB, not a dead Aptos one', !/Aptos/.test(last().body.text) || /скоро/.test(last().body.text), last().body.text);

console.log('\n--- ' + okN + ' of ' + (okN + badN) + ' ---');
process.exit(badN ? 1 : 0);
