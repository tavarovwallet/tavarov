/* Tron addresses, for /api/status and the merchant API.

   A Tron address is the same 20 bytes as an EVM address, written differently:
   the byte 0x41 in front, four bytes of checksum (double SHA-256) behind, all
   in base58 — "T…", 34 characters. The node's JSON-RPC (TronGrid /jsonrpc)
   speaks the EVM form: 0x and the same 20 bytes. So the shop and the buyer see
   "T…", and the chain is asked in hex.

   The checksum is checked on the way in. A mistyped address that still looks
   like "T…" must not quietly become some other 20 bytes: "not paid" about the
   wrong address would send the buyer to pay twice. */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

async function sha256(bytes){
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

function b58decode(str){
  let num = 0n;
  for (const ch of str){
    const i = B58.indexOf(ch);
    if (i < 0) return null;
    num = num * 58n + BigInt(i);
  }
  const bytes = [];
  while (num > 0n){ bytes.unshift(Number(num & 0xffn)); num >>= 8n; }
  for (const ch of str){ if (ch !== '1') break; bytes.unshift(0); }
  return new Uint8Array(bytes);
}

function b58encode(bytes){
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = '';
  while (num > 0n){ out = B58[Number(num % 58n)] + out; num /= 58n; }
  for (const b of bytes){ if (b !== 0) break; out = '1' + out; }
  return out;
}

/* "T…" → "0x…" (lowercase), or null when it is not a valid Tron address. */
export async function tronToHex(addr){
  if (typeof addr !== 'string' || !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)) return null;
  const raw = b58decode(addr);
  if (!raw || raw.length !== 25 || raw[0] !== 0x41) return null;
  const body = raw.slice(0, 21);
  const sum = (await sha256(await sha256(body))).slice(0, 4);
  for (let i = 0; i < 4; i++) if (sum[i] !== raw[21 + i]) return null;
  return '0x' + [...body.slice(1)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* "0x…" (20 bytes) → "T…". */
export async function hexToTron(hex){
  const h = String(hex || '').toLowerCase().replace(/^0x/, '').replace(/^41(?=[0-9a-f]{40}$)/, '');
  if (!/^[0-9a-f]{40}$/.test(h)) return null;
  const body = new Uint8Array(21);
  body[0] = 0x41;
  for (let i = 0; i < 20; i++) body[i + 1] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  const sum = (await sha256(await sha256(body))).slice(0, 4);
  const full = new Uint8Array(25);
  full.set(body); full.set(sum, 21);
  return b58encode(full);
}

export const isTronAddress = async a => (await tronToHex(a)) !== null;
