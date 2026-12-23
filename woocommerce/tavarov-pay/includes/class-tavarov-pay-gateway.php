<?php
/**
 * WooCommerce payment gateway: pay an order in USDT or USDC through Tavarov Pay.
 *
 * Flow:
 *  1. Checkout → we create an invoice with the Tavarov Pay API and send the
 *     customer to its payment page.
 *  2. The customer pays from any wallet. The money goes straight to the shop's
 *     wallet through the Tavarov Pay contract (BNB Chain, Ethereum, Base or
 *     X Layer) or in one Solana transaction.
 *  3. We learn about the payment from the webhook, from the customer coming
 *     back to the "order received" page, or from background re-checks — and in
 *     every case we ask the API ourselves before marking the order paid.
 *
 * @package TavarovPay
 */

defined( 'ABSPATH' ) || exit;

/**
 * Tavarov Pay gateway.
 */
class Tavarov_Pay_Gateway extends WC_Payment_Gateway {

	const META_INVOICE  = '_tavarov_pay_invoice';
	const META_URL      = '_tavarov_pay_url';
	const META_AMOUNT   = '_tavarov_pay_amount';
	const META_CURRENCY = '_tavarov_pay_currency';
	const META_TEST     = '_tavarov_pay_test';
	const META_ATTEMPT  = '_tavarov_pay_attempt';
	const META_STATUS   = '_tavarov_pay_status';
	const META_NETWORK  = '_tavarov_pay_network';
	/** Order total in the store currency when the invoice was created, e.g. "20 EUR". */
	const META_TOTAL    = '_tavarov_pay_total';
	/** Every invoice created for the order: id => details. The customer may switch networks. */
	const META_INVOICES = '_tavarov_pay_invoices';

	/** Networks the API accepts, and what it calls them in invoices. */
	const NETWORKS = array(
		'bnb'      => 'bnb',
		'ethereum' => 'eth',
		'base'     => 'base',
		'xlayer'   => 'xlayer',
		'solana'   => 'solana',
		'aptos'    => 'aptos',
	);

	/** Network names for people. */
	const NETWORK_LABELS = array(
		'bnb'      => 'BNB Chain',
		'ethereum' => 'Ethereum',
		'base'     => 'Base',
		'xlayer'   => 'X Layer',
		'solana'   => 'Solana',
		'aptos'    => 'Aptos',
	);

	/** Invoices per order that are still re-checked. */
	const INVOICES_MAX = 12;

	/** Re-checks after the invoice is created, in seconds. */
	const CHECKS = array( 180, 900, 3600 );

	const WEBHOOK_BODY_MAX = 16384;

	/**
	 * The reason was already shown above the settings in this request.
	 *
	 * @var bool
	 */
	private static $told = false;

	/**
	 * Constructor.
	 */
	public function __construct() {
		$this->id                 = 'tavarov_pay';
		$this->has_fields         = true;
		$this->method_title       = __( 'Tavarov Pay (USDT / USDC)', 'tavarov-pay' );
		$this->method_description = __( 'Accept USDT and USDC on BNB Chain, Ethereum, Base, X Layer, Solana or Aptos. The customer chooses the coin and the network, pays from any wallet and the money goes straight to your wallet — Tavarov Pay never holds it. Fee: 1% per payment.', 'tavarov-pay' );
		$this->icon               = apply_filters( 'tavarov_pay_icon', TAVAROV_PAY_URL . 'assets/icon.svg' );
		$this->supports           = array( 'products' );

		$this->init_form_fields();
		$this->init_settings();
		$this->adopt_old_settings();

		$this->title       = $this->get_option( 'title' );
		$this->description = $this->get_option( 'description' );

		add_action( 'woocommerce_update_options_payment_gateways_' . $this->id, array( $this, 'process_admin_options' ) );
		add_action( 'woocommerce_thankyou_' . $this->id, array( $this, 'thankyou_page' ) );
	}

	/**
	 * The gateway instance WooCommerce already built (so hooks are not added twice).
	 *
	 * @return Tavarov_Pay_Gateway|null
	 */
	public static function get() {
		if ( ! function_exists( 'WC' ) || ! WC()->payment_gateways() ) {
			return null;
		}
		$all = WC()->payment_gateways()->payment_gateways();
		return isset( $all['tavarov_pay'] ) && $all['tavarov_pay'] instanceof self ? $all['tavarov_pay'] : null;
	}

	/* ===================== settings ===================== */

	/**
	 * Settings fields.
	 */
	public function init_form_fields() {
		$this->form_fields = array(
			'enabled'        => array(
				'title'   => __( 'Enable', 'tavarov-pay' ),
				'type'    => 'checkbox',
				'label'   => __( 'Accept USDT / USDC with Tavarov Pay', 'tavarov-pay' ),
				'default' => 'yes', // Nothing is offered at checkout until the shop is connected.
			),
			'connect_with'   => array(
				'title'       => __( 'Connect with', 'tavarov-pay' ),
				'type'        => 'select',
				'description' => __( 'The address is all it takes. A key is for developers: test payments and the cabinet at wallet.tavarov.com/dev.', 'tavarov-pay' ),
				'options'     => array(
					'address' => __( 'My wallet address, no account needed', 'tavarov-pay' ),
					'key'     => __( 'API key from the developer cabinet', 'tavarov-pay' ),
				),
				'default'     => 'address',
			),
			'evm_address'    => array(
				'title'       => __( 'Your wallet address (0x…)', 'tavarov-pay' ),
				'type'        => 'text',
				'placeholder' => '0x…',
				'description' => __( 'Receives payments on BNB Chain, Ethereum, Base and X Layer. Copy it from your own wallet: MetaMask, Trust Wallet, OKX Wallet, NoN Wallet. Do not use a deposit address of an exchange, it may not credit these payments.', 'tavarov-pay' ) . ' <a href="https://tavarov.com/terms.html" target="_blank" rel="noopener">' . __( 'Terms of use', 'tavarov-pay' ) . '</a>',
				'default'     => '',
			),
			'solana_address' => array(
				'title'       => __( 'Your Solana address', 'tavarov-pay' ),
				'type'        => 'text',
				'description' => __( 'Only for payments on Solana: the address from Phantom, Solflare, NoN Wallet or another wallet of your own.', 'tavarov-pay' ),
				'default'     => '',
			),
			'aptos_address'  => array(
				'title'       => __( 'Your Aptos address', 'tavarov-pay' ),
				'type'        => 'text',
				'description' => __( 'Only for payments on Aptos: 0x and 64 characters, from Petra, OKX Wallet or Bitget Wallet.', 'tavarov-pay' ),
				'default'     => '',
			),
			'api_key'        => array(
				'title'       => __( 'API key', 'tavarov-pay' ),
				'type'        => 'password',
				'description' => __( 'Get it in the developer cabinet at wallet.tavarov.com/dev (sign in with the wallet that should receive the money). Keys starting with tp_test_ work on the BNB test network with test dollars.', 'tavarov-pay' ),
				'default'     => '',
			),
			'webhook_secret' => array(
				'title'       => __( 'Webhook secret', 'tavarov-pay' ),
				'type'        => 'password',
				'description' => __( 'Optional but recommended. In the cabinet, set the webhook URL shown above and paste the whsec_… secret here: payments are then confirmed within seconds.', 'tavarov-pay' ),
				'default'     => '',
			),
			'networks'       => array(
				'title'       => __( 'Networks', 'tavarov-pay' ),
				'type'        => 'multiselect',
				'class'       => 'wc-enhanced-select',
				'description' => __( 'The customer chooses one of these at checkout. Networks without your address are not shown. The customer pays the network fee: a fraction of a cent everywhere except Ethereum, where it is noticeably higher.', 'tavarov-pay' ),
				'options'     => self::NETWORK_LABELS,
				'default'     => array_keys( self::NETWORK_LABELS ),
			),
			'coins'          => array(
				'title'       => __( 'Coins', 'tavarov-pay' ),
				'type'        => 'multiselect',
				'class'       => 'wc-enhanced-select',
				'description' => __( 'The customer chooses one of these at checkout. Base has USDC only. On X Layer USDT is USDT0.', 'tavarov-pay' ),
				'options'     => array(
					'USDT' => 'USDT',
					'USDC' => 'USDC',
				),
				'default'     => array( 'USDT', 'USDC' ),
			),
			'title'          => array(
				'title'       => __( 'Title', 'tavarov-pay' ),
				'type'        => 'text',
				'description' => __( 'What the customer sees at checkout.', 'tavarov-pay' ),
				'default'     => __( 'USDT or USDC (crypto)', 'tavarov-pay' ),
				'desc_tip'    => true,
			),
			'description'    => array(
				'title'       => __( 'Description', 'tavarov-pay' ),
				'type'        => 'textarea',
				'description' => __( 'Shown under the title at checkout.', 'tavarov-pay' ),
				'default'     => __( 'Pay in USDT or USDC from any crypto wallet: MetaMask, Trust Wallet, Phantom, NoN Wallet and others.', 'tavarov-pay' ),
				'desc_tip'    => true,
			),
			'expires'        => array(
				'title'             => __( 'Invoice lifetime, minutes', 'tavarov-pay' ),
				'type'              => 'number',
				'default'           => '60',
				'custom_attributes' => array(
					'min'  => '5',
					'max'  => '10080',
					'step' => '1',
				),
			),
			'debug'          => array(
				'title'       => __( 'Debug log', 'tavarov-pay' ),
				'type'        => 'checkbox',
				'label'       => __( 'Write events to WooCommerce → Status → Logs (source: tavarov-pay)', 'tavarov-pay' ),
				'default'     => 'no',
			),
		);
	}

