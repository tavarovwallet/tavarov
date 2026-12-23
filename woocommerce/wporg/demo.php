<?php
/**
 * Plugin Name: Tavarov Pay demo
 * Description: Only for the browser preview (WordPress Playground). It answers instead of the Tavarov Pay API, so nothing leaves the browser and no real payment is created.
 */
add_filter( 'pre_http_request', function ( $pre, $args, $url ) {
	if ( 0 !== strpos( $url, 'https://wallet.tavarov.com/api/v1' ) ) {
		return $pre;
	}
	$path = substr( $url, strlen( 'https://wallet.tavarov.com/api/v1' ) );
	$in   = json_decode( $args['body'] ?? '', true );
	$say  = function ( $code, $data ) {
		return array( 'headers' => array(), 'body' => wp_json_encode( $data ), 'response' => array( 'code' => $code, 'message' => '' ), 'cookies' => array(), 'filename' => null );
	};
	$rows = get_option( 'tavarov_demo', array() );
	if ( '/connect' === $path ) {
		return $say( 201, array(
			'object'         => 'shop',
			'id'             => 'sh_' . bin2hex( random_bytes( 12 ) ),
			'livemode'       => true,
			'api_key'        => 'tp_live_' . substr( str_repeat( bin2hex( random_bytes( 11 ) ), 2 ), 0, 43 ),
			'address'        => $in['address'] ?? null,
			'solana_address' => $in['solana_address'] ?? null,
			'aptos_address'  => $in['aptos_address'] ?? null,
			'webhook'        => null,
		) );
	}
	if ( '/invoices' === $path ) {
		$id   = '0x' . bin2hex( random_bytes( 32 ) );
		$nets = array( 'ethereum' => 'eth' );
		$net  = $in['network'] ?? 'bnb';
		$mine = get_option( 'woocommerce_tavarov_pay_settings', array() );
		$rows[ $id ] = array(
			'id'             => $id,
			'status'         => 'pending',
			'livemode'       => true,
			'network'        => $nets[ $net ] ?? $net,
			'merchant'       => strtolower( trim( $mine['evm_address'] ?? '' ) ),
			'solana_address' => $in['solana_address'] ?? null,
			'aptos_address'  => $in['aptos_address'] ?? null,
			'amount'         => $in['amount'],
			'currency'       => $in['currency'],
			'description'    => $in['description'],
			'expires_at'     => time() + 3600,
			'payment_url'    => set_url_scheme( add_query_arg( 'tavarov_demo', $id, home_url( '/' ) ), 'https' ),
		);
		update_option( 'tavarov_demo', $rows );
		return $say( 201, $rows[ $id ] );
	}
	if ( 0 === strpos( $path, '/invoices/' ) ) {
		$id = substr( $path, 10 );
		return isset( $rows[ $id ] ) ? $say( 200, $rows[ $id ] ) : $say( 404, array( 'error' => array( 'code' => 'not_found', 'message' => 'No such invoice.' ) ) );
	}
	return $say( 503, array( 'error' => array( 'code' => 'demo', 'message' => 'Not available in the demo.' ) ) );
}, 10, 3 );

// In the preview the "payment page" is a page of this very site.
add_filter( 'tavarov_pay_payment_hosts', function ( $hosts ) {
	$hosts[] = (string) wp_parse_url( home_url( '/' ), PHP_URL_HOST );
	return $hosts;
} );

add_action( 'template_redirect', function () {
	$id = isset( $_GET['tavarov_demo'] ) ? sanitize_text_field( wp_unslash( $_GET['tavarov_demo'] ) ) : '';
	if ( '' === $id ) {
		return;
	}
	$rows = get_option( 'tavarov_demo', array() );
	if ( ! isset( $rows[ $id ] ) ) {
		wp_die( 'No such invoice.' );
	}
	$i  = $rows[ $id ];
	$to = 'solana' === $i['network'] ? $i['solana_address'] : ( 'aptos' === $i['network'] ? $i['aptos_address'] : $i['merchant'] );
	wp_die(
		'<h1>' . esc_html( $i['amount'] . ' ' . $i['currency'] ) . '</h1><p>' . esc_html( $i['description'] ) . ', ' . esc_html( $i['network'] ) . '<br>to <code>' . esc_html( $to ) . '</code></p>' .
		'<p>This is the browser preview, so no payment is created. In a real store the customer is now on the Tavarov Pay page with a QR code and wallet buttons, and the money goes straight to the address above.</p>' .
		'<p><a href="' . esc_url( admin_url( 'admin.php?page=wc-settings&tab=checkout&section=tavarov_pay' ) ) . '">Back to the settings</a></p>',
		'Payment page',
		array( 'response' => 200 )
	);
} );

add_action( 'admin_notices', function () {
	$gw = class_exists( 'Tavarov_Pay_Gateway' ) ? Tavarov_Pay_Gateway::get() : null;
	if ( ! $gw || ! method_exists( $gw, 'is_connected' ) ) {
		return;
	}
	$id = (int) get_option( 'tavarov_demo_product' );
	echo '<div class="notice notice-info"><p><b>Preview.</b> ' . ( $gw->is_connected()
		? 'Your store is connected. <a href="' . esc_url( add_query_arg( 'add-to-cart', $id, wc_get_checkout_url() ) ) . '">Buy something in it</a> to see what a customer sees.'
		: 'Paste any 0x… wallet address below, for example <code>0x68021d70605A375deC030Fab45b99Df21bF39cc2</code>, and save.' ) . '</p></div>';
} );
