/* Tavarov Pay in the WooCommerce Checkout block. No build step: plain
   WordPress globals only. */
( function () {
	var registry = window.wc && window.wc.wcBlocksRegistry;
	var settingsApi = window.wc && window.wc.wcSettings;
	var el = window.wp && window.wp.element && window.wp.element.createElement;
	var decode = window.wp && window.wp.htmlEntities ? window.wp.htmlEntities.decodeEntities : function ( s ) { return s; };
	if ( ! registry || ! settingsApi || ! el ) {
		return;
	}
	var data = settingsApi.getSetting( 'tavarov_pay_data', {} ) || {};
	var title = decode( data.title || 'USDT or USDC (crypto)' );
	var description = decode( data.description || '' );

	var Label = function () {
		return el(
			'span',
			{ style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } },
			data.icon ? el( 'img', { src: data.icon, alt: '', width: 24, height: 24, style: { borderRadius: '6px' } } ) : null,
			el( 'span', null, title )
		);
	};
	var choices = data.choices || {};
	var coins = Object.keys( choices );
	var names = data.networks || {};
	var i18n = data.i18n || {};
	var useState = window.wp.element.useState;
	var useEffect = window.wp.element.useEffect;

	function field( id, label, value, options, onChange ) {
		return el(
			'p',
			{ style: { margin: '0 0 12px' } },
			el( 'label', { htmlFor: id, style: { display: 'block', marginBottom: '4px' } }, label ),
			el(
				'select',
				{
					id: id,
					value: value,
					onChange: function ( e ) { onChange( e.target.value ); },
					style: { width: '100%', padding: '12px', fontSize: '16px', border: '1px solid currentColor', borderRadius: '4px', background: 'transparent', color: 'inherit' }
				},
				options.map( function ( o ) { return el( 'option', { key: o[ 0 ], value: o[ 0 ], style: { color: '#000' } }, o[ 1 ] ); } )
			)
		);
	}

	var Content = function ( props ) {
		var c = useState( coins[ 0 ] || '' );
		var coin = c[ 0 ];
		var list = choices[ coin ] || [];
		var n = useState( list[ 0 ] || '' );
		// Changing the coin can remove the chosen network (no USDT on Base).
		var network = list.indexOf( n[ 0 ] ) >= 0 ? n[ 0 ] : ( list[ 0 ] || '' );
		var setup = props.eventRegistration && props.eventRegistration.onPaymentSetup;
		var types = props.emitResponse && props.emitResponse.responseTypes;

		useEffect( function () {
			if ( ! setup ) { return; }
			return setup( function () {
				return {
					type: types ? types.SUCCESS : 'success',
					meta: { paymentMethodData: { tavarov_pay_coin: coin, tavarov_pay_network: network } }
				};
			} );
		}, [ setup, coin, network ] );

		return el(
			'div',
			null,
			description ? el( 'p', null, description ) : null,
			coins.length ? field( 'tavarov-pay-coin', i18n.coin || 'Coin', coin, coins.map( function ( x ) { return [ x, x ]; } ), c[ 1 ] ) : null,
			coins.length ? field( 'tavarov-pay-network', i18n.network || 'Network', network, list.map( function ( x ) { return [ x, names[ x ] || x ]; } ), n[ 1 ] ) : null,
			data.hint ? el( 'p', { style: { fontSize: '0.875em', margin: 0 } }, decode( data.hint ) ) : null
		);
	};

	registry.registerPaymentMethod( {
		name: 'tavarov_pay',
		label: el( Label ),
		content: el( Content ),
		edit: el( Content ),
		canMakePayment: function () { return true; },
		ariaLabel: title,
		supports: { features: data.supports || [ 'products' ] }
	} );
} )();
