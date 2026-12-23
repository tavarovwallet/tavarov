<?php
/**
 * OpenCart side of Tavarov Pay, the same for OpenCart 3 and 4.
 *
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
require_once __DIR__ . '/tavarov_pay_core.php';

class TavarovPayOpencart
{
    const VERSION = '1.1.0';
    const P = 'payment_tavarov_pay_';

    private $r;
    private $v4;
    private $core;

    public function __construct($registry, $v4)
    {
        $this->r = $registry;
        $this->v4 = $v4;
    }

    private function g($name)
    {
        return $this->r->get($name);
    }

    private function conf($name)
    {
        return $this->g('config')->get(self::P . $name);
    }

    /* ---------- adapter for the core ---------- */

    public function query($sql)
    {
        $q = $this->g('db')->query($sql);

        return is_object($q) && isset($q->rows) ? $q->rows : (bool) $q;
    }

    public function escape($s)
    {
        return $this->g('db')->escape($s);
    }

    public function prefix()
    {
        return DB_PREFIX;
    }

    public function getCache($name)
    {
        $rows = $this->query('SELECT `value` FROM `' . DB_PREFIX . "tavarov_pay_cache` WHERE `name` = '" . $this->escape($name) . "'");

        return is_array($rows) && $rows ? $rows[0]['value'] : '';
    }

    public function setCache($name, $value)
    {
        $this->query('REPLACE INTO `' . DB_PREFIX . "tavarov_pay_cache` SET `name` = '" . $this->escape($name) . "', `value` = '" . $this->escape($value) . "'");
    }

    public function log($msg)
    {
        $this->g('log')->write('Tavarov Pay: ' . $msg);
    }

    public function install()
    {
        $this->query('CREATE TABLE IF NOT EXISTS `' . DB_PREFIX . 'tavarov_pay_cache` (`name` varchar(64) NOT NULL, `value` text NOT NULL, PRIMARY KEY (`name`)) DEFAULT CHARSET=utf8mb4');
        $this->core()->install();
    }

    /** 'address' or 'key'. A shop from version 1.0 has a key and stays on it until the owner chooses the address. */
    private function mode()
    {
        $mode = (string) $this->conf('connect_with');

        return $mode !== '' ? $mode : (TavarovPayCore::keyLooksValid((string) $this->conf('key')) ? 'key' : 'address');
    }

    public function core()
    {
        if (!$this->core) {
            $site = defined('HTTP_CATALOG') ? HTTP_CATALOG : HTTP_SERVER;
            $this->core = new TavarovPayCore(array(
                'connect_with' => $this->mode(),
                'evm_address' => (string) $this->conf('evm'),
                'api_key' => (string) $this->conf('key'),
                'webhook_secret' => (string) $this->conf('secret'),
                'networks' => (array) $this->conf('networks'),
                'coins' => (array) $this->conf('coins'),
                'solana_address' => (string) $this->conf('solana'),
                'aptos_address' => (string) $this->conf('aptos'),
                'expires' => (int) $this->conf('expires') ?: 60,
                'platform' => 'oc',
                'site_url' => preg_replace('#^https?:#', 'https:', $site),
                'shop_name' => html_entity_decode((string) $this->g('config')->get('config_name'), ENT_QUOTES, 'UTF-8'),
                'agent' => 'TavarovPay-OpenCart/' . self::VERSION . ' (' . VERSION . ')',
            ), $this);
        }

        return $this->core;
    }

    /* ---------- checkout ---------- */

    public function route($method)
    {
        return $this->v4 ? 'extension/tavarov_pay/payment/tavarov_pay.' . $method : 'extension/payment/tavarov_pay/' . $method;
    }

    public function link($route, $args = '')
    {
        $url = str_replace('&amp;', '&', $this->g('url')->link($route, $args, true));

        return $url;
    }

    private function lang()
    {
        return $this->v4 ? 'language=' . $this->g('config')->get('config_language') : '';
    }

    public function available($currency)
    {
        return $this->core()->choices() && $this->core()->rate($currency) > 0;
    }

    /** Data for the form with the coin and the network. */
    public function form($currency, $coin = '', $network = '')
    {
        $choices = $this->core()->choices();
        if (!$choices) {
            return array('coins' => array());
        }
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
                    $networks[$k] = array('id' => $k, 'label' => $label, 'off' => !in_array($k, $choices[$coin], true));
                }
            }
        }
        $rate = $this->core()->rate($currency);

        return array(
            'choices' => json_encode($choices),
            'coins' => array_keys($choices),
            'networks' => array_values($networks),
            'coin' => $coin,
            'network' => $network,
            'rate_note' => $currency === 'USD' || $rate <= 0 ? '' : sprintf($this->g('language')->get('text_rate'), $currency, TavarovPayCore::number($rate)),
            'test' => $this->core()->isTest(),
            'confirm' => $this->link($this->route('confirm'), $this->lang()),
        );
    }

    /** Key of the link to an order. Customers must not be able to open each other's orders. */
    public function token($order_id, $salt = null)
    {
        return substr(hash_hmac('sha256', 'order|' . (int) $order_id, 'tavarov|' . ($salt === null ? $this->salt() : $salt)), 0, 40);
    }

    /** A random secret of this shop, made once. */
    private function salt()
    {
        $salt = $this->getCache('salt');
        if ($salt === '') {
            $bytes = function_exists('random_bytes') ? random_bytes(20) : openssl_random_pseudo_bytes(20);
            // Two customers may come here at once: the first one wins, both read the same.
            $this->query('INSERT IGNORE INTO `' . DB_PREFIX . "tavarov_pay_cache` SET `name` = 'salt', `value` = '" . bin2hex($bytes) . "'");
            $salt = $this->getCache('salt');
        }

        return $salt;
    }

    public function resultArgs($order_id)
    {
        return ltrim($this->lang() . '&order_id=' . (int) $order_id . '&key=' . $this->token($order_id), '&');
    }

    private function orders()
    {
        $this->g('load')->model('checkout/order');

        return $this->g('model_checkout_order');
    }

    public function order($order_id)
    {
        $o = $this->orders()->getOrder((int) $order_id);

        return $o ? $o : null;
    }

    /** What the customer owes, in the currency of the order. */
    private function due($o)
    {
        return (float) $this->g('currency')->format($o['total'], $o['currency_code'], $o['currency_value'], false);
    }

    public function isPaid($o)
    {
        foreach ($this->core()->invoices((string) $o['order_id']) as $row) {
            if ($row['status'] === 'paid') {
                return true;
            }
        }
        // Not config_processing_status: by default it contains "Pending", which is not paid.
        $paid = array_map('intval', (array) $this->g('config')->get('config_complete_status'));
        $paid[] = $this->paidStatus();

        return in_array((int) $o['order_status_id'], $paid, true);
    }

    /**
     * Payment page for an order.
     *
     * @return array redirect or error
     */
    public function start($o, $network, $coin)
    {
        $l = $this->g('language');
        $result = $this->link($this->route('result'), $this->resultArgs($o['order_id']));
        if ($this->isPaid($o)) {
            return array('redirect' => $result);
        }
        $r = $this->core()->start((string) $o['order_id'], $this->due($o), $o['currency_code'], array(
            'network' => (string) $network,
            'coin' => (string) $coin,
            'description' => sprintf($l->get('text_order'), $o['order_id']),
            'return_url' => $result,
            'lang' => $this->v4 ? $this->g('config')->get('config_language') : (isset($this->g('session')->data['language']) ? $this->g('session')->data['language'] : $this->g('config')->get('config_language')),
        ));
        if (isset($r['url'])) {
            return array('redirect' => $r['url']);
        }
        if (isset($r['paid'])) {
            return array('redirect' => $result); // Already paid: the result page completes the order.
        }

        return array('error' => $l->get(in_array($r['error'], array('choice', 'check', 'review'), true) ? 'error_' . $r['error'] : 'error_start'));
    }

    /**
     * Ask the API about the order's invoices and bring the order in line.
     *
     * @return string paid, error, review or waiting
     */
    public function refresh($order_id)
    {
        $core = $this->core();
        $ref = (string) (int) $order_id;
        $l = $this->g('language');
        if (!$core->invoices($ref)) {
            return 'waiting';
        }
        if (!$core->lock($ref)) {
            return 'error';
        }
        try {
            $o = $this->order($order_id);
            if (!$o) {
                return 'error';
            }
            $done = $this->isPaid($o);
            $s = $core->sync($ref, TavarovPayCore::total($this->due($o), $o['currency_code']));
            if ($s['paid'] && $s['paid']['row']['status'] !== 'paid') {
                if ($done) {
                    $s['extra'][] = $s['paid'];
                } else {
                    $this->complete($o, $s['paid']);
                    $done = true;
                }
            }
            foreach ($s['extra'] as $x) {
                $core->mark($x['row']['invoice'], 'extra');
                $this->note($order_id, sprintf($l->get('note_extra'), $x['row']['amount'], $x['row']['coin'], $x['row']['invoice']));
            }
            foreach ($s['wrong'] as $x) {
                $core->mark($x['row']['invoice'], $x['inv']['status']);
                $this->note($order_id, sprintf($l->get('note_wrong'), $x['row']['invoice']));
            }
            if ($done) {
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

    private function history($order_id, $status, $comment, $notify)
    {
        $m = $this->orders();
        if ($this->v4) {
            $m->addHistory((int) $order_id, (int) $status, $comment, $notify);
        } else {
            $m->addOrderHistory((int) $order_id, (int) $status, $comment, $notify);
        }
    }

    private function complete($o, array $item)
    {
        $tx = TavarovPayCore::tx($item);
        // Marked first: if a mail server fails half way, the order must not be completed twice.
        $this->core()->mark($item['row']['invoice'], 'paid');
        $this->history($o['order_id'], $this->paidStatus(), sprintf($this->g('language')->get('note_paid'), $item['row']['amount'], $item['row']['coin'],
            TavarovPayCore::label($item['row']['network']), TavarovPayCore::explorer($item['row']['network'], $tx)), true);
        if ($this->v4 && $tx !== '') {
            $this->orders()->editTransactionId((int) $o['order_id'], $tx);
        }
    }

    public function paidStatus()
    {
        $id = (int) $this->conf('order_status_id');
        if (!$id) {
            $list = array_map('intval', (array) $this->g('config')->get('config_processing_status'));
            $id = in_array(2, $list, true) ? 2 : (int) reset($list); // 2 is "Processing" in a standard shop.
        }

        return $id;
    }

    /** A note in the order history. An order without a status is made visible to the shop. */
    private function note($order_id, $text)
    {
        $o = $this->order($order_id);
        $this->history($order_id, (int) $o['order_status_id'] ?: (int) $this->g('config')->get('config_order_status_id'), $text, false);
    }

    /* ---------- pages ---------- */

    /**
     * The customer comes back from the payment page. The session cookie may not
     * come with this first request (SameSite), and OpenCart would replace it with
     * an empty one, losing the cart. So the page first reloads itself.
     */
    public function returnedWithoutSession()
    {
        $name = $this->g('config')->get('session_name');
        if (isset($this->g('request')->cookie[$name]) || isset($this->g('request')->get['r'])) {
            return '';
        }
        if (!headers_sent()) {
            header_remove('Set-Cookie');
        }
        $url = $this->link($this->route('result'), $this->resultArgs($this->g('request')->get['order_id']) . '&r=1');

        return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="1;url=' . htmlspecialchars($url, ENT_QUOTES, 'UTF-8') . '"></head><body><script>location.replace(' . json_encode($url, JSON_HEX_TAG | JSON_HEX_AMP) . ');</script></body></html>';
    }

    /** @return int order id from the link, 0 when the key is wrong */
    public function orderFromLink()
    {
        $get = $this->g('request')->get;
        $id = isset($get['order_id']) && is_scalar($get['order_id']) ? (int) $get['order_id'] : 0;
        if (!$id || !isset($get['key']) || !is_string($get['key'])) {
            return 0;
        }
        $old = (string) $this->conf('key'); // Links made by version 1.0 depend on the API key.

        return hash_equals($this->token($id), $get['key']) || $old !== '' && hash_equals($this->token($id, $old), $get['key']) ? $id : 0;
    }

    /** @return array [http code, body] */
    public function webhook()
    {
        $raw = file_get_contents('php://input', false, null, 0, TavarovPayCore::WEBHOOK_MAX + 1);
        list($code, $id) = $this->core()->webhook($raw, isset($_SERVER['HTTP_TAVAROV_SIGNATURE']) ? $_SERVER['HTTP_TAVAROV_SIGNATURE'] : '');
        if ($code !== 200 || $id === '') {
            return array($code, array('ok' => $code === 200));
        }
        $row = $this->core()->find($id);
        if (!$row) {
            return array(200, array('ok' => true, 'ignored' => true)); // Another shop on the same key.
        }
        $state = $this->refresh((int) $row['ref']);

        return $state === 'error' ? array(503, array('error' => 'not verified, retry later')) : array(200, array('ok' => true, 'state' => $state));
    }

    /* ---------- admin ---------- */

    /** @return array errors, or empty after saving */
    public function save(array $post)
    {
        $l = $this->g('language');
        $errors = array();
        $s = array(self::P . 'connect_with' => isset($post[self::P . 'connect_with']) && $post[self::P . 'connect_with'] === 'key' ? 'key' : 'address');
        foreach (array('key' => 'keyLooksValid', 'secret' => 'secretLooksValid') as $k => $check) {
            $v = isset($post[self::P . $k]) ? trim((string) $post[self::P . $k]) : '';
            if ($v === '') {
                $v = (string) $this->conf($k); // The field is empty when it is not changed.
            } elseif (!TavarovPayCore::$check($v)) {
                $errors[] = $l->get('error_' . $k);
            }
            $s[self::P . $k] = $v;
        }
        foreach (array('evm', 'solana', 'aptos') as $k) {
            $v = isset($post[self::P . $k]) ? trim((string) $post[self::P . $k]) : '';
            if ($v !== '' && !TavarovPayCore::addressLooksValid($k, $v)) {
                $errors[] = $l->get('error_' . $k);
            }
            $s[self::P . $k] = $v;
        }
        $s[self::P . 'networks'] = array_values(array_intersect(array_keys(TavarovPayCore::NETWORKS), isset($post[self::P . 'networks']) ? (array) $post[self::P . 'networks'] : array()));
        $s[self::P . 'coins'] = array_values(array_intersect(TavarovPayCore::COINS, isset($post[self::P . 'coins']) ? (array) $post[self::P . 'coins'] : array()));
        if (!$s[self::P . 'networks'] || !$s[self::P . 'coins'] || ($s[self::P . 'networks'] === array('base') && !in_array('USDC', $s[self::P . 'coins'], true))) {
            $errors[] = $l->get('error_choice');
        }
        $s[self::P . 'expires'] = max(5, min(10080, isset($post[self::P . 'expires']) ? (int) $post[self::P . 'expires'] : 60));
        foreach (array('order_status_id', 'geo_zone_id', 'status', 'sort_order') as $k) {
            $s[self::P . $k] = isset($post[self::P . $k]) ? (int) $post[self::P . $k] : 0;
        }
        if (!$errors) {
            $this->g('load')->model('setting/setting');
            $this->g('model_setting_setting')->editSetting('payment_tavarov_pay', $s);
            foreach ($s as $k => $v) {
                $this->g('config')->set($k, $v);
            }
            $this->core = null; // The new settings.
            $this->core()->connect($this->webhookUrl());
        }

        return $errors;
    }

    private function site()
    {
        return defined('HTTPS_CATALOG') && HTTPS_CATALOG ? HTTPS_CATALOG : HTTP_CATALOG;
    }

    private function webhookUrl()
    {
        return $this->site() . 'index.php?route=' . $this->route('webhook');
    }

    /** What the owner should know about the settings: a list of [alert class, text]. */
    private function notes($status)
    {
        $l = $this->g('language');
        $core = $this->core();
        $to = array_filter(array(
            'BNB Chain, Ethereum, Base, X Layer' => (string) $this->conf('evm'),
            'Solana' => (string) $this->conf('solana'),
            'Aptos' => (string) $this->conf('aptos'),
        ));
        if (!$core->connected()) {
            if ($core->byKey()) {
                return array(array('warning', $l->get('text_no_key')));
            }
            if (!$to) {
                return array(array('info', $l->get('text_paste')));
            }

            return array(array('danger', $l->get('text_not_connected') . ' ' . $l->get('problem_' . ($core->problem() !== '' ? $core->problem() : 'other'))));
        }
        $notes = array();
        if (!$core->byKey()) {
            $text = $l->get('text_connected');
            foreach ($to as $where => $address) {
                $text .= '<br>' . $where . ': <code>' . htmlspecialchars($address, ENT_QUOTES, 'UTF-8') . '</code>';
            }
            $notes[] = array('success', $text);
        }
        if (!$status) {
            $notes[] = array('warning', $l->get('text_switched_off'));
        }
        if ($core->isTest()) {
            $notes[] = array('warning', $l->get('text_test_admin'));
        }
        if (!$core->hasSecret()) {
            $notes[] = array('info', $l->get('text_no_secret'));
        }
        $offers = array();
        foreach ($core->choices() as $coin => $networks) {
            $offers[] = sprintf($l->get('text_offer'), $coin, implode(', ', array_map(array('TavarovPayCore', 'label'), $networks)));
        }
        $notes[] = $offers ? array('info', implode('<br>', $offers)) : array('danger', $l->get('error_choice'));
        $cur = (string) $this->g('config')->get('config_currency');
        if ($cur !== 'USD') {
            $rate = $core->rate($cur);
            $notes[] = $rate > 0 ? array('info', sprintf($l->get('text_rate_admin'), $cur, TavarovPayCore::number($rate))) : array('danger', sprintf($l->get('text_no_rate'), $cur));
        }

        return $notes;
    }

    public function adminData()
    {
        $this->install();
        $has = TavarovPayCore::keyLooksValid((string) $this->conf('key'));
        $fresh = !is_array($this->conf('networks'));
        $status = $fresh ? 1 : (int) $this->conf('status');
        $on = $fresh ? array_keys(TavarovPayCore::NETWORKS) : (array) $this->conf('networks');
        $coins = $fresh ? TavarovPayCore::COINS : (array) $this->conf('coins');
        $networks = array();
        foreach (TavarovPayCore::labels() as $k => $label) {
            $networks[] = array('id' => $k, 'label' => $label, 'on' => in_array($k, $on, true));
        }
        $rows = array();
        foreach ($this->query('SELECT * FROM `' . DB_PREFIX . 'tavarov_pay_invoice` ORDER BY `created` DESC LIMIT 20') as $r) {
            $rows[] = array(
                'order_id' => $r['ref'], 'total' => $r['total'], 'sum' => $r['amount'] . ' ' . $r['coin'] . ($r['test'] ? ' (test)' : ''),
                'network' => TavarovPayCore::label($r['network']), 'status' => $r['status'], 'created' => date('Y-m-d H:i', (int) $r['created']), 'url' => $r['url'],
                'check' => $this->site() . 'index.php?route=' . $this->route('result') . '&order_id=' . (int) $r['ref'] . '&key=' . $this->token($r['ref']) . '&r=1&stay=1',
            );
        }

        return array(
            'mode' => $this->mode(),
            'webhook' => $this->webhookUrl(),
            'networks' => $networks,
            'coins' => array(array('id' => 'USDT', 'on' => in_array('USDT', $coins, true)), array('id' => 'USDC', 'on' => in_array('USDC', $coins, true))),
            'notes' => $this->notes($status),
            'rows' => $rows,
            'has_key' => $has,
            'has_secret' => (string) $this->conf('secret') !== '',
            'evm' => (string) $this->conf('evm'),
            'solana' => (string) $this->conf('solana'),
            'aptos' => (string) $this->conf('aptos'),
            'expires' => (int) $this->conf('expires') ?: 60,
            'order_status_id' => $this->paidStatus(),
            'geo_zone_id' => (int) $this->conf('geo_zone_id'),
            'status' => $status,
            'sort_order' => (int) $this->conf('sort_order'),
        );
    }
}
