<?php
/**
 * The shop's connection to Tavarov Pay, made from the wallet address alone.
 *
 * The address in the settings is sent to the API once; the API answers with a
 * key and a webhook secret of this shop. A connection never changes its
 * addresses: a new address makes a new connection. Earlier ones are kept, so
 * payments on links created before the change are still recognised.
 *
 * @package TavarovPay
 */

defined( 'ABSPATH' ) || exit;

/**
 * Stores the connections and makes new ones.
 */
class Tavarov_Pay_Shop {

	const OPTION = 'tavarov_pay_shops';

	/** How many connections are kept, the newest first. */
	const KEEP = 10;

	/**
	 * Connections, the newest first.
	 *
	 * @return array[]
	 */
	public static function all() {
		$list = get_option( self::OPTION, array() );
		return is_array( $list ) ? array_values( array_filter( $list, 'is_array' ) ) : array();
	}

	/**
	 * A connection by its id.
	 *
	 * @param string $id Id from the API, sh_….
	 * @return array|null
	 */
	public static function get( $id ) {
		foreach ( self::all() as $shop ) {
			if ( ( $shop['id'] ?? '' ) === $id ) {
				return $shop;
			}
		}
		return null;
	}

	/**
	 * The connection made for exactly these addresses.
	 *
	 * @param array $to Addresses: evm, solana, aptos.
	 * @return array|null
	 */
	public static function find( array $to ) {
		if ( '' === implode( '', $to ) ) {
			return null;
		}
		foreach ( self::all() as $shop ) {
			if ( ( $shop['evm'] ?? '' ) === $to['evm'] && ( $shop['solana'] ?? '' ) === $to['solana'] && ( $shop['aptos'] ?? '' ) === $to['aptos'] ) {
				return $shop;
			}
		}
		return null;
	}

	/**
	 * Addresses in the one form they are compared in.
	 *
	 * @param string $evm    0x and 40 characters, or ''.
	 * @param string $solana Base58, or ''.
	 * @param string $aptos  0x and up to 64 characters, or ''.
	 * @return array
	 */
	public static function addresses( $evm, $solana, $aptos ) {
		$aptos = strtolower( trim( (string) $aptos ) );
		return array(
			'evm'    => strtolower( trim( (string) $evm ) ),
			'solana' => trim( (string) $solana ),
			// Explorers drop leading zeros; the API returns the full form.
			'aptos'  => '' === $aptos ? '' : '0x' . str_pad( substr( $aptos, 2 ), 64, '0', STR_PAD_LEFT ),
		);
	}

	/**
	 * Connect the shop.
	 *
	 * @param array  $to      Addresses as in addresses().
	 * @param string $evm     The EVM address as the owner typed it: its capital letters carry a checksum.
	 * @param string $webhook Webhook URL of this shop.
	 * @return array|WP_Error The connection.
	 */
	public static function connect( array $to, $evm, $webhook ) {
		$body = array(
			'app'         => 'woocommerce/' . TAVAROV_PAY_VERSION,
			'site'        => home_url( '/' ),
			'webhook_url' => $webhook,
		);
		if ( '' !== $to['evm'] ) {
			$body['address'] = trim( (string) $evm );
		}
		if ( '' !== $to['solana'] ) {
			$body['solana_address'] = $to['solana'];
		}
		if ( '' !== $to['aptos'] ) {
			$body['aptos_address'] = $to['aptos'];
		}
		$res = Tavarov_Pay_API::connect( $body );
		if ( is_wp_error( $res ) ) {
			return $res;
		}

		// The answer must be a live key for exactly the addresses that were sent.
		$same   = strtolower( (string) ( $res['address'] ?? '' ) ) === $to['evm']
			&& (string) ( $res['solana_address'] ?? '' ) === $to['solana']
			&& (string) ( $res['aptos_address'] ?? '' ) === $to['aptos'];
		$key    = (string) ( $res['api_key'] ?? '' );
		$secret = isset( $res['webhook']['secret'] ) ? (string) $res['webhook']['secret'] : '';
		if ( ! $same || ! Tavarov_Pay_API::key_looks_valid( $key ) || 0 !== strpos( $key, 'tp_live_' )
			|| ! preg_match( '/^sh_[0-9a-f]{24}$/', (string) ( $res['id'] ?? '' ) )
			|| ( '' !== $secret && ! preg_match( '/^whsec_[A-Za-z0-9_-]{20,}$/', $secret ) ) ) {
			return new WP_Error( 'tavarov_pay_bad_answer', __( 'Tavarov Pay gave an unexpected answer. Please save the settings again in a minute.', 'tavarov-pay' ) );
		}

		$shop = array(
			'id'      => $res['id'],
			'key'     => $key,
			'secret'  => $secret,
			'evm'     => $to['evm'],
			'solana'  => $to['solana'],
			'aptos'   => $to['aptos'],
			'webhook' => $webhook,
			'at'      => time(),
		);
		update_option( self::OPTION, array_slice( array_merge( array( $shop ), self::all() ), 0, self::KEEP ) );
		return $shop;
	}
}
