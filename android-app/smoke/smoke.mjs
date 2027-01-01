// Drives the installed app on a virtual phone: adb for the system side, the
// WebView's own debugging port for the page. The phone is offline.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const TILL = createRequire(import.meta.url)('../../till/www/core.js');
const [, , apk, out] = process.argv;
const PKG = 'com.tavarov.wallet', ACT = PKG + '/com.example.multichainwallet.MainActivity';
mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 64 << 20 });
const sh = c => adb('shell', c).toString().trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = s => { console.log(s); appendFileSync(out + '/log.txt', s + '\n'); };
let n = 0;
const shot = async name => { await wait(900); writeFileSync(`${out}/${String(++n).padStart(2, '0')}-${name}.png`, adb('exec-out', 'screencap', '-p')); };

let ws, id = 0; const waiting = new Map();
async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      const pid = sh('pidof ' + PKG).split(/\s+/)[0];
      adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
      const list = await (await fetch('http://127.0.0.1:9222/json')).json();
      const page = list.find(p => p.type === 'page' && /localhost/.test(p.url));
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
        ws.onmessage = m => { const d = JSON.parse(m.data); if (waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
        return;
      }
    } catch (e) { /* not ready yet */ }
    await wait(1500);
  }
  throw new Error('the page did not answer');
}
// alert() is a window of the phone here, and the page stands still until it is closed.
async function closeMessage() {
  let xml = '';
  try { sh('uiautomator dump /sdcard/d.xml'); xml = sh('cat /sdcard/d.xml'); } catch (e) { /* the screen is moving */ }
  const text = (xml.match(/text="([^"]*)" resource-id="android:id\/message"/) || [])[1];
  const m = xml.match(/resource-id="android:id\/button1"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (text || m) log('message: ' + (text || '?'));
  if (m) sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); else { sh('input keyevent 61'); sh('input keyevent 66'); }
}
const js = async code => {
  const k = ++id;
  const answer = new Promise(r => { waiting.set(k, r); ws.send(JSON.stringify({ id: k, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } })); });
  const soon = ms => Promise.race([answer, wait(ms).then(() => null)]);
  let d = await soon(7000);
  for (let i = 0; !d && i < 6; i++) { await shot('message'); await closeMessage(); d = await soon(7000); }
  if (!d) throw new Error('no answer to ' + code.slice(0, 80));
  if (d.result?.exceptionDetails) log('JS ERROR: ' + (d.result.exceptionDetails.exception?.description || d.result.exceptionDetails.text).slice(0, 300) + ' in ' + code.slice(0, 80));
  return d.result?.result?.value;
};

let failed = 0;
const check = (name, ok, extra = '') => { log((ok ? 'ok   ' : 'FAIL ') + name + (extra !== '' ? ' — ' + extra : '')); if (!ok) failed++; };