	/**
	 * @param string $key   Field key.
	 * @param string $value Posted value.
	 * @return string
	 */
	public function validate_connect_with_field( $key, $value ) {
		return 'key' === $value ? 'key' : 'address';
	}

	/**
	 * Shape only. Typos and contract addresses are caught by the API when the shop connects.
	 *
	 * @param string $key   Field key.
	 * @param string $value Posted value.
	 * @return string
	 */
	public function validate_evm_address_field( $key, $value ) {
		$value = trim( (string) $value );
		if ( '' !== $value && ! self::evm_address_looks_valid( $value ) ) {
			WC_Admin_Settings::add_error( __( 'This does not look like a wallet address for BNB Chain, Ethereum, Base and X Layer (0x and 40 characters).', 'tavarov-pay' ) );
			return (string) $this->get_option( 'evm_address' );
		}
		return $value;
	}

	/**
	 * @param string $v Address.
	 * @return bool
	 */
	public static function evm_address_looks_valid( $v ) {
		return (bool) preg_match( '/^0x[0-9a-fA-F]{40}$/', trim( (string) $v ) );
	}

	/**
	 * Reject obviously wrong keys when the settings are saved.
	 *
	 * @param string $key   Field key.
	 * @param string $value Posted value.
	 * @return string
	 */
	public function validate_api_key_field( $key, $value ) {
		$value = trim( (string) $value );
		if ( '' !== $value && ! Tavarov_Pay_API::key_looks_valid( $value ) ) {
			WC_Admin_Settings::add_error( __( 'This does not look like a Tavarov Pay API key (tp_live_… or tp_test_…).', 'tavarov-pay' ) );
			return (string) $this->get_option( 'api_key' );
		}
		return $value;
	}

	/**
	 * @param string $key   Field key.
	 * @param string $value Posted value.
	 * @return string
	 */
	public function validate_webhook_secret_field( $key, $value ) {
		$value = trim( (string) $value );
		if ( '' !== $value && ! preg_match( '/^whsec_[A-Za-z0-9_-]{20,}$/', $value ) ) {
			WC_Admin_Settings::add_error( __( 'The webhook secret starts with whsec_ — copy it from the cabinet as is.', 'tavarov-pay' ) );
			return (string) $this->get_option( 'webhook_secret' );
		}
		return $value;
	}

	/**
	 * @param string $key   Field key.
	 * @param string $value Posted value.
	 * @return string
	 */
	public function validate_solana_address_field( $key, $value ) {
		$value = trim( (string) $value );
		if ( '' !== $value && ! self::solana_address_looks_valid( $value ) ) {
			WC_Admin_Settings::add_error( __( 'This does not look like a Solana address (32–44 base58 characters).', 'tavarov-pay' ) );
			return (string) $this->get_option( 'solana_address' );
		}
		return $value;
	}

	/**
	 * Shape check only; the API also refuses addresses that are not wallets.
	 *
	 * @param string $v Address.
	 * @return bool
	 */
	public static function solana_address_looks_valid( $v ) {
		return (bool) preg_match( '/^[1-9A-HJ-NP-Za-km-z]{32,44}$/', (string) $v );
	}

	/**
	 * Validate the Aptos address on save.
	 *
	 * @param string $key   Field key.
	 * @param string $value Posted value.
	 * @return string
	 */
	public function validate_aptos_address_field( $key, $value ) {
		$value = strtolower( trim( (string) $value ) );
		if ( '' !== $value && ! self::aptos_address_looks_valid( $value ) ) {
			WC_Admin_Settings::add_error( __( 'This does not look like an Aptos address (0x and 64 characters).', 'tavarov-pay' ) );
			return (string) $this->get_option( 'aptos_address' );
		}
		return $value;
	}

	/**
	 * Shape check only: 0x and up to 64 hex characters (explorers sometimes drop
	 * leading zeros), longer than an EVM address so the two are not mixed up.
	 *
	 * @param string $v Address.
	 * @return bool
	 */
	public static function aptos_address_looks_valid( $v ) {
		return (bool) preg_match( '/^0x[0-9a-fA-F]{50,64}$/', trim( (string) $v ) );
	}

	/**
	 * Shops updated from 1.4 and older have an API key: they stay on it until the
	 * owner chooses the address. Shops from 1.3 and older had one network and one
	 * coin: keep exactly that until the owner chooses more in the settings.
	 */
	private function adopt_old_settings() {
		if ( is_array( $this->settings ) && ! isset( $this->settings['connect_with'] ) ) {
			$this->settings['connect_with'] = Tavarov_Pay_API::key_looks_valid( $this->settings['api_key'] ?? '' ) ? 'key' : 'address';
		}
		if ( ! is_array( $this->settings ) || isset( $this->settings['networks'] ) || ! isset( $this->settings['network'] ) ) {
			return;
		}
		$network = (string) $this->settings['network'];
		$network = isset( self::NETWORKS[ $network ] ) ? $network : 'bnb';
		$coin    = 'base' === $network || 'USDC' === ( $this->settings['currency'] ?? '' ) ? 'USDC' : 'USDT';

		$this->settings['networks'] = array( $network );
		$this->settings['coins']    = array( $coin );
	}

	/* ===================== connection ===================== */

	/**
	 * Whether the shop uses an API key from the cabinet instead of an address.
	 *
	 * @return bool
	 */
	private function by_key() {
		return 'key' === $this->get_option( 'connect_with' );
	}

	/**
	 * The shop's addresses from the settings: evm, solana, aptos.
	 *
	 * @return array
	 */
	private function addresses() {
		return Tavarov_Pay_Shop::addresses( $this->get_option( 'evm_address' ), $this->get_option( 'solana_address' ), $this->get_option( 'aptos_address' ) );
	}

	/**
	 * Id of the connection in use, '' with an API key. It must have been made for
	 * exactly the addresses in the settings: money never goes to an address the
	 * owner has already replaced.
	 *
	 * @return string
	 */
	private function shop_id() {
		$shop = $this->by_key() ? null : Tavarov_Pay_Shop::find( $this->addresses() );
		return $shop ? (string) $shop['id'] : '';
	}

	/**
	 * @return string
	 */
	private function key() {
		if ( $this->by_key() ) {
			return (string) $this->get_option( 'api_key' );
		}
		$shop = Tavarov_Pay_Shop::find( $this->addresses() );
		return $shop ? (string) $shop['key'] : '';
	}

	/**
	 * @return bool
	 */
	public function is_connected() {
		return Tavarov_Pay_API::key_looks_valid( $this->key() );
	}

	/**
	 * WooCommerce opens the settings instead of just switching the method on.
	 *
	 * @return bool
	 */
	public function needs_setup() {
		return ! $this->is_connected();
	}

	/**
	 * Save the settings, then connect the shop if its addresses are new.
	 *
	 * @return bool
	 */
	public function process_admin_options() {
		$saved = parent::process_admin_options();
		$res   = $this->connect();
		if ( is_wp_error( $res ) ) {
			WC_Admin_Settings::add_error( self::connect_message( $res ) );
			self::$told = true;
			if ( self::is_temporary( $res ) ) {
				self::schedule_connect( 1 );
			}
		}
		return $saved;
	}

	/**
	 * Connect the shop for the addresses in the settings.
	 *
	 * @return array|WP_Error|null The connection, or null when there is nothing to connect.
	 */
	private function connect() {
		$to = $this->addresses();
		if ( $this->by_key() || '' === implode( '', $to ) ) {
			delete_transient( 'tavarov_pay_connect_error' );
			return null;
		}
		$have = Tavarov_Pay_Shop::find( $to );
		$hook = self::webhook_url();
		if ( $have && $have['webhook'] === $hook ) {
			return $have;
		}
		$res = Tavarov_Pay_Shop::connect( $to, $this->get_option( 'evm_address' ), $hook );
		if ( ! is_wp_error( $res ) ) {
			delete_transient( 'tavarov_pay_connect_error' );
			$this->log( 'Connected as ' . $res['id'] );
			return $res;
		}
		$this->log( 'Not connected: ' . $res->get_error_message() );
		if ( $have ) {
			return $have; // The site moved. The addresses are the same, and payments are confirmed by re-checks.
		}
		set_transient( 'tavarov_pay_connect_error', self::connect_message( $res ), DAY_IN_SECONDS );
		return $res;
	}

