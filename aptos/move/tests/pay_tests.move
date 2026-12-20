#[test_only]
module tavarov::pay_tests {
    use std::option;
    use std::signer;
    use std::string;
    use std::vector;
    use aptos_framework::account;
    use aptos_framework::object::{Self, Object};
    use aptos_framework::fungible_asset::{Self, Metadata, MintRef};
    use aptos_framework::primary_fungible_store;
    use tavarov::pay;

    const UNIT: u64 = 1000000; // 6 decimals, like USDT and USDC on Aptos

    fun coin(issuer: &signer): (Object<Metadata>, MintRef) {
        let cref = object::create_named_object(issuer, b"TUSD");
        primary_fungible_store::create_primary_store_enabled_fungible_asset(
            &cref,
            option::none(),
            string::utf8(b"Test USD"),
            string::utf8(b"TUSD"),
            6,
            string::utf8(b""),
            string::utf8(b""),
        );
        let mint_ref = fungible_asset::generate_mint_ref(&cref);
        (object::object_from_constructor_ref<Metadata>(&cref), mint_ref)
    }

    fun inv(): vector<u8> {
        let v = vector::empty<u8>();
        let i = 0;
        while (i < 32) { vector::push_back(&mut v, (i as u8)); i = i + 1; };
        v
    }

    fun bal(who: address, m: Object<Metadata>): u64 { primary_fungible_store::balance(who, m) }

    fun setup(tav: &signer, issuer: &signer, payer: &signer): (Object<Metadata>, MintRef) {
        account::create_account_for_test(signer::address_of(tav));
        account::create_account_for_test(signer::address_of(issuer));
        account::create_account_for_test(signer::address_of(payer));
        pay::init_for_test(tav);
        let (m, mint) = coin(issuer);
        primary_fungible_store::mint(&mint, signer::address_of(payer), 1000 * UNIT);
        (m, mint)
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    fun pays_99_and_1(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::set_treasury(tav, @0x7e5);
        pay::pay(payer, m, @0xa11ce, 100 * UNIT, @0x0, inv());
        assert!(bal(@0xa11ce, m) == 99 * UNIT, 1);
        assert!(bal(@0x7e5, m) == 1 * UNIT, 2);
        assert!(bal(@0xb0b, m) == 900 * UNIT, 3);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    fun partner_gets_fifth_of_fee(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::set_treasury(tav, @0x7e5);
        pay::pay(payer, m, @0xa11ce, 100 * UNIT, @0xfa7, inv());
        assert!(bal(@0xa11ce, m) == 99 * UNIT, 1);
        assert!(bal(@0xfa7, m) == 200000, 2);      // 0.2
        assert!(bal(@0x7e5, m) == 800000, 3);    // 0.8
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    fun tiny_amount_rounds_fee_down(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, 99, @0x0, inv());   // fee 0.99 → 0
        assert!(bal(@0xa11ce, m) == 99, 1);
        let (to_m, fee, to_p, to_t) = pay::quote(12345678, true);
        assert!(fee == 123456 && to_p == 24691 && to_t == 98765 && to_m == 12222222, 2);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10004, location = tavarov::pay)]
    fun invoice_must_be_32_bytes(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, b"short");
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10003, location = tavarov::pay)]
    fun zero_amount_refused(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, 0, @0x0, inv());
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10006, location = tavarov::pay)]
    fun merchant_cannot_be_partner(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, UNIT, @0xa11ce, inv());
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10005, location = tavarov::pay)]
    fun cannot_pay_yourself(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xb0b, UNIT, @0x0, inv());
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10002, location = tavarov::pay)]
    fun fee_capped_at_2_percent(tav: &signer, issuer: &signer, payer: &signer) {
        setup(tav, issuer, payer);
        pay::set_fee(tav, 201);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    fun fee_can_go_to_2_percent(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::set_fee(tav, 200);
        pay::pay(payer, m, @0xa11ce, 100 * UNIT, @0x0, inv());
        assert!(bal(@0xa11ce, m) == 98 * UNIT, 1);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x50001, location = tavarov::pay)]
    fun stranger_cannot_change_fee(tav: &signer, issuer: &signer, payer: &signer) {
        setup(tav, issuer, payer);
        pay::set_fee(payer, 0);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b, next = @0x9e7)]
    fun admin_hand_over_two_steps(tav: &signer, issuer: &signer, payer: &signer, next: &signer) {
        setup(tav, issuer, payer);
        pay::propose_admin(tav, @0x9e7);
        pay::accept_admin(next);
        let (admin, _t, _f, max) = pay::config();
        assert!(admin == @0x9e7 && max == 200, 1);
        pay::set_fee(next, 50);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x50008, location = tavarov::pay)]
    fun nobody_can_accept_without_proposal(tav: &signer, issuer: &signer, payer: &signer) {
        setup(tav, issuer, payer);
        pay::accept_admin(payer);
    }
    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10009, location = tavarov::pay)]
    fun duplicate_receipt(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, inv());
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, inv());
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    fun different_merchants(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, inv());
        pay::pay(payer, m, @0xbee, UNIT, @0x0, inv());
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b, next = @0xdef)]
    fun migrate_preserves_config_and_enables_pay(tav: &signer, issuer: &signer, payer: &signer, next: &signer) {
        account::create_account_for_test(@tavarov);
        account::create_account_for_test(@0x1550);
        account::create_account_for_test(@0xb0b);
        pay::legacy_for_test(tav);
        assert!(!pay::receipts_ready(), 1);
        pay::migrate_receipts(tav);
        assert!(pay::receipts_ready(), 2);
        let (admin, treasury, fee, _) = pay::config();
        assert!(admin == @0xabc && treasury == @0x7e5 && fee == 150, 3);
        pay::accept_admin(next);
        let (m, mint) = coin(issuer);
        primary_fungible_store::mint(&mint, @0xb0b, 100 * UNIT);
        pay::pay(payer, m, @0xa11ce, 100 * UNIT, @0x0, inv());
        assert!(bal(@0xa11ce, m) == 98500000 && bal(@0x7e5, m) == 1500000, 4);
    }

    #[test(tav = @tavarov, admin = @0xabc)]
    #[expected_failure(abort_code = 0x5000a, location = tavarov::pay)]
    fun admin_cannot_migrate_for_publisher(tav: &signer, admin: &signer) {
        pay::legacy_for_test(tav);
        pay::migrate_receipts(admin);
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x10009, location = tavarov::pay)]
    fun migration_retry_keeps_receipts(tav: &signer, issuer: &signer, payer: &signer) {
        let (m, _mint) = setup(tav, issuer, payer);
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, inv());
        pay::migrate_receipts(tav);
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, inv());
    }

    #[test(tav = @tavarov, issuer = @0x1550, payer = @0xb0b)]
    #[expected_failure(abort_code = 0x3000b, location = tavarov::pay)]
    fun legacy_pay_requires_migration(tav: &signer, issuer: &signer, payer: &signer) {
        account::create_account_for_test(@0x1550);
        pay::legacy_for_test(tav);
        let (m, _mint) = coin(issuer);
        pay::pay(payer, m, @0xa11ce, UNIT, @0x0, inv());
    }
}
