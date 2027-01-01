/* The card with a shop's reusable QR code: what hangs at a counter. One file
   for the two places that make it, the till (till/www/lib/card.js) and the
   sticker page of NoN Wallet (www/card.js); tests/card.test.mjs keeps the
   copies the same. It draws one sheet of the A family three ways: as SVG for
   the screen and the printer, as a picture for a print shop or a chat, and in
   plain black for the ribbon of a receipt printer. No page styles are used, so
   nothing of it can be lost in print. */
'use strict';
const Card = (() => {
  const W = 1000, H = 1414, M = 84, SIDE = W - 2 * M;
  const VIOLET = '#4B1FE8', INK = '#17122B', FACE = "Manrope, 'Segoe UI', Roboto, Arial, sans-serif";
  const CAP = .72;                                            // height of a capital letter, in parts of the size
  const pen = document.createElement('canvas').getContext('2d');
  const wide = (text, size, weight) => { pen.font = `${weight} ${size}px ${FACE}`; return pen.measureText(text).width; };
  /* The biggest size, from `size` down to `least`, at which the text takes no more than `room`. */
  const fit = (text, size, weight, room, least) => { while (size > least && wide(text, size, weight) > room) size--; return size; };
  const cut = (text, size, weight, room) => { if (wide(text, size, weight) <= room) return text; let t = text; while (t && wide(t + '…', size, weight) > room) t = t.slice(0, -1); return t.trimEnd() + '…'; };

  /* code   { n, d }: the number of dots in a row and the path of the dark ones
     title  what is accepted; say, en: what to do, in the shop's language and in English
     name   the shop; till: «Till 2»; nets: names of the networks; brand 'pay' or 'non'
     plain  black on white, for a receipt printer */
  function shapes(o){
    const list = [], plain = !!o.plain, main = plain ? '#000' : '#fff', soft = plain ? '#000' : 'rgba(255,255,255,.74)';
    const text = (t, x, y, size, weight, fill, end) => list.push({ text:t, x, y, size, weight, fill, end:!!end });
    if (!plain) list.push({ rect:[0, 0, W, H], fill:VIOLET, r:o.round || 0 });
    let top = plain ? 30 : M;
    const row = (t, size, weight, fill, gap, least) => { const s = fit(t, size, weight, SIDE, least); top += gap + s * CAP; text(t, M, top, s, weight, fill); };
    row(o.title, 128, 800, main, 0, 60);
    row(o.say, 48, 600, main, 44, 30);
    if (o.en && o.en !== o.say) row(o.en, 40, 500, soft, 28, 26);

    /* The bottom rows are counted from the bottom up. */
    const small = plain ? 34 : 27, label = o.brand === 'non' ? nonWide(44) : 52 + wide('Tavarov Pay', 36, 700);
    let low = H - M; const foot = low;
    low -= 44 * CAP;
    if (o.name || o.till){
      const side = o.till ? wide(o.till, 40, 500) + 40 : 0, size = fit(o.name || '', 52, 700, SIDE - side, 36);
      low -= 40;
      if (o.name) text(cut(o.name, size, 700, SIDE - side), M, low, size, 700, main);
      if (o.till) text(o.till, o.name ? W - M : M, low, 40, o.name ? 500 : 700, o.name ? soft : main, !!o.name);
      low -= 52 * CAP;
    }
    const room = low - top, y = plain ? top + 50 : Math.round(top + (room - SIDE) / 2);
    const quiet = plain ? 0 : 4, dot = SIDE / (o.code.n + 2 * quiet);
    if (!plain) list.push({ rect:[M, y, SIDE, SIDE], fill:'#fff', r:52 });
    list.push({ path:o.code.d, x:M + quiet * dot, y:y + quiet * dot, k:dot, fill: plain ? '#000' : INK });

    const shift = plain ? y + SIDE + 60 - (low - 0) : 0;        // the ribbon is as long as it has to be
    if (shift) for (const s of list) if (s.text && s.y > y) s.y += shift;
    const last = foot + shift;
    if (o.nets) { const s = fit(o.nets, small, 500, SIDE - label - 44, 18); text(o.nets, M, last, s, 500, soft); }
    if (o.brand === 'non') non(list, W - M - label, last, 44, main, plain ? '#000' : '#C9ADFF');
    else {
      list.push({ rect:[W - M - label, last - 36, 42, 42], fill:main, r:9.5 }, { path:'M30 34H82V43L74 51H64V78H48V51H30Z', x:W - M - label, y:last - 36, k:42 / 112, fill: plain ? '#fff' : VIOLET });
      text('Tavarov Pay', W - M, last, 36, 700, main, true);
    }
    return { w:W, h: plain ? Math.round(last + 40) : H, list };
  }
  /* The word mark of NoN Wallet: the «o» is the sign. */
  const nonWide = s => 2 * wide('N', s, 800) + s * .9 + s * .26 + wide('Wallet', s, 800);
  function non(list, x, y, s, main, arcs){
    const n = wide('N', s, 800), k = s * .88 / 120, ox = x + n + s * .01, oy = y - s * CAP / 2 - s * .44;
    list.push({ text:'N', x, y, size:s, weight:800, fill:main }, { line:'M33 22a48 48 0 0 0 0 76M87 22a48 48 0 0 1 0 76', x:ox, y:oy, k, stroke:arcs, thick:16 }, { dot:[60, 60, 19], x:ox, y:oy, k, fill:main },
      { text:'N', x:x + n + s * .9, y, size:s, weight:800, fill:main }, { text:'Wallet', x:x + 2 * n + s * 1.16, y, size:s, weight:800, fill:main });
  }

  const el = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  /* For the screen and for paper. Texts come in as text, never as markup. */
  function svg(o){
    const s = shapes(o), root = el('svg', { viewBox:`0 0 ${s.w} ${s.h}`, role:'img', 'font-family':FACE, 'shape-rendering':'auto' });
    const t = el('title', {}); t.textContent = [o.title, o.say, o.name].filter(Boolean).join('. '); root.append(t);
    for (const i of s.list){
      let e; const at = i.k ? { transform:`translate(${i.x} ${i.y}) scale(${i.k})` } : {};
      if (i.rect) e = el('rect', { x:i.rect[0], y:i.rect[1], width:i.rect[2], height:i.rect[3], rx:i.r, fill:i.fill });
      else if (i.path) e = el('path', { d:i.path, fill:i.fill, 'shape-rendering':'crispEdges', ...at });
      else if (i.line) e = el('path', { d:i.line, fill:'none', stroke:i.stroke, 'stroke-width':i.thick, 'stroke-linecap':'round', ...at });
      else if (i.dot) e = el('circle', { cx:i.dot[0], cy:i.dot[1], r:i.dot[2], fill:i.fill, ...at });
      else { e = el('text', { x:i.x, y:i.y, 'font-size':i.size, 'font-weight':i.weight, fill:i.fill, 'text-anchor': i.end ? 'end' : 'start' }); e.textContent = i.text; }
      root.append(e);
    }
    return root;
  }
  /* The same as a picture, 2480 dots wide: an A4 sheet at 300 dots to the inch. */
  async function picture(o, width = 2480){
    await ready(o);
    const s = shapes(o), k = width / s.w, cv = document.createElement('canvas'); cv.width = width; cv.height = Math.round(s.h * k);
    const x = cv.getContext('2d'); x.scale(k, k);
    const box = ([a, b, w, h], r) => { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); x.fill(); };
    for (const i of s.list){
      x.save(); x.fillStyle = i.fill || '#000'; if (i.k){ x.translate(i.x, i.y); x.scale(i.k, i.k); }
      if (i.rect) box(i.rect, i.r || 0);
      else if (i.path) x.fill(new Path2D(i.path));
      else if (i.line){ x.strokeStyle = i.stroke; x.lineWidth = i.thick; x.lineCap = 'round'; x.stroke(new Path2D(i.line)); }
      else if (i.dot){ x.beginPath(); x.arc(i.dot[0], i.dot[1], i.dot[2], 0, 7); x.fill(); }
      else { x.font = `${i.weight} ${i.size}px ${FACE}`; x.textAlign = i.end ? 'right' : 'left'; x.fillText(i.text, i.x, i.y); }
      x.restore();
    }
    return new Promise(ok => cv.toBlob(ok, 'image/png'));
  }
  /* The letters have to be here before they are measured. */
  const ready = o => Promise.all([500, 600, 700, 800].map(w => document.fonts.load(`${w} 40px Manrope`, [o.title, o.say, o.en, o.name, o.till, o.nets, 'NWallet Tavarov Pay…'].join(' ')))).catch(() => {});
  return { svg, picture, ready, shapes };
})();
if (typeof module !== 'undefined') module.exports = Card;
