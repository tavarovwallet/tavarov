<?php
define('WHMCS',true);
require __DIR__.'/../modules/gateways/tavarovpay.php';
function expect($v) { global $n; if(!$v) throw new Exception('Failed at '.debug_backtrace()[0]['line']); $n++; }
$n=0;
$p=['apiKey'=>'tp_live_'.str_repeat('a',43),'asset'=>'USDT','webhookSecret'=>str_repeat('s',40),'systemurl'=>'https://store.example/','amount'=>'23.50','invoiceid'=>5,'currency'=>'USD','net_bnb'=>'on'];
$inv=['id'=>'0x'.str_repeat('a',64),'network'=>'bnb','currency'=>'USDT','order_id'=>tavarovpay_order($p,5,2350,'bnb'),'amount'=>'23.5','livemode'=>true,'status'=>'paid',
 'payment'=>['tx'=>'0x'.str_repeat('b',64),'currency'=>'USDT','amount'=>'23.500000','refunded'=>'0']];
expect(tavarovpay_matches($p,$inv,5,2350,true));
expect(!tavarovpay_matches($p,$inv,6,2350,true));
foreach(['network'=>'eth','currency'=>'USDC','status'=>'expired','livemode'=>false,'amount'=>'23.501','order_id'=>'wrong'] as $k=>$v) {
    $a=$inv; $a[$k]=$v; expect(!tavarovpay_matches($p,$a,5,2350,true));
}
foreach(['tx'=>'','currency'=>'USDC','amount'=>'23.49','refunded'=>'1','paid_after_expiry'=>true] as $k=>$v) {
    $a=$inv; $a['payment'][$k]=$v; expect(!tavarovpay_matches($p,$a,5,2350,true));
}
$raw=json_encode(['type'=>'invoice.paid','livemode'=>true,'data'=>$inv]);
$t=time();$secret=$p['webhookSecret'];
$sign=function($ts) use($raw,$secret){return "t=$ts,v1=".hash_hmac('sha256',$ts.'.'.$raw,$secret);};
expect(tavarovpay_event($raw,$sign($t),$secret)===$inv['id']);
expect(!tavarovpay_event($raw.' ',$sign($t),$secret));
expect(!tavarovpay_event($raw,$sign($t-301),$secret));
expect(!tavarovpay_event($raw,$sign($t),''));
expect(!strpos(tavarovpay_link($p),$secret) && strpos(tavarovpay_link($p),'Pay with USDT')!==false);
expect(tavarovpay_link(['currency'=>'EUR']+$p)==='');
$inv['status']='pending';
$inv['payment_url']='https://wallet.tavarov.com/pay#p=abc';
expect(tavarovpay_matches($p,$inv,5,2350,false));
$inv['payment_url']='https://example.com/pay#p=abc';
expect(!tavarovpay_matches($p,$inv,5,2350,false));
$p['sandbox']='on';expect(!tavarovpay_valid($p));
$p['apiKey']='tp_test_'.str_repeat('b',43);
expect(tavarovpay_valid($p));
expect(!tavarovpay_matches($p,$inv,5,2350,true));
// Networks: choice, addresses, tokens and transaction formats.
$sol='9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';$apt='0x'.str_repeat('ab',32);
$m=['apiKey'=>'tp_live_'.str_repeat('a',43),'sandbox'=>'','net_eth'=>'on','net_base'=>'on','net_xlayer'=>'on','net_solana'=>'on','solana_address'=>$sol,'net_aptos'=>'on','aptos_address'=>$apt]+$p;
expect(tavarovpay_enabled($m)===['bnb','eth','base','xlayer','solana','aptos']);
expect(tavarovpay_enabled(['solana_address'=>'','aptos_address'=>'0x'.str_repeat('a',40)]+$m)===['bnb','eth','base','xlayer']);
expect(tavarovpay_enabled(['sandbox'=>'on']+$m)===['bnb']);
expect(!tavarovpay_valid(['net_bnb'=>'']+['apiKey'=>$m['apiKey'],'sandbox'=>'']+$p));
expect(substr_count(tavarovpay_link($m),'<option')===6 && strpos(tavarovpay_link($m),'USDC on Base')!==false);
foreach(['eth'=>'USDT','base'=>'USDC','xlayer'=>'USDT','solana'=>'USDT','aptos'=>'USDT'] as $net=>$cur){
    $tx=$net==='solana'?str_repeat('5',88):'0x'.str_repeat('c',64);
    $a=['network'=>$net,'currency'=>$cur,'order_id'=>tavarovpay_order($m,5,2350,$net),'amount'=>'23.5','livemode'=>true,'status'=>'paid',
     'solana_address'=>$net==='solana'?$sol:null,'aptos_address'=>$net==='aptos'?$apt:null,
     'payment'=>['tx'=>$tx,'currency'=>$cur,'amount'=>'23.5','refunded'=>'0','paid_after_expiry'=>null]];
    expect(tavarovpay_matches($m,$a,5,2350,true));
    expect(!tavarovpay_matches($m,['network'=>'bnb']+$a,5,2350,true));
    expect(!tavarovpay_matches($m,['currency'=>$cur==='USDT'?'USDC':'USDT']+$a,5,2350,true));
    expect(tavarovpay_matches(['net_'.$net=>'']+$m,$a,5,2350,true)); // paid before the network was turned off
}
expect(!tavarovpay_matches(['solana_address'=>'So11111111111111111111111111111111111111112']+$m,['network'=>'solana','order_id'=>tavarovpay_order($m,5,2350,'solana'),'solana_address'=>$sol,'currency'=>'USDT','amount'=>'23.5','livemode'=>true,'status'=>'paid','payment'=>['tx'=>str_repeat('5',88),'currency'=>'USDT','amount'=>'23.5','refunded'=>'0']],5,2350,true));
token_get_all(file_get_contents(__DIR__.'/../modules/gateways/callback/tavarovpay.php'),TOKEN_PARSE);
echo "$n checks passed\n";
