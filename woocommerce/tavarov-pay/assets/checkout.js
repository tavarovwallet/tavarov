/* Classic checkout: show only the networks that have the chosen coin.
   Without JavaScript the server still refuses a wrong pair. */
( function () {
	function sync() {
		var box = document.querySelector( '.tavarov-pay-choice' );
		if ( ! box ) { return; }
		var coin = box.querySelector( '#tavarov_pay_coin' );
		var net = box.querySelector( '#tavarov_pay_network' );
		var allowed = JSON.parse( box.getAttribute( 'data-choices' ) )[ coin.value ] || [];
		Array.prototype.forEach.call( net.options, function ( o ) {
			o.hidden = o.disabled = allowed.indexOf( o.value ) < 0;
		} );
		if ( allowed.indexOf( net.value ) < 0 ) { net.value = allowed[ 0 ]; }
	}
	document.addEventListener( 'change', function ( e ) {
		if ( e.target && e.target.id === 'tavarov_pay_coin' ) { sync(); }
	} );
	// WooCommerce redraws the payment box when the address or shipping changes.
	if ( window.jQuery ) { window.jQuery( document.body ).on( 'updated_checkout', sync ); }
	sync();
} )();
