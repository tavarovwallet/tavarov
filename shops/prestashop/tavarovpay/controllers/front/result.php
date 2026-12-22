<?php
/**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

/** The customer comes back from the payment page. */
class TavarovPayResultModuleFrontController extends ModuleFrontController
{
    public $ssl = true;

    public function initContent()
    {
        $m = $this->module;
        $order = TavarovPay::orderOfCart((int) Tools::getValue('id_cart'));
        if (!$order || !hash_equals((string) $order->secure_key, (string) Tools::getValue('key'))) {
            Tools::redirect($this->context->link->getPageLink('index'));
        }
        $state = $m->refresh($order);
        if ($state === 'paid') {
            Tools::redirect($this->context->link->getPageLink('order-confirmation', true, null, array(
                'id_cart' => (int) $order->id_cart, 'id_module' => (int) $m->id, 'id_order' => (int) $order->id, 'key' => $order->secure_key,
            )));
        }
        parent::initContent();
        $cancelled = (int) $order->current_state === (int) Configuration::get('PS_OS_CANCELED');
        $rows = $m->core()->invoices((string) $order->id_cart);
        $iso = (new Currency((int) $order->id_currency))->iso_code;
        $form = '';
        if ($state === 'waiting' && !$cancelled && $m->core()->choices()) {
            $form = $m->chooser($this->context->link->getModuleLink($m->name, 'start', array(), true), $iso,
                $rows ? $rows[0]['coin'] : '', $rows ? $rows[0]['network'] : '',
                array('id_cart' => (int) $order->id_cart, 'key' => $order->secure_key), $m->l('Pay', 'result'));
        }
        $this->context->smarty->assign(array(
            'tavarov_state' => $cancelled && $state !== 'review' ? 'cancelled' : $state,
            'tavarov_form' => $form,
            'tavarov_reference' => $order->reference,
        ));
        $this->setTemplate('module:tavarovpay/views/templates/front/result.tpl');
    }
}