	/**
	 * What to tell the owner when the shop could not be connected.
	 *
	 * @param WP_Error $e Error.
	 * @return string
	 */
	private static function connect_message( $e ) {
		$texts = array(
			'tavarov_pay_bad_checksum'       => __( 'There is a typo in the 0x… address: its capital letters do not add up. Copy it from your wallet again.', 'tavarov-pay' ),
			'tavarov_pay_bad_address'        => __( 'Nobody owns this 0x… address, money sent to it would be lost. Copy the address from your wallet.', 'tavarov-pay' ),
			'tavarov_pay_contract_address'   => __( 'The 0x… address is a smart contract (a coin or a contract wallet), not a regular wallet. Payments sent to it could be lost. Use a regular wallet address.', 'tavarov-pay' ),
			'tavarov_pay_bad_solana_address' => __( 'The Solana address is not a wallet address. Copy it from your wallet again.', 'tavarov-pay' ),
			'tavarov_pay_bad_aptos_address'  => __( 'The Aptos address is not a wallet address. Copy it from your wallet again.', 'tavarov-pay' ),
		);
		if ( isset( $texts[ $e->get_error_code() ] ) ) {
			return $texts[ $e->get_error_code() ];
		}
		return self::is_temporary( $e )
			? __( 'Tavarov Pay did not answer, so the shop is not connected yet. The plugin will try again by itself in a few minutes.', 'tavarov-pay' )
			: $e->get_error_message();
	}

	/**
	 * Whether another try later makes sense.
	 *
	 * @param WP_Error $e Error.
	 * @return bool
	 */
	private static function is_temporary( $e ) {
		$data   = $e->get_error_data();
		$status = is_array( $data ) ? (int) ( $data['status'] ?? 0 ) : 0;
		return 0 === $status || 429 === $status || $status >= 500;
	}

	/**
	 * @param int $try Number of the next try.
	 */
	private static function schedule_connect( $try ) {
		$delays = array( 1 => 300, 2 => 1800, 3 => 7200, 4 => 43200 );
		if ( ! isset( $delays[ $try ] ) ) {
			return;
		}
		$when = time() + $delays[ $try ];
		if ( function_exists( 'as_schedule_single_action' ) ) {
			as_schedule_single_action( $when, 'tavarov_pay_connect', array( 'try' => $try ), 'tavarov-pay' );
		} else {
			wp_schedule_single_event( $when, 'tavarov_pay_connect', array( $try ) );
		}
	}

	/**
	 * Another try after Tavarov Pay did not answer.
	 *
	 * @param int $try Number of this try.
	 */
	public static function scheduled_connect( $try = 1 ) {
		$gw = self::get();
		if ( ! $gw || $gw->is_connected() ) {
			return;
		}
		$res = $gw->connect();
		if ( is_wp_error( $res ) && self::is_temporary( $res ) ) {
			self::schedule_connect( (int) $try + 1 );
		}
	}

	/**
	 * Secrets a webhook may be signed with. Empty: accept without a signature,
	 * the body only says which invoice to ask the API about.
	 *
	 * @return string[]
	 */
	private function webhook_secrets() {
		$own = (string) $this->get_option( 'webhook_secret' );
		if ( $this->by_key() && '' === $own ) {
			return array();
		}
		$all   = array_column( Tavarov_Pay_Shop::all(), 'secret' );
		$all[] = $own;
		return array_values( array_filter( $all ) );
	}

	/**
	 * What the customer can choose: coin => list of network keys.
	 * A network without a usable address is left out.
	 *
	 * @return array
	 */
	public function choices() {
		if ( $this->api()->is_test() ) {
			return array( 'USDT' => array( 'bnb' ) ); // The test network only has test USDT.
		}
		$networks = array_intersect( array_keys( self::NETWORKS ), (array) $this->get_option( 'networks' ) );
		$out      = array();
		foreach ( array_intersect( array( 'USDT', 'USDC' ), (array) $this->get_option( 'coins' ) ) as $coin ) {
			foreach ( $networks as $network ) {
				if ( ( 'base' === $network && 'USDC' !== $coin ) // There is no USDT on Base.
					|| ! $this->network_address_ok( $network ) ) {
					continue;
				}
				$out[ $coin ][] = $network;
			}
		}
		return $out;
	}

	/**
	 * A network needs an address to pay to. With an API key, everything except
	 * Solana and Aptos is paid to the wallet the key belongs to.
	 *
	 * @param string $network Network key.
	 * @return bool
	 */
	private function network_address_ok( $network ) {
		if ( 'solana' === $network ) {
			return self::solana_address_looks_valid( (string) $this->get_option( 'solana_address' ) );
		}
		if ( 'aptos' === $network ) {
			return self::aptos_address_looks_valid( (string) $this->get_option( 'aptos_address' ) );
		}
		return $this->by_key() || self::evm_address_looks_valid( (string) $this->get_option( 'evm_address' ) );
	}

	/**
	 * The coin and network for a new invoice, as the customer chose them.
	 *
	 * @param string $network Posted network, '' when the checkout did not send it.
	 * @param string $coin    Posted coin, '' when the checkout did not send it.
	 * @return array|null [ network key, coin ], or null when the pair is not offered.
	 */
	private function payment_route( $network = '', $coin = '' ) {
		foreach ( $this->choices() as $c => $networks ) {
			if ( '' !== $coin && $coin !== $c ) {
				continue;
			}
			if ( '' === $network ) {
				return array( $networks[0], $c );
			}
			if ( in_array( $network, $networks, true ) ) {
				return array( $network, $c );
			}
		}
		return null;
	}

	/**
	 * A posted checkout field. WooCommerce has already checked the checkout nonce.
	 *
	 * @param string $name Field name.
	 * @return string
	 */
	private static function posted( $name ) {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		return isset( $_POST[ $name ] ) && is_string( $_POST[ $name ] ) ? sanitize_text_field( wp_unslash( $_POST[ $name ] ) ) : '';
	}

	/**
	 * Settings screen: a short status block above the fields.
	 */
	public function admin_options() {
		echo '<h2>' . esc_html( $this->get_method_title() ) . '</h2>';
		echo wp_kses_post( wpautop( $this->get_method_description() ) );
		$this->connection_status();

		$currency = get_woocommerce_currency();
		if ( $this->is_connected() && ! self::is_dollar( $currency ) ) {
			$rate = $this->rate( $currency );
			if ( $rate > 0 ) {
				echo '<div class="notice notice-info inline"><p>' . esc_html(
					sprintf(
						/* translators: 1: store currency code, e.g. EUR, 2: rate */
						__( 'Your store currency is %1$s. Order totals are converted to US dollars at the daily rate, now 1 %1$s = %2$s USD, and rounded up to a cent.', 'tavarov-pay' ),
						$currency,
						self::plain_number( $rate )
					)
				) . '</p></div>';
			} else {
				echo '<div class="notice notice-error inline"><p>' . esc_html(
					sprintf(
						/* translators: %s: store currency code, e.g. EUR */
						__( 'There is no exchange rate for your store currency (%s) right now, so Tavarov Pay is not offered at checkout.', 'tavarov-pay' ),
						$currency
					)
				) . '</p></div>';
			}
		}
		if ( $this->is_connected() && ! $this->choices() ) {
			echo '<div class="notice notice-error inline"><p>' . esc_html__( 'Choose at least one network and one coin that work together. Until then the method is not offered at checkout.', 'tavarov-pay' ) . '</p></div>';
		}
		if ( $this->api()->is_test() ) {
			echo '<div class="notice notice-warning inline"><p>' . esc_html__( 'Test mode: a tp_test_ key is set. Payments use test dollars on the BNB test network. Switch to a tp_live_ key before selling.', 'tavarov-pay' ) . '</p></div>';
		}

		echo '<table class="form-table">';
		$this->generate_settings_html( $this->get_form_fields(), true );
		echo '</table>';
		wp_enqueue_script( 'tavarov-pay-admin', TAVAROV_PAY_URL . 'assets/admin.js', array(), TAVAROV_PAY_VERSION, true );
	}

	/**
	 * Connected or not, and where the money goes.
	 */
	private function connection_status() {
		if ( $this->by_key() ) {
			echo '<div class="notice notice-info inline"><p>';
			echo esc_html__( 'Webhook URL for the cabinet:', 'tavarov-pay' ) . ' <code>' . esc_html( self::webhook_url() ) . '</code><br>';
			echo esc_html__( '1. Open wallet.tavarov.com/dev and sign in with your wallet. 2. Create a key and paste it below. 3. Set the webhook URL above and paste the secret below.', 'tavarov-pay' );
			echo '</p></div>';
			return;
		}
		$to = array_filter(
			array(
				'BNB Chain, Ethereum, Base, X Layer' => trim( (string) $this->get_option( 'evm_address' ) ),
				'Solana'                             => trim( (string) $this->get_option( 'solana_address' ) ),
				'Aptos'                              => trim( (string) $this->get_option( 'aptos_address' ) ),
			)
		);
		if ( ! $to ) {
			echo '<div class="notice notice-info inline"><p>' . esc_html__( 'Paste your wallet address below and save. That is the whole setup: no account and no API key.', 'tavarov-pay' ) . '</p></div>';
			return;
		}
		if ( ! $this->is_connected() ) {
			$why = self::$told ? '' : get_transient( 'tavarov_pay_connect_error' );
			if ( ! self::$told && ( ! is_string( $why ) || '' === $why ) ) {
				$why = __( 'Save the settings again.', 'tavarov-pay' );
			}
			echo '<div class="notice notice-error inline"><p>' . esc_html__( 'Not connected, customers do not see this method yet.', 'tavarov-pay' ) . ' ' . esc_html( $why ) . '</p></div>';
			return;
		}
		echo '<div class="notice notice-success inline"><p>' . esc_html__( 'Connected. Money goes straight to these addresses, compare them with your wallet:', 'tavarov-pay' );
		foreach ( $to as $where => $address ) {
			echo '<br>' . esc_html( $where ) . ': <code>' . esc_html( $address ) . '</code>';
		}
		foreach ( $this->choices() as $coin => $networks ) {
			echo '<br>' . esc_html(
				sprintf(
					/* translators: 1: USDT or USDC, 2: list of networks */
					__( 'At checkout, %1$s on: %2$s', 'tavarov-pay' ),
					$coin,
					implode( ', ', array_intersect_key( self::NETWORK_LABELS, array_flip( $networks ) ) )
				)
			);
		}
		echo '</p></div>';
	}

