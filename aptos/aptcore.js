/* aptcore.js — Aptos for NoN Wallet without npm packages.

   One file that runs unchanged in a browser page and in Node 18+. Needs only
   TweetNaCl (window.nacl in the wallet, already loaded there for Solana) for
   ed25519. Pasted into the wallet like solana/solcore.js.

   What it does
     sha3_256(bytes)            SHA3-256 (FIPS 202), the hash Aptos uses
     keyFromSeed(bip39Seed)     m/44'/637'/0'/0'/0' (SLIP-0010 ed25519), the
                                path Petra and the Aptos SDK use
     addressOf(publicKey)       sha3_256(publicKey || 0x00)
     entryFunction(...)         BCS of an entry function call
     rawTransaction(...)        BCS of a RawTransaction
     signedTransaction(...)     BCS of a SignedTransaction (ed25519)
     pqSeed, pqAuthKey, pqSignedTransaction, pqSimulationTransaction
                                the same for a post-quantum key (AIP-137,
                                SLH-DSA-SHA2-128s); the signature itself comes
                                from lib/slh-dsa.min.js
     args: addr(), u64(), bytes(), bool()   BCS-encoded arguments

   Checked against the official Aptos TS SDK in audit/t124-aptcore.mjs. */
(function(root){
  'use strict';

  // ---------- SHA3-256 ----------
  const RC = [1n, 0x8082n, 0x800000000000808an, 0x8000000080008000n, 0x808bn, 0x80000001n, 0x8000000080008081n,
    0x8000000000008009n, 0x8an, 0x88n, 0x80008009n, 0x8000000an, 0x8000808bn, 0x800000000000008bn, 0x8000000000008089n,
    0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x800an, 0x800000008000000an, 0x8000000080008081n,
    0x8000000000008080n, 0x80000001n, 0x8000000080008008n];
  const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  const M64 = (1n << 64n) - 1n;
  const rotl = (x, n) => n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64;
  function keccakF(s){
    for (let r = 0; r < 24; r++){
      const C = [0, 1, 2, 3, 4].map(x => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let x = 0; x < 5; x++){ const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) s[x + y] ^= D; }
      const B = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
      s[0] ^= RC[r];
    }
  }
  function sha3_256(data){
    const rate = 136, msg = data instanceof Uint8Array ? data : new Uint8Array(data);
    const padLen = rate - (msg.length % rate);
    const p = new Uint8Array(msg.length + padLen); p.set(msg);
    p[msg.length] ^= 0x06; p[p.length - 1] ^= 0x80;
    const s = new Array(25).fill(0n);
    for (let off = 0; off < p.length; off += rate){
      for (let i = 0; i < rate / 8; i++){
        let w = 0n; for (let b = 7; b >= 0; b--) w = (w << 8n) | BigInt(p[off + i * 8 + b]);
        s[i] ^= w;
      }
      keccakF(s);
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 4; i++){ let w = s[i]; for (let b = 0; b < 8; b++){ out[i * 8 + b] = Number(w & 0xffn); w >>= 8n; } }
    return out;
  }

  // ---------- bytes ----------
  const hex = u => '0x' + Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
  function unhex(h){
    h = String(h).replace(/^0x/i, ''); if (h.length % 2) h = '0' + h;
    if (!/^[0-9a-fA-F]*$/.test(h)) throw new Error('bad hex');
    const o = new Uint8Array(h.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(2 * i, 2), 16); return o;
  }
  const concat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let k = 0; for (const x of a){ o.set(x, k); k += x.length; } return o; };
  const utf8 = s => new TextEncoder().encode(s);

  // ---------- addresses ----------
  function normAddr(a){
    const s = String(a || '').trim().toLowerCase();
    if (!/^0x[0-9a-f]{1,64}$/.test(s)) return null;
    return '0x' + s.slice(2).padStart(64, '0');
  }
  /* A wallet address: 0x and 50–64 hex digits. Explorers may drop a few
     leading zeros, but a 40-digit value is an EVM address, never an Aptos
     wallet: taking it for one would send money to an address with no key. */
  const isAddress = a => { const s = String(a || '').trim(); return /^0x[0-9a-fA-F]{50,64}$/.test(s) && BigInt(normAddr(s)) > 0xffn; };
  const addressOf = publicKey => hex(sha3_256(concat(publicKey, new Uint8Array([0]))));

  // ---------- keys (SLIP-0010 ed25519, all levels hardened) ----------
  const PATH = [44, 637, 0, 0, 0];
  async function hmac512(key, data){
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
  }
  async function keyFromSeed(bip39Seed, path){
    let I = await hmac512(utf8('ed25519 seed'), bip39Seed);
    let IL = I.slice(0, 32), IR = I.slice(32);
    for (const idx of (path || PATH)){
      const h = (idx | 0x80000000) >>> 0;
      const d = new Uint8Array(37); d.set(IL, 1);
      d[33] = h >>> 24; d[34] = (h >>> 16) & 255; d[35] = (h >>> 8) & 255; d[36] = h & 255;
      I = await hmac512(IR, d); IL = I.slice(0, 32); IR = I.slice(32);
    }
    return IL;     // 32-byte ed25519 private key (seed for nacl.sign.keyPair.fromSeed)
  }

  // ---------- BCS ----------
  function uleb(n){ const o = []; n = BigInt(n); do { let b = Number(n & 0x7fn); n >>= 7n; if (n) b |= 0x80; o.push(b); } while (n); return new Uint8Array(o); }
  function le(n, bytes){ n = BigInt(n); const o = new Uint8Array(bytes); for (let i = 0; i < bytes; i++){ o[i] = Number(n & 0xffn); n >>= 8n; } return o; }
  const bcsBytes = b => concat(uleb(b.length), b);
  const bcsStr = s => bcsBytes(utf8(s));
  const addrBytes = a => { const n = normAddr(a); if (!n) throw new Error('bad address ' + a); return unhex(n); };
  const arg = {
    addr: a => addrBytes(a),                 // also Object<T>
    u64: v => { const n = BigInt(v); if (n < 0n || n > 0xffffffffffffffffn) throw new Error('u64 range'); return le(n, 8); },
    u8: v => new Uint8Array([Number(v) & 255]),
    bool: v => new Uint8Array([v ? 1 : 0]),
    bytes: b => bcsBytes(b instanceof Uint8Array ? b : unhex(b))   // vector<u8>
  };
  /* TypeTag of a struct like 0x1::fungible_asset::Metadata */
  function structTag(s){
    const [a, m, n] = String(s).split('::');
    return concat(new Uint8Array([7]), addrBytes(a), bcsStr(m), bcsStr(n), uleb(0));
  }
  /* "0x…::module::function", type args (struct strings), args (already BCS) */
  function entryFunction(fn, typeArgs, args){
    const [a, m, f] = String(fn).split('::');
    return concat(new Uint8Array([2]),                     // TransactionPayload::EntryFunction
      addrBytes(a), bcsStr(m), bcsStr(f),
      uleb(typeArgs.length), ...typeArgs.map(structTag),
      uleb(args.length), ...args.map(bcsBytes));
  }
  function rawTransaction(o){
    return concat(addrBytes(o.sender), le(o.sequence, 8), o.payload, le(o.maxGas, 8), le(o.gasPrice, 8), le(o.expires, 8), new Uint8Array([o.chainId]));
  }
  const RAW_SALT = () => sha3_256(utf8('APTOS::RawTransaction'));
  const signingMessage = raw => concat(RAW_SALT(), raw);
  /* sign = (message) => 64-byte signature, e.g. m => nacl.sign.detached(m, secretKey) */
  function signedTransaction(raw, publicKey, sign){
    const sig = sign(signingMessage(raw));
    // TransactionAuthenticator::Ed25519 (0), public key (32), signature (64)
    return concat(raw, new Uint8Array([0]), bcsBytes(publicKey), bcsBytes(sig));
  }
  /* For simulation the node wants the same, with an all-zero signature. */
  const simulationTransaction = (raw, publicKey) => concat(raw, new Uint8Array([0]), bcsBytes(publicKey), bcsBytes(new Uint8Array(64)));

  // ---------- post-quantum key of an account (AIP-137, SLH-DSA-SHA2-128s) ----------
  /* The account keeps its address; only the authentication key changes. From
     the same phrase, the way AIP-137 and the official SDK do it: SLIP-0010 with
     its own HMAC key, all levels hardened; the 32-byte key and the first 16
     bytes of the chain code make the three 16-byte seeds. AIP-137 calls the
     path scheme preliminary, so another wallet may one day derive a different
     key from the same phrase: keep this function as it is. */
  async function pqSeed(bip39Seed, path){
    let I = await hmac512(utf8('SLH-DSA-SHA2-128s seed'), bip39Seed), IL = I.slice(0, 32), IR = I.slice(32);
    for (const idx of (path || PATH)){
      const h = (idx | 0x80000000) >>> 0, d = new Uint8Array(37); d.set(IL, 1);
      d[33] = h >>> 24; d[34] = (h >>> 16) & 255; d[35] = (h >>> 8) & 255; d[36] = h & 255;
      I = await hmac512(IR, d); IL = I.slice(0, 32); IR = I.slice(32);
    }
    return concat(IL, IR.slice(0, 16));
  }
  const PQ_SIG = 7856;
  function pqPublicKey(pub){                               // AnyPublicKey::SlhDsa_Sha2_128s (5)
    if (!pub || pub.length !== 32) throw new Error('bad post-quantum public key');
    return concat(new Uint8Array([5]), bcsBytes(pub));
  }
  const pqAuthKey = pub => hex(sha3_256(concat(pqPublicKey(pub), new Uint8Array([2]))));   // scheme 2 = SingleKey
  function pqSignedTransaction(raw, pub, sig){
    if (!sig || sig.length !== PQ_SIG) throw new Error('bad post-quantum signature');
    // TransactionAuthenticator::SingleSender (4), AccountAuthenticator::SingleKey (2), AnySignature::SlhDsa_Sha2_128s (4)
    return concat(raw, new Uint8Array([4, 2]), pqPublicKey(pub), new Uint8Array([4]), bcsBytes(sig));
  }
  const pqSimulationTransaction = (raw, pub) => pqSignedTransaction(raw, pub, new Uint8Array(PQ_SIG));
  /* Key change: the account gets a new authentication key, 32 bytes
     (pqAuthKey(pub), or the address itself for the ordinary key it was made
     with). The network does not check that we hold the new key: the caller
     must do it first (see aptPqProbe in the wallet).
     The neighbour rotate_authentication_key_from_public_key will not do: on
     mainnet and testnet its Move code does not know post-quantum keys yet and
     aborts with E_INVALID_PUBLIC_KEY_TYPE (24 Dec 2026; only devnet does). */
  const rotateKey = authKey => entryFunction('0x1::account::rotate_authentication_key_call', [], [arg.bytes(addrBytes(authKey))]);

  function toUnits(amount, decimals){
    const s = String(amount == null ? '' : amount).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const [i, f = ''] = s.split('.');
    if (f.length > decimals) return null;
    return BigInt(i + f.padEnd(decimals, '0'));
  }

  const APT = { sha3_256, hex, unhex, normAddr, isAddress, addressOf, keyFromSeed, PATH, arg, entryFunction, rawTransaction,
                signingMessage, signedTransaction, simulationTransaction, structTag, toUnits,
                pqSeed, pqAuthKey, pqPublicKey, pqSignedTransaction, pqSimulationTransaction, rotateKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = APT;
  root.APT = APT;
})(typeof globalThis !== 'undefined' ? globalThis : this);
