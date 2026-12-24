/* The password dialog must be the last sheet in the wallet page. All sheets
   share one z-index, so the later one in the file covers the earlier ones:
   until 24 Dec 2026 the exchange asked for the password underneath its own
   sheet, and nothing seemed to happen. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
const page = fs.readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
const sheets = [...page.matchAll(/<div class="[^"]*sheet-backdrop[^"]*" id="([^"]+)"/g)].map(m => m[1]);
assert.ok(sheets.length > 10, 'sheets found: ' + sheets.length);
assert.equal(sheets.at(-1), 'confirmModal', 'the last sheet is ' + sheets.at(-1));
assert.equal(new Set(sheets).size, sheets.length, 'a sheet id is repeated');
assert.ok(!/#confirmModal[^{}]*\{[^}]*z-index/.test(page) && !/id="[^"]+"[^>]*sheet-backdrop[^>]*z-index/.test(page));
console.log('confirm-on-top: ok, ' + sheets.length + ' sheets');