try {
  log('Android ' + sh('getprop ro.build.version.release') + ', API ' + sh('getprop ro.build.version.sdk'));
  log((sh('dumpsys webviewupdate').match(/Current WebView package[^\n]*/) || ['WebView: ?'])[0].trim());
  try { sh('cmd connectivity airplane-mode enable'); } catch (e) { sh('svc wifi disable; svc data disable'); }
  sh('svc wifi disable; svc data disable');
  sh('settings put system screen_off_timeout 1800000'); sh('cmd uimode night no');
  adb('install', '-r', apk);
  adb('logcat', '-c');
  sh('am start -W -n ' + ACT);
  await connect();
  for (let i = 0; i < 30 && await js('document.readyState') !== 'complete'; i++) await wait(1000);
  await wait(2500);
  log('UA ' + await js('navigator.userAgent'));
  log('insets ' + await js(`(()=>{const d=document.createElement('div');d.style.cssText='position:fixed;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';document.body.append(d);const c=getComputedStyle(d);const r='top '+c.paddingTop+', bottom '+c.paddingBottom+', window '+innerWidth+'x'+innerHeight;d.remove();return r;})()`));
  check('the page opened', await js('document.title') === 'NoN Wallet', await js('document.title'));
  const engine = +(/Chrome\/(\d+)/.exec(await js('navigator.userAgent')) || [0, 0])[1];
  if (engine < 80) {
    check('an engine too old for the wallet gets an explanation', /too old/.test(await js('document.body.innerText')));
    await shot('too-old'); throw 'done';
  }
  check('version', true, await js('APP_VERSION+" / "+BUILD+" / native "+IS_NATIVE'));
  await shot('start');
  // a new wallet
  await js(`[...document.querySelectorAll('button')].find(b=>b.offsetParent&&/I sell/.test(b.innerText)).click()`); await wait(800);
  await shot('create');
  await js(`document.getElementById('qcName').focus()`); 
  sh('input tap 540 1100'); await wait(1500); await shot('keyboard'); sh('input keyevent 111'); await wait(500);
  await js(`(()=>{const s=(i,v)=>{const e=document.getElementById(i);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));};s('qcName','smoke_test');s('qcPass','Test-pass-2026!');s('qcPass2','Test-pass-2026!');document.getElementById('qcBtn').click();})()`);
  for (let i = 0; i < 40 && !(await js('!!(wallet&&wallet.evm)')); i++) await wait(1000);
  check('a wallet is created', await js('!!(wallet&&wallet.evm&&wallet.evm.address)'));
  await wait(2500); await shot('backup');
  // the system share window for the backup
  await js('shareBackup();0'); await wait(4000); await shot('share');
  log('front ' + (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/) || [''])[0].trim());
  sh('input keyevent 4'); await wait(1500);
  check('back from the share window keeps the app open', /tavarov/.test(sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/)?.[0] || ''));
  await js(`(()=>{ const B={bnb:{native:0.0412,USDT:1284.5,USDC:310},eth:{native:.0184,USDT:250,USDC:0},base:{native:.0031,USDC:420.75},xlayer:{native:.21,USDT:96,USDC:0},solana:{native:.642,USDT:145.2,USDC:60},aptos:{native:12.4,USDT:75,USDC:0}};
    getBalances=async n=>Object.assign({},B[n]); ensureRpc=async()=>{}; discoverTokens=async()=>0;
    refreshMyName=async()=>{ myName='maria_shop'; myNameFor=wallet.evm.address; renderMyName(); };
    const px={binancecoin:864.2,ethereum:3120.5,okb:108.4,solana:142.3,aptos:3.1,tether:1,'usd-coin':1}; for(const k in px) spotCache[k]={at:Date.now()+9e6,usd:px[k]};
    document.getElementById('globalError')?.classList.add('hidden'); closeBackupSheet(); refreshBalances(); refreshMyName(); })()`);
  await wait(2500); await js(`document.getElementById('scroller').scrollTop=0`); await shot('home');
  await js(`document.getElementById('scroller').scrollTop=99999`); await shot('home-end');
  for (const t of ['market', 'pay', 'cashback', 'history', 'settings']) { await js(`setTab('${t}')`); await wait(800); await shot(t); }
  sh('input keyevent 4'); await wait(1200);
  check('the back button leaves the settings', await js('tab') === 'history', await js('tab'));
  await js(`setTab('wallet')`); await wait(600);
  await js('switchNetwork("aptos")'); await wait(1200); await shot('aptos'); await js('switchNetwork("bnb")'); await wait(600);
  sh('cmd uimode night yes'); await wait(2500); await shot('dark'); sh('cmd uimode night no'); await wait(2000); await shot('light-again');
  // The till's code: the wallet names the networks the shop takes, and after a change of the
  // network by hand the same payment stands in the form, with the shop's address over there.
  const SHOP = '0x5e11e7c0ffee000000000000000000000000beef', SHOPA = '0x' + '5a'.repeat(32), sale = TILL.newId();
  const line = TILL.counterLink({ to: SHOP, apt: SHOPA, id: sale, routes: ['bnb:USDT', 'bnb:USDC', 'base:USDC', 'aptos:USDT', 'aptos:USDC'], first: 'bnb:USDT', cents: 10n, name: 'Coffee' });
  const form = async () => JSON.parse(await js(`JSON.stringify({net:network,to:document.getElementById('sendTo').value,amt:document.getElementById('sendAmount').value,cur:document.getElementById('sendCurrency').value,inv:scannedInvoice,say:document.getElementById('scanIntentBox').textContent,back:!!document.querySelector('#scanIntentBox button')})`));
  await js(`setTab('pay');setPayMode('buy');applyScannedPayment(${JSON.stringify(line)});0`); await wait(1500); await shot('till-code');
  let f = await form();
  check("the till's code fills the payment in", f.net === 'bnb' && f.to === SHOP && f.amt === '0.10' && f.cur === 'USDT' && f.inv === sale && /Base, Aptos/.test(f.say), JSON.stringify(f));
  await js(`switchNetwork('aptos');0`); await wait(1500); await shot('till-code-aptos'); f = await form();
  check('after the change to Aptos the same code is paid there', f.net === 'aptos' && f.to === SHOPA && f.amt === '0.10' && f.cur === 'USDT' && f.inv === sale && !f.back, JSON.stringify(f));
  await js(`switchNetwork('solana');0`); await wait(1500); await shot('till-code-not-here'); f = await form();
  check('a network the shop does not take is said in words, with the way back', f.back && /Solana/.test(f.say) && /BNB Chain, Base, Aptos/.test(f.say), JSON.stringify(f));
  await js(`document.querySelector('#scanIntentBox button').click();0`); await wait(1200); f = await form();
  check('one tap leads back to the payment', f.net === 'aptos' && f.to === SHOPA && f.amt === '0.10' && f.inv === sale, JSON.stringify(f));
  // The reusable code: no amount in it, the buyer types his own; the number is made here and marked for the till.
  await js(`switchNetwork('bnb');0`); await wait(1200);
  await js(`applyScannedPayment(${JSON.stringify(TILL.counterLink({ to: SHOP, apt: SHOPA, routes: TILL.ROUTES, first: 'bnb:USDT', name: 'Coffee' }))});0`); await wait(1500); await shot('reusable-code'); f = await form();
  check('the reusable code asks for the amount', f.net === 'bnb' && f.to === SHOP && f.amt === '' && f.cur === 'USDT' && TILL.fromStand(f.inv) && /enter it yourself/.test(f.say), JSON.stringify(f));
  await js(`document.getElementById('sendAmount').value='3.5';switchNetwork('aptos');0`); await wait(1500); const was = f.inv; f = await form();
  check('the typed amount and the number stay after a change of the network', f.net === 'aptos' && f.to === SHOPA && f.amt === '3.5' && f.inv === was, JSON.stringify(f));
  await js(`reviewSend();0`); await wait(800); await shot('reusable-code-review');
  check('and it goes to the last look', await js(`!!(pendingSend&&pendingSend.amount==='3.5'&&pendingSend.merchant)`)); await js('cancelSend();0');
  // The same kind of code while the till has a sale open: its amount and its number come from our server by themselves
  // (here the answer is made up, the phone has no internet), and Solana is one more network to choose.
  const SHOPS = 'GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB', sale2 = TILL.newId(), chan = 'ABCDEFGH23456723';
  await js(`(()=>{window.__asked=[];const f=window.fetch;window.fetch=(u,o)=>{if(!String(u).includes('/api/stand'))return f(u,o);window.__asked.push(String(u));return Promise.resolve(new Response(JSON.stringify({a:'0.10',i:'${sale2}',left:800})));};switchNetwork('bnb')})();0`); await wait(1200);
  await js(`setTab('pay');setPayMode('buy');applyScannedPayment(${JSON.stringify(TILL.counterLink({ to: SHOP, apt: SHOPA, sol: SHOPS, routes: TILL.ROUTES, first: 'bnb:USDT', name: 'Coffee', c: chan }))});0`); await wait(2500); await shot('printed-code'); f = await form();
  check('the printed code: the amount of the till is there by itself', f.net === 'bnb' && f.to === SHOP && f.amt === '0.10' && f.inv === sale2 && /Solana/.test(f.say) && !/enter it yourself/.test(f.say), JSON.stringify(f));
  check('our server is asked by its full address, with the number of the counter only', (await js('window.__asked[0]')) === 'https://wallet.tavarov.com/api/stand?c=' + chan, await js('JSON.stringify(window.__asked)'));
  await js(`switchNetwork('solana');0`); await wait(1500); await shot('printed-code-solana'); f = await form();
  check('on Solana: the address of Solana, the same sale', f.net === 'solana' && f.to === SHOPS && f.amt === '0.10' && f.inv === sale2 && !f.back, JSON.stringify(f));
  await js(`clearScannedPaymentFields();switchNetwork('bnb');0`); await wait(800);
  await js(`(()=>{const e=document.getElementById('sendTo');e.value='';sendToInput(e);document.getElementById('sendAmount').value='';setTab('wallet');})()`); await wait(600);
  // the scanner asks for the camera
  await js(`document.getElementById('quickScan').click()`); await wait(3000); await shot('camera-question');
  const xml = (() => { try { sh('uiautomator dump /sdcard/u.xml'); return sh('cat /sdcard/u.xml'); } catch (e) { return ''; } })();
  const m = xml.match(/text="(?:While using the app|Allow|ALLOW)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (m) { sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); await wait(4000); }
  check('the camera question appears', !!m);
  await shot('scanner');
  log('bars ' + (sh('dumpsys window').match(/mAppearance[^\n]*|appearance=[^\n]{0,80}/i) || ['?'])[0].trim());
  check('the camera works in the page', await js(`(()=>{const v=document.querySelector('#qrScanModal video');return !!(v&&v.videoWidth>0);})()`), await js(`(()=>{const v=document.querySelector('#qrScanModal video');return v?v.videoWidth+'x'+v.videoHeight:'no video';})()`));
  sh('input keyevent 4'); await wait(1200);
  check('the back button closes the scanner', await js(`document.getElementById('qrScanModal').classList.contains('hidden')`));
  // "Back" walks the way back step by step, and from the first screen the app goes away.
  const inFront = () => /tavarov/.test(sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/)?.[0] || '');
  const way = [];
  while (inFront() && way.length < 12) {
    way.push(await js(`tab + (topModalId() ? '+' + topModalId() : '')`));
    sh('input keyevent 4'); await wait(1200);
  }
  if (inFront()) log('focus ' + (sh('dumpsys window').match(/mCurrentFocus[^\n]*/g) || ['?']).join(' | '));
  check('the back button walks to the first screen and puts the app away', !inFront(), way.join(' < '));
  sh('am start -W -n ' + ACT); await wait(1500); await shot('back-again');
  check('the wallet is still open after coming back', await js('!!(wallet&&wallet.evm)'));
  sh('am force-stop ' + PKG); sh('am start -W -n ' + ACT); await wait(1000); await connect(); await wait(2500); await shot('after-restart');
  check('after a restart the app asks for the password', await js(`!!wallet`) === false);
  // Google Play asks for the privacy policy inside the app: the link opens outside and the wallet page stays where it was
  const links = await js(`[...document.querySelectorAll('.legal-links a, #legalRows a')].map(a => a.href).join(' ')`);
  check('the policy and the terms are linked', (links.match(/tavarov\.com\/privacy\.html/g) || []).length === 2 && (links.match(/tavarov\.com\/terms\.html/g) || []).length === 2, links);
  await js(`document.querySelector('#legalRows a').click()`); await wait(5000); await shot('policy');
  log('front ' + (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[^\n]*/) || [''])[0].trim());
  check('the policy opens outside the wallet', !inFront() && /localhost/.test(await js('location.href')), await js('location.href'));
  // The way Google's reviewers come in: a clean phone, the Import tab, a phrase and a password typed twice.
  // The phrase is the public one every Ethereum tool uses for tests; its first address is known.
  sh('am force-stop ' + PKG); sh('pm clear ' + PKG); sh('am start -W -n ' + ACT); await wait(1500); await connect();
  for (let i = 0; i < 30 && await js('document.readyState') !== 'complete'; i++) await wait(1000);
  await wait(2500);
  const press = (where, text) => js(`(()=>{const b=[...document.querySelectorAll('${where}')].find(b=>b.offsetParent&&b.innerText.trim().startsWith('${text}'));if(!b)return 'there is no ${text}';b.scrollIntoView({block:'center'});b.click();return 'ok';})()`);
  const put = (id, v) => js(`(()=>{const e=document.getElementById('${id}');if(!e.offsetParent)return 'hidden ${id}';e.value='${v}';e.dispatchEvent(new Event('input',{bubbles:true}));return 'ok';})()`);
  const steps = [await press('button', 'I sell')]; await wait(800);
  steps.push(await press('.seg', 'Import')); await wait(500);
  steps.push(await put('importSeedInput', 'test test test test test test test test test test test junk')); await shot('import');
  steps.push(await press('#setupImport button', 'Import')); await wait(4000); await shot('import-password');
  steps.push(await put('newPass', 'Test-pass-2026!'), await put('newPass2', 'Test-pass-2026!'), await press('button', 'Encrypt and continue'));
  for (let i = 0; i < 40 && !(await js('!!(wallet&&wallet.evm)')); i++) await wait(1000);
  await wait(2500); await shot('import-backup');
  steps.push(await press('button', 'Done')); await wait(1200);
  check('a wallet comes in by its phrase', steps.every(x => x === 'ok') && await js('wallet&&wallet.evm&&wallet.evm.address') === '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', steps.join(', '));
  for (const t of ['Market', 'Pay', 'Partners', 'History', 'Wallet']) { const r = await press('nav button, .tabbar button, [class*=tab] button', t); await wait(700); check('the ' + t + ' tab opens after the import', r === 'ok', r + ' ' + await js('tab')); }
  await shot('import-home');
} catch (e) { if (e !== 'done') { failed++; log('STOPPED: ' + (e.stack || e)); try { await shot('stopped'); } catch (x) {} } }
const lc = adb('logcat', '-d').toString();
const crash = lc.split('\n').filter(l => /FATAL EXCEPTION|AndroidRuntime: |ANR in com\.tavarov/.test(l) && !/VM exiting|Shutting down VM$/.test(l));
check('no crash in the system log', !crash.some(l => /FATAL|ANR/.test(l)), crash.slice(0, 12).join(' | '));
writeFileSync(out + '/console.txt', lc.split('\n').filter(l => /Capacitor|chromium/.test(l)).slice(0, 400).join('\n'));
log(failed ? failed + ' check(s) failed' : 'all checks passed');
process.exit(failed ? 1 : 0);
