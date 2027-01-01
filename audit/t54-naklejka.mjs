/* Наклейка для прилавка: что в ней напечатано и куда она ведёт.

   Самая дорогая ошибка здесь не в вёрстке. Наклейку печатают один раз и
   вешают на годы — если в код попадёт чужой адрес, неоткрываемый формат или
   ссылка на несуществующую страницу, узнают об этом не сегодня, а когда
   первый покупатель уйдёт, не заплатив. Поэтому проверяется не «нарисовалось
   ли», а то, что напечатанный код честно открывается кассой. */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/home/claude/apk/www';
const PORT = 8125;
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8' };

const MERCHANT = '0x73BBaAbB4c9Ee01e3Bf7C9D0Fd5C0b3f0D1eF432';

const srv = http.createServer((req, res) => {
  const [p] = req.url.split('?');
  if (p === '/api/till'){
    res.writeHead(200, { 'content-type':'application/json' });
    res.end(JSON.stringify({ empty: true })); return;
  }
  const file = path.join(ROOT, decodeURIComponent(p).replace(/^\/+/, '') || 'index.html');
  if (!file.startsWith(ROOT) || !fs.existsSync(file)){ res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});
await new Promise(r => srv.listen(PORT, r));

let ok = 0, bad = 0;
const t = (имя, условие, детали = '') => {
  if (условие) { ok++; console.log('OK   ' + имя + (детали ? '  [' + детали + ']' : '')); }
  else { bad++; console.log('ПРОВАЛ ' + имя + (детали ? '  [' + детали + ']' : '')); }
};

const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 414, height: 896 } });
const page = await ctx.newPage();
const ошибки = [];
page.on('pageerror', e => ошибки.push(e.message));
page.on('console', m => { if (m.type() === 'error') ошибки.push(m.text()); });

const видно = sel => page.evaluate(s => {
  const el = document.querySelector(s);
  return !!el && !el.classList.contains('hidden') && el.offsetParent !== null;
}, sel);
const текст = sel => page.evaluate(s => (document.querySelector(s)?.textContent || '').trim(), sel);

/* Что написано на самой карточке: с 1 января 2027 её рисует card.js, одна на
   экран, бумагу и картинку. */
const карточка = () => page.evaluate(() => [...document.querySelectorAll('#stickerBox svg.sheet text')].map(t => t.textContent));
const есть = async строка => (await карточка()).includes(строка);

const база = 'http://localhost:' + PORT;

// ======================= пустая страница =======================
await page.goto(база + '/sticker.html', { waitUntil: 'domcontentloaded' });
t('наклейки без адреса не показываем', !(await видно('#stickerBox')));
t('и печатать нечего', await page.evaluate(() => document.getElementById('print').disabled));

// ======================= кривой адрес =======================
await page.fill('#m', '0xабырвалг');
await page.waitForTimeout(150);
t('КРИВОЙ АДРЕС ОСТАНОВЛЕН ДО ПЕЧАТИ', await видно('#err') && !(await видно('#stickerBox')));

// ======================= нормальный адрес =======================
await page.fill('#m', MERCHANT);
await page.fill('#n', 'Кофейня на углу');
await page.selectOption('#k', '2');
await page.selectOption('#lang', 'ru');
await page.waitForTimeout(250);

t('наклейка появилась', await видно('#stickerBox') && !(await видно('#err')));
t('ЧТО ПРИНИМАЮТ, НАПИСАНО КРУПНЕЕ ВСЕГО', await page.evaluate(() => {
  const т = [...document.querySelectorAll('#stickerBox svg.sheet text')].sort((a, b) => b.getAttribute('font-size') - a.getAttribute('font-size'));
  return т[0].textContent === 'USDT или USDC'; }));
