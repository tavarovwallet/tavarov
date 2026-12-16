// Проверка контрактов Tavarov Pay против поведения USDT в сети Tron.
// Запуск: cd tools/tron && npm install && node test-contracts.mjs
// Локальная EVM (ganache), токен — TronUSDTMock: transfer отвечает false.
import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';
import ganache from 'ganache';
import { ethers } from 'ethers';

const ROOT = path.resolve(import.meta.dirname, '../..');
const src = f => fs.readFileSync(f, 'utf8');
const input = {
  language: 'Solidity',
  sources: {
    'TavarovPayV3.sol': { content: src(path.join(ROOT, 'token/TavarovPayV3.sol')) },
    'MerchantVaultV2.sol': { content: src(path.join(ROOT, 'token/MerchantVaultV2.sol')) },
    'MerchantVaultTron.sol': { content: src(path.join(ROOT, 'token/MerchantVaultTron.sol')) },
    'TronUSDTMock.sol': { content: src(path.join(import.meta.dirname, 'TronUSDTMock.sol')) },
  },
  // london: без PUSH0 — так байткод точно исполнится и в TVM.
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'london',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
};
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errs = (out.errors || []).filter(e => e.severity === 'error');
if (errs.length) { console.error(errs.map(e => e.formattedMessage).join('\n')); process.exit(1); }
const art = (f, c) => out.contracts[f][c];

const provider = new ethers.BrowserProvider(ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 6 } }));
const [owner, treasury, merchant, buyer, other] = await Promise.all([0,1,2,3,4].map(i => provider.getSigner(i)));
const deploy = async (f, c, ...args) => {
  const a = art(f, c);
  const k = await new ethers.ContractFactory(a.abi, a.evm.bytecode.object, owner).deploy(...args);
  await k.waitForDeployment(); return k;
};
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++; };
const reverts = async (p) => { try { await (await p).wait(); return false; } catch { return true; } };

const usdt = await deploy('TronUSDTMock.sol', 'TronUSDTMock');
const U = v => ethers.parseUnits(String(v), 6);
const bal = async a => usdt.balanceOf(await a.getAddress?.() ?? a);

async function hub(vaultContract) {
  const impl = await deploy(vaultContract + '.sol', vaultContract);
  const pay = await deploy('TavarovPayV3.sol', 'TavarovPayV3',
    await usdt.getAddress(), await treasury.getAddress(), 1n, 90 * 86400, await impl.getAddress());
  await (await pay.configureToken(await usdt.getAddress(), true, 0)).wait();
  return pay;
}

// 1. pay(): покупатель платит через контракт (approve + pay)
{
  const pay = await hub('MerchantVaultTron');
  await (await usdt.mint(await buyer.getAddress(), U(100))).wait();
  await (await usdt.connect(buyer).approve(await pay.getAddress(), U(10))).wait();
  const inv = ethers.id('invoice-1');
  await (await pay.connect(buyer).pay(await merchant.getAddress(), await usdt.getAddress(), U(10), inv)).wait();
  ok(await bal(merchant) === U(9.9), 'pay(): продавец получил 9.9 из 10');
  ok(await bal(treasury) === U(0.1), 'pay(): казна получила 1%');
  ok(await reverts(pay.connect(buyer).pay(await merchant.getAddress(), await usdt.getAddress(), U(1), inv)), 'pay(): второй платёж по тому же счёту отклонён');
  // возврат идёт через transferFrom — тоже должен работать
  await (await usdt.connect(merchant).approve(await pay.getAddress(), U(5))).wait();
  await (await pay.connect(merchant).refund(inv, U(5))).wait();
  ok(await bal(buyer) === U(95), 'refund(): покупателю вернулись 5');
}

// 2. Старый приёмник V2 с Tron USDT: деньги застряли бы
{
  const pay = await hub('MerchantVaultV2');
  await (await pay.createVault(await other.getAddress())).wait();
  const vault = await pay.vaultOf(await other.getAddress());
  await (await usdt.mint(vault, U(20))).wait();
  const v = new ethers.Contract(vault, art('MerchantVaultV2.sol', 'MerchantVaultV2').abi, owner);
  ok(await reverts(v.settle(await usdt.getAddress())), 'MerchantVaultV2 в Tron: settle падает (поэтому нужна Tron-версия)');
}

// 3. Tron-приёмник: простой перевод с биржи, потом «разделить»
{
  const pay = await hub('MerchantVaultTron');
  const m = await other.getAddress();
  await (await pay.createVault(m)).wait();
  const vault = await pay.vaultOf(m);
  const tBefore = await bal(treasury);
  await (await usdt.mint(vault, U(50))).wait();
  const v = new ethers.Contract(vault, art('MerchantVaultTron.sol', 'MerchantVaultTron').abi, buyer);
  await (await v.settle(await usdt.getAddress())).wait();
  ok(await bal(m) === U(49.5), 'MerchantVaultTron: продавец получил 49.5 из 50');
  ok(await bal(treasury) - tBefore === U(0.5), 'MerchantVaultTron: казна получила 1%');
  ok(await usdt.balanceOf(vault) === 0n, 'MerchantVaultTron: в приёмнике ничего не осталось');
  ok(await reverts(v.settle(await usdt.getAddress())), 'MerchantVaultTron: пустой приёмник делить нечего');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