	/* ===================== availability ===================== */

	/**
	 * Currencies charged 1:1 in stablecoins, without a rate.
	 *
	 * @param string $currency Currency code.
	 * @return bool
	 */
	public static function is_dollar( $currency ) {
		return in_array( $currency, (array) apply_filters( 'tavarov_pay_supported_currencies', array( 'USD' ) ), true );
	}

	/**
	 * US dollars for one unit of a currency. Kept for an hour; when the API does
	 * not answer, the last known daily rate is used for up to a day.
	 *
	 * @param string $currency Currency code.
	 * @return float 0 when there is no rate.
	 */
	public function rate( $currency ) {
		if ( self::is_dollar( $currency ) ) {
			return 1.0;
		}
		if ( ! preg_match( '/^[A-Z]{3}$/', (string) $currency ) ) {
			return 0.0;
		}
		$name = 'tavarov_pay_rate_' . strtolower( $currency );
		$kept = get_transient( $name );
		$kept = is_array( $kept ) && isset( $kept['usd'], $kept['at'], $kept['next'] ) ? $kept : array( 'usd' => 0, 'at' => 0, 'next' => 0 );
		if ( $kept['next'] <= time() ) {
			$res = $this->api()->get_rate( $currency );
			$usd = is_array( $res ) && ( $res['currency'] ?? '' ) === $currency && is_numeric( $res['usd'] ?? null ) ? (float) $res['usd'] : 0;
			if ( $usd > 0 && is_finite( $usd ) ) {
				$kept = array( 'usd' => $usd, 'at' => time(), 'next' => time() + HOUR_IN_SECONDS );
			} else {
				$this->log( 'No rate for ' . $currency . ( is_wp_error( $res ) ? ': ' . $res->get_error_message() : '' ) );
				$kept['next'] = time() + 2 * MINUTE_IN_SECONDS; // Do not slow the checkout down on every page.
				if ( $kept['at'] < time() - DAY_IN_SECONDS ) {
					$kept['usd'] = 0;
				}
			}
			set_transient( $name, $kept, 2 * DAY_IN_SECONDS );
		}
		return (float) apply_filters( 'tavarov_pay_exchange_rate', (float) $kept['usd'], $currency );
	}

	/**
	 * Invoice amount for a total in the store currency. Converted sums are rounded up to a cent.
	 *
	 * @param mixed  $total    Total.
	 * @param string $currency Its currency.
	 * @return string Amount, or '' when it cannot be calculated.
	 */
	public function amount_in_dollars( $total, $currency ) {
		if ( self::is_dollar( $currency ) ) {
			return self::format_amount( $total );
		}
		$rate = $this->rate( $currency );
		if ( $rate <= 0 ) {
			return '';
		}
		$cents = ceil( round( (float) $total * $rate * 100, 4 ) );
		return $cents > 0 ? self::format_amount( $cents / 100 ) : '';
	}

	/**
	 * @param float $n Number.
	 * @return string
	 */
	private static function plain_number( $n ) {
		return rtrim( rtrim( number_format( $n, $n < 0.01 ? 8 : 4, '.', '' ), '0' ), '.' );
	}

	/**
	 * Currency being paid: the order's on the "pay for order" page, otherwise the store's.
	 *
	 * @return string
	 */
	private static function current_currency() {
		$order = self::order_being_paid();
		return $order ? $order->get_currency() : get_woocommerce_currency();
	}

	/**
	 * @return WC_Order|null
	 */
	private static function order_being_paid() {
		if ( function_exists( 'is_wc_endpoint_url' ) && is_wc_endpoint_url( 'order-pay' ) ) {
			$order = wc_get_order( absint( get_query_var( 'order-pay' ) ) );
			return $order ? $order : null;
		}
		return null;
	}

	/**
	 * Offer the method only when it can actually work.
	 *
	 * @return bool
	 */
	public function is_available() {
		return ( ! $this->api()->is_test() || current_user_can( 'manage_woocommerce' ) )
			&& parent::is_available()
			&& $this->is_connected()
			&& $this->choices()
			&& $this->rate( self::current_currency() ) > 0;
	}

	/**
	 * "1 EUR = 1.0842 USD" for the checkout, empty for dollar stores.
	 *
	 * @return string
	 */
	public function rate_note() {
		$currency = self::current_currency();
		if ( self::is_dollar( $currency ) ) {
			return '';
		}
		$rate = $this->rate( $currency );
		return $rate > 0 ? sprintf(
			/* translators: 1: store currency code, e.g. EUR, 2: rate */
			__( 'The total is converted to US dollars: 1 %1$s = %2$s USD.', 'tavarov-pay' ),
			$currency,
			self::plain_number( $rate )
		) : '';
	}

	/**
	 * The icon in the classic checkout. Themes do not limit its size, so it is set here.
	 *
	 * @return string
	 */
	public function get_icon() {
		$icon = $this->icon ? '<img src="' . esc_url( WC_HTTPS::force_https_url( $this->icon ) ) . '" alt="" width="24" height="24" style="width:24px;height:24px;max-height:24px;border-radius:6px;vertical-align:middle" />' : '';
		return apply_filters( 'woocommerce_gateway_icon', $icon, $this->id );
	}

	/**
	 * Classic checkout and the "pay for order" page: choose the coin and the network.
	 */
	public function payment_fields() {
		if ( $this->description ) {
			echo wp_kses_post( wpautop( wptexturize( $this->description ) ) );
		}
		$choices = $this->choices();
		if ( ! $choices ) {
			return;
		}
		$order   = self::order_being_paid();
		$coin    = $order ? (string) $order->get_meta( self::META_CURRENCY ) : '';
		$network = $order ? (string) $order->get_meta( self::META_NETWORK ) : '';
		$route   = $this->payment_route( $network, $coin );
		if ( ! $route ) {
			$route = $this->payment_route();
		}
		list( $network, $coin ) = $route;
		$all = array_values( array_intersect( array_keys( self::NETWORKS ), array_merge( ...array_values( $choices ) ) ) );

		echo '<fieldset class="tavarov-pay-choice" style="border:0;padding:0;margin:0" data-choices="' . esc_attr( wp_json_encode( $choices ) ) . '">';
		echo '<p class="form-row form-row-wide"><label for="tavarov_pay_coin">' . esc_html__( 'Coin', 'tavarov-pay' ) . '</label>';
		echo '<select name="tavarov_pay_coin" id="tavarov_pay_coin" class="input-text" style="width:100%">';
		foreach ( array_keys( $choices ) as $c ) {
			echo '<option value="' . esc_attr( $c ) . '"' . selected( $coin, $c, false ) . '>' . esc_html( $c ) . '</option>';
		}
		echo '</select></p>';
		echo '<p class="form-row form-row-wide"><label for="tavarov_pay_network">' . esc_html__( 'Network', 'tavarov-pay' ) . '</label>';
		echo '<select name="tavarov_pay_network" id="tavarov_pay_network" class="input-text" style="width:100%">';
		foreach ( $all as $n ) {
			$off = ! in_array( $n, $choices[ $coin ], true );
			echo '<option value="' . esc_attr( $n ) . '"' . selected( $network, $n, false ) . ( $off ? ' hidden disabled' : '' ) . '>' . esc_html( self::NETWORK_LABELS[ $n ] ) . '</option>';
		}
		echo '</select></p>';
		echo '<p class="tavarov-pay-hint"><small>' . esc_html( self::choice_hint() . ' ' . $this->rate_note() ) . '</small></p>';
		echo '</fieldset>';

		wp_enqueue_script( 'tavarov-pay-checkout', TAVAROV_PAY_URL . 'assets/checkout.js', array(), TAVAROV_PAY_VERSION, true );
	}

	/**
	 * @return string
	 */
	public static function choice_hint() {
		return __( 'Choose the network where your coins are.', 'tavarov-pay' );
	}

	/**
	 * API client with the key in use now.
	 *
	 * @return Tavarov_Pay_API
	 */
	public function api() {
		return new Tavarov_Pay_API( $this->key() );
	}

