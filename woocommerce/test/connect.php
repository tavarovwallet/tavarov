<?php
/* Подключение магазина по адресу кошелька (1.5.0). php test/connect.php — без
   сервера: ответы API подставные, проверяется, что плагин шлёт, чему верит и
   когда НЕ показывает оплату покупателю. */
namespace { require __DIR__ . '/wp-stubs.php';
require __DIR__ . '/../tavarov-pay/tavarov-pay.php';
tavarov_pay_init();
$ok = 0; $bad = 0;
function check( $name, $cond, $info = '' ) { global $ok, $bad; if ( $cond ) { $ok++; echo "OK   $name\n"; } else { $bad++; echo "FAIL $name  [" . ( is_string( $info ) ? $info : json_encode( $info ) ) . "]\n"; } }
function call( $obj, $m, ...$a ) { $r = new ReflectionMethod( $obj, $m ); $r->setAccessible( true ); return $r->invoke( $obj, ...$a ); }
function gw() { $g = new Tavarov_Pay_Gateway(); $g->enabled = $g->settings['enabled'] ?? 'no'; WC()->pg->list['tavarov_pay'] = $g; return $g; }
/* Сохранить настройки, как это делает экран WooCommerce. */
function save( $post ) { $GLOBALS['__post'] = $post + array( 'enabled' => 'yes', 'connect_with' => 'address', 'networks' => array( 'bnb', 'ethereum', 'base', 'xlayer', 'solana', 'aptos' ), 'coins' => array( 'USDT', 'USDC' ), 'expires' => '60' ); WC_Admin_Settings::$errors = array(); $GLOBALS['__requests'] = array(); $GLOBALS['__scheduled'] = array(); $g = gw(); $g->process_admin_options(); return gw(); }
$E = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'; $E2 = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
$SOL = 'GdegE4nrvYZFqdm63wWTQaZwVsfuDkEUPgtMKYdnVpFw'; $APT = '0x' . str_repeat( '5d', 32 );
$n = 0;
/* Сервер: на каждый адрес — новый магазин. */
$server = function ( $url, $args ) use ( &$n ) {
	$b = json_decode( $args['body'] ?? '{}', true );
	if ( false !== strpos( $url, '/connect' ) ) { $n++;
		return array( 201, array( 'object' => 'shop', 'id' => 'sh_' . sprintf( '%024x', $n ), 'livemode' => true, 'api_key' => 'tp_live_' . str_pad( "k$n", 43, 'A' ), 'address' => $b['address'] ?? null,
			'solana_address' => $b['solana_address'] ?? null, 'aptos_address' => $b['aptos_address'] ?? null, 'webhook' => array( 'url' => $b['webhook_url'], 'secret' => 'whsec_' . str_pad( "s$n", 43, 'B' ) ) ) );
	}
	return array( 404, array( 'error' => array( 'code' => 'not_found', 'message' => 'x' ) ) );
};
$GLOBALS['__answer'] = $server;
function reqs( $part ) { return array_values( array_filter( $GLOBALS['__requests'] ?? array(), function ( $r ) use ( $part ) { return false !== strpos( $r[0], $part ); } ) ); }
function screen( $g ) { ob_start(); $g->admin_options(); return ob_get_clean(); }

$g = gw();
check( 'новая установка: включён, но покупатель его не видит', 'yes' === $g->enabled && ! $g->is_available() && $g->needs_setup() );
check( 'на экране — «вставьте адрес»', false !== strpos( screen( $g ), 'Paste your wallet address below' ) );
$g = save( array( 'evm_address' => '' ) );
check( 'пустой адрес: в API не ходим, оплаты нет', ! reqs( '/connect' ) && ! $g->is_available() );
$g = save( array( 'evm_address' => '0x123' ) );
check( 'кривой адрес: понятная ошибка, в API не ходим', 1 === count( WC_Admin_Settings::$errors ) && ! reqs( '/connect' ) && ! $g->is_available() );

$g = save( array( 'evm_address' => ' ' . $E . ' ' ) ); $r = reqs( '/connect' );
$b = json_decode( $r[0][1]['body'], true );
check( 'адрес уходит как введён (регистр — контрольная сумма), с вебхуком и сайтом', 1 === count( $r ) && $E === $b['address'] && 'https://shop.example/wc-api/tavarov_pay/' === $b['webhook_url'] && 'https://shop.example/' === $b['site'] && 'woocommerce/' . TAVAROV_PAY_VERSION === $b['app'], $b );
check( 'подключение идёт без ключа', ! isset( $r[0][1]['headers']['Authorization'] ) );
check( 'подключён и доступен покупателю', $g->is_connected() && $g->is_available() && ! $g->needs_setup() && ! WC_Admin_Settings::$errors );
check( 'сети — только с адресом: без Solana и Aptos', array( 'USDT' => array( 'bnb', 'ethereum', 'xlayer' ), 'USDC' => array( 'bnb', 'ethereum', 'base', 'xlayer' ) ) === $g->choices(), $g->choices() );
$h = screen( $g ); check( 'на экране — «Connected» и полный адрес', false !== strpos( $h, 'Connected.' ) && false !== strpos( $h, $E ) && false === strpos( $h, 'tp_live_' ), $h );
$k1 = Tavarov_Pay_Shop::all()[0];
$g = save( array( 'evm_address' => $E, 'title' => 'x' ) );
check( 'сохранили ещё раз без изменений — второй раз не подключаемся', ! reqs( '/connect' ) && 1 === count( Tavarov_Pay_Shop::all() ) );
$g = save( array( 'evm_address' => strtolower( $E ) ) );
check( 'тот же адрес строчными — то же подключение', ! reqs( '/connect' ) && $g->is_connected() );
$g = save( array( 'evm_address' => $E, 'solana_address' => $SOL, 'aptos_address' => $APT ) );
check( 'добавили Solana и Aptos — новое подключение и новые сети', 1 === count( reqs( '/connect' ) ) && in_array( 'solana', $g->choices()['USDT'], true ) && in_array( 'aptos', $g->choices()['USDC'], true ) );
$g = save( array( 'evm_address' => $E ) );
check( 'убрали обратно — берём прежнее подключение, без запроса', ! reqs( '/connect' ) && call( $g, 'shop_id' ) === $k1['id'] );
$g = save( array( 'evm_address' => '', 'solana_address' => $SOL ) );
check( 'только Solana: сети EVM не предлагаем', array( 'USDT' => array( 'solana' ), 'USDC' => array( 'solana' ) ) === $g->choices() && $g->is_available(), $g->choices() );

/* ---- отказы ---- */
$refuse = function ( $code, $status = 400 ) { return function () use ( $code, $status ) { return array( $status, array( 'error' => array( 'code' => $code, 'message' => 'server says ' . $code ) ) ); }; };
save( array( 'evm_address' => $E ) );
foreach ( array( 'bad_checksum' => 'typo', 'contract_address' => 'smart contract', 'bad_address' => 'Nobody owns' ) as $code => $words ) {
	$GLOBALS['__answer'] = $refuse( $code );
	$g = save( array( 'evm_address' => $E2 ) );
	check( "отказ $code: ошибка словами, метод скрыт (не платим на старый адрес), повторов нет", 1 === count( WC_Admin_Settings::$errors ) && false !== strpos( WC_Admin_Settings::$errors[0], $words ) && ! $g->is_available() && ! $GLOBALS['__scheduled'], WC_Admin_Settings::$errors );
	check( "сразу после сохранения причина не повторяется дважды ($code)", false === strpos( screen( $g ), $words ) && false !== strpos( screen( $g ), 'Not connected' ) );
	$told = new ReflectionProperty( 'Tavarov_Pay_Gateway', 'told' ); $told->setAccessible( true ); $told->setValue( null, false );
	check( "открыли настройки снова — причина на экране ($code)", false !== strpos( screen( $g ), $words ) );
}
$GLOBALS['__answer'] = function () { return new WP_Error( 'http_request_failed', 'timeout' ); };
$g = save( array( 'evm_address' => $E2 ) );
check( 'сервер молчит: метод скрыт, повтор через 5 минут', ! $g->is_available() && 1 === count( $GLOBALS['__scheduled'] ) && 'tavarov_pay_connect' === $GLOBALS['__scheduled'][0][1] && abs( $GLOBALS['__scheduled'][0][0] - time() - 300 ) < 5 );
Tavarov_Pay_Gateway::scheduled_connect( 1 );
check( 'снова молчит — следующий повтор позже', 2 === count( $GLOBALS['__scheduled'] ) && array( 'try' => 2 ) === $GLOBALS['__scheduled'][1][2] );
Tavarov_Pay_Gateway::scheduled_connect( 4 ); check( 'после четвёртого раза не долбим', 2 === count( $GLOBALS['__scheduled'] ) );
$GLOBALS['__answer'] = $server; Tavarov_Pay_Gateway::scheduled_connect( 2 );
check( 'ответил — подключился сам', gw()->is_connected() && gw()->is_available() );
foreach ( array( 'другой адрес' => array( 'address' => $E ), 'тестовый ключ' => array( 'api_key' => 'tp_test_' . str_repeat( 'A', 43 ) ), 'без ключа' => array( 'api_key' => null ), 'кривой номер' => array( 'id' => 'x' ), 'кривой секрет' => array( 'webhook' => array( 'secret' => 'zzz' ) ) ) as $what => $patch ) {
	$GLOBALS['__options']['tavarov_pay_shops'] = array();
	$GLOBALS['__answer'] = function ( $u, $a ) use ( $server, $patch ) { $r = $server( $u, $a ); $r[1] = array_merge( $r[1], $patch ); return $r; };
	$g = save( array( 'evm_address' => $E2 ) ); check( "ответ «{$what}» — не верим, не подключаемся", ! $g->is_connected() && ! Tavarov_Pay_Shop::all() );
}
$GLOBALS['__answer'] = function ( $u, $a ) use ( $server ) { $r = $server( $u, $a ); $r[1]['webhook'] = null; return $r; };
$g = save( array( 'evm_address' => $E ) ); check( 'сайт без https (вебхука нет) — подключается', $g->is_connected() );

/* ---- счёт платит на адрес из настроек ---- */
$GLOBALS['__options']['tavarov_pay_shops'] = array(); $GLOBALS['__answer'] = $server; $g = save( array( 'evm_address' => $E, 'solana_address' => $SOL ) );
$inv = array( 'id' => '0x' . str_repeat( 'ab', 32 ), 'payment_url' => 'https://wallet.tavarov.com/pay#p=x', 'amount' => '5', 'currency' => 'USDT', 'network' => 'bnb', 'merchant' => strtolower( $E ) );
check( 'счёт на наш адрес — принят', true === call( $g, 'invoice_is_sane', $inv, '5', 'USDT', 'bnb' ) );
check( 'счёт на чужой адрес — не принят', false === call( $g, 'invoice_is_sane', array( 'merchant' => strtolower( $E2 ) ) + $inv, '5', 'USDT', 'bnb' ) );
$x = $inv; unset( $x['merchant'] ); check( 'счёт без адреса — не принят', false === call( $g, 'invoice_is_sane', $x, '5', 'USDT', 'bnb' ) );

/* ---- старый заказ читаем тем ключом, которым он создан ---- */
$old = Tavarov_Pay_Shop::all()[0]; $g = save( array( 'evm_address' => $E2 ) ); $now = Tavarov_Pay_Shop::all()[0];
$GLOBALS['__requests'] = array(); $id = $inv['id'];
call( $g, 'api_for', array( 'shop' => $old['id'] ) )->get_invoice( $id ); call( $g, 'api_for', array( 'shop' => $now['id'] ) )->get_invoice( $id );
check( 'адрес сменили: старый счёт — старым ключом, новый — новым', 'Bearer ' . $old['key'] === $GLOBALS['__requests'][0][1]['headers']['Authorization'] && 'Bearer ' . $now['key'] === $GLOBALS['__requests'][1][1]['headers']['Authorization'] );
check( 'подпись вебхука принимаем от обоих подключений', array( $now['secret'], $old['secret'] ) === array_slice( call( $g, 'webhook_secrets' ), 0, 2 ) );

/* ---- магазины с ключом (1.4 и старше) ---- */
$K = 'tp_live_' . str_repeat( 'Z', 43 ); $GLOBALS['__options']['tavarov_pay_shops'] = array();
$GLOBALS['__options']['woocommerce_tavarov_pay_settings'] = array( 'enabled' => 'yes', 'api_key' => $K, 'networks' => array( 'bnb' ), 'coins' => array( 'USDT' ) ); $g = gw(); $GLOBALS['__requests'] = array();
check( 'обновлённый магазин остаётся на своём ключе', $g->is_connected() && $g->is_available() && array( 'USDT' => array( 'bnb' ) ) === $g->choices() );
$g->api()->get_invoice( $id ); check( 'и ходит в API с ним', 'Bearer ' . $K === $GLOBALS['__requests'][0][1]['headers']['Authorization'] );
check( 'секрета нет — вебхук без подписи, как раньше', array() === call( $g, 'webhook_secrets' ) );
$g = save( array( 'connect_with' => 'key', 'api_key' => $K, 'evm_address' => $E ) ); check( 'с ключом адрес не подключаем', ! reqs( '/connect' ) && 'Bearer ' . $K === ( function () use ( $g, $id ) { $g->api()->get_invoice( $id ); return end( $GLOBALS['__requests'] )[1]['headers']['Authorization']; } )() );
$g = save( array( 'connect_with' => 'address', 'api_key' => $K, 'evm_address' => $E ) ); $GLOBALS['__requests'] = array();
call( $g, 'api_for', array() )->get_invoice( $id ); $g->api()->get_invoice( $id );
check( 'перешли на адрес: заказы до перехода читаем старым ключом, новые — новым', 'Bearer ' . $K === $GLOBALS['__requests'][0][1]['headers']['Authorization'] && 'Bearer ' . Tavarov_Pay_Shop::all()[0]['key'] === $GLOBALS['__requests'][1][1]['headers']['Authorization'] );
$g = save( array( 'connect_with' => 'что-то', 'evm_address' => $E ) ); check( 'незнакомый способ подключения — адрес', 'address' === $g->settings['connect_with'] );
for ( $i = 0; $i < 14; $i++ ) { save( array( 'evm_address' => '0x' . str_pad( dechex( 4096 + $i ), 40, 'a' ) ) ); }
check( 'храним не больше десяти подключений', 10 === count( Tavarov_Pay_Shop::all() ) );

echo "\n--- $ok of " . ( $ok + $bad ) . " ---\n"; if ( $bad ) { exit( 1 ); } }
