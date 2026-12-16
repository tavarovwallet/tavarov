// Builds tools/tron/build.json: the bytes deploy-tron.mjs sends.
// Run once after a contract change: cd tools/tron && npm install && node build.mjs
// The file keeps the compiler settings and a SHA-256 of each source, so
// deploy-tron.mjs can refuse to deploy bytes that no longer match the code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import solc from 'solc';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FILES = { 'TavarovPayV3.sol': 'token/TavarovPayV3.sol', 'MerchantVaultTron.sol': 'token/MerchantVaultTron.sol' };
const sources = {};
const sha = {};
for (const [name, rel] of Object.entries(FILES)){
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  sources[name] = { content: text };
  sha[rel] = crypto.createHash('sha256').update(text).digest('hex');
}
// london: no PUSH0, so the bytes run on TVM whatever its EVM level.
const settings = { optimizer: { enabled: true, runs: 200 }, evmVersion: 'london',
  outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } };
const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings })));
const errs = (out.errors || []).filter(e => e.severity === 'error');
if (errs.length){ console.error(errs.map(e => e.formattedMessage).join('\n')); process.exit(1); }
const pick = (f, c) => ({ abi: out.contracts[f][c].abi, bytecode: out.contracts[f][c].evm.bytecode.object,
                          runtime: out.contracts[f][c].evm.deployedBytecode.object });
const build = {
  compiler: solc.version(), settings: { optimizer: settings.optimizer, evmVersion: settings.evmVersion }, sources: sha,
  TavarovPayV3: pick('TavarovPayV3.sol', 'TavarovPayV3'),
  MerchantVaultTron: pick('MerchantVaultTron.sol', 'MerchantVaultTron')
};
fs.writeFileSync(path.join(import.meta.dirname, 'build.json'), JSON.stringify(build, null, 1) + '\n');
console.log('build.json:', build.compiler, 'PayV3', build.TavarovPayV3.bytecode.length / 2, 'bytes; VaultTron', build.MerchantVaultTron.bytecode.length / 2, 'bytes');
