/// Tavarov Pay on Aptos.
///
/// One call, one transaction: the payer's USDT or USDC goes straight from the
/// payer's wallet to the merchant's wallet, minus our fee. The module never
/// holds money: it only moves the payer's coins in the payer's own
/// transaction, split three ways, and records which invoice was paid.
///
///   to_merchant = amount - fee
///   fee         = amount * fee_bps / 10000         (rounded down; 1% today)
///   to_partner  = fee * 20%  when a partner is named, else 0
///   to_treasury = fee - to_partner
///
/// The fee can never be set above 2% (MAX_FEE_BPS), the same limit as the
/// contracts on BNB Chain, Ethereum, Base and X Layer.
///
/// Which partner a merchant has is not decided here: the payment page builds
/// the call, and the server's check refuses a payment whose partner does not
/// match the merchant's signed binding (same rule as on Solana).
module tavarov::pay {
    use std::error;
    use std::signer;
    use std::vector;
    use aptos_std::table::{Self, Table};
    use aptos_framework::event;
    use aptos_framework::object::{Self, Object};
    use aptos_framework::fungible_asset::Metadata;
    use aptos_framework::primary_fungible_store;

    /// Only the admin can do this.
    const E_NOT_ADMIN: u64 = 1;
    /// The fee would be above 2%.
    const E_FEE_TOO_HIGH: u64 = 2;
    /// Amount must be more than zero.
    const E_ZERO_AMOUNT: u64 = 3;
    /// The invoice id must be exactly 32 bytes.
    const E_BAD_INVOICE: u64 = 4;
    /// The merchant address is empty or is the payer itself.
    const E_BAD_MERCHANT: u64 = 5;
    /// The partner cannot be the merchant or the payer.
    const E_BAD_PARTNER: u64 = 6;
    /// The address is empty.
    const E_ZERO_ADDRESS: u64 = 7;
    /// There is no pending admin, or the caller is not it.
    const E_NOT_PENDING_ADMIN: u64 = 8;

    const E_ALREADY_PAID: u64 = 9;

    struct ReceiptKey has copy, drop, store {
        merchant: address,
        invoice: vector<u8>,
    }

    struct Receipts has key {
        paid: Table<ReceiptKey, bool>,
    }

    const E_NOT_PUBLISHER: u64 = 10;
    const E_REGISTRY_MISSING: u64 = 11;

    const BPS: u64 = 10000;
    const MAX_FEE_BPS: u64 = 200;
    const START_FEE_BPS: u64 = 100;
    const PARTNER_SHARE_BPS: u64 = 2000;
    const INVOICE_LEN: u64 = 32;

    struct Config has key {
        admin: address,
        pending_admin: address,
        treasury: address,
        fee_bps: u64,
    }

    #[event]
    /// One per payment. `invoice` is the 32-byte invoice id the payment page
    /// passed in; the server matches it to the invoice.
    struct Paid has drop, store {
        invoice: vector<u8>,
        payer: address,
        merchant: address,
        asset: address,
        amount: u64,
        to_merchant: u64,
        fee: u64,
        partner: address,
        to_partner: u64,
        fee_bps: u64,
    }

    #[event]
    struct ConfigChanged has drop, store {
        admin: address,
        treasury: address,
        fee_bps: u64,
    }

    /// Upgrades do not run init_module. Only the publisher can install
    /// the registry at the module address. Retries must never replace it.
    public entry fun migrate_receipts(publisher: &signer) {
        assert!(signer::address_of(publisher) == @tavarov, error::permission_denied(E_NOT_PUBLISHER));
        assert!(exists<Config>(@tavarov), error::invalid_state(E_REGISTRY_MISSING));
        if (!exists<Receipts>(@tavarov)) {
            move_to(publisher, Receipts { paid: table::new() });
        };
    }

    #[view]
    public fun receipts_ready(): bool { exists<Receipts>(@tavarov) }

    fun init_module(publisher: &signer) {
        let a = signer::address_of(publisher);
        move_to(publisher, Receipts { paid: table::new() });
        move_to(publisher, Config { admin: a, pending_admin: @0x0, treasury: a, fee_bps: START_FEE_BPS });
    }

