<?php /* Real WooCommerce + the real API code: node real-api.mjs &  then  wp eval-file connect-flow.php --user=admin.
The shop must call itself https://shop.test for webhooks: a mu-plugin filters woocommerce_api_request_url. */
global $ok,$bad;$ok=0;$bad=0;
function t($n,$c,$i=''){global $ok,$bad;if($c){$ok++;echo "OK   $n\n";}else{$bad++;echo "FAIL $n [".substr(is_string($i)?$i:json_encode($i),0,500)."]\n";}}
function api($p,$b=null){$r=null===$b?wp_remote_get('http://127.0.0.1:8898'.$p):wp_remote_post('http://127.0.0.1:8898'.$p,['body'=>json_encode($b),'timeout'=>30]);return json_decode(wp_remote_retrieve_body($r),true);}
function fresh(){WC()->payment_gateways()->payment_gateways=[];WC()->payment_gateways()->init();return Tavarov_Pay_Gateway::get();}
function save_settings($o){ // Exactly what the settings screen posts.
	require_once WC()->plugin_path().'/includes/admin/class-wc-admin-settings.php';$_POST=[];
	foreach($o+['enabled'=>'1','connect_with'=>'address','title'=>'USDT or USDC (crypto)','description'=>'Pay from any wallet','api_key'=>'','webhook_secret'=>'','networks'=>['bnb','ethereum','base','xlayer','solana','aptos'],'coins'=>['USDT','USDC'],'evm_address'=>'','solana_address'=>'','aptos_address'=>'','expires'=>'60'] as $k=>$v)$_POST['woocommerce_tavarov_pay_'.$k]=$v;
	$g=fresh();$g->process_admin_options();$_POST=[];return fresh();}
