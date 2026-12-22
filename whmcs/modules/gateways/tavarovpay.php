<?php
defined('WHMCS') or exit;

function tavarovpay_MetaData() {
    return ['DisplayName'=>'Tavarov Pay', 'APIVersion'=>'1.1'];
}

// Network key as the API returns it => label. Base has USDC only.
function tavarovpay_networks() {
    return ['bnb'=>'BNB Smart Chain','eth'=>'Ethereum','base'=>'Base','xlayer'=>'X Layer','solana'=>'Solana','aptos'=>'Aptos'];
}

function tavarovpay_asset($p,$net) { return $net==='base' ? 'USDC' : ($p['asset']??''); }

function tavarovpay_address_ok($net,$a) {
    if ($net==='solana') return (bool)preg_match('/^[1-9A-HJ-NP-Za-km-z]{32,44}$/D',$a);
    if ($net==='aptos') return (bool)preg_match('/^0x[0-9a-fA-F]{64}$/D',$a);
    return true;
}

// Networks the customer may choose. A network without a usable address is hidden.
function tavarovpay_enabled($p) {
    if (!empty($p['sandbox'])) return ['bnb'];
    $on=[];
    foreach (array_keys(tavarovpay_networks()) as $net) {
        if (!empty($p['net_'.$net]) && tavarovpay_address_ok($net,trim($p[$net.'_address']??''))) $on[]=$net;
    }
    return $on;
}

function tavarovpay_config() {
    return [
        'FriendlyName'=>['Type'=>'System','Value'=>'Tavarov Pay'],
        'apiKey'=>['FriendlyName'=>'Tavarov API key','Type'=>'password','Size'=>'55'],
        'webhookSecret'=>['FriendlyName'=>'Webhook secret','Type'=>'password','Size'=>'55'],
        'asset'=>['FriendlyName'=>'Token','Type'=>'dropdown','Options'=>'USDT,USDC','Description'=>'One token unit per USD. Base always uses USDC.'],
        'net_bnb'=>['FriendlyName'=>'BNB Smart Chain','Type'=>'yesno','Default'=>'on','Description'=>'Paid to the wallet that created the API key.'],
        'net_eth'=>['FriendlyName'=>'Ethereum','Type'=>'yesno','Description'=>'Same wallet.'],
        'net_base'=>['FriendlyName'=>'Base (USDC)','Type'=>'yesno','Description'=>'Same wallet.'],
        'net_xlayer'=>['FriendlyName'=>'X Layer','Type'=>'yesno','Description'=>'Same wallet.'],
        'net_solana'=>['FriendlyName'=>'Solana','Type'=>'yesno','Description'=>'Needs the Solana address below.'],
        'solana_address'=>['FriendlyName'=>'Your Solana address','Type'=>'text','Size'=>'50','Description'=>'Wallet address, not a token account.'],
        'net_aptos'=>['FriendlyName'=>'Aptos','Type'=>'yesno','Description'=>'Needs the Aptos address below.'],
        'aptos_address'=>['FriendlyName'=>'Your Aptos address','Type'=>'text','Size'=>'70','Description'=>'Full address: 0x and 64 characters.'],
        'sandbox'=>['FriendlyName'=>'Test network (staging only)','Type'=>'yesno','Description'=>'Test payments never credit WHMCS invoices.'],
    ];
}

function tavarovpay_valid($p) {
    $prefix=empty($p['sandbox'])?'live':'test';
    return preg_match('/^tp_'.$prefix.'_[A-Za-z0-9_-]{43}$/D',$p['apiKey']??'')
        && strlen($p['webhookSecret']??'')>=20 && in_array($p['asset']??'',['USDT','USDC'],true)
        && tavarovpay_enabled($p)
        && strpos($p['systemurl']??'', 'https://')===0;
}

function tavarovpay_money($v) {
    if (!is_scalar($v) || !preg_match('/^([0-9]{1,12})(?:\.([0-9]{1,2})0*)?$/D',(string)$v,$m)) return null;
    $cents=(int)$m[1]*100+(int)str_pad($m[2]??'',2,'0');
    return $cents>0 ? $cents : null;
}

function tavarovpay_order($p,$id,$cents,$net) {
    $tag=hash_hmac('sha256',rtrim($p['systemurl'],'/').'|'.$id.'|'.$cents.'|'.$net.'|'.tavarovpay_asset($p,$net),$p['apiKey']);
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
    $names=tavarovpay_networks();
    $nets=tavarovpay_enabled($p);
    $test=empty($p['sandbox'])?'':'Test only: ';
    $label=function($net) use($p,$names) { return tavarovpay_asset($p,$net).' on '.$names[$net]; };
    if (count($nets)===1) {
        $pick="<input type='hidden' name='net' value='{$nets[0]}'>";
        $button=$test.'Pay with '.$label($nets[0]);
    } else {
        $pick="<select name='net' class='form-control' aria-label='Network' style='margin-bottom:8px'>";
        foreach ($nets as $net) $pick.="<option value='$net'>".$label($net).'</option>';
        $pick.='</select>';
        $button='Pay with stablecoins';
    }
    return "<form method='post' action='$url'><input type='hidden' name='start' value='$id'>".
        "<input type='hidden' name='until' value='$until'><input type='hidden' name='tp_token' value='$token'>".
        "$pick<button type='submit' class='btn btn-primary'>$button</button></form>";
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
    if (!$cents || !tavarovpay_valid($p) || ($inv['livemode']??null)!==$live) return false;
    $net=$inv['network']??'';
    if (!$live) $net=$net==='bnbTestnet'?'bnb':'';
    // Every known network, not only the enabled ones: turning a network off
    // must not strand a customer who has already paid.
    if (!is_string($net) || !isset(tavarovpay_networks()[$net])) return false;
    $asset=tavarovpay_asset($p,$net);
    if (($inv['currency']??'')!==$asset
        || ($inv['order_id']??'')!==tavarovpay_order($p,$id,$cents,$net)
        || tavarovpay_money($inv['amount']??'')!==$cents) return false;
    if ($net==='solana' && ($inv['solana_address']??'')!==trim($p['solana_address']??'')) return false;
    if ($net==='aptos' && strtolower($inv['aptos_address']??'')!==strtolower(trim($p['aptos_address']??''))) return false;
    if (!$paid) return ($inv['status']??'')==='pending'
        && preg_match('~^https://wallet\.tavarov\.com/pay#p=[A-Za-z0-9_-]+$~D',$inv['payment_url']??'');
    $pay=$inv['payment']??[];
    $tx=$net==='solana' ? '/^[1-9A-HJ-NP-Za-km-z]{64,88}$/D' : '/^0x[0-9a-fA-F]{64}$/D';
    return $live && ($inv['status']??'')==='paid' && ($pay['currency']??'')===$asset
        && tavarovpay_money($pay['amount']??'')===$cents
        && preg_match('/^0(?:\.0+)?$/D',$pay['refunded']??'')
        && empty($pay['paid_after_expiry']) && preg_match($tx,$pay['tx']??'');
}
