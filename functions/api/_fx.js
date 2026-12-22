/* Курс к доллару: два источника (оба на курсах центробанков), час в кэше
   дата-центра. Нет ответа — нет счёта: угадывать курс нельзя. */
const FX_SOURCES = [
  cur => ['https://api.frankfurter.app/latest?from=' + cur + '&to=USD', j => j && j.rates && j.rates.USD],
  cur => ['https://open.er-api.com/v6/latest/' + cur, j => j && j.result === 'success' && j.rates && j.rates.USD]
];
export async function fxRate(cur){
  const cache = typeof caches !== 'undefined' && caches.default;
  const key = new Request('https://wallet.tavarov.com/__fx/' + cur);
  if (cache){ try{ const hit = await cache.match(key); if (hit){ const r = parseFloat(await hit.text()); if (r > 0) return r; } } catch(e){} }
  for (const src of FX_SOURCES){
    const [url, pick] = src(cur);
    try{
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) continue;
      const r = Number(pick(await res.json()));
      if (!(r > 1e-6 && r < 1e4)) continue;
      if (cache){ try{ await cache.put(key, new Response(String(r), { headers: { 'cache-control': 'max-age=3600' } })); } catch(e){} }
      return r;
    } catch(e){}
  }
  return null;
}