t('наше имя на карточке есть', (await карточка()).slice(-3).join(' ') === 'N N Wallet', JSON.stringify(await карточка()));
t('название магазина на ней тоже', await есть('Кофейня на углу'));
t('и номер кассы', await есть('Касса 2'));
t('и подпись на выбранном языке', await есть('Наведите камеру и оплатите'));
t('ВТОРАЯ ПОДПИСЬ ПО-АНГЛИЙСКИ — ДЛЯ ТЕХ, КТО С УЛИЦЫ', await есть('Scan to pay'));
/* Название приходит из адреса страницы, то есть снаружи: только текстом. */
await page.fill('#n', '<img src=x onerror=alert(1)>'); await page.waitForTimeout(250);
t('название вставлено текстом, а не разметкой', await есть('<img src=x onerror=alert(1)>') && await page.evaluate(() => !document.querySelector('#stickerBox img')));
await page.fill('#n', 'Кофейня на углу'); await page.waitForTimeout(250);
t('адрес показан продавцу для сверки', (await текст('#sAddr')) === MERCHANT);
t('НО НА БУМАГУ ОН НЕ ИДЁТ — ПОКУПАТЕЛЮ ОН НИ К ЧЕМУ', await page.evaluate(() =>
  !document.getElementById('stickerBox').textContent.toLowerCase().includes(document.getElementById('sAddr').textContent.toLowerCase())));
t('ПОЛЯ ПЕЧАТИ НУЛЕВЫЕ — ИНАЧЕ БРАУЗЕР ПЕЧАТАЕТ СВОЙ АДРЕС И НОМЕР ЛИСТА',
  await page.evaluate(() => {
    for (const st of document.styleSheets){
      let rr; try{ rr = st.cssRules; } catch(e){ continue; }
      for (const r of rr){
        if (r.media && /print/.test(r.conditionText || r.media.mediaText)){
          for (const q of r.cssRules) if (q.constructor.name === 'CSSPageRule'
            && /margin:\s*0/.test(q.style.cssText || q.cssText)) return true;
        }
      }
    }
    return false;
  }));
t('код нарисован', await page.evaluate(() =>
  document.querySelector('#stickerBox svg.sheet path').getAttribute('d').length > 1000));

/* ---------- касса номер 12 ----------
   Приложение разрешает кассы до 99-й, а в списке на этой странице было
   девять. Продавец с двенадцатой кассой получал пустое поле, ноль в коде
   и мёртвую наклейку — о чём узнал бы через год. */
t('КАСС В СПИСКЕ СТОЛЬКО ЖЕ, СКОЛЬКО РАЗРЕШАЕТ ПРИЛОЖЕНИЕ', await page.evaluate(() =>
  document.querySelectorAll('#k option').length === 99));
await page.selectOption('#k', '12');
await page.waitForTimeout(250);
t('двенадцатая касса выбирается', (await page.inputValue('#k')) === '12');
t('и попадает в код', (await текст('#link')).length > 0 && await page.evaluate(() => {
  const h = document.getElementById('link').textContent.split('#t=')[1];
  let b = h.replace(/-/g,'+').replace(/_/g,'/'); while (b.length % 4) b += '=';
  return JSON.parse(decodeURIComponent(escape(atob(b)))).k === 12;
}));
t('и на карточке она названа', await есть('Касса 12'));
await page.selectOption('#k', '1'); await page.waitForTimeout(250);
t('ЕДИНСТВЕННОЙ КАССЕ НОМЕР НА КАРТОЧКЕ НЕ НУЖЕН', !(await карточка()).some(x => /^Касса/.test(x)));
await page.selectOption('#k', '2');
await page.waitForTimeout(250);

// ======================= что именно в коде =======================
const ссылка = await текст('#link');
t('В КОДЕ ОБЫЧНАЯ HTTPS-ССЫЛКА, А НЕ tavarov: И НЕ ethereum:',
  ссылка.startsWith('https://'), ссылка);
t('ведёт на страницу оплаты', ссылка.includes('/pay#t='), ссылка);
t('АДРЕС ПРОДАВЦА ЛЕЖИТ ПОСЛЕ РЕШЁТКИ — НА СЕРВЕР ОН НЕ УЙДЁТ',
  !ссылка.split('#')[0].toLowerCase().includes(MERCHANT.toLowerCase()));
t('суммы в наклейке нет и быть не может',
  !/amount|uint256|&a=/.test(ссылка), ссылка);

{
  const payload = ссылка.split('#t=')[1];
  const j = JSON.parse(Buffer.from(payload.replace(/-/g,'+').replace(/_/g,'/'), 'base64').toString('utf8'));
  t('внутри тот самый кошелёк', j.m === MERCHANT, j.m);
  t('тот самый номер кассы', j.k === 2);
  t('и настоящая сеть, а не тестовая', j.net === 'bnb');
}

