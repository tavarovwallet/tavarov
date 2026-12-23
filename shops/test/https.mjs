/* https://ps8.test, ps9.test, oc3.test, oc4.test for the test shops on this
   machine: 8443 is https, 8480 sends http there, as a real site does. */
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import { execFileSync } from 'node:child_process';
const PORT = { 'ps9.test': 8901, 'ps8.test': 8902, 'oc3.test': 8903, 'oc4.test': 8904 }, D = fs.mkdtempSync(os.tmpdir() + '/shops-');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', D + '/k', '-out', D + '/c', '-days', '30', '-subj', '/CN=shops.test'], { stdio: 'ignore' });
https.createServer({ key: fs.readFileSync(D + '/k'), cert: fs.readFileSync(D + '/c') }, (q, r) => {
  const port = PORT[(q.headers.host || '').split(':')[0]]; if (!port) { r.writeHead(404); return r.end(); }
  const x = http.request({ host: '127.0.0.1', port, path: q.url, method: q.method, headers: { ...q.headers, 'x-forwarded-proto': 'https' } }, a => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
  x.on('error', () => { r.writeHead(502); r.end(); }); q.pipe(x);
}).listen(8443, '127.0.0.1', () => console.log('https ready'));
http.createServer((q, r) => { r.writeHead(308, { location: 'https://' + q.headers.host + q.url }); r.end(); }).listen(8480, '127.0.0.1');
