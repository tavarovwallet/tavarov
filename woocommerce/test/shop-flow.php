<?php /* Real WooCommerce, mock API. node mock-api.mjs &; a mu-plugin points tavarov_pay_api_base to http://127.0.0.1:8898; then: wp eval-file shop-flow.php --user=admin */ global $ok,$bad;
$ok=0;$bad=0;function t($n,$c,$i=''){global $ok,$bad;if($c){$ok++;echo "OK   $n\n";}else{$bad++;echo "FAIL $n [".(is_string($i)?$i:json_encode($i))."]\n";}}
function m($p){wp_remote_post('http://127.0.0.1:8898/_set',['body'=>json_encode($p)]);} function st(){return json_decode(wp_remote_retrieve_body(wp_remote_get('http://127.0.0.1:8898/_state')),true);}
$SOL='GdegE4nrvYZFqdm63wWTQaZwVsfuDkEUPgtMKYdnVpFw';$K='tp_live_'.str_repeat('A',43);
function gwset($o){update_option('woocommerce_tavarov_pay_settings',$o);WC()->payment_gateways()->payment_gateways=[];WC()->payment_gateways()->init();return Tavarov_Pay_Gateway::get();}
function order($cur='USD',$total=20){$o=wc_create_order();$o->set_currency($cur);$i=new WC_Order_Item_Fee();$i->set_name('x');$i->set_total($total);$o->add_item($i);$o->set_payment_method('tavarov_pay');$o->calculate_totals();$o->save();return $o->get_id();}
function pay($id,$n='',$c=''){$_POST=$n===''?[]:['tavarov_pay_network'=>$n,'tavarov_pay_coin'=>$c];wc_clear_notices();return Tavarov_Pay_Gateway::get()->process_payment($id);}
function cur($id){$o=wc_get_order($id);return $o->get_meta('_tavarov_pay_invoice');}
if(!WC()->session){WC()->initialize_session();} 
$new=['enabled'=>'yes','api_key'=>$K];$g=gwset($new+['networks'=>['bnb','ethereum','base','solana'],'coins'=>['USDT','USDC'],'solana_address'=>$SOL]);
t('Base only with USDC',$g->choices()===['USDT'=>['bnb','ethereum','solana'],'USDC'=>['bnb','ethereum','base','solana']],$g->choices());
$a=order();$r=pay($a,'solana','USDC');$i1=cur($a);$s=st()['inv'][$i1];t('customer choice reaches API',$r['result']==='success'&&$s['network']==='solana'&&$s['currency']==='USDC'&&$s['solana_address']===$SOL,$s);
$r=pay($a,'base','USDT');t('USDT on Base refused',$r['result']==='failure');$r=pay($a,'aptos','USDT');t('network not enabled refused',$r['result']==='failure');
pay($a,'ethereum','USDT');$i2=cur($a);t('switch makes another invoice',$i2!==$i1&&st()['inv'][$i2]['network']==='eth');
pay($a,'bnb','USDT');$i3=cur($a);t('second switch works',$i3!==$i2&&st()['inv'][$i3]['network']==='bnb');
pay($a,'solana','USDC');t('back to first network: same invoice',cur($a)===$i1);
pay($a,'bnb','USDT');m(['id'=>$i2,'p'=>['status'=>'paid','payment'=>['amount'=>'20','payer'=>'0xabc','tx'=>'0x'.str_repeat('ab',32)]]]);
$g->check_order(wc_get_order($a));$o=wc_get_order($a);t('payment on an earlier link pays the order',$o->is_paid()&&cur($a)===$i2);
$notes=implode("\n",array_map(fn($n)=>$n->content,wc_get_order_notes(['order_id'=>$a])));t('note links to Etherscan',str_contains($notes,'etherscan.io'),$notes);
// same but found at checkout
$b=order();pay($b,'bnb','USDT');$x=cur($b);pay($b,'ethereum','USDC');m(['id'=>$x,'p'=>['status'=>'paid','payment'=>['amount'=>'20','tx'=>'0x'.str_repeat('ab',32)]]]);$n0=count(st()['inv']);$r=pay($b,'base','USDC');
t('already paid: no third invoice, goes to receipt',wc_get_order($b)->is_paid()&&count(st()['inv'])===$n0&&str_contains($r['redirect'],'order-received'),$r);
// both paid
$c=order();pay($c,'bnb','USDT');$x=cur($c);pay($c,'ethereum','USDT');$y=cur($c);foreach([$x,$y] as $q)m(['id'=>$q,'p'=>['status'=>'paid','payment'=>['amount'=>'20','tx'=>'0x'.str_repeat('ab',32)]]]);
$g->check_order(wc_get_order($c));$notes=implode("\n",array_map(fn($n)=>$n->content,wc_get_order_notes(['order_id'=>$c])));t('paid twice: paid once, shop is told',wc_get_order($c)->is_paid()&&substr_count($notes,'previous Tavarov Pay link')===1&&substr_count($notes,'Paid with Tavarov Pay')===1,$notes);
// edited
$d=order();pay($d,'bnb','USDT');$x=cur($d);$o=wc_get_order($d);foreach($o->get_items('fee') as $f){$f->set_total(50);$f->save();}$o->calculate_totals();$o->save();pay($d,'bnb','USDT');t('edited order: new sum',st()['inv'][cur($d)]['amount']==='50'&&cur($d)!==$x);
m(['id'=>$x,'p'=>['status'=>'paid','payment'=>['amount'=>'20']]]);$g->check_order(wc_get_order($d));$o=wc_get_order($d);t('old sum paid: order not completed, review',!$o->is_paid()&&$o->get_meta('_tavarov_payment_review')==='yes');
// underpaid on earlier link
$e=order();pay($e,'bnb','USDT');$x=cur($e);pay($e,'ethereum','USDT');$y=cur($e);m(['id'=>$x,'p'=>['status'=>'underpaid']]);$g->check_order(wc_get_order($e));t('underpaid earlier link: on hold',wc_get_order($e)->has_status('on-hold'));
m(['id'=>$y,'p'=>['status'=>'paid','payment'=>['amount'=>'20','tx'=>'0x'.str_repeat('ab',32)]]]);$g->check_order(wc_get_order($e));t('then full payment completes it',wc_get_order($e)->is_paid());
// API down
$f=order();pay($f,'bnb','USDT');m(['down'=>true]);$r=pay($f,'ethereum','USDT');t('API silent: no new invoice',$r['result']==='failure');m(['down'=>false]);
// EUR
$h=order('EUR',19.99);pay($h,'bnb','USDT');$z=st()['inv'][cur($h)];t('19.99 EUR * 1.0842 = 21.68 (rounded up)',$z['amount']==='21.68',$z['amount']);
delete_transient('tavarov_pay_rate_eur');m(['rates'=>['EUR'=>'1.2']]);$x=cur($h);pay($h,'bnb','USDT');t('rate moved: open invoice keeps its sum',cur($h)===$x);
m(['id'=>$x,'p'=>['status'=>'paid','payment'=>['amount'=>'21.68','tx'=>'0x'.str_repeat('ab',32)]]]);$g->check_order(wc_get_order($h));t('EUR order paid',wc_get_order($h)->is_paid());
$g->rate('EUR');m(['rates'=>[]]);$k=get_transient('tavarov_pay_rate_eur');$k['next']=0;set_transient('tavarov_pay_rate_eur',$k,9999);t('no answer: last rate within a day',abs($g->rate('EUR')-1.2)<1e-9);
$k['next']=0;$k['at']=time()-2*86400;set_transient('tavarov_pay_rate_eur',$k,9999);t('rate older than a day is not used',$g->rate('EUR')===0.0);
$r=pay(order('EUR',10),'bnb','USDT');t('no rate: no invoice',$r['result']==='failure');t('odd code: no rate',$g->rate('POINTS')===0.0);
m(['rates'=>['EUR'=>'1.0842','JPY'=>'0.0064']]);delete_transient('tavarov_pay_rate_eur');$j=order('JPY',1500);pay($j,'bnb','USDT');t('1500 JPY = 9.6',st()['inv'][cur($j)]['amount']==='9.6',st()['inv'][cur($j)]['amount']);
// upgrade from 1.3.1
$g=gwset(['enabled'=>'yes','api_key'=>$K,'network'=>'base','currency'=>'USDT']);t('updated shop keeps its only network',$g->choices()===['USDC'=>['base']],$g->choices());
$l=order();$o=wc_get_order($l);$id=$z['id'];$old=st()['inv'][$i3];foreach(['invoice'=>$i3,'url'=>'https://wallet.tavarov.com/pay#p=1','amount'=>'20','currency'=>'USDT','network'=>'bnb','test'=>'no'] as $k=>$v)$o->update_meta_data('_tavarov_pay_'.$k,$v);$o->save();
m(['id'=>$i3,'p'=>['status'=>'paid','payment'=>['amount'=>'20','tx'=>'0x'.str_repeat('ab',32)]]]);$g->check_order(wc_get_order($l));t('order opened in 1.3.1 is paid after the update',wc_get_order($l)->is_paid());
$g=gwset($new);t('fresh install: four networks, both coins',$g->choices()===['USDT'=>['bnb','ethereum','xlayer'],'USDC'=>['bnb','ethereum','base','xlayer']],$g->choices());
$g=gwset(['enabled'=>'yes','api_key'=>'tp_test_'.str_repeat('A',43)]);t('test key: BNB test only',$g->choices()===['USDT'=>['bnb']]);
echo "--- $ok ok, $bad failed ---\n";
