/* The scanner of NoN Wallet 1.1.0, word for word: the oldest version on people's
   phones that reads payment links. Do not improve it. Whatever our own till
   draws has to be readable by THIS code, not only by the newest one: on
   31 December 2026 it was not, and the app put the whole link into the field
   for the address. */
'use strict';
const parseEip681 = () => null, parseSolanaPay = () => null, parseStickerLink = () => null, SOL = { isAddress: () => false };
function payLinkFromUrl(text){
  const raw = (text || '').trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  let u;
  try{ u = new URL(raw); } catch(e){ return null; }
  if (!/(^|\.)tavarov\.com$/i.test(u.hostname) && !/tavarov-wallet\.(pages\.dev|netlify\.app)$/i.test(u.hostname)) return null;
  let v = u.searchParams.get('pay');
  if (!v && u.hash.indexOf('#pay=') === 0){ try{ v = decodeURIComponent(u.hash.slice(5)); } catch(e){ v = null; } }
  if (v && /^tavarov:pay\?/i.test(v.trim())) return v.trim();
  if (!/\/pay(\.html)?$/i.test(u.pathname)) return null;
  const m = u.hash.match(/[#&]p=([A-Za-z0-9_-]+)/) || (u.search.match(/[?&]p=([A-Za-z0-9_-]+)/));
  if (!m) return null;
  try{
    let b = m[1].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
    const o = JSON.parse(decodeURIComponent(escape(atob(b))));
    const solInv = o.net === 'solana';
    if (solInv ? !SOL.isAddress(o.m || '') : !/^0x[0-9a-fA-F]{40}$/.test(o.m || '')) return null;
    if (!/^\d{1,12}(\.\d{1,18})?$/.test(String(o.a)) || !(parseFloat(o.a) > 0)) return null;
    if (o.c !== undefined && !/^[A-Z]{2,8}$/.test(String(o.c))) return null;
    if (!/^0x[0-9a-fA-F]{64}$/.test(o.h || '')) return null;
    const net = (o.net === undefined || o.net === null || o.net === '') ? 'bnb' : o.net;
    if (!['bnb','bnbTestnet','eth','base','solana'].includes(net)) return null;
    const p = [];
    const add = (k, x) => { if (x) p.push(k + '=' + encodeURIComponent(x)); };
    add('to', o.m); add('net', net); add('m', o.m); add('cur', o.c || 'USDT'); add('amt', String(o.a));
    add('item', typeof o.i === 'string' ? o.i.slice(0, 120) : ''); add('name', typeof o.n === 'string' ? o.n.slice(0, 64) : ''); add('inv', o.h);
    return 'tavarov:pay?' + p.join('&');
  } catch(e){ return null; }
}
function parsePayLink(text){
  const _t = (payLinkFromUrl(text) || text || '').trim();
  if (!_t) return null;
  const low = _t.toLowerCase();
  if (low.startsWith('ethereum:')){
    const std = parseEip681(_t);
    if (std) return std;
  }
  if (low.startsWith('solana:')){
    const sp = parseSolanaPay(_t);
    if (sp) return sp;
  }
  const st = parseStickerLink(_t);
  if (st) return st;
  if (low.startsWith('tavarov:pay?')){
    const out = { to:'', net:'', m:'', cur:'', amt:'', item:'', name:'', inv:'', structured:true };
    _t.slice(_t.indexOf('?') + 1).split('&').forEach(pair=>{
      const i = pair.indexOf('=');
      if (i < 0) return;
      const k = pair.slice(0, i), v = decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
      if (k in out) out[k] = v;
    });
    return out;
  }
  return { to: _t, net:'', m:'', cur:'', amt:'', item:'', name:'', inv:'', structured:false };
}
module.exports = parsePayLink;