    /// Pay `amount` (in the coin's smallest units) of `asset` to `merchant`.
    /// `partner` is @0x0 when there is none.
    public entry fun pay(
        payer: &signer,
        asset: Object<Metadata>,
        merchant: address,
        amount: u64,
        partner: address,
        invoice: vector<u8>,
    ) acquires Config, Receipts {
        let payer_addr = signer::address_of(payer);
        assert!(amount > 0, error::invalid_argument(E_ZERO_AMOUNT));
        assert!(vector::length(&invoice) == INVOICE_LEN, error::invalid_argument(E_BAD_INVOICE));
        assert!(merchant != @0x0 && merchant != payer_addr, error::invalid_argument(E_BAD_MERCHANT));
        assert!(partner != merchant && partner != payer_addr, error::invalid_argument(E_BAD_PARTNER));

        let c = borrow_global<Config>(@tavarov);
        let key = ReceiptKey { merchant, invoice: copy invoice };
        assert!(receipts_ready(), error::invalid_state(E_REGISTRY_MISSING));
        let receipts = borrow_global_mut<Receipts>(@tavarov);
        assert!(!table::contains(&receipts.paid, key), error::invalid_argument(E_ALREADY_PAID));
        // The marker rolls back together with any failed transfer.
        table::add(&mut receipts.paid, key, true);
        let (to_merchant, fee, to_partner, to_treasury) = split(amount, c.fee_bps, partner != @0x0);

        primary_fungible_store::transfer(payer, asset, merchant, to_merchant);
        if (to_treasury > 0) primary_fungible_store::transfer(payer, asset, c.treasury, to_treasury);
        if (to_partner > 0) primary_fungible_store::transfer(payer, asset, partner, to_partner);

        event::emit(Paid {
            invoice,
            payer: payer_addr,
            merchant,
            asset: object::object_address(&asset),
            amount,
            to_merchant,
            fee,
            partner,
            to_partner,
            fee_bps: c.fee_bps,
        });
    }

    /// (to_merchant, fee, to_partner, to_treasury)
    fun split(amount: u64, fee_bps: u64, has_partner: bool): (u64, u64, u64, u64) {
        let fee = (((amount as u128) * (fee_bps as u128) / (BPS as u128)) as u64);
        let to_partner = if (has_partner) {
            (((fee as u128) * (PARTNER_SHARE_BPS as u128) / (BPS as u128)) as u64)
        } else { 0 };
        (amount - fee, fee, to_partner, fee - to_partner)
    }

    // ---- admin ----

    public entry fun set_fee(admin: &signer, fee_bps: u64) acquires Config {
        assert_admin(admin);
        let c = borrow_global_mut<Config>(@tavarov);
        assert!(fee_bps <= MAX_FEE_BPS, error::invalid_argument(E_FEE_TOO_HIGH));
        c.fee_bps = fee_bps;
        emit_changed(c);
    }

    public entry fun set_treasury(admin: &signer, treasury: address) acquires Config {
        assert_admin(admin);
        let c = borrow_global_mut<Config>(@tavarov);
        assert!(treasury != @0x0, error::invalid_argument(E_ZERO_ADDRESS));
        c.treasury = treasury;
        emit_changed(c);
    }

    /// Two steps, so a typo cannot hand the settings to nobody.
    public entry fun propose_admin(admin: &signer, new_admin: address) acquires Config {
        assert_admin(admin);
        let c = borrow_global_mut<Config>(@tavarov);
        assert!(new_admin != @0x0, error::invalid_argument(E_ZERO_ADDRESS));
        c.pending_admin = new_admin;
    }

    public entry fun accept_admin(new_admin: &signer) acquires Config {
        let c = borrow_global_mut<Config>(@tavarov);
        let a = signer::address_of(new_admin);
        assert!(c.pending_admin != @0x0 && c.pending_admin == a, error::permission_denied(E_NOT_PENDING_ADMIN));
        c.admin = a;
        c.pending_admin = @0x0;
        emit_changed(c);
    }

    fun assert_admin(admin: &signer) acquires Config {
        assert!(signer::address_of(admin) == borrow_global<Config>(@tavarov).admin, error::permission_denied(E_NOT_ADMIN));
    }

    fun emit_changed(c: &Config) {
        event::emit(ConfigChanged { admin: c.admin, treasury: c.treasury, fee_bps: c.fee_bps });
    }

    // ---- views ----

    #[view]
    /// (admin, treasury, fee_bps, max_fee_bps)
    public fun config(): (address, address, u64, u64) acquires Config {
        let c = borrow_global<Config>(@tavarov);
        (c.admin, c.treasury, c.fee_bps, MAX_FEE_BPS)
    }

    #[view]
    /// (to_merchant, fee, to_partner, to_treasury) for a payment of `amount`.
    public fun quote(amount: u64, has_partner: bool): (u64, u64, u64, u64) acquires Config {
        split(amount, borrow_global<Config>(@tavarov).fee_bps, has_partner)
    }

    #[test_only]
    public fun legacy_for_test(publisher: &signer) {
        move_to(publisher, Config { admin: @0xabc, pending_admin: @0xdef, treasury: @0x7e5, fee_bps: 150 });
    }

    #[test_only]
    public fun init_for_test(publisher: &signer) { init_module(publisher) }
}
