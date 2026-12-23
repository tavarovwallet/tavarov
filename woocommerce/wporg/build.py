"""Pictures and browser preview for the WordPress.org page. Run from the repo root: python3 woocommerce/wporg/build.py
Writes blueprints/blueprint.json (also site/downloads/playground.json) and the archive the release script takes."""
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
here = Path('woocommerce/wporg'); site = Path('site/downloads')
setup = """<?php require '/wordpress/wp-load.php';
delete_transient('_wc_activation_redirect'); delete_option('_wc_activation_redirect'); delete_transient('tavarov_pay_welcome');
WC_Install::create_pages();
$p = new WC_Product_Simple(); $p->set_name('Herbal tea box'); $p->set_regular_price('49.90'); $p->set_virtual(true); $p->save();
update_option('tavarov_demo_product', $p->get_id());
foreach (array('first_name' => 'Anna', 'last_name' => 'Schmidt', 'address_1' => '1 Main St', 'city' => 'Los Angeles', 'state' => 'CA', 'postcode' => '90001', 'country' => 'US', 'email' => 'anna@example.com') as $k => $v) { update_user_meta(1, 'billing_' . $k, $v); }"""
plugin = lambda slug: {"step": "installPlugin", "pluginData": {"resource": "wordpress.org/plugins", "slug": slug}, "options": {"activate": True}}
blueprint = {
    "$schema": "https://playground.wordpress.net/blueprint-schema.json",
    "meta": {"title": "Tavarov Pay for WooCommerce",
             "description": "Paste a wallet address and see USDT and USDC at the WooCommerce checkout. A preview: no real payments.",
             "author": "tavarov"},
    "landingPage": "/wp-admin/admin.php?page=wc-settings&tab=checkout&section=tavarov_pay",
    "preferredVersions": {"php": "8.2", "wp": "latest"},
    "login": True,
    "steps": [
        plugin("woocommerce"), plugin("tavarov-pay"),
        {"step": "setSiteOptions", "options": {"blogname": "Green Leaf Store", "woocommerce_currency": "USD", "woocommerce_coming_soon": "no",
                                               "woocommerce_enable_guest_checkout": "yes", "woocommerce_onboarding_profile": {"skipped": True}}},
        {"step": "mkdir", "path": "/wordpress/wp-content/mu-plugins"},
        {"step": "writeFile", "path": "/wordpress/wp-content/mu-plugins/tavarov-pay-demo.php", "data": (here/'demo.php').read_text()},
        {"step": "runPHP", "code": setup}]}
text = json.dumps(blueprint, indent=2, ensure_ascii=False) + '\n'
(here/'blueprints/blueprint.json').write_text(text); (site/'playground.json').write_text(text)
files = sorted([*here.glob('*.png'), here/'blueprints/blueprint.json'])
with ZipFile(site/'tavarov-pay-wporg.zip', 'w') as z:
    for f in files:
        z.writestr(ZipInfo(f.relative_to(here).as_posix()), f.read_bytes(), compress_type=ZIP_DEFLATED)
print(len(files), 'files,', round((site/'tavarov-pay-wporg.zip').stat().st_size/1024), 'KB')
