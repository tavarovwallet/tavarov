/* GET /api/v1/rate/EUR: только с ключом, источник молчит — ошибка, не догадка. */
import crypto from 'node:crypto';
const { onRequest } = await import('../functions/api/v1/[[path]].js');
let bad = 0; const t = (n, c, i = '') => { if (!c) bad++; console.log((c ? 'OK   ' : 'ПРОВАЛ ') + n + (c ? '' : ' [' + i + ']')); };
const key = 'tp_live_' + 'k'.repeat(43), hash = crypto.createHash('sha256').update(key).digest('hex');
const src = await (await import('node:fs/promises')).readFile(new URL('../functions/api/v1/[[path]].js', import.meta.url), 'utf8');
const pre = src.match(/const kKey\s*=\s*\w+\s*=>\s*'([^']+)'/)[1];
const rec = JSON.stringify({ w: '0x' + '11'.repeat(20), mode: 'live', ct: 1 });
const env = { V1_NO_THROTTLE: 1, TILL: { get: async k => k === pre + hash ? rec : null, put: async () => {}, delete: async () => {} } };
let answer = { rates: { USD: 1.07 } }, asked = [];
globalThis.fetch = async u => { asked.push(String(u)); if (!answer) throw new Error('молчит'); return new Response(JSON.stringify(answer)); };
const get = async (cur, k = key) => { const r = await onRequest({ request: new Request('https://wallet.tavarov.com/api/v1/rate/' + cur, { headers: { authorization: 'Bearer ' + k } }), env, waitUntil() {} }); return [r.status, await r.json()]; };
let r = await get('EUR'); t('EUR — курс', r[0] === 200 && r[1].usd === '1.07' && r[1].currency === 'EUR', JSON.stringify(r));
asked = []; r = await get('usd'); t('USD — ровно 1, без запроса', r[0] === 200 && r[1].usd === '1' && !asked.length, JSON.stringify(r));
r = await get('EUR', 'tp_live_' + 'x'.repeat(43)); t('чужой ключ — 401', r[0] === 401, r[0]);
asked = []; r = await get('EU1'); t('не код валюты — 400, наружу не ходим', r[0] === 400 && !asked.length, r[0]);
answer = null; r = await get('GBP'); t('источники молчат — 503', r[0] === 503, r[0]);
answer = { rates: { USD: 0 } }; r = await get('GBP'); t('ноль вместо курса — 503', r[0] === 503, r[0]);
process.exit(bad ? 1 : 0);
