// Drives the installed app on a virtual phone: adb for the system side, the
// WebView's own debugging port for the page. The phone is offline.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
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
  const state = async n => { const r = (sh('dumpsys activity activities').match(/[^\n]*[rR]esumedActivity[^\n]*/g) || []).map(x => x.trim()).join(' || '); let p = '?'; try { p = await js("JSON.stringify([typeof tab==='undefined'?'?':tab, canGoBack(), navHist.length])"); } catch (e) { p = String(e); } log(n + ': ' + p + ' ' + r.slice(0, 400)); };
  await js(`(()=>{ const o=window.nonGoBack; window.nonGoBack=function(){ const r=o(); console.log('nonGoBack -> '+r); return r; }; })()`);
  await state('start');
  for (let i = 1; i <= 3; i++) { sh('input keyevent 4'); await wait(3000); await state('back ' + i); }
  await shot('after-3-backs');
  sh('am start -W -n ' + ACT); await wait(2000); await state('again');
  sh('input keyevent 3'); await wait(3000); await state('home key'); await shot('home-key');
  sh('am start -W -n ' + ACT); await wait(2000);
  for (let i = 1; i <= 2; i++) { sh('input keyevent 4'); await wait(3000); await state('back again ' + i); }
  await shot('end');
  writeFileSync(out + '/system.txt', adb('logcat', '-d').toString().split('\n').filter(l => /ActivityTaskManager|WindowManager|Transition|nonGoBack|Capacitor: App|BackNav|OnBackInvoked/i.test(l)).slice(-400).join('\n'));
} catch (e) { if (e !== 'done') { failed++; log('STOPPED: ' + (e.stack || e)); try { await shot('stopped'); } catch (x) {} } }
const lc = adb('logcat', '-d').toString();
const crash = lc.split('\n').filter(l => /FATAL EXCEPTION|AndroidRuntime: |ANR in com\.tavarov/.test(l) && !/VM exiting|Shutting down VM$/.test(l));
check('no crash in the system log', !crash.some(l => /FATAL|ANR/.test(l)), crash.slice(0, 12).join(' | '));
writeFileSync(out + '/console.txt', lc.split('\n').filter(l => /Capacitor|chromium/.test(l)).slice(0, 400).join('\n'));
log(failed ? failed + ' check(s) failed' : 'all checks passed');
process.exit(failed ? 1 : 0);
