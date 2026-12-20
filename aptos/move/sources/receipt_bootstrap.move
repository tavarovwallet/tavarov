/// Aptos runs init_module for newly added modules when upgrading a package.
/// Install the registry in the same transaction, or abort the entire upgrade.
module tavarov::receipt_bootstrap {
    fun init_module(publisher: &signer) {
        tavarov::pay::migrate_receipts(publisher);
        assert!(tavarov::pay::receipts_ready(), 1);
    }
}