	/**
	 * API client with the key an invoice was created with: only that key can read it.
	 *
	 * @param array $rec Invoice details kept on the order.
	 * @return Tavarov_Pay_API
	 */
	private function api_for( array $rec ) {
		$id  = (string) ( $rec['shop'] ?? '' );
		$own = (string) $this->get_option( 'api_key' );
		if ( '' === $id ) { // An API key, or an order from version 1.4 and older.
			return Tavarov_Pay_API::key_looks_valid( $own ) ? new Tavarov_Pay_API( $own ) : $this->api();
		}
		$shop = Tavarov_Pay_Shop::get( $id );
		return $shop ? new Tavarov_Pay_API( $shop['key'] ) : $this->api();
	}

	/**
	 * @return string
	 */
	public static function webhook_url() {
		return WC()->api_request_url( 'tavarov_pay' );
	}

	/* ===================== checkout ===================== */

	/**
	 * Create an invoice and send the customer to the payment page.
	 *
	 * @param int $order_id Order id.
	 * @return array
	 */
	public function process_payment( $order_id ) {
		$order = wc_get_order( $order_id );
		if ( ! $order || ( $this->api()->is_test() && ! current_user_can( 'manage_woocommerce' ) ) ) {
			return array( 'result' => 'failure' );
		}
		if ( $order->is_paid() ) {
			return array( 'result' => 'success', 'redirect' => $this->get_return_url( $order ) );
		}

		if ( 'yes' === $order->get_meta( '_tavarov_payment_review' ) ) {
			wc_add_notice( __( 'A previous payment is under review. Please contact the store before paying again.', 'tavarov-pay' ), 'error' );
			return array( 'result' => 'failure' );
		}
		$api   = $this->api();
		$route = $this->payment_route( self::posted( 'tavarov_pay_network' ), self::posted( 'tavarov_pay_coin' ) );
		if ( ! $route ) {
			wc_add_notice( __( 'This coin is not available on this network. Please choose another network.', 'tavarov-pay' ), 'error' );
			return array( 'result' => 'failure' );
		}
		list( $network, $currency ) = $route;

		// The customer may have paid an earlier invoice, on this or another network. Look before asking for money again.
		$known = $this->sync_order( $order );
		if ( $order->is_paid() ) {
			return array( 'result' => 'success', 'redirect' => $this->get_return_url( $order ) );
		}
		if ( is_wp_error( $known ) ) {
			$this->log( 'Check failed at checkout for order ' . $order->get_id() . ': ' . $known->get_error_message() );
			wc_add_notice( __( 'Could not check your previous crypto payment right now. If you have already paid, wait a minute and check your order before retrying.', 'tavarov-pay' ), 'error' );
			return array( 'result' => 'failure' );
		}

		// Same coin, network and sum, invoice still open: send the customer back to it.
		$total = self::order_total( $order );
		$reuse = $this->reusable_invoice( $order, $known, $total, $currency, $network );
		if ( $reuse ) {
			$this->use_invoice( $order, $reuse );
			$order->save();
			return array(
				'result'   => 'success',
				'redirect' => (string) $order->get_meta( self::META_URL ),
			);
		}

		$amount = $this->amount_in_dollars( $order->get_total(), $order->get_currency() );
		if ( '' === $amount ) {
			$this->log( 'Order ' . $order->get_id() . ': no exchange rate for ' . $order->get_currency() );
			wc_add_notice( __( 'Could not start the crypto payment right now. Please try again in a minute or choose another payment method.', 'tavarov-pay' ), 'error' );
			return array( 'result' => 'failure' );
		}

		$attempt = (int) $order->get_meta( self::META_ATTEMPT );
		$invoice = null;
		for ( $i = 0; $i < 2; $i++ ) {
			$invoice = $api->create_invoice( $this->invoice_request( $order, $amount, $currency, $attempt, $network ) );
			// An open invoice for this order with a different sum (the order was edited): take a fresh number.
			if ( is_wp_error( $invoice ) && 'tavarov_pay_order_exists' === $invoice->get_error_code() ) {
				$attempt++;
				continue;
			}
			break;
		}

		if ( is_wp_error( $invoice ) || ! $this->invoice_is_sane( $invoice, $amount, $currency, $network ) ) {
			$this->log( 'Invoice not created for order ' . $order->get_id() . ': ' . ( is_wp_error( $invoice ) ? $invoice->get_error_message() : 'unexpected answer' ) );
			wc_add_notice( __( 'Could not start the crypto payment right now. Please try again in a minute or choose another payment method.', 'tavarov-pay' ), 'error' );
			return array( 'result' => 'failure' );
		}

		$previous = (string) $order->get_meta( self::META_INVOICE );
		if ( $previous !== $invoice['id'] && Tavarov_Pay_API::id_looks_valid( $previous ) ) {
			$order->add_meta_data( '_tavarov_previous_invoice', $previous, false );
		}
		$records                   = $this->invoices( $order );
		$records[ $invoice['id'] ] = array(
			'url'      => $invoice['payment_url'],
			'amount'   => $amount,
			'currency' => $currency,
			'network'  => $network,
			'total'    => $total,
			'test'     => $api->is_test() ? 'yes' : 'no',
			'shop'     => $this->shop_id(),
		);
		$order->update_meta_data( self::META_INVOICES, array_slice( $records, -self::INVOICES_MAX, null, true ) );
		$order->update_meta_data( self::META_INVOICE, $invoice['id'] );
		$order->update_meta_data( self::META_URL, $invoice['payment_url'] );
		$order->update_meta_data( self::META_AMOUNT, $amount );
		$order->update_meta_data( self::META_CURRENCY, $currency );
		$order->update_meta_data( self::META_NETWORK, $network );
		$order->update_meta_data( self::META_TOTAL, $total );
		$order->update_meta_data( self::META_TEST, $api->is_test() ? 'yes' : 'no' );
		$order->update_meta_data( self::META_ATTEMPT, $attempt );
		$order->delete_meta_data( self::META_STATUS );
		$order->add_order_note(
			sprintf(
				/* translators: 1: amount, 2: USDT/USDC, 3: network name, 4: order total, 5: invoice id, 6: "(test)" or empty */
				__( 'Tavarov Pay invoice created: %1$s %2$s on %3$s for %4$s, invoice %5$s %6$s', 'tavarov-pay' ),
				$amount,
				$currency,
				self::NETWORK_LABELS[ $network ],
				$total,
				$invoice['id'],
				$api->is_test() ? __( '(test network)', 'tavarov-pay' ) : ''
			)
		);
		$order->save();

		self::schedule_checks( $order->get_id(), isset( $invoice['expires_at'] ) ? (int) $invoice['expires_at'] : 0 );
		$this->log( 'Invoice ' . $invoice['id'] . ' for order ' . $order->get_id() );

		return array(
			'result'   => 'success',
			'redirect' => $invoice['payment_url'],
		);
	}

