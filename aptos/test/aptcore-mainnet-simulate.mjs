/* Run from a folder with `npm i tweetnacl @aptos-labs/ts-sdk` (17 Dec 2026: all checks pass). */
const APT = (await import(new URL('../aptcore.js', import.meta.url).href)).default || globalThis.APT;
const tx = await (await fetch('https://fullnode.mainnet.aptoslabs.com/v1/transactions/by_hash/0x5aebbbae003b96faf8915b1f656a04b1d7468c21f67a7279d4a5bbafbe45bff7')).json();
const pub = APT.unhex(tx.signature.public_key); const sender = tx.sender;
const acc = await (await fetch('https://fullnode.mainnet.aptoslabs.com/v1/accounts/' + sender)).json();
const MOD = '0xd8e35e17bd362e6fd140a86fc26f4565119c42af6d66bea026141e632e5f7647', USDT = '0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b';
const PETRA = '0x181928ce8f281ba32482613798d9633d902fcde0db09a1cce46cde90b670bd7d';
const exp = BigInt(Math.floor(Date.now() / 1000) + 600);
for (const [name, payload] of [
  ['pay::pay 0.01 USDT', APT.entryFunction(MOD + '::pay::pay', [], [APT.arg.addr(USDT), APT.arg.addr(PETRA), APT.arg.u64(10000), APT.arg.addr('0x0'), APT.arg.bytes(new Uint8Array(32).fill(7))])],
  ['FA transfer 0.01 USDT', APT.entryFunction('0x1::primary_fungible_store::transfer', ['0x1::fungible_asset::Metadata'], [APT.arg.addr(USDT), APT.arg.addr(PETRA), APT.arg.u64(10000)])],
  ['APT transfer 0.001', APT.entryFunction('0x1::aptos_account::transfer', [], [APT.arg.addr(PETRA), APT.arg.u64(100000)])]]){
  const raw = APT.rawTransaction({ sender, sequence: acc.sequence_number, payload, maxGas: 20000, gasPrice: 100, expires: exp, chainId: 1 });
  const r = await fetch('https://fullnode.mainnet.aptoslabs.com/v1/transactions/simulate', { method: 'POST', headers: { 'content-type': 'application/x.aptos.signed_transaction+bcs' }, body: APT.simulationTransaction(raw, pub) });
  const j = await r.json();
  console.log(name, '→', j[0] && j[0].success, j[0] && j[0].vm_status, 'gas', j[0] && j[0].gas_used);
}
