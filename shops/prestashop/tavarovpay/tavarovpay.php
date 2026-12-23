<?php
/**
 * Tavarov Pay for PrestaShop: USDT and USDC payments straight to the shop's wallet.
 *
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

require_once __DIR__ . '/tavarov_pay_core.php';
require_once __DIR__ . '/TavarovPayShop.php';

use PrestaShop\PrestaShop\Core\Payment\PaymentOption;

class TavarovPay extends PaymentModule
{
    const CONF = 'TAVAROV_PAY_';

    public function __construct()
    {
        $this->name = 'tavarovpay';
        $this->tab = 'payments_gateways';
        $this->version = '1.1.0';
        $this->author = 'Tavarov';
        $this->need_instance = 0;
        $this->bootstrap = true;
        $this->currencies = true;
        $this->currencies_mode = 'checkbox';
        $this->ps_versions_compliancy = array('min' => '8.0.0', 'max' => '9.99.99');

        parent::__construct();

        $this->displayName = $this->l('Tavarov Pay: USDT and USDC');
        $this->description = $this->l('Accept USDT and USDC. The customer chooses the coin and the network, the money goes straight to your wallet. Fee: 1% per payment.');
        $this->confirmUninstall = $this->l('Remove Tavarov Pay settings? The list of crypto invoices is kept with your orders.');
    }

    /* ---------- install ---------- */

    public function install()
    {
        if (!function_exists('curl_init')) {
            $this->_errors[] = $this->l('The PHP cURL extension is required.');

            return false;
        }
        $defaults = array(
            'MODE' => 'address', 'EVM' => '', 'SOLANA' => '', 'APTOS' => '', 'KEY' => '', 'SECRET' => '',
            'NETWORKS' => implode(',', array_keys(TavarovPayCore::NETWORKS)), 'COINS' => 'USDT,USDC', 'EXPIRES' => '60', 'DEBUG' => '0',
        );
        if (!parent::install()
            || !$this->registerHook('paymentOptions')
            || !$this->registerHook('actionFrontControllerSetMedia')
            || !$this->registerHook('displayPaymentReturn')
            || !$this->registerHook('displayAdminOrderMainBottom')
            || !$this->core()->install()
            || !$this->installState()) {
            return false;
        }
        foreach ($defaults as $k => $v) {
            if (Configuration::get(self::CONF . $k) === false) {
                Configuration::updateValue(self::CONF . $k, $v);
            }
        }

        return true;
    }

    /** The invoices stay, and so do the connections that can read them (SHOPS): a reset of the module must not lose a payment. */
    public function uninstall()
    {
        foreach (array('MODE', 'EVM', 'SOLANA', 'APTOS', 'KEY', 'SECRET', 'NETWORKS', 'COINS', 'EXPIRES', 'DEBUG', 'PROBLEM') as $k) {
            Configuration::deleteByName(self::CONF . $k);
        }

        return parent::uninstall();
    }

    /** "Awaiting crypto payment": the order exists, the money has not come yet. */
    private function installState()
    {
        $id = (int) Configuration::get(self::CONF . 'STATE');
        if ($id && Validate::isLoadedObject(new OrderState($id))) {
            return true;
        }
        $names = array('ru' => 'Ожидает оплаты криптовалютой', 'es' => 'Esperando pago en cripto', 'tr' => 'Kripto ödemesi bekleniyor', 'pt' => 'A aguardar pagamento em cripto');
        $state = new OrderState();
        $state->name = array();
        foreach (Language::getLanguages(false) as $lang) {
            $state->name[(int) $lang['id_lang']] = isset($names[$lang['iso_code']]) ? $names[$lang['iso_code']] : 'Awaiting crypto payment';
        }
        $state->module_name = $this->name;
        $state->color = '#4a1fe0';
        $state->send_email = false;
        $state->unremovable = true;
        $state->hidden = false;
        $state->logable = false;
        $state->delivery = false;
        $state->invoice = false;
        $state->paid = false;
        if (!$state->add()) {
            return false;
        }

        return Configuration::updateValue(self::CONF . 'STATE', (int) $state->id);
    }

    /* ---------- core ---------- */

    private $core;

    /** 'address' or 'key'. A shop from version 1.0 has a key and stays on it until the owner chooses the address. */
    private function mode()
    {
        $mode = (string) Configuration::get(self::CONF . 'MODE');

        return $mode !== '' ? $mode : (TavarovPayCore::keyLooksValid((string) Configuration::get(self::CONF . 'KEY')) ? 'key' : 'address');
    }

    /** Always in the shop's main language: the address must not depend on who opens the settings. */
    private function webhookUrl()
    {
        return $this->context->link->getModuleLink($this->name, 'webhook', array(), true, (int) Configuration::get('PS_LANG_DEFAULT'));
    }

    public function core()
    {
        if (!$this->core) {
            $this->core = new TavarovPayCore(array(
                'connect_with' => $this->mode(),
                'evm_address' => (string) Configuration::get(self::CONF . 'EVM'),
                'api_key' => (string) Configuration::get(self::CONF . 'KEY'),
                'webhook_secret' => (string) Configuration::get(self::CONF . 'SECRET'),
                'networks' => explode(',', (string) Configuration::get(self::CONF . 'NETWORKS')),
                'coins' => explode(',', (string) Configuration::get(self::CONF . 'COINS')),
                'solana_address' => (string) Configuration::get(self::CONF . 'SOLANA'),
                'aptos_address' => (string) Configuration::get(self::CONF . 'APTOS'),
                'expires' => (int) Configuration::get(self::CONF . 'EXPIRES'),
                'platform' => 'ps',
                'site_url' => Tools::getShopDomainSsl(true) . __PS_BASE_URI__,
                'shop_name' => (string) Configuration::get('PS_SHOP_NAME'),
                'agent' => 'TavarovPay-PrestaShop/' . $this->version,
            ), new TavarovPayShop());
        }

        return $this->core;
    }

    /** Test keys are for the shop's own staff: a customer must not "pay" with test dollars. */
    private function visible()
    {
        if (!$this->core()->isTest()) {
            return true;
        }
        $cookie = new Cookie('psAdmin', '', (int) Configuration::get('PS_COOKIE_LIFETIME_BO'));

        return (bool) $cookie->id_employee;
    }

    public function checkCurrency($cart)
    {
        $list = $this->getCurrency((int) $cart->id_currency);
        foreach (is_array($list) ? $list : array() as $c) {
            if ((int) $c['id_currency'] === (int) $cart->id_currency) {
                return true;
            }
        }

        return false;
    }

    /* ---------- checkout ---------- */

    public function hookActionFrontControllerSetMedia()
    {
        $c = $this->context->controller;
        if (isset($c->php_self) && $c->php_self === 'order' || $c instanceof TavarovPayResultModuleFrontController) {
            $c->registerJavascript('tavarovpay', 'modules/' . $this->name . '/views/js/checkout.js', array('position' => 'bottom', 'priority' => 200));
        }
    }

    public function hookPaymentOptions($params)
    {
        if (!$this->active || !$this->checkCurrency($params['cart']) || !$this->visible()) {
            return array();
        }
        $currency = new Currency((int) $params['cart']->id_currency);
        if (!$this->core()->choices() || $this->core()->rate($currency->iso_code) <= 0) {
            return array();
        }
        $option = new PaymentOption();
        $option->setModuleName($this->name)
            ->setCallToActionText($this->l('USDT or USDC (crypto)'))
            ->setLogo(Media::getMediaPath(_PS_MODULE_DIR_ . $this->name . '/views/img/pay.png'))
            ->setForm($this->chooser($this->context->link->getModuleLink($this->name, 'start', array(), true), $currency->iso_code));

        return array($option);
    }

    /**
     * Form with the coin and the network.
     */
    public function chooser($action, $currency, $coin = '', $network = '', $hidden = array(), $button = '')
    {
        $choices = $this->core()->choices();
        if (!isset($choices[$coin])) {
            $coin = (string) key($choices);
        }
        if (!in_array($network, $choices[$coin], true)) {
            $network = $choices[$coin][0];
        }
        $networks = array();
        foreach (TavarovPayCore::labels() as $k => $label) {
            foreach ($choices as $list) {
                if (in_array($k, $list, true)) {
                    $networks[$k] = array('label' => $label, 'off' => !in_array($k, $choices[$coin], true));
                }
            }
        }
        $this->context->smarty->assign(array('tavarov' => array(
            'action' => $action,
            'choices' => json_encode($choices),
            'coins' => array_keys($choices),
            'networks' => $networks,
            'coin' => $coin,
            'network' => $network,
            'hidden' => $hidden,
            'button' => $button,
            'currency' => $currency,
            'rate' => $currency === 'USD' ? '' : TavarovPayCore::number($this->core()->rate($currency)),
        )));

        return $this->fetch('module:tavarovpay/views/templates/hook/form.tpl');
    }

    public function message($code)
    {
        switch ($code) {
            case 'choice':
                return $this->l('This coin is not available on this network. Please choose another network.');
            case 'check':
                return $this->l('Could not check your previous crypto payment right now. If you have already paid, wait a minute and check your order before trying again.');
            case 'review':
                return $this->l('A previous payment is under review. Please contact the shop before paying again.');
            default:
                return $this->l('Could not start the crypto payment right now. Please try again in a minute or choose another payment method.');
        }
    }

    public function resultLink($cart, $key)
    {
        return $this->context->link->getModuleLink($this->name, 'result', array('id_cart' => (int) $cart, 'key' => $key), true);
    }

    /* ---------- payment ---------- */

    public static function orderOfCart($id_cart)
    {
        $id = (int) Order::getIdByCartId((int) $id_cart);
        $order = $id ? new Order($id) : null;

        return $order && Validate::isLoadedObject($order) && $order->module === 'tavarovpay' ? $order : null;
    }

    /** Sum of all orders made from the cart (PrestaShop may split a cart between warehouses or carriers). */
    public static function dueOf($order)
    {
        $sum = 0;
        foreach (Order::getByReference($order->reference) as $o) {
            $sum += (float) $o->total_paid_tax_incl;
        }

        return $sum;
    }

    public static function isPaid($order)
    {
        return (bool) $order->hasBeenPaid();
    }

    /**
     * Ask the API about the order's invoices and bring the order in line.
     *
     * @return string paid, error, review or waiting
     */
    public function refresh($order)
    {
        $core = $this->core();
        $ref = (string) $order->id_cart;
        if (!$core->invoices($ref)) {
            return self::isPaid($order) ? 'paid' : 'waiting';
        }
        if (!$core->lock($ref)) {
            return 'error';
        }
        try {
            $order = new Order((int) $order->id); // Fresh state: another worker may have just finished.
            $iso = (new Currency((int) $order->id_currency))->iso_code;
            $s = $core->sync($ref, TavarovPayCore::total(self::dueOf($order), $iso));
            if ($s['paid'] && $s['paid']['row']['status'] !== 'paid') {
                if (self::isPaid($order)) {
                    $s['extra'][] = $s['paid']; // Already paid some other way.
                } elseif ((int) $order->current_state === (int) Configuration::get('PS_OS_CANCELED')) {
                    $core->mark($s['paid']['row']['invoice'], 'extra');
                    $this->note($order, sprintf($this->l('Tavarov Pay: %1$s %2$s came for this cancelled order. Invoice %3$s. Send the money back or restore the order.'), $s['paid']['row']['amount'], $s['paid']['row']['coin'], $s['paid']['row']['invoice']));

                    return 'review';
                } else {
                    $this->complete($order, $s['paid']);
                }
            }
            foreach ($s['extra'] as $x) {
                $core->mark($x['row']['invoice'], 'extra');
                $this->note($order, sprintf($this->l('Tavarov Pay: a second or outdated payment came, %1$s %2$s, invoice %3$s. Check it by hand and return the money if needed.'), $x['row']['amount'], $x['row']['coin'], $x['row']['invoice']));
            }
            foreach ($s['wrong'] as $x) {
                $core->mark($x['row']['invoice'], $x['inv']['status']);
                $this->note($order, sprintf($this->l('Tavarov Pay: the customer paid less than needed or in another coin. Invoice %s. Check the payment and contact the customer.'), $x['row']['invoice']));
            }
            if ($s['paid'] && !in_array($s['paid'], $s['extra'], true) || self::isPaid(new Order((int) $order->id))) {
                return 'paid';
            }
            if ($s['error']) {
                return 'error';
            }
            foreach ($s['got'] as $inv) {
                if (in_array($inv['status'], array('paid', 'underpaid', 'wrong_currency'), true)) {
                    return 'review';
                }
            }

            return 'waiting';
        } finally {
            $core->unlock($ref);
        }
    }

    private function complete($order, array $item)
    {
        $tx = TavarovPayCore::tx($item);
        foreach (Order::getByReference($order->reference) as $o) {
            $history = new OrderHistory();
            $history->id_order = (int) $o->id;
            $history->changeIdOrderState((int) Configuration::get('PS_OS_PAYMENT'), (int) $o->id);
            $history->addWithemail(true);
        }
        $this->core()->mark($item['row']['invoice'], 'paid');
        if ($tx !== '') {
            foreach (OrderPayment::getByOrderReference($order->reference) as $p) {
                if (!$p->transaction_id) {
                    $p->transaction_id = $tx;
                    $p->update();
                }
            }
        }
        $link = TavarovPayCore::explorer($item['row']['network'], $tx);
        $this->note($order, sprintf($this->l('Paid with Tavarov Pay: %1$s %2$s on %3$s. %4$s'), $item['row']['amount'], $item['row']['coin'], TavarovPayCore::label($item['row']['network']), $link));
    }

    /** Internal note on the order, seen only in the back office. */
    public function note($order, $text)
    {
        $fresh = new Order((int) $order->id);
        $fresh->note = trim((string) $fresh->note . "\n" . date('Y-m-d H:i') . ' ' . $text);
        $fresh->update();
    }

    public function hookDisplayPaymentReturn($params)
    {
        if (!$this->active || !isset($params['order'])) {
            return '';
        }

        return $this->fetch('module:tavarovpay/views/templates/hook/return.tpl');
    }

    public function hookDisplayAdminOrderMainBottom($params)
    {
        $order = new Order((int) $params['id_order']);
        if (!Validate::isLoadedObject($order) || $order->module !== $this->name) {
            return '';
        }
        $state = self::isPaid($order) ? 'paid' : $this->refresh($order);
        $rows = array();
        foreach ($this->core()->invoices((string) $order->id_cart) as $r) {
            $rows[] = array(
                'sum' => $r['amount'] . ' ' . $r['coin'],
                'network' => TavarovPayCore::label($r['network']),
                'total' => $r['total'],
                'created' => date('Y-m-d H:i', (int) $r['created']),
                'status' => $r['status'],
                'url' => $r['url'],
                'test' => (bool) $r['test'],
            );
        }
        $this->context->smarty->assign(array('tavarov_rows' => $rows, 'tavarov_state' => $state));

        return $this->display(__FILE__, 'views/templates/hook/admin_order.tpl');
    }

    /* ---------- settings ---------- */

    public function getContent()
    {
        $out = '';
        if (Tools::isSubmit('submitTavarovPay')) {
            $errors = $this->saveSettings();
            $out .= $errors ? $this->displayError($errors) : $this->displayConfirmation($this->l('Settings saved.'));
            $this->core = null;
        }
        $this->context->controller->addJS($this->_path . 'views/js/admin.js');

        return $out . $this->status() . $this->settingsForm();
    }

    private function saveSettings()
    {
        $errors = array();
        $key = trim((string) Tools::getValue('KEY'));
        $secret = trim((string) Tools::getValue('SECRET'));
        Configuration::updateValue(self::CONF . 'MODE', Tools::getValue('MODE') === 'key' ? 'key' : 'address');
        // Password fields come empty when they are not changed.
        if ($key !== '') {
            if (TavarovPayCore::keyLooksValid($key)) {
                Configuration::updateValue(self::CONF . 'KEY', $key);
            } else {
                $errors[] = $this->l('This does not look like a Tavarov Pay API key (tp_live_… or tp_test_…).');
            }
        }
        if ($secret !== '') {
            if (TavarovPayCore::secretLooksValid($secret)) {
                Configuration::updateValue(self::CONF . 'SECRET', $secret);
            } else {
                $errors[] = $this->l('The webhook secret starts with whsec_ — copy it from the cabinet as is.');
            }
        }
        foreach (array('EVM' => 'evm', 'SOLANA' => 'solana', 'APTOS' => 'aptos') as $k => $net) {
            $v = trim((string) Tools::getValue($k));
            if ($v !== '' && !TavarovPayCore::addressLooksValid($net, $v)) {
                $errors[] = sprintf($this->l('This does not look like an address on %s.'), $net === 'evm' ? 'BNB Chain, Ethereum, Base, X Layer' : TavarovPayCore::label($net));
            } else {
                Configuration::updateValue(self::CONF . $k, $v);
            }
        }
        foreach (array('NETWORKS' => array_keys(TavarovPayCore::NETWORKS), 'COINS' => TavarovPayCore::COINS) as $k => $all) {
            $on = array();
            foreach ($all as $v) {
                if (Tools::getValue($k . '_' . $v)) {
                    $on[] = $v;
                }
            }
            Configuration::updateValue(self::CONF . $k, implode(',', $on));
        }
        Configuration::updateValue(self::CONF . 'EXPIRES', max(5, min(10080, (int) Tools::getValue('EXPIRES'))));
        Configuration::updateValue(self::CONF . 'DEBUG', Tools::getValue('DEBUG') ? '1' : '0');
        if (!$errors) {
            $this->core = null; // The new settings.
            $this->core()->connect($this->webhookUrl());
        }

        return $errors;
    }

    /** Why the shop is not connected, for the owner. */
    private function problem()
    {
        switch ($this->core()->problem()) {
            case 'bad_checksum':
                return $this->l('There is a typo in the 0x… address: its capital letters do not add up. Copy it from your wallet again.');
            case 'bad_address':
                return $this->l('Nobody owns this 0x… address, money sent to it would be lost. Copy the address from your wallet.');
            case 'contract_address':
                return $this->l('The 0x… address is a smart contract (a coin or a contract wallet), not a regular wallet. Payments sent to it could be lost. Use a regular wallet address.');
            case 'bad_solana_address':
                return $this->l('The Solana address is not a wallet address. Copy it from your wallet again.');
            case 'bad_aptos_address':
                return $this->l('The Aptos address is not a wallet address. Copy it from your wallet again.');
            case 'offline':
                return $this->l('Tavarov Pay did not answer. Save the settings again in a few minutes.');
            default:
                return $this->l('Save the settings again.');
        }
    }

    private function status()
    {
        $core = $this->core();
        $iso = Currency::getDefaultCurrency()->iso_code;
        $on = $core->connected();
        $rate = $on ? $core->rate($iso) : 0;
        $offers = array();
        foreach ($core->choices() as $coin => $networks) {
            $offers[$coin] = implode(', ', array_map(array('TavarovPayCore', 'label'), $networks));
        }
        $this->context->smarty->assign(array('tavarov_status' => array(
            'webhook' => $this->webhookUrl(),
            'by_key' => $core->byKey(),
            'on' => $on,
            'to' => array_filter(array(
                'BNB Chain, Ethereum, Base, X Layer' => (string) Configuration::get(self::CONF . 'EVM'),
                'Solana' => (string) Configuration::get(self::CONF . 'SOLANA'),
                'Aptos' => (string) Configuration::get(self::CONF . 'APTOS'),
            )),
            'problem' => $this->problem(),
            'has_secret' => $core->hasSecret(),
            'test' => $core->isTest(),
            'offers' => $offers,
            'currency' => $iso,
            'rate' => $rate > 0 ? TavarovPayCore::number($rate) : '',
        )));

        return $this->display(__FILE__, 'views/templates/hook/status.tpl');
    }

    private function settingsForm()
    {
        $boxes = function ($list) {
            $q = array();
            foreach ($list as $id => $name) {
                $q[] = array('id' => $id, 'name' => $name, 'val' => '1');
            }

            return array('query' => $q, 'id' => 'id', 'name' => 'name');
        };
        $form = array('form' => array(
            'legend' => array('title' => $this->l('Settings'), 'icon' => 'icon-cogs'),
            'input' => array(
                array('type' => 'select', 'label' => $this->l('Connect with'), 'name' => 'MODE',
                    'options' => array('id' => 'id', 'name' => 'name', 'query' => array(
                        array('id' => 'address', 'name' => $this->l('My wallet address, no account needed')),
                        array('id' => 'key', 'name' => $this->l('API key from the developer cabinet')),
                    )),
                    'desc' => $this->l('The address is all it takes. A key is for developers: test payments and the cabinet at wallet.tavarov.com/dev.')),
                array('type' => 'text', 'label' => $this->l('Your wallet address (0x…)'), 'name' => 'EVM', 'placeholder' => '0x…',
                    'desc' => $this->l('Receives payments on BNB Chain, Ethereum, Base and X Layer. Copy it from your own wallet: MetaMask, Trust Wallet, OKX Wallet, NoN Wallet. Do not use a deposit address of an exchange, it may not credit these payments.') . ' <a href="https://tavarov.com/en/terms" target="_blank" rel="noopener">' . $this->l('Terms of use') . '</a>'),
                array('type' => 'text', 'label' => $this->l('Your Solana address'), 'name' => 'SOLANA',
                    'desc' => $this->l('Only for payments on Solana: the address from Phantom, Solflare, NoN Wallet or another wallet of your own.')),
                array('type' => 'text', 'label' => $this->l('Your Aptos address'), 'name' => 'APTOS',
                    'desc' => $this->l('Only for payments on Aptos: 0x and 64 characters, from Petra, OKX Wallet or Bitget Wallet.')),
                array('type' => 'password', 'label' => $this->l('API key'), 'name' => 'KEY',
                    'desc' => $this->l('From the cabinet at wallet.tavarov.com/dev, signed in with the wallet that should receive the money. Leave empty to keep the saved key.')),
                array('type' => 'password', 'label' => $this->l('Webhook secret'), 'name' => 'SECRET',
                    'desc' => $this->l('Starts with whsec_. With it payments are confirmed within seconds. Leave empty to keep the saved secret.')),
                array('type' => 'checkbox', 'label' => $this->l('Networks'), 'name' => 'NETWORKS', 'values' => $boxes(TavarovPayCore::labels()),
                    'desc' => $this->l('The customer chooses one of these. Networks without your address are not shown. The customer pays the network fee, on Ethereum it is noticeably higher.')),
                array('type' => 'checkbox', 'label' => $this->l('Coins'), 'name' => 'COINS', 'values' => $boxes(array('USDT' => 'USDT', 'USDC' => 'USDC')),
                    'desc' => $this->l('Base has USDC only.')),
                array('type' => 'text', 'label' => $this->l('Invoice lifetime, minutes'), 'name' => 'EXPIRES', 'class' => 'fixed-width-sm'),
                array('type' => 'switch', 'label' => $this->l('Write errors to the shop log'), 'name' => 'DEBUG', 'is_bool' => true,
                    'values' => array(array('id' => 'on', 'value' => 1, 'label' => $this->l('Yes')), array('id' => 'off', 'value' => 0, 'label' => $this->l('No')))),
            ),
            'submit' => array('title' => $this->l('Save')),
        ));
        $values = array('KEY' => '', 'SECRET' => '', 'MODE' => $this->mode());
        foreach (array('EVM', 'SOLANA', 'APTOS', 'EXPIRES', 'DEBUG') as $k) {
            $values[$k] = Configuration::get(self::CONF . $k);
        }
        foreach (array('NETWORKS', 'COINS') as $k) {
            foreach (explode(',', (string) Configuration::get(self::CONF . $k)) as $v) {
                $values[$k . '_' . $v] = '1';
            }
        }
        $h = new HelperForm();
        $h->module = $this;
        $h->table = $this->table;
        $h->submit_action = 'submitTavarovPay';
        $h->currentIndex = $this->context->link->getAdminLink('AdminModules', false) . '&configure=' . $this->name;
        $h->token = Tools::getAdminTokenLite('AdminModules');
        $h->default_form_language = (int) $this->context->language->id;
        $h->tpl_vars = array('fields_value' => $values, 'languages' => $this->context->controller->getLanguages(), 'id_language' => $this->context->language->id);

        return $h->generateForm(array($form));
    }
}