	/**
	 * Body of POST /invoices.
	 *
	 * @param WC_Order $order    Order.
	 * @param string   $amount   Amount.
	 * @param string   $currency USDT|USDC.
	 * @param int      $attempt  Attempt number.
	 * @param string   $network  Network key (bnb, ethereum, base, xlayer, solana).
	 * @return array
	 */
	private function invoice_request( $order, $amount, $currency, $attempt, $network = 'bnb' ) {
		$body = array(
			'amount'      => $amount,
			'currency'    => $currency,
			// Unique per site: one API key may serve several shops.
			'order_id'    => 'wc' . $order->get_id() . '-' . substr( md5( home_url( '/' ) ), 0, 8 ) . ( $attempt ? '-' . $attempt : '' ),
			/* translators: %s: order number */
			'description' => self::clean_text( sprintf( __( 'Order #%s', 'tavarov-pay' ), $order->get_order_number() ), 64 ),
			'shop_name'   => self::clean_text( wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ), 48 ),
			'expires_in'  => max( 5, min( 10080, (int) $this->get_option( 'expires', 60 ) ) ) * 60,
			'metadata'    => array(
				'wc_order_id' => (string) $order->get_id(),
				'site'        => self::clean_text( (string) wp_parse_url( home_url( '/' ), PHP_URL_HOST ), 200 ),
			),
		);
		$return = $this->get_return_url( $order );
		if ( 0 === strpos( $return, 'https://' ) ) {
			$body['success_url'] = $return; // The API only returns customers to https:// pages.
		}
		$lang = strtolower( substr( (string) determine_locale(), 0, 2 ) );
		if ( in_array( $lang, array( 'ru', 'en', 'es', 'tr', 'pt' ), true ) ) {
			$body['lang'] = $lang;
		}
		if ( '' === $body['shop_name'] ) {
			unset( $body['shop_name'] );
		}
		// BNB Chain is the API's default: old installs keep sending exactly what they sent before.
		if ( 'bnb' !== $network ) {
			$body['network'] = $network;
			if ( 'solana' === $network ) {
				$body['solana_address'] = trim( (string) $this->get_option( 'solana_address' ) );
			}
			if ( 'aptos' === $network ) {
				$body['aptos_address'] = strtolower( trim( (string) $this->get_option( 'aptos_address' ) ) );
			}
		}
		return $body;
	}

	/**
	 * The API answer must be an invoice for exactly what we asked, on the API's own payment page.
	 *
	 * @param mixed  $inv      Answer.
	 * @param string $amount   Amount asked.
	 * @param string $currency Currency asked.
	 * @param string $network  Network asked.
	 * @return bool
	 */
	private function invoice_is_sane( $inv, $amount, $currency, $network = 'bnb' ) {
		if ( ! is_array( $inv ) || ! isset( $inv['id'], $inv['payment_url'], $inv['amount'], $inv['currency'] ) ) {
			return false;
		}
		// Send customers only to the Tavarov Pay payment page, never to an address from elsewhere.
		$hosts = (array) apply_filters( 'tavarov_pay_payment_hosts', array( 'wallet.tavarov.com', wp_parse_url( Tavarov_Pay_API::base(), PHP_URL_HOST ) ) );
		$url   = (string) $inv['payment_url'];
		$host  = 0 === strpos( $url, 'https://' ) ? wp_parse_url( $url, PHP_URL_HOST ) : '';
		return Tavarov_Pay_API::id_looks_valid( $inv['id'] )
			&& $host && in_array( strtolower( $host ), array_map( 'strtolower', $hosts ), true )
			&& self::same_amount( $inv['amount'], $amount )
			&& $inv['currency'] === $currency
			// The API names the network in the invoice; it must be the one we asked for.
			&& ( 'bnb' === $network || ( isset( $inv['network'] ) && self::NETWORKS[ $network ] === $inv['network'] ) )
			&& $this->pays_the_shop( $inv, $network );
	}

	/**
	 * The invoice must pay to the address in the settings. With an API key, the
	 * EVM address is the key's wallet, which only the API knows.
	 *
	 * @param array  $inv     Invoice from the API.
	 * @param string $network Network asked.
	 * @return bool
	 */
	private function pays_the_shop( $inv, $network ) {
		$to = $this->addresses();
		if ( 'solana' === $network || 'aptos' === $network ) {
			return '' !== $to[ $network ] && ( $inv[ $network . '_address' ] ?? '' ) === $to[ $network ];
		}
		return $this->by_key() || strtolower( (string) ( $inv['merchant'] ?? '' ) ) === $to['evm'];
	}

	/**
	 * Order total with its currency, to notice that the order was edited.
	 *
	 * @param WC_Order $order Order.
	 * @return string
	 */
	private static function order_total( $order ) {
		return self::format_amount( $order->get_total() ) . ' ' . $order->get_currency();
	}

	/**
	 * Every invoice created for the order, oldest first: id => details.
	 *
	 * @param WC_Order $order Order.
	 * @return array
	 */
	private function invoices( $order ) {
		$list = $order->get_meta( self::META_INVOICES );
		$list = is_array( $list ) ? $list : array();
		$id   = (string) $order->get_meta( self::META_INVOICE );
		if ( Tavarov_Pay_API::id_looks_valid( $id ) && ! isset( $list[ $id ] ) ) {
			// Created by version 1.3 or older: dollars only, so the total was the amount.
			$network     = (string) $order->get_meta( self::META_NETWORK );
			$list[ $id ] = array(
				'url'      => (string) $order->get_meta( self::META_URL ),
				'amount'   => (string) $order->get_meta( self::META_AMOUNT ),
				'currency' => (string) $order->get_meta( self::META_CURRENCY ),
				'network'  => '' === $network ? 'bnb' : $network,
				'total'    => (string) $order->get_meta( self::META_AMOUNT ) . ' ' . $order->get_currency(),
				'test'     => (string) $order->get_meta( self::META_TEST ),
			);
		}
		return $list;
	}

	/**
	 * Make one of the order's invoices the current one.
	 *
	 * @param WC_Order $order Order.
	 * @param string   $id    Invoice id.
	 */
	private function use_invoice( $order, $id ) {
		$list = $this->invoices( $order );
		$was  = (string) $order->get_meta( self::META_INVOICE );
		if ( $was === $id || ! isset( $list[ $id ] ) ) {
			return;
		}
		$rec = $list[ $id ];
		if ( Tavarov_Pay_API::id_looks_valid( $was ) ) {
			$order->add_meta_data( '_tavarov_previous_invoice', $was, false );
		}
		$order->update_meta_data( self::META_INVOICES, $list );
		$order->update_meta_data( self::META_INVOICE, $id );
		$order->update_meta_data( self::META_URL, $rec['url'] );
		$order->update_meta_data( self::META_AMOUNT, $rec['amount'] );
		$order->update_meta_data( self::META_CURRENCY, $rec['currency'] );
		$order->update_meta_data( self::META_NETWORK, $rec['network'] );
		$order->update_meta_data( self::META_TOTAL, $rec['total'] );
		$order->update_meta_data( self::META_TEST, $rec['test'] );
		$order->delete_meta_data( self::META_STATUS );
	}

	/**
	 * Ask the API about every invoice of the order and apply what it says.
	 * A payment on any of them for the current total pays the order.
	 *
	 * @param WC_Order $order Order.
	 * @return array|WP_Error Invoices from the API by id; WP_Error if one of them could not be checked.
	 */
	private function sync_order( $order ) {
		$got   = array();
		$error = null;
		$list  = $this->invoices( $order );
		foreach ( array_reverse( array_keys( $list ) ) as $id ) {
			$inv = $this->api_for( $list[ $id ] )->get_invoice( $id );
			if ( is_wp_error( $inv ) ) {
				if ( 'tavarov_pay_not_found' !== $inv->get_error_code() ) {
					$error = $inv;
				}
				continue;
			}
			if ( ! is_array( $inv ) || ! empty( $inv['stale'] ) || ( $inv['id'] ?? '' ) !== $id ) {
				$error = new WP_Error( 'tavarov_pay_unverified_invoice', __( 'The payment network did not confirm the current invoice status.', 'tavarov-pay' ) );
				continue;
			}
			$got[ $id ] = $inv;
		}

		$current = (string) $order->get_meta( self::META_INVOICE );
		foreach ( array( 'paid', 'underpaid', 'wrong_currency' ) as $status ) {
			foreach ( $got as $id => $inv ) {
				if ( ( $inv['status'] ?? '' ) !== $status ) {
					continue;
				}
				if ( 'paid' !== $status ) {
					// Wrong sum on an earlier link: put the order on hold once, then let the current invoice decide.
					$seen = '_tavarov_seen_' . $id;
					if ( $id === $current || $order->is_paid() || $order->get_meta( $seen ) ) {
						continue;
					}
					$order->update_meta_data( $seen, 'yes' );
					$this->use_invoice( $order, $id );
					$this->apply_invoice( $order, $inv );
					$current = $id;
					break 2;
				}
				if ( ! $order->is_paid() && ( $id === $current || $list[ $id ]['total'] === self::order_total( $order ) ) ) {
					$this->use_invoice( $order, $id );
					$this->apply_invoice( $order, $inv );
					$current = $id;
				} else {
					$this->note_extra_payment( $order, $inv ); // Paid twice, or the order was edited after this invoice.
				}
			}
		}
		if ( isset( $got[ $current ] ) ) {
			$this->apply_invoice( $order, $got[ $current ] );
		}
		if ( $order->is_paid() ) {
			return $got;
		}
		if ( ! $error ) {
			foreach ( $got as $inv ) {
				if ( 'paid' === ( $inv['status'] ?? '' ) ) {
					return new WP_Error( 'tavarov_pay_review', __( 'Payment needs manual review.', 'tavarov-pay' ) );
				}
			}
		}
		return $error ? $error : $got;
	}

	/**
	 * Money came on an invoice that must not complete the order by itself: the
	 * order is already paid, or its total changed. Tell the shop once.
	 *
	 * @param WC_Order $order Order.
	 * @param array    $inv   Paid invoice from the API.
	 */
	private function note_extra_payment( $order, $inv ) {
		$id  = (string) $inv['id'];
		$key = '_tavarov_review_' . $id;
		if ( $id === $order->get_meta( self::META_INVOICE ) || true !== ( $inv['livemode'] ?? null ) || $order->get_meta( $key ) ) {
			return;
		}
		$order->update_meta_data( $key, 'yes' );
		if ( ! $order->is_paid() ) {
			$order->update_meta_data( '_tavarov_payment_review', 'yes' );
		}
		$order->add_order_note(
			sprintf(
				/* translators: %s: invoice id */
				__( 'Payment on a previous Tavarov Pay link (%s). Reconcile manually before fulfillment.', 'tavarov-pay' ),
				$id
			)
		);
		$order->save();
	}

	/**
	 * An open invoice of this order for the same coin, network and total.
	 *
	 * @param WC_Order $order    Order.
	 * @param array    $got      Invoices as the API reports them now.
	 * @param string   $total    Order total with currency.
	 * @param string   $currency Coin.
	 * @param string   $network  Network.
	 * @return string Invoice id or ''.
	 */
	private function reusable_invoice( $order, $got, $total, $currency, $network ) {
		foreach ( array_reverse( $this->invoices( $order ), true ) as $id => $rec ) {
			$inv = $got[ $id ] ?? null;
			if ( ! $inv || $rec['total'] !== $total || $rec['currency'] !== $currency || $rec['network'] !== $network
				|| 'pending' !== ( $inv['status'] ?? '' ) || (int) ( $inv['expires_at'] ?? 0 ) <= time() + 120 ) {
				continue;
			}
			if ( (string) ( $rec['shop'] ?? '' ) !== $this->shop_id() || ! $this->pays_the_shop( $inv, $network ) ) {
				continue; // The shop changed its address or key.
			}
			return $id;
		}
		return '';
	}

	/* ===================== confirming payment ===================== */

	/**
	 * Bring the order in line with the invoice as the API reports it.
	 *
	 * The invoice must be the one we created for this order, for the same sum
	 * and currency. Only then does "paid" complete the order.
	 *
	 * @param WC_Order $order Order.
	 * @param array    $inv   Invoice from the API (never from a webhook body).
	 * @return bool Whether the order is paid now.
	 */
	public function apply_invoice( $order, $inv ) {
		if ( ! is_array( $inv ) || ! empty( $inv['stale'] ) || ! isset( $inv['id'], $inv['status'] ) || $inv['id'] !== $order->get_meta( self::META_INVOICE ) ) {
			return false;
		}
		$status = (string) $inv['status'];
		$seen   = (string) $order->get_meta( self::META_STATUS );
		$paid   = $order->is_paid();

		if ( 'paid' === $status ) {
			if ( $paid ) {
				return true;
			}
			if ( 'yes' === $order->get_meta( '_tavarov_payment_review' ) ) {
				return false;
			}
			if ( ! self::same_amount( $inv['amount'] ?? null, $order->get_meta( self::META_AMOUNT ) )
				|| $this->invoices( $order )[ $inv['id'] ]['total'] !== self::order_total( $order )
				|| ( $inv['currency'] ?? null ) !== $order->get_meta( self::META_CURRENCY ) ) {
				$this->note_once( $order, 'mismatch', __( 'Tavarov Pay reports the invoice as paid, but its amount or currency does not match this order. The order was NOT marked paid — please check it manually.', 'tavarov-pay' ) );
				return false;
			}
			if ( 'yes' === $order->get_meta( self::META_TEST ) || $this->api()->is_test()
				|| true !== ( $inv['livemode'] ?? null ) ) {
				$this->note_once( $order, 'non_live', __( 'Live payment not confirmed. Test payments cannot trigger fulfillment.', 'tavarov-pay' ) );
				return false;
			}
			$tx   = isset( $inv['payment']['tx'] ) && is_string( $inv['payment']['tx'] ) ? $inv['payment']['tx'] : '';
			$link = self::explorer_link( (string) $order->get_meta( self::META_NETWORK ), $tx, false );
			if ( '' === $link ) {
				$tx = '';
			}
			$order->update_meta_data( self::META_STATUS, 'paid' );
			$order->payment_complete( $tx );
			$order->add_order_note(
				sprintf(
					/* translators: 1: amount, 2: currency, 3: payer address, 4: link or dash */
					__( 'Paid with Tavarov Pay: %1$s %2$s from %3$s. Transaction: %4$s', 'tavarov-pay' ),
					$inv['payment']['amount'] ?? $inv['amount'],
					$inv['currency'],
					isset( $inv['payment']['payer'] ) ? $inv['payment']['payer'] : '—',
					$link ? $link : '—'
				)
			);
			$order->save();
			$this->log( 'Order ' . $order->get_id() . ' paid, invoice ' . $inv['id'] );
			return true;
		}

		if ( ( 'underpaid' === $status || 'wrong_currency' === $status ) && ! $paid && $seen !== $status ) {
			$order->update_meta_data( self::META_STATUS, $status );
			$order->update_status(
				'on-hold',
				'underpaid' === $status
					? __( 'Tavarov Pay: the customer paid less than the invoice amount. Check the payment and contact the customer.', 'tavarov-pay' )
					: __( 'Tavarov Pay: the customer paid in a different currency than the invoice. Check the payment and contact the customer.', 'tavarov-pay' )
			);
			return false;
		}

		if ( 'refunded' === $status && $seen !== 'refunded' ) {
			$order->update_meta_data( self::META_STATUS, 'refunded' );
			$order->add_order_note( __( 'Tavarov Pay: the payment for this invoice was refunded to the customer.', 'tavarov-pay' ) );
			$order->save();
			return false;
		}

		if ( 'expired' === $status && ! $paid && $seen !== 'expired' ) {
			$order->update_meta_data( self::META_STATUS, 'expired' );
			$order->add_order_note( __( 'Tavarov Pay: the invoice expired unpaid. If the customer pays the order again, a new invoice is created.', 'tavarov-pay' ) );
			$order->save();
		}
		return $paid;
	}

	/**
	 * Ask the API about the order's invoice and apply the answer.
	 *
	 * @param WC_Order $order Order.
	 * @return bool|WP_Error Paid or not; WP_Error if the API did not answer.
	 */
	public function check_order( $order ) {
		if ( ! $order || $order->get_payment_method() !== $this->id ) {
			return false;
		}
		$res = $this->sync_order( $order );
		if ( $order->is_paid() ) {
			return true;
		}
		if ( is_wp_error( $res ) && 'tavarov_pay_review' !== $res->get_error_code() ) {
			$this->log( 'Check failed for order ' . $order->get_id() . ': ' . $res->get_error_message() );
			return $res;
		}
		return false;
	}

	/**
	 * Webhook: POST /?wc-api=tavarov_pay
	 *
	 * The body only tells us WHICH invoice to look at. Whether it is paid we
	 * ask the API ourselves, with our key — so a forged webhook cannot mark an
	 * order paid even if the secret leaked or was never set.
	 */
	public static function handle_webhook() {
		$gw = self::get();
		if ( ! $gw ) {
			wp_send_json( array( 'error' => 'gateway not loaded' ), 503 );
		}
		$raw = file_get_contents( 'php://input', false, null, 0, self::WEBHOOK_BODY_MAX + 1 );
		if ( false === $raw || strlen( $raw ) > self::WEBHOOK_BODY_MAX ) {
			wp_send_json( array( 'error' => 'invalid webhook body size' ), 413 );
		}
		$secrets = $gw->webhook_secrets();
		$sig     = isset( $_SERVER['HTTP_TAVAROV_SIGNATURE'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_TAVAROV_SIGNATURE'] ) ) : '';
		$signed  = array_filter(
			$secrets,
			static function ( $secret ) use ( $raw, $sig ) {
				return Tavarov_Pay_API::verify_signature( $raw, $sig, $secret );
			}
		);
		if ( $secrets && ! $signed ) {
			$gw->log( 'Webhook with a bad signature rejected' );
			wp_send_json( array( 'error' => 'bad signature' ), 401 );
		}
		$event = json_decode( $raw, true );
		if ( ! is_array( $event ) || ! isset( $event['type'] ) ) {
			wp_send_json( array( 'error' => 'bad body' ), 400 );
		}
		if ( 'ping' === $event['type'] ) {
			wp_send_json( array( 'ok' => true ), 200 );
		}
		if ( 'invoice.paid' !== $event['type'] ) {
			wp_send_json( array( 'ok' => true, 'ignored' => true ), 200 );
		}
		$id = isset( $event['data']['id'] ) ? (string) $event['data']['id'] : '';
		if ( ! Tavarov_Pay_API::id_looks_valid( $id ) ) {
			wp_send_json( array( 'ok' => true, 'ignored' => true ), 200 );
		}
		$order = self::find_order( $id, $event['data']['metadata']['wc_order_id'] ?? null );
		if ( ! $order ) {
			// Not ours (another shop on the same key) — acknowledge, nothing to do.
			wp_send_json( array( 'ok' => true, 'ignored' => true ), 200 );
		}
		if ( $order->get_meta( self::META_INVOICE ) !== $id ) {
			$records = $gw->invoices( $order );
			$old     = $gw->api_for( $records[ $id ] ?? array() )->get_invoice( $id );
			if ( is_wp_error( $old ) || ! empty( $old['stale'] ) || ( $old['id'] ?? '' ) !== $id ) {
				wp_send_json( array( 'error' => 'recheck later' ), 503 );
			}
			if ( ! $order->is_paid() && isset( $records[ $id ] ) && $records[ $id ]['total'] === self::order_total( $order ) ) {
				// The customer went back and paid on the network chosen first.
				$gw->use_invoice( $order, $id );
				wp_send_json( array( 'ok' => true, 'paid' => (bool) $gw->apply_invoice( $order, $old ) ), 200 );
			}
			if ( 'paid' === ( $old['status'] ?? '' ) ) {
				$gw->note_extra_payment( $order, $old );
			}
			wp_send_json( array( 'ok' => true, 'review' => true ), 200 );
		}
		$res = $gw->check_order( $order );
		if ( is_wp_error( $res ) ) {
			wp_send_json( array( 'error' => 'api unavailable, retry later' ), 503 ); // Tavarov Pay will retry.
		}
		wp_send_json( array( 'ok' => true, 'paid' => (bool) $res ), 200 );
	}

	/**
	 * Find the order of an invoice.
	 *
	 * @param string          $invoice_id Invoice id.
	 * @param string|int|null $hint       Order id from metadata.
	 * @return WC_Order|null
	 */
	private static function find_order( $invoice_id, $hint ) {
		if ( is_scalar( $hint ) && ctype_digit( (string) $hint ) ) {
			$order = wc_get_order( (int) $hint );
			if ( $order && $order->get_meta( self::META_INVOICE ) === $invoice_id ) {
				return $order;
			}
		}
		$found = wc_get_orders(
			array(
				'limit'      => 1,
				'meta_key'   => self::META_INVOICE, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value' => $invoice_id, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			)
		);
		if ( ! $found ) {
			$found = wc_get_orders( array(
				'limit' => 1,
				'meta_key' => '_tavarov_previous_invoice',
				'meta_value' => $invoice_id,
			) );
		}
		return $found ? $found[0] : null;
	}

	/**
	 * "Order received" page: check right away, the customer usually comes straight from paying.
	 *
	 * @param int $order_id Order id.
	 */
	public function thankyou_page( $order_id ) {
		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return;
		}
		if ( ! $order->is_paid() ) {
			$this->check_order( $order );
		}
		if ( $order->is_paid() ) {
			echo '<p class="tavarov-pay-status">' . esc_html__( 'Payment received. Thank you!', 'tavarov-pay' ) . '</p>';
			return;
		}
		if ( 'yes' === $order->get_meta( '_tavarov_payment_review' ) ) {
			echo '<p class="tavarov-pay-status">' . esc_html__( 'The store is reviewing a previous payment. Please do not pay again.', 'tavarov-pay' ) . '</p>';
			return;
		}
		if ( 'non_live' === $order->get_meta( self::META_STATUS ) ) {
			echo '<p class="tavarov-pay-status">' . esc_html__( 'Live payment not confirmed. This order will not be fulfilled automatically. Do not pay again until the store checks it.', 'tavarov-pay' ) . '</p>';
			return;
		}
		if ( $order->has_status( 'on-hold' ) ) {
			echo '<p class="tavarov-pay-status">' . esc_html__( 'We received a payment that does not match the order. The shop will contact you.', 'tavarov-pay' ) . '</p>';
			return;
		}
		$url = (string) $order->get_meta( self::META_URL );
		echo '<p class="tavarov-pay-status">' . esc_html__( 'We have not seen the payment yet. If you have just paid, it usually shows up within a minute — refresh this page.', 'tavarov-pay' );
		if ( $url ) {
			echo ' <a href="' . esc_url( $url ) . '">' . esc_html__( 'Open the payment page', 'tavarov-pay' ) . '</a>';
		}
		if ( $order->needs_payment() ) {
			echo ' <a href="' . esc_url( $order->get_checkout_payment_url() ) . '">' . esc_html__( 'Choose another network', 'tavarov-pay' ) . '</a>';
		}
		echo '</p>';
	}

	/* ===================== background checks ===================== */

	/**
	 * Schedule re-checks for an order.
	 *
	 * @param int $order_id   Order id.
	 * @param int $expires_at Invoice expiry (unix time).
	 */
	public static function schedule_checks( $order_id, $expires_at ) {
		$when = array();
		foreach ( self::CHECKS as $delay ) {
			$when[] = time() + $delay;
		}
		if ( $expires_at > time() ) {
			$when[] = $expires_at + 600; // A late payment may still arrive.
		}
		foreach ( array_unique( $when ) as $t ) {
			if ( function_exists( 'as_schedule_single_action' ) ) {
				as_schedule_single_action( $t, 'tavarov_pay_check_order', array( 'order_id' => (int) $order_id ), 'tavarov-pay' );
			} else {
				wp_schedule_single_event( $t, 'tavarov_pay_check_order', array( (int) $order_id ) );
			}
		}
	}

	/**
	 * @param int $order_id Order id.
	 */
	public static function scheduled_check( $order_id ) {
		$gw    = self::get();
		$order = wc_get_order( (int) $order_id );
		if ( $gw && $order && ! $order->is_paid() ) {
			$gw->check_order( $order );
		}
	}

	/**
	 * Order screen → Order actions → "Check Tavarov Pay payment".
	 *
	 * @param array         $actions Actions.
	 * @param WC_Order|null $order   Order.
	 * @return array
	 */
	public static function order_actions( $actions, $order = null ) {
		if ( ! $order ) {
			global $theorder;
			$order = $theorder;
		}
		if ( $order && 'tavarov_pay' === $order->get_payment_method() ) {
			$actions['tavarov_pay_check'] = __( 'Check Tavarov Pay payment', 'tavarov-pay' );
		}
		return $actions;
	}

	/**
	 * @param WC_Order $order Order.
	 */
	public static function order_action_check( $order ) {
		$gw = self::get();
		if ( ! $gw ) {
			return;
		}
		$res = $gw->check_order( $order );
		if ( is_wp_error( $res ) ) {
			$order->add_order_note( __( 'Tavarov Pay: could not reach the API, try again later.', 'tavarov-pay' ) );
		} elseif ( ! $res ) {
			$order->add_order_note( __( 'Tavarov Pay: no payment for this order yet.', 'tavarov-pay' ) );
		}
	}

	/* ===================== helpers ===================== */

	/**
	 * Order total as a plain decimal string: "12.5", "0.99".
	 *
	 * @param mixed $total Total.
	 * @return string
	 */
	public static function format_amount( $total ) {
		$s = number_format( (float) $total, min( 6, max( 2, (int) wc_get_price_decimals() ) ), '.', '' );
		$s = rtrim( rtrim( $s, '0' ), '.' );
		return '' === $s ? '0' : $s;
	}

	/**
	 * Explorer link for a payment transaction, by the order's network.
	 * Returns an empty string when the id does not look like a transaction of that network.
	 *
	 * @param string $network Network key saved on the order (bnb, ethereum, base, xlayer, solana, aptos).
	 * @param string $tx      Transaction id from the API.
	 * @param bool   $test    Test mode (BNB test network).
	 * @return string
	 */
	public static function explorer_link( $network, $tx, $test ) {
		if ( 'solana' === $network ) {
			return preg_match( '/^[1-9A-HJ-NP-Za-km-z]{64,90}$/', $tx ) ? 'https://solscan.io/tx/' . $tx : '';
		}
		if ( ! preg_match( '/^0x[0-9a-fA-F]{64}$/', $tx ) ) {
			return '';
		}
		$tx = strtolower( $tx );
		if ( 'aptos' === $network ) {
			return 'https://explorer.aptoslabs.com/txn/' . $tx . '?network=mainnet';
		}
		if ( $test ) {
			return 'https://testnet.bscscan.com/tx/' . $tx;
		}
		$hosts = array(
			'ethereum' => 'https://etherscan.io/tx/',
			'base'     => 'https://basescan.org/tx/',
			'xlayer'   => 'https://web3.okx.com/explorer/x-layer/tx/',
		);
		return ( isset( $hosts[ $network ] ) ? $hosts[ $network ] : 'https://bscscan.com/tx/' ) . $tx;
	}

	/**
	 * Compare two decimal strings exactly (to 6 decimals).
	 *
	 * @param mixed $a A.
	 * @param mixed $b B.
	 * @return bool
	 */
	public static function same_amount( $a, $b ) {
		$norm = static function ( $v ) {
			$v = trim( (string) $v );
			if ( ! preg_match( '/^(\d+)(?:\.(\d{1,18}))?$/', $v, $m ) ) {
				return null;
			}
			$frac = isset( $m[2] ) ? $m[2] : '';
			if ( strlen( rtrim( $frac, '0' ) ) > 6 ) {
				return null;
			}
			return ltrim( $m[1], '0' ) . '.' . str_pad( substr( $frac, 0, 6 ), 6, '0' );
		};
		$x = $norm( $a );
		$y = $norm( $b );
		return null !== $x && $x === $y;
	}

	/**
	 * One line, no control characters, limited length — as the API wants.
	 *
	 * @param string $s   Text.
	 * @param int    $max Max characters.
	 * @return string
	 */
	public static function clean_text( $s, $max ) {
		$s = preg_replace( '/[\x{0000}-\x{001F}\x{007F}-\x{009F}\x{2028}\x{2029}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]+/u', ' ', (string) $s );
		$s = trim( preg_replace( '/\s+/u', ' ', (string) $s ) );
		return function_exists( 'mb_substr' ) ? mb_substr( $s, 0, $max ) : substr( $s, 0, $max );
	}

	/**
	 * Add a note only once per kind.
	 *
	 * @param WC_Order $order Order.
	 * @param string   $kind  Kind.
	 * @param string   $text  Note.
	 */
	private function note_once( $order, $kind, $text ) {
		if ( $order->get_meta( self::META_STATUS ) === $kind ) {
			return;
		}
		$order->update_meta_data( self::META_STATUS, $kind );
		$order->add_order_note( $text );
		$order->save();
	}

	/**
	 * @param string $msg Message.
	 */
	public function log( $msg ) {
		if ( 'yes' === $this->get_option( 'debug' ) && function_exists( 'wc_get_logger' ) ) {
			wc_get_logger()->info( $msg, array( 'source' => 'tavarov-pay' ) );
		}
	}
}
