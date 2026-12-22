<?php
use WHMCS\Database\Capsule;

require_once __DIR__.'/../../../init.php';
require_once ROOTDIR.'/includes/gatewayfunctions.php';
require_once ROOTDIR.'/includes/invoicefunctions.php';
require_once __DIR__.'/../tavarovpay.php';

function tavarovpay_stop($code) {
    http_response_code($code);
    exit($code===200?'OK':'Payment unavailable. Refresh your invoice or contact billing.');
}
if ($_SERVER['REQUEST_METHOD']!=='POST') tavarovpay_stop(405);
$p=getGatewayVariables('tavarovpay');
if (empty($p['type']) || !tavarovpay_valid($p)) tavarovpay_stop(503);
header('Cache-Control: no-store');
try {
    $start=isset($_POST['start']);
    if ($start) {
        $id=(int)$_POST['start'];
        $until=(int)($_POST['until']??0);
        if ($until<time() || $until>time()+900 || $id<1) tavarovpay_stop(403);
        $net=(string)($_POST['net']??'');
        if (!in_array($net,tavarovpay_enabled($p),true)) tavarovpay_stop(403);
    } else {
        $raw=file_get_contents('php://input',false,null,0,65537);
        if (strlen($raw)>65536) tavarovpay_stop(413);
        $hash=tavarovpay_event($raw,$_SERVER['HTTP_TAVAROV_SIGNATURE']??'',$p['webhookSecret']);
        if (!$hash || !empty($p['sandbox'])) tavarovpay_stop(403);
        $inv=tavarovpay_api($p,'/'.$hash);
        if (($inv['id']??'')!==$hash || !preg_match('/^whmcs-([1-9][0-9]*)-[a-f0-9]{32}$/D',$inv['order_id']??'',$m)) tavarovpay_stop(409);
        $id=(int)$m[1];
    }
    // Serialize repeated notifications across workers on the same WHMCS database.
    $db=Capsule::connection()->getPdo();
    $lock='tavarovpay-invoice-'.$id;
    $stmt=$db->prepare('SELECT GET_LOCK(?, 3)');
    $stmt->execute([$lock]);
    if ((int)$stmt->fetchColumn()!==1) tavarovpay_stop(503);
    register_shutdown_function(function() use($db,$lock) {
        $db->prepare('SELECT RELEASE_LOCK(?)')->execute([$lock]);
    });
    $row=localAPI('GetInvoice',['invoiceid'=>$id]);
    if (($row['result']??'')!=='success' || $row['paymentmethod']!=='tavarovpay') tavarovpay_stop(409);
    $cents=tavarovpay_money($row['balance']);
    if ($start && !hash_equals(hash_hmac('sha256',"start|$id|$cents|$until",$p['apiKey']),(string)($_POST['tp_token']??''))) tavarovpay_stop(403);
    if (!$start && $row['status']==='Paid' && Capsule::table('tblaccounts')->where('invoiceid',$id)
        ->where('gateway','tavarovpay')->where('transid',$inv['payment']['tx']??'invalid')->exists()) tavarovpay_stop(200);
    // The customer opened links on two networks and paid both. Never credit
    // silently and never lose it: leave a record for the billing team.
    if (!$start && $row['status']==='Paid' && ($inv['status']??'')==='paid') {
        logTransaction('tavarovpay',['invoice'=>$id,'reference'=>$hash,'tx'=>$inv['payment']['tx']??''],'Second payment, refund or credit manually');
        tavarovpay_stop(200);
    }
    $currency=Capsule::table('tblclients')->join('tblcurrencies','tblclients.currency','=','tblcurrencies.id')
        ->where('tblclients.id',$row['userid'])->value('tblcurrencies.code');
    if (!$cents || $currency!=='USD' || $row['status']!=='Unpaid') tavarovpay_stop(409);
    $amount=number_format($cents/100,2,'.','');
    if ($start) {
        $address=in_array($net,['solana','aptos'],true) ? [$net.'_address'=>trim($p[$net.'_address'])] : [];
        $inv=tavarovpay_api($p,'',$address+[
            'amount'=>$amount,'currency'=>tavarovpay_asset($p,$net),'network'=>$net,
            'order_id'=>tavarovpay_order($p,$id,$cents,$net),'description'=>'Invoice #'.$id,
            'success_url'=>rtrim($p['systemurl'],'/').'/viewinvoice.php?id='.$id
        ]);
        if (!tavarovpay_matches($p,$inv,$id,$cents,false)) tavarovpay_stop(409);
        header('Location: '.$inv['payment_url'],true,303);
        exit;
    }
    if (!tavarovpay_matches($p,$inv,$id,$cents,true)) {
        logTransaction('tavarovpay',['invoice'=>$id,'reference'=>$hash],'Manual review');
        tavarovpay_stop(409);
    }
    $tx=$inv['payment']['tx'];
    checkCbInvoiceID($id,'tavarovpay');
    checkCbTransID($tx);
    addInvoicePayment($id,$tx,$amount,number_format($cents/10000,2,'.',''),'tavarovpay');
    $result=localAPI('GetInvoice',['invoiceid'=>$id]);
    if (($result['status']??'')!=='Paid') tavarovpay_stop(503);
    logTransaction('tavarovpay',['invoice'=>$id,'tx'=>$tx],'Successful');
    tavarovpay_stop(200);
} catch (Throwable $e) {
    tavarovpay_stop(503);
}