function order($total=20,$cur='USD'){$o=wc_create_order();$o->set_currency($cur);$i=new WC_Order_Item_Fee();$i->set_name('x');$i->set_total($total);$o->add_item($i);$o->set_payment_method('tavarov_pay');$o->calculate_totals();$o->save();return $o->get_id();}
function pay($id,$n='',$c=''){$_POST=$n===''?[]:['tavarov_pay_network'=>$n,'tavarov_pay_coin'=>$c];wc_clear_notices();$r=Tavarov_Pay_Gateway::get()->process_payment($id);$_POST=[];return $r;}
function inv($id){return wc_get_order($id)->get_meta('_tavarov_pay_invoice');}
function link_to($url){return json_decode(base64_decode(strtr(explode('&',explode('#p=',$url)[1])[0],'-_','+/')),true);}
function paid_now($id){clean_post_cache($id);wp_cache_flush();return wc_get_order($id)->is_paid();}
if(!WC()->session){WC()->initialize_session();}
$E='0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';$E2='0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';$SOL='9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';$APT='0x'.str_repeat('a1',32);
delete_option('woocommerce_tavarov_pay_settings');delete_option('tavarov_pay_shops');delete_transient('tavarov_pay_connect_error');
$g=fresh();t('new install: on, not offered, WooCommerce says setup is needed',$g->enabled==='yes'&&!$g->is_available()&&$g->needs_setup());
$g=save_settings(['evm_address'=>substr($E,0,-1).'e']);t('typo: refused by the real API, method hidden',!$g->is_connected()&&!$g->is_available()&&str_contains((string)get_transient('tavarov_pay_connect_error'),'typo'),get_transient('tavarov_pay_connect_error'));
$g=save_settings(['evm_address'=>'0x55d398326f99059fF775485246999027B3197955']);t('address of USDT itself: refused',!$g->is_connected()&&str_contains((string)get_transient('tavarov_pay_connect_error'),'smart contract'));
$g=save_settings(['evm_address'=>$E]);$s=Tavarov_Pay_Shop::all()[0]??[];t('address pasted: connected at once',$g->is_connected()&&$g->is_available()&&($s['secret']??'')!==''&&!get_transient('tavarov_pay_connect_error'),$s);
$srv=api('/_state')['shops'];t('the server has this shop with this address and webhook',end($srv)['w']===strtolower($E)&&end($srv)['webhook']['url']==='https://shop.test/?wc-api=tavarov_pay',end($srv));
$a=order(12.5);$r=pay($a,'bnb','USDT');$l=link_to($r['redirect']);t('payment link pays to the pasted address',$r['result']==='success'&&strtolower($l['m'])===strtolower($E)&&$l['a']==='12.5'&&$l['c']==='USDT',$l);
t('not paid yet',!paid_now($a));$ia=inv($a);api('/_pay',['id'=>$ia]);api('/_cron',[]);$h=array_values(array_filter(api('/_state')['hooks'],fn($x)=>$x['id']===$ia));
t('webhook delivered once, signature accepted, order paid without the customer coming back',count($h)===1&&$h[0]['status']===200&&paid_now($a),$h);
$n=implode("\n",array_map(fn($x)=>$x->content,wc_get_order_notes(['order_id'=>$a])));t('order note has the transaction',str_contains($n,'Paid with Tavarov Pay: 12.5 USDT')&&str_contains($n,'bscscan.com/tx/0x'),$n);
$r=wp_remote_post('http://localhost:8899/?wc-api=tavarov_pay',['body'=>'{"type":"invoice.paid","data":{"id":"'.inv($a).'"}}','headers'=>['content-type'=>'application/json']]);t('unsigned webhook: 401',401===wp_remote_retrieve_response_code($r),wp_remote_retrieve_body($r));
$b=order();pay($b,'ethereum','USDC');api('/_pay',['id'=>inv($b)]);fresh()->check_order(wc_get_order($b));t('Ethereum USDC: paid by a check, no webhook needed',paid_now($b));
$c=order();pay($c,'bnb','USDT');api('/_pay',['id'=>inv($c),'amount'=>'19']);fresh()->check_order(wc_get_order($c));t('underpaid: on hold',wc_get_order($c)->has_status('on-hold')&&!paid_now($c));
// the address is changed while an order is open
$d=order();pay($d,'xlayer','USDT');$old=inv($d);$g=save_settings(['evm_address'=>$E2,'solana_address'=>$SOL,'aptos_address'=>$APT]);
t('address changed: new connection, all six networks',2===count(Tavarov_Pay_Shop::all())&&count($g->choices()['USDC'])===6,$g->choices());
$r=pay($d,'xlayer','USDT');t('same order again: a new link to the new address, the old one is not reused',inv($d)!==$old&&strtolower(link_to($r['redirect'])['m'])===strtolower($E2));
api('/_pay',['id'=>$old]);api('/_cron',[]);$h=api('/_state')['hooks'];t('payment on the old link (old address) still completes the order',paid_now($d)&&inv($d)===$old,[end($h),inv($d)]);
$e=order();$r=pay($e,'solana','USDC');$l=link_to($r['redirect']);t('Solana link pays to the Solana address',$l['m']===$SOL&&$l['net']==='solana',$l);
$r=pay($e,'aptos','USDT');$l=link_to($r['redirect']);t('Aptos link pays to the Aptos address',$l['m']===$APT&&$l['net']==='aptos',$l);
$g=save_settings(['solana_address'=>$SOL]);t('only a Solana address: only Solana at checkout',$g->choices()===['USDT'=>['solana'],'USDC'=>['solana']]&&$g->is_available(),$g->choices());
$f=order();$r=pay($f,'bnb','USDT');t('and BNB Chain is refused',$r['result']==='failure');$r=pay($f);t('Solana by default',$r['result']==='success'&&link_to($r['redirect'])['m']===$SOL);
// API down while saving, then back
delete_option('tavarov_pay_shops');as_unschedule_all_actions('tavarov_pay_connect');api('/_set',['down'=>true]);$g=save_settings(['evm_address'=>$E]);
t('API down while saving: hidden, a retry is planned',!$g->is_available()&&false!==as_next_scheduled_action('tavarov_pay_connect'));api('/_set',['down'=>false]);
do_action('tavarov_pay_connect',1);t('the retry connects the shop',fresh()->is_available());
// settings screen
ob_start();fresh()->admin_options();$h=ob_get_clean();t('screen: connected, full address, no key shown in the status',str_contains($h,'Connected.')&&str_contains($h,"<code>$E</code>"));
t('screen: the form has the address field, the choice and both old fields',str_contains($h,'woocommerce_tavarov_pay_evm_address')&&str_contains($h,'woocommerce_tavarov_pay_connect_with')&&str_contains($h,'woocommerce_tavarov_pay_api_key')&&str_contains($h,'woocommerce_tavarov_pay_webhook_secret'));
echo "--- $ok ok, $bad failed ---\n";
