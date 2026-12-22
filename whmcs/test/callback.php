<?php
// End-to-end run of the callback against a fake WHMCS and a fake API on localhost.
// It is not a substitute for a test on a real WHMCS. Run: php whmcs/test/callback.php
$T=sys_get_temp_dir().'/tpwhmcs'.getmypid();
mkdir("$T/modules/gateways/callback",0700,true); mkdir("$T/includes"); mkdir("$T/api");
$src=__DIR__.'/../modules/gateways/';
file_put_contents("$T/modules/gateways/tavarovpay.php",str_replace('https://wallet.tavarov.com/api/v1/invoices','http://127.0.0.1:8792',file_get_contents($src.'tavarovpay.php'),$c)); if($c!==1) exit("API address not found\n");
copy($src.'callback/tavarovpay.php',"$T/modules/gateways/callback/tavarovpay.php");
touch("$T/includes/gatewayfunctions.php"); touch("$T/includes/invoicefunctions.php");
$secret=str_repeat('s',40);$key='tp_live_'.str_repeat('a',43);$sol='9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
$cfg=['type'=>'Invoices','apiKey'=>$key,'webhookSecret'=>$secret,'asset'=>'USDT','sandbox'=>'','systemurl'=>'https://host.example/','net_bnb'=>'on','net_base'=>'on','net_solana'=>'on','solana_address'=>$sol];
file_put_contents("$T/cfg.json",json_encode($cfg));
file_put_contents("$T/init.php",<<<'P'
<?php
namespace WHMCS\Database { class Capsule {
 static $pdo; static function connection(){return new self;}
 function getPdo(){ return self::$pdo; }
 static function table($t){ return new Q($t); } }
 class Q { public $t;public $w=[]; function __construct($t){$this->t=$t;} function join(...$a){return $this;}
 function where($k,$v){$this->w[$k]=$v;return $this;} function value($c){return 'USD';}
 function exists(){ $s=\st(); foreach($s['tx'] as $x) if($x['tx']===$this->w['transid']) return true; return false; } } }
namespace {
 define('WHMCS',true); define('ROOTDIR',__DIR__);
 function st($n=null){ $f=__DIR__.'/state.json'; if($n!==null) file_put_contents($f,json_encode($n)); return json_decode(file_get_contents($f),true); }
 $d=new PDO('sqlite::memory:');$d->sqliteCreateFunction('GET_LOCK',function(){return 1;});$d->sqliteCreateFunction('RELEASE_LOCK',function(){return 1;});
 WHMCS\Database\Capsule::$pdo=$d;
 function getGatewayVariables($n){ return json_decode(file_get_contents(__DIR__.'/cfg.json'),true); }
 function localAPI($c,$a){ $s=st(); return ['result'=>'success','userid'=>1,'paymentmethod'=>'tavarovpay','status'=>$s['status'],'balance'=>$s['status']==='Paid'?'0.00':'12.50']; }
 function logTransaction($g,$d,$r){ $s=st();$s['log'][]=$r;st($s); }
 function checkCbInvoiceID($i,$g){} function checkCbTransID($t){}
 function addInvoicePayment($i,$t,$a,$f,$g){ $s=st();$s['tx'][]=['tx'=>$t,'amount'=>$a,'fee'=>$f];$s['status']='Paid';st($s); } }
P);
file_put_contents("$T/api/index.php",<<<'P'
<?php $f=__DIR__.'/inv.json'; $all=is_file($f)?json_decode(file_get_contents($f),true):[];
if($_SERVER['HTTP_AUTHORIZATION']!=='Bearer tp_live_'.str_repeat('a',43)){http_response_code(401);exit;}
if($_SERVER['REQUEST_METHOD']==='POST'){ $b=json_decode(file_get_contents('php://input'),true);
 $id='0x'.hash('sha256',$b['order_id']); $all[$id]=['id'=>$id,'status'=>'pending','livemode'=>true,'network'=>$b['network'],'currency'=>$b['currency'],'amount'=>rtrim(rtrim($b['amount'],'0'),'.'),'order_id'=>$b['order_id'],'solana_address'=>$b['solana_address']??null,'payment_url'=>'https://wallet.tavarov.com/pay#p=abc','payment'=>null];
 file_put_contents($f,json_encode($all)); echo json_encode($all[$id]); exit; }
$id=ltrim($_SERVER['REQUEST_URI'],'/'); if(!isset($all[$id])){http_response_code(404);exit;} echo json_encode($all[$id]);
P);
function srv($port,$dir,$router=''){ return proc_open("exec php -S 127.0.0.1:$port -t ".escapeshellarg($dir).' '.$router,[['file','/dev/null','r'],['file','/dev/null','w'],['file','/dev/null','w']],$x); }
$a=srv(8791,$T);$b=srv(8792,"$T/api","$T/api/index.php"); usleep(700000);
register_shutdown_function(function() use($a,$b,$T){ proc_terminate($a);proc_terminate($b); exec('rm -rf '.escapeshellarg($T)); });
function post($body,$h=[]){ $c=curl_init('http://127.0.0.1:8791/modules/gateways/callback/tavarovpay.php'); curl_setopt_array($c,[CURLOPT_POSTFIELDS=>$body,CURLOPT_RETURNTRANSFER=>true,CURLOPT_HTTPHEADER=>$h,CURLOPT_PROXY=>'']); curl_exec($c); return [curl_getinfo($c,CURLINFO_HTTP_CODE),curl_getinfo($c,CURLINFO_REDIRECT_URL)]; }
function ok($v){ global $n; if(!$v){ echo 'FAILED at line '.debug_backtrace()[0]['line']."\n"; exit(1);} $n++; }
$st=function($s) use($T){ file_put_contents("$T/state.json",json_encode($s)); }; $rd=function() use($T){ return json_decode(file_get_contents("$T/state.json"),true); };
$fresh=['status'=>'Unpaid','tx'=>[],'log'=>[]];
$start=function($net,$bad='') use($key){ $u=time()+600; return ['start'=>7,'until'=>$u,'net'=>$net,'tp_token'=>hash_hmac('sha256',"start|7|1250|$u",$key).$bad]; };
$pay=function($net,$tx,$over=[]) use($T){ $f="$T/api/inv.json";$all=json_decode(file_get_contents($f),true); foreach($all as $id=>&$i) if($i['network']===$net){ $i['status']='paid'; $i['payment']=$over+['tx'=>$tx,'currency'=>$i['currency'],'amount'=>'12.5','refunded'=>'0','paid_after_expiry'=>false]; $r=$id; } file_put_contents($f,json_encode($all)); return $r; };
$hook=function($id) use($secret){ $raw=json_encode(['type'=>'invoice.paid','livemode'=>true,'data'=>['id'=>$id]]);$t=time(); return post($raw,['Content-Type: application/json',"Tavarov-Signature: t=$t,v1=".hash_hmac('sha256',"$t.$raw",$secret)])[0]; };
$n=0; $st($fresh); $sig=str_repeat('5',88); $hex='0x'.str_repeat('c',64);
foreach(['bnb','base','solana'] as $net){ $r=post($start($net)); ok($r[0]===303 && $r[1]==='https://wallet.tavarov.com/pay#p=abc'); }
ok(post($start('eth'))[0]===403);            // not enabled
ok(post($start('bnb','0'))[0]===403);        // forged form
$id=$pay('solana',$sig); ok($hook($id)===200); $s=$rd(); ok($s['status']==='Paid' && $s['tx']===[['tx'=>$sig,'amount'=>'12.50','fee'=>'0.13']]);
ok($hook($id)===200 && count($rd()['tx'])===1 && count($rd()['log'])===1);   // repeated webhook
$id2=$pay('base',$hex); ok($hook($id2)===200); $s=$rd(); ok(count($s['tx'])===1 && strpos(end($s['log']),'Second payment')===0);
$st($fresh); $id=$pay('bnb',$hex,['amount'=>'12.4']); ok($hook($id)===409 && $rd()['status']==='Unpaid' && $rd()['log']===['Manual review']);
$pay('bnb',$hex); ok($hook($id)===200 && $rd()['status']==='Paid');
ok(post('{}',['Content-Type: application/json','Tavarov-Signature: t=1,v1=00'])[0]===403);
echo "$n end-to-end checks passed\n";
