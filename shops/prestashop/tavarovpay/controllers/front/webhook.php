<?php
/**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

/** Tavarov Pay tells the shop that an invoice was paid. The shop then asks the API itself. */
class TavarovPayWebhookModuleFrontController extends ModuleFrontController
{
    public $ssl = true;

    public function display()
    {
    }

    public function postProcess()
    {
        $m = $this->module;
        $raw = file_get_contents('php://input', false, null, 0, TavarovPayCore::WEBHOOK_MAX + 1);
        list($code, $id) = $m->core()->webhook($raw, isset($_SERVER['HTTP_TAVAROV_SIGNATURE']) ? $_SERVER['HTTP_TAVAROV_SIGNATURE'] : '');
        if ($code !== 200 || $id === '') {
            return $this->answer($code, array('ok' => $code === 200));
        }
        $row = $m->core()->find($id);
        if (!$row) {
            return $this->answer(200, array('ok' => true, 'ignored' => true)); // Another shop on the same key.
        }
        $order = TavarovPay::orderOfCart((int) $row['ref']);
        if (!$order) {
            return $this->answer(503, array('error' => 'order not found, retry later'));
        }
        $this->context->currency = new Currency((int) $order->id_currency);
        $state = $m->refresh($order);
        if ($state === 'error') {
            return $this->answer(503, array('error' => 'not verified, retry later'));
        }
        $this->answer(200, array('ok' => true, 'state' => $state));
    }

    private function answer($code, $body)
    {
        http_response_code($code);
        header('Content-Type: application/json');
        header('Cache-Control: no-store');
        exit(json_encode($body));
    }
}