// ======================= язык подписи меняется =======================
await page.selectOption('#lang', 'tr');
await page.waitForTimeout(200);
t('подпись переключилась на турецкий', await есть('Kodu okutun ve ödeyin') && await есть('USDT veya USDC'), JSON.stringify(await карточка()));
t('и номер кассы тоже', await есть('Kasa 2'));
await page.selectOption('#lang', 'en');
await page.waitForTimeout(200);
t('на английском вторую строку не дублируем', (await карточка()).filter(x => x === 'Scan to pay').length === 1);
await page.selectOption('#lang', 'ru');
await page.waitForTimeout(200);

// ======================= печать прячет всё лишнее =======================
{
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(150);
  const вПечати = await page.evaluate(() => {
    const ви = el => el && getComputedStyle(el).display !== 'none';
    return { форма: ви(document.querySelector('.side')),
             наклейка: ви(document.querySelector('#stickerBox svg.sheet')) };
  });
  t('НА ПЕЧАТЬ УХОДИТ ТОЛЬКО НАКЛЕЙКА', !вПечати.форма && вПечати.наклейка,
    JSON.stringify(вПечати));
  await page.emulateMedia({ media: 'screen' });
}

// ======================= память между заходами =======================
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(250);
t('адрес и название не надо вводить заново',
  (await page.inputValue('#m')) === MERCHANT && (await page.inputValue('#n')) === 'Кофейня на углу');
t('и номер кассы тоже помнится', (await page.inputValue('#k')) === '2');

// ======================= НАПЕЧАТАННЫЙ КОД ДЕЙСТВИТЕЛЬНО ОТКРЫВАЕТСЯ =======================
/* Вся проверка ради этой. Всё остальное может быть правильным по отдельности,
   а код — вести в никуда. */
{
  const местная = ссылка.replace('https://wallet.tavarov.com/pay', база + '/pay.html');
  await page.goto(местная, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  t('КОД С НАКЛЕЙКИ ОТКРЫВАЕТ КАССУ', await видно('#tillCard'), await текст('#err'));
  t('с тем же названием', (await текст('#tillShop')) === 'Кофейня на углу');
  t('с тем же получателем', (await текст('#tillTo')).toLowerCase() === MERCHANT.toLowerCase());
  t('с тем же номером кассы', /2/.test(await текст('#tillWho')), await текст('#tillWho'));
  t('и человеку объяснено, чего он ждёт', await видно('#tillWait'));
}

// ======================= из кабинета продавца =======================
{
  await page.goto(база + '/invoice.html', { waitUntil: 'domcontentloaded' });
  /* Название заполняем ПЕРВЫМ. Кабинет сворачивает пару полей, как только
     кошелёк введён и палец ушёл в сторону, — и заполнять название после
     кошелька значит попасть в уже свернувшуюся карточку. Человек туда
     переходит по клику, и для него это работает; проверке надо просто не
     спорить с этим порядком. */
  await page.click('#shop');
  await page.fill('#shop', 'Кофейня на углу');
  await page.click('#wallet');
  await page.fill('#wallet', MERCHANT);
  await page.click('body');
  await page.waitForTimeout(250);
  const href = await page.getAttribute('#stickerLink', 'href');
  t('ИЗ КАБИНЕТА ЕСТЬ ДОРОГА К НАКЛЕЙКЕ', !!href && href.includes('sticker.html'), href);
  t('и кошелёк не надо переписывать руками', (href || '').toLowerCase().includes(MERCHANT.toLowerCase()));
  /* Проверяем не строку адреса, а то, что на странице печати действительно
     оказались кошелёк и название: по дороге их ещё надо правильно разобрать. */
  await page.goto(база + '/' + (href || '').replace(/^\.\//, ''), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  t('И НАЗВАНИЕ ДОЕХАЛО ДО СТРАНИЦЫ ПЕЧАТИ',
    (await page.inputValue('#n')) === 'Кофейня на углу', await page.inputValue('#n'));
  t('и кошелёк доехал', (await page.inputValue('#m')) === MERCHANT);
  t('и наклейка сразу готова', await видно('#stickerBox'));
}

t('НИ ОДНОЙ ОШИБКИ В КОДЕ СТРАНИЦ',
  ошибки.filter(e => !/Failed to fetch|ERR_CONNECTION|net::|404/i.test(e)).length === 0,
  ошибки.slice(0, 3).join(' | '));

await browser.close();
srv.close();
console.log('\n--- ' + ok + ' из ' + (ok + bad) + ' ---');
process.exit(bad ? 1 : 0);
