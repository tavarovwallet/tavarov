/* Settings screen: show only the fields of the chosen way to connect. */
( function () {
	var mode = document.getElementById( 'woocommerce_tavarov_pay_connect_with' );
	if ( ! mode ) {
		return;
	}
	function show( name, on ) {
		var field = document.getElementById( 'woocommerce_tavarov_pay_' + name );
		var row = field && field.closest( 'tr' );
		if ( row ) {
			row.style.display = on ? '' : 'none';
		}
	}
	function update() {
		var key = 'key' === mode.value;
		show( 'api_key', key );
		show( 'webhook_secret', key );
		show( 'evm_address', ! key );
	}
	mode.addEventListener( 'change', update );
	update();
}() );
