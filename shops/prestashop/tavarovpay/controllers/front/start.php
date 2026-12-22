<?php
/**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

/** Creates the order and sends the customer to the payment page. Also used to pay an existing order on another network. */
class TavarovPayStartModuleFrontController extends ModuleFrontController
{
    public $ssl = true;

    public function postProcess()
    {
        $m = $this->module;
        if (!isset($_SERVER['REQUEST_METHOD']) || $_SERVER['REQUEST_METHOD'] !== 'POST') {
            Tools::redirect($this->context->link->getPageLink('order'));
        }
        $network = (string) Tools::getValue('tavarov_pay_network');
        $coin = (string) Tools::getValue('tavarov_pay_coin');

        if (Tools::getValue('id_cart')) {
            $order = TavarovPay::orderOfCart((int) Tools::getValue('id_cart'));
            if (!$order || !hash_equals((string) $order->secure_key, (string) Tools::getValue('key'))) {
                Tools::redirect($this->context->link->getPageLink('index'));
            }

            return $this->payAgain($order, $network, $coin);
        }

        $cart = $this->context->cart;
        $customer = new Customer((int) $cart->id_customer);
        if (!Validate::isLoadedObject($cart) || !$cart->id_customer || !$cart->id_address_delivery || !$cart->id_address_invoice
            || !$m->active || !$this->allowed() || !Validate::isLoadedObject($customer)) {
            Tools::redirect($this->context->link->getPageLink('order', true, null, array('step' => 1)));
        }
        if ($cart->orderExists()) { // The button was pressed twice.
            $order = TavarovPay::orderOfCart((int) $cart->id);
            if ($order) {
                return $this->payAgain($order, $network, $coin);
            }
            Tools::redirect($this->context->link->getPageLink('order'));
        }
        if (!$m->checkCurrency($cart)) {
            return $this->fail('api');
        }
        $currency = new Currency((int) $cart->id_currency);
        $sum = (float) $cart->getOrderTotal(true, Cart::BOTH);
        $r = $m->core()->start((string) $cart->id, $sum, $currency->iso_code, $this->options($cart->id, $customer->secure_key, $network, $coin));
        if (!isset($r['url'])) {
            return $this->fail(isset($r['error']) ? $r['error'] : 'review');
        }
        $m->validateOrder((int) $cart->id, (int) Configuration::get('TAVAROV_PAY_STATE'), $sum, $m->displayName, null, array(), (int) $currency->id, false, $customer->secure_key);
        if (!$m->currentOrder) {
            return $this->fail('api');
        }
        $this->away($r['url']);
    }

    private function payAgain($order, $network, $coin)
    {
        $m = $this->module;
        $back = $m->resultLink($order->id_cart, $order->secure_key);
        if (TavarovPay::isPaid($order) || (int) $order->current_state === (int) Configuration::get('PS_OS_CANCELED')) {
            Tools::redirect($back);
        }
        $iso = (new Currency((int) $order->id_currency))->iso_code;
        $r = $m->core()->start((string) $order->id_cart, TavarovPay::dueOf($order), $iso, $this->options($order->id_cart, $order->secure_key, $network, $coin));
        if (isset($r['url'])) {
            $this->away($r['url']);
        }
        if (isset($r['error'])) {
            $this->errors[] = $m->message($r['error']);
            $this->redirectWithNotifications($back);
        }
        Tools::redirect($back); // Already paid: the result page completes the order.
    }

    private function options($id_cart, $key, $network, $coin)
    {
        return array(
            'network' => $network,
            'coin' => $coin,
            'description' => sprintf($this->module->l('Order from %s', 'start'), Configuration::get('PS_SHOP_NAME')),
            'return_url' => $this->module->resultLink($id_cart, $key),
            'lang' => $this->context->language->iso_code,
        );
    }

    private function allowed()
    {
        foreach (Module::getPaymentModules() as $p) {
            if ($p['name'] === $this->module->name) {
                return true;
            }
        }

        return false;
    }

    private function fail($code)
    {
        $this->errors[] = $this->module->message($code);
        $this->redirectWithNotifications($this->context->link->getPageLink('order'));
    }

    private function away($url)
    {
        Tools::redirect($url);
        exit;
    }
}
