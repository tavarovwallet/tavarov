<?php
define('WHMCS',true);
require __DIR__.'/../modules/gateways/tavarovpay.php';
function expect($v) { global $n; if(!$v) throw new Exception('Failed at '.debug_backtrace()[0]['line']); $n++; }
$n=0;
$p=['apiKey'=>'tp_live_'.str_repeat('a',43),'asset'=>'USDT','webhookSecret'=>str_repeat('s',40),'systemurl'=>'https://store.example/','amount'=>'23.50','invoiceid'=>5,'currency'=>'USD'];
$inv=['id'=>'0x'.str_repeat('a',64),'network'=>'bnb','currency'=>'USDT','order_id'=>tavarovpay_order($p,5,2350),'amount'=>'23.5','livemode'=>true,'status'=>'paid',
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
token_get_all(file_get_contents(__DIR__.'/../modules/gateways/callback/tavarovpay.php'),TOKEN_PARSE);
echo "$n checks passed\n";
