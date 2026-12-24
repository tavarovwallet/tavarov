import { slh_dsa_sha2_128s as S } from '@noble/post-quantum/slh-dsa.js';
/* One file, two lives: in a page it is window.SLH; as a Worker it answers
   messages, so that a second or two of signing never freezes the screen. */
const wipe = u => { try{ u && u.fill && u.fill(0); } catch(e){} };
const SLH = {
  SEED: 48, PUB: 32, SIG: 7856,
  publicKey(seed48){ const k = S.keygen(Uint8Array.from(seed48)); const pub = Uint8Array.from(k.publicKey); wipe(k.secretKey); return pub; },
  /* FIPS 205, pure, empty context, deterministic: what the Aptos node and SDKs expect */
  sign(seed48, msg){ const k = S.keygen(Uint8Array.from(seed48)); try{ return S.sign(Uint8Array.from(msg), k.secretKey, { extraEntropy: false }); } finally { wipe(k.secretKey); } },
  verify(sig, msg, pub){ try{ return S.verify(Uint8Array.from(sig), Uint8Array.from(msg), Uint8Array.from(pub)); } catch(e){ return false; } }
};
const inWorker = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
if (inWorker) self.onmessage = e => {
  const { id, op, seed, msg } = e.data || {};
  try{
    const out = op === 'publicKey' ? SLH.publicKey(seed) : op === 'sign' ? SLH.sign(seed, msg) : null;
    if (!out) throw new Error('unknown op');
    self.postMessage({ id, ok: out });
  } catch(err){ self.postMessage({ id, err: String(err && err.message || err) }); }
  finally { wipe(seed); }
};
else (typeof globalThis !== 'undefined' ? globalThis : window).SLH = SLH;
