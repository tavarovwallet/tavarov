/* The larger server suites live in audit/ and used to be run by hand. Several had
   quietly gone stale by December 2026 (they expected queues in KV long after those
   had moved to D1), so nobody would have noticed a real break either. Now they
   run before every deploy, like everything in this folder. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const suites = ['t52-kassa-server', 't60-kassa-server-audit', 't62-donaty-server', 't65-api-server',
                't72-avtor-server', 't84-api-seti', 't86-solana-server', 't89-donaty-seti', 't95-bot-seti',
                't120-aptos', 't121-aptos-status', 't123-bot-aptos', 't126-rate', 't127-connect'];
let failed = 0;
for (const name of suites){
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../audit/${name}.mjs`, import.meta.url))], { encoding: 'utf8', timeout: 180_000 });
  const bad = r.status !== 0 || /^(ПРОВАЛ|FAIL)/m.test(r.stdout);
  console.log((bad ? 'FAIL ' : 'ok   ') + name + ': ' + (r.stdout.trim().split('\n').at(-1) || ''));
  if (bad){ failed++; console.log(r.stdout.split('\n').filter(l => /^(ПРОВАЛ|FAIL)/.test(l)).join('\n'), r.stderr.slice(-1500)); }
}
process.exit(failed ? 1 : 0);
