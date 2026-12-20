<?php
defined('WHMCS') or exit;

function tavarovpay_MetaData() {
    return ['DisplayName'=>'Tavarov Pay', 'APIVersion'=>'1.1'];
}

function tavarovpay_config() {
    return [
        'FriendlyName'=>['Type'=>'System','Value'=>'Tavarov Pay'],
        'apiKey'=>['FriendlyName'=>'Tavarov API key','Type'=>'password','Size'=>'55'],
        'webhookSecret'=>['FriendlyName'=>'Webhook secret','Type'=>'password','Size'=>'55'],
        'asset'=>['FriendlyName'=>'BNB Smart Chain token','Type'=>'dropdown','Options'=>'USDT,USDC'],
        'sandbox'=>['FriendlyName'=>'Test network (staging only)','Type'=>'yesno','Description'=>'Test payments never credit WHMCS invoices.'],
    ];
}

function tavarovpay_valid($p) {
    $prefix=empty($p['sandbox'])?'live':'test';
    return preg_match('/^tp_'.$prefix.'_[A-Za-z0-9_-]{43}$/D',$p['apiKey']??'')
        && strlen($p['webhookSecret']??'')>=20 && in_array($p['asset']??'',['USDT','USDC'],true)
        && strpos($p['systemurl']??'', 'https://')===0;
}

function tavarovpay_money($v) {
    if (!is_scalar($v) || !preg_match('/^([0-9]{1,12})(?:\.([0-9]{1,2})0*)?$/D',(string)$v,$m)) return null;
    $cents=(int)$m[1]*100+(int)str_pad($m[2]??'',2,'0');
    return $cents>0 ? $cents : null;
}

function tavarovpay_order($p,$id,$cents) {
    $tag=hash_hmac('sha256',rtrim($p['systemurl'],'/').'|'.$id.'|'.$cents.'|'.$p['asset'],$p['apiKey']);
    return 'whmcs-'.$id.'-'.substr($tag,0,32);
}

function tavarovpay_api($p,$path,$body=null) {
    $ch=curl_init('https://wallet.tavarov.com/api/v1/invoices'.$path);
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>7,CURLOPT_CONNECTTIMEOUT=>3,
        CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>['Content-Type: application/json','Authorization: Bearer '.$p['apiKey']]]);
    if ($body!==null) curl_setopt($ch,CURLOPT_POSTFIELDS,json_encode($body,JSON_THROW_ON_ERROR));
    $raw=curl_exec($ch);
    $status=curl_getinfo($ch,CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($status<200 || $status>=300 || !is_string($raw)) throw new RuntimeException('Invoice request failed');
    return json_decode($raw,true,32,JSON_THROW_ON_ERROR);
}

function tavarovpay_link($p) {
    $id=(int)$p['invoiceid'];
    $cents=tavarovpay_money($p['amount']);
    if (!tavarovpay_valid($p) || !$cents || $id<1 || $p['currency']!=='USD') return '';
    $until=time()+900;
    $token=hash_hmac('sha256',"start|$id|$cents|$until",$p['apiKey']);
    $url=htmlspecialchars(rtrim($p['systemurl'],'/').'/modules/gateways/callback/tavarovpay.php',ENT_QUOTES,'UTF-8');
    $label=(empty($p['sandbox'])?'Pay with ':'Test only · ').$p['asset'].' (BNB Smart Chain)';
    return "<form method='post' action='$url'><input type='hidden' name='start' value='$id'>".
        "<input type='hidden' name='until' value='$until'><input type='hidden' name='tp_token' value='$token'>".
        "<button type='submit' class='btn btn-primary'>$label</button></form>";
}

function tavarovpay_event($raw,$header,$secret) {
    if (strlen($secret)<20 || !preg_match('/^t=(\d{10}),v1=([a-f0-9]{64})$/D',$header,$m)
        || abs(time()-(int)$m[1])>300 || !hash_equals(hash_hmac('sha256',$m[1].'.'.$raw,$secret),$m[2])) return null;
    $e=json_decode($raw,true);
    if (($e['type']??'')!=='invoice.paid' || ($e['livemode']??null)!==true) return null;
    $id=$e['data']['id']??'';
    return is_string($id) && preg_match('/^0x[a-f0-9]{64}$/D',$id) ? $id : null;
}

function tavarovpay_matches($p,$inv,$id,$cents,$paid) {
    $live=empty($p['sandbox']);
    if (!$cents || !tavarovpay_valid($p) || ($inv['livemode']??null)!==$live
        || ($inv['network']??'')!==($live?'bnb':'bnbTestnet') || ($inv['currency']??'')!==$p['asset']
        || ($inv['order_id']??'')!==tavarovpay_order($p,$id,$cents)
        || tavarovpay_money($inv['amount']??'')!==$cents) return false;
    if (!$paid) return ($inv['status']??'')==='pending'
        && preg_match('~^https://wallet\.tavarov\.com/pay#p=[A-Za-z0-9_-]+$~D',$inv['payment_url']??'');
    $pay=$inv['payment']??[];
    return $live && ($inv['status']??'')==='paid' && ($pay['currency']??'')===$p['asset']
        && tavarovpay_money($pay['amount']??'')===$cents
        && preg_match('/^0(?:\.0+)?$/D',$pay['refunded']??'')
        && empty($pay['paid_after_expiry']) && preg_match('/^0x[0-9a-fA-F]{64}$/D',$pay['tx']??'');
}
