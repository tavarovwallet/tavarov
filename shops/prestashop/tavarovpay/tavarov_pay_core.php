<?php
/**
 * Tavarov Pay: invoices, exchange rate and payment checks, shared by the shop modules.
 *
 * The shop gives a small adapter with query(), escape(), prefix(), getCache(),
 * setCache() and log(). Everything about money is decided here, in one place:
 * an order is paid only when the Tavarov Pay API itself says so, for exactly
 * the coin, sum and order total the invoice was created for.
 *
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 */
if (!defined('_PS_VERSION_')) {
    exit;
}
if (!class_exists('TavarovPayCore')) {
    class TavarovPayCore
    {
        const API = 'https://wallet.tavarov.com/api/v1';
        const WEBHOOK_TOLERANCE = 300;
        const WEBHOOK_MAX = 16384;
        const INVOICES_MAX = 12;

        /** How many connections made by wallet address are kept, the newest first. */
        const SHOPS_MAX = 10;

        /** Network key => name in API answers and label. */
        const NETWORKS = array(
            'bnb' => array('bnb', 'BNB Chain'),
            'ethereum' => array('eth', 'Ethereum'),
            'base' => array('base', 'Base'),
            'xlayer' => array('xlayer', 'X Layer'),
            'solana' => array('solana', 'Solana'),
            'aptos' => array('aptos', 'Aptos'),
        );

        const COINS = array('USDT', 'USDC');

        private $s;
        private $shop;

        /**
         * @param array $settings connect_with (address or key), evm_address, solana_address, aptos_address,
         *                        api_key, webhook_secret, networks[], coins[], expires, platform,
         *                        site_url, shop_name, agent
         * @param object $shop adapter
         */
        public function __construct(array $settings, $shop)
        {
            $this->s = $settings + array(
                'connect_with' => 'key', 'evm_address' => '', 'solana_address' => '', 'aptos_address' => '',
                'api_key' => '', 'webhook_secret' => '', 'networks' => array(), 'coins' => array(), 'expires' => 60,
                'platform' => 'shop', 'site_url' => '', 'shop_name' => '', 'agent' => 'TavarovPay',
            );
            $this->shop = $shop;
        }

        /* ---------- settings ---------- */

        public static function keyLooksValid($key)
        {
            return (bool) preg_match('/^tp_(live|test)_[A-Za-z0-9_-]{43}$/D', (string) $key);
        }

        public static function secretLooksValid($v)
        {
            return (bool) preg_match('/^whsec_[A-Za-z0-9_-]{20,}$/D', (string) $v);
        }

        public static function idLooksValid($id)
        {
            return is_string($id) && preg_match('/^0x[0-9a-f]{64}$/D', $id);
        }

        /** Shape only. Typos and contract addresses are caught by the API when the shop connects. */
        public static function addressLooksValid($network, $v)
        {
            if ($network === 'evm') {
                return (bool) preg_match('/^0x[0-9a-fA-F]{40}$/D', (string) $v);
            }
            if ($network === 'solana') {
                return (bool) preg_match('/^[1-9A-HJ-NP-Za-km-z]{32,44}$/D', (string) $v);
            }
            if ($network === 'aptos') {
                return (bool) preg_match('/^0x[0-9a-fA-F]{50,64}$/D', (string) $v);
            }

            return true;
        }

        public function isTest()
        {
            return strpos($this->key(), 'tp_test_') === 0;
        }

        /* ---------- connection ---------- */

        /** Whether the shop uses an API key from the cabinet instead of a wallet address. */
        public function byKey()
        {
            return $this->s['connect_with'] !== 'address';
        }

        /** The shop's addresses in the one form they are compared in: evm, solana, aptos. */
        private function addresses()
        {
            $aptos = strtolower(trim((string) $this->s['aptos_address']));

            return array(
                'evm' => strtolower(trim((string) $this->s['evm_address'])),
                'solana' => trim((string) $this->s['solana_address']),
                // Explorers drop leading zeros; the API returns the full form.
                'aptos' => $aptos === '' ? '' : '0x' . str_pad(substr($aptos, 2), 64, '0', STR_PAD_LEFT),
            );
        }

        /** Connections made by wallet address, the newest first. */
        private function shops()
        {
            $list = json_decode((string) $this->shop->getCache('shops'), true);

            return is_array($list) ? array_values(array_filter($list, 'is_array')) : array();
        }

        /**
         * The connection made for exactly the addresses in the settings: money
         * never goes to an address the owner has already replaced.
         */
        private function connection()
        {
            $to = $this->addresses();
            foreach (implode('', $to) === '' ? array() : $this->shops() as $c) {
                if (isset($c['key'], $c['secret'], $c['webhook'], $c['to']) && $c['to'] === $to) {
                    return $c;
                }
            }

            return null;
        }

        /** The key in use now, '' when the shop is not connected. */
        private function key()
        {
            if ($this->byKey()) {
                return (string) $this->s['api_key'];
            }
            $c = $this->connection();

            return $c ? (string) $c['key'] : '';
        }

        public function connected()
        {
            return self::keyLooksValid($this->key());
        }

        /** Connect the shop for the addresses in the settings, if they are new. problem() then says what went wrong. */
        public function connect($webhook)
        {
            $problem = $this->byKey() ? '' : $this->tryToConnect($webhook);
            $this->shop->setCache('problem', $problem);

            return $problem === '';
        }

        /**
         * @return string '' or no_address, bad_checksum, bad_address, contract_address, bad_solana_address,
         *                bad_aptos_address, and offline when it makes sense to try later
         */
        public function problem()
        {
            return (string) $this->shop->getCache('problem');
        }

        private function tryToConnect($webhook)
        {
            $to = $this->addresses();
            if (implode('', $to) === '') {
                return 'no_address';
            }
            $have = $this->connection();
            if ($have && $have['webhook'] === $webhook) {
                return '';
            }
            $r = $this->api('POST', '/connect', array_filter(array(
                'address' => trim((string) $this->s['evm_address']), // As typed: the capital letters are a checksum.
                'solana_address' => $to['solana'],
                'aptos_address' => $to['aptos'],
                'webhook_url' => $webhook,
                'site' => $this->s['site_url'],
                'app' => self::cleanText(strtolower(str_replace('TavarovPay-', '', $this->s['agent'])), 40),
            )), 20, '');
            if (!$r['ok']) {
                $this->shop->log('Not connected: ' . $r['code'] . ' ' . $r['message']);
                if ($have) {
                    return ''; // Only the webhook address has changed: payments are found without it too.
                }

                return in_array($r['code'], array('bad_checksum', 'bad_address', 'contract_address', 'bad_solana_address', 'bad_aptos_address'), true) ? $r['code'] : 'offline';
            }
            // The answer must be a live key for exactly the addresses that were sent.
            $d = $r['data'] + array('api_key' => '', 'address' => '', 'solana_address' => '', 'aptos_address' => '', 'webhook' => null);
            $secret = is_array($d['webhook']) && isset($d['webhook']['secret']) ? (string) $d['webhook']['secret'] : '';
            if (!self::keyLooksValid($d['api_key']) || strpos($d['api_key'], 'tp_live_') !== 0 || ($secret !== '' && !self::secretLooksValid($secret))
                || $to !== array('evm' => strtolower((string) $d['address']), 'solana' => (string) $d['solana_address'], 'aptos' => (string) $d['aptos_address'])) {
                $this->shop->log('Not connected: unexpected answer');

                return 'offline';
            }
            $this->shop->setCache('shops', json_encode(array_slice(array_merge(
                array(array('key' => $d['api_key'], 'secret' => $secret, 'to' => $to, 'webhook' => $webhook, 'at' => time())),
                $this->shops()
            ), 0, self::SHOPS_MAX)));

            return $this->connection() ? '' : 'offline';
        }

        /** The invoice must pay to the address in the settings. With an API key, the EVM address is known only to the API. */
        private function paysTheShop($inv, $net)
        {
            $to = $this->addresses();
            if ($net === 'solana' || $net === 'aptos') {
                return $to[$net] !== '' && isset($inv[$net . '_address']) && $inv[$net . '_address'] === $to[$net];
            }

            return $this->byKey() || isset($inv['merchant']) && strtolower((string) $inv['merchant']) === $to['evm'];
        }

        /**
         * An invoice can be read only with the key it was created with, so after
         * a change of address or key the earlier ones are tried too.
         */
        private function readInvoice($id)
        {
            $now = $this->key();
            $keys = array($now);
            if (!$this->isTest()) {
                foreach ($this->shops() as $c) {
                    $keys[] = isset($c['key']) ? (string) $c['key'] : '';
                }
                $keys[] = strpos((string) $this->s['api_key'], 'tp_live_') === 0 ? (string) $this->s['api_key'] : '';
            }
            $out = array('ok' => false, 'code' => 'no_key', 'message' => '', 'data' => null, 'mine' => false);
            foreach (array_unique(array_filter($keys)) as $key) {
                $r = $this->api('GET', '/invoices/' . $id, null, 15, $key);
                if ($r['ok'] || !in_array($r['code'], array('not_found', 'bad_key'), true)) {
                    return $r + array('mine' => $key === $now);
                }
                if ($out['code'] !== 'not_found') {
                    $out = $r + $out;
                }
            }

            return $out;
        }

        /**
         * What the customer can choose: coin => list of networks.
         */
        public function choices()
        {
            if (!$this->connected()) {
                return array();
            }
            if ($this->isTest()) {
                return array('USDT' => array('bnb')); // The test network only has test USDT.
            }
            $out = array();
            foreach (array_intersect(self::COINS, (array) $this->s['coins']) as $coin) {
                foreach (array_intersect(array_keys(self::NETWORKS), (array) $this->s['networks']) as $net) {
                    if (($net === 'base' && $coin !== 'USDC') // There is no USDT on Base.
                        || !$this->payable($net)) {
                        continue;
                    }
                    $out[$coin][] = $net;
                }
            }

            return $out;
        }

        /** A network needs an address to pay to. With an API key, all except Solana and Aptos pay to the key's wallet. */
        private function payable($net)
        {
            if ($net === 'solana' || $net === 'aptos') {
                return self::addressLooksValid($net, trim((string) $this->s[$net . '_address']));
            }

            return $this->byKey() || self::addressLooksValid('evm', trim((string) $this->s['evm_address']));
        }

        public static function label($network)
        {
            return isset(self::NETWORKS[$network]) ? self::NETWORKS[$network][1] : $network;
        }

        public static function labels()
        {
            $out = array();
            foreach (self::NETWORKS as $k => $n) {
                $out[$k] = $n[1];
            }

            return $out;
        }

        private function offered($network, $coin)
        {
            $c = $this->choices();

            return is_string($network) && is_string($coin) && isset($c[$coin]) && in_array($network, $c[$coin], true);
        }

        /* ---------- exchange rate ---------- */

        /**
         * US dollars for one unit of a currency; 0 when unknown. The last daily
         * rate is used for up to a day when the API does not answer.
         */
        public function rate($currency)
        {
            if ($currency === 'USD') {
                return 1.0;
            }
            if (!preg_match('/^[A-Z]{3}$/D', (string) $currency) || !$this->connected()) {
                return 0.0;
            }
            $name = 'rate_' . strtolower($currency);
            $kept = json_decode((string) $this->shop->getCache($name), true);
            if (!is_array($kept) || !isset($kept['usd'], $kept['at'], $kept['next'])) {
                $kept = array('usd' => 0, 'at' => 0, 'next' => 0);
            }
            if ($kept['next'] <= time()) {
                $r = $this->api('GET', '/rate/' . $currency, null, 6);
                $usd = $r['ok'] && isset($r['data']['currency'], $r['data']['usd']) && $r['data']['currency'] === $currency
                    && is_numeric($r['data']['usd']) ? (float) $r['data']['usd'] : 0;
                if ($usd > 0 && is_finite($usd)) {
                    $kept = array('usd' => $usd, 'at' => time(), 'next' => time() + 3600);
                } else {
                    $this->shop->log('No rate for ' . $currency . ': ' . $r['code']);
                    $kept['next'] = time() + 120;
                    if ($kept['at'] < time() - 86400) {
                        $kept['usd'] = 0;
                    }
                }
                $this->shop->setCache($name, json_encode($kept));
            }

            return (float) $kept['usd'];
        }

        public static function number($n)
        {
            return rtrim(rtrim(number_format((float) $n, $n < 0.01 ? 8 : 4, '.', ''), '0'), '.');
        }

        private static function decimal($v)
        {
            $s = rtrim(rtrim(number_format((float) $v, 2, '.', ''), '0'), '.');

            return $s === '' ? '0' : $s;
        }

        /** Order total with its currency, to notice that the order was edited. */
        public static function total($total, $currency)
        {
            return self::decimal($total) . ' ' . $currency;
        }

        /** Invoice sum in dollars, '' when it cannot be calculated. Converted sums are rounded up to a cent. */
        public function amount($total, $currency)
        {
            $rate = $this->rate($currency);
            if ($rate <= 0) {
                return '';
            }
            $usd = $currency === 'USD' ? round((float) $total, 2) : ceil(round((float) $total * $rate * 100, 4)) / 100;

            return $usd > 0 ? self::decimal($usd) : '';
        }

        /* ---------- invoices ---------- */

        private function table()
        {
            return '`' . $this->shop->prefix() . 'tavarov_pay_invoice`';
        }

        public function install()
        {
            return $this->shop->query('CREATE TABLE IF NOT EXISTS ' . $this->table() . ' (
                `invoice` char(66) NOT NULL,
                `ref` varchar(64) NOT NULL,
                `attempt` int NOT NULL DEFAULT 0,
                `total` varchar(40) NOT NULL,
                `coin` varchar(8) NOT NULL,
                `network` varchar(16) NOT NULL,
                `amount` varchar(40) NOT NULL,
                `url` text NOT NULL,
                `test` tinyint NOT NULL DEFAULT 0,
                `status` varchar(20) NOT NULL DEFAULT \'\',
                `created` int NOT NULL,
                PRIMARY KEY (`invoice`), KEY `ref` (`ref`)
            ) DEFAULT CHARSET=utf8mb4');
        }

        private function q($v)
        {
            return "'" . $this->shop->escape((string) $v) . "'";
        }

        /** All invoices of an order, newest first. */
        public function invoices($ref)
        {
            $rows = $this->shop->query('SELECT * FROM ' . $this->table() . ' WHERE `ref` = ' . $this->q($ref)
                . ' ORDER BY `attempt` DESC, `created` DESC');

            return is_array($rows) ? $rows : array();
        }

        public function find($invoice)
        {
            if (!self::idLooksValid($invoice)) {
                return null;
            }
            $rows = $this->shop->query('SELECT * FROM ' . $this->table() . ' WHERE `invoice` = ' . $this->q($invoice));

            return is_array($rows) && $rows ? $rows[0] : null;
        }

        /** Remember what was already done about an invoice: paid, extra, underpaid, wrong_currency. */
        public function mark($invoice, $status)
        {
            $this->shop->query('UPDATE ' . $this->table() . ' SET `status` = ' . $this->q($status)
                . ' WHERE `invoice` = ' . $this->q($invoice));
        }

        /** One worker at a time per order: the webhook and the customer often arrive together. */
        public function lock($ref)
        {
            $r = $this->shop->query('SELECT GET_LOCK(' . $this->q($this->lockName($ref)) . ', 15) AS l');

            return is_array($r) && isset($r[0]['l']) && (int) $r[0]['l'] === 1;
        }

        public function unlock($ref)
        {
            $this->shop->query('SELECT RELEASE_LOCK(' . $this->q($this->lockName($ref)) . ') AS l');
        }

        private function lockName($ref)
        {
            return 'tp_' . substr(md5($this->s['site_url'] . '|' . $this->shop->prefix() . '|' . $ref), 0, 24);
        }

        /**
         * Ask the API about every invoice of the order.
         *
         * @return array paid: invoice that pays the current total (row + api) or null;
         *               extra: other paid invoices the shop was not told about yet;
         *               wrong: underpaid or wrong coin, not told yet; error: something was not checked;
         *               got: API answers by id; mine: ids created with the key in use now
         */
        public function sync($ref, $total)
        {
            $out = array('paid' => null, 'extra' => array(), 'wrong' => array(), 'error' => '', 'got' => array(), 'mine' => array());
            foreach (array_slice($this->invoices($ref), 0, self::INVOICES_MAX) as $row) {
                if ((bool) $row['test'] !== $this->isTest()) {
                    continue; // Created with the other kind of key.
                }
                $r = $this->readInvoice($row['invoice']);
                if (!$r['ok']) {
                    if ($r['code'] !== 'not_found') {
                        $out['error'] = $r['code'];
                    }
                    continue;
                }
                $inv = $r['data'];
                if (!isset($inv['id'], $inv['status']) || $inv['id'] !== $row['invoice'] || !empty($inv['stale'])) {
                    $out['error'] = 'unverified';
                    continue;
                }
                $out['got'][$row['invoice']] = $inv;
                if ($r['mine']) {
                    $out['mine'][$row['invoice']] = true;
                }
                $item = array('row' => $row, 'inv' => $inv);
                if ($inv['status'] === 'paid') {
                    $good = !$this->isTest() && isset($inv['livemode']) && $inv['livemode'] === true
                        && isset($inv['amount'], $inv['currency'])
                        && self::sameAmount($inv['amount'], $row['amount'])
                        && $inv['currency'] === $row['coin'] && $row['total'] === $total;
                    if ($good && (!$out['paid'] || $row['status'] === 'paid')) {
                        if ($out['paid'] && $out['paid']['row']['status'] === '') {
                            $out['extra'][] = $out['paid'];
                        }
                        $out['paid'] = $item;
                    } elseif ($row['status'] !== 'paid' && $row['status'] !== 'extra') {
                        $out['extra'][] = $item;
                    }
                } elseif (in_array($inv['status'], array('underpaid', 'wrong_currency'), true) && $row['status'] !== $inv['status']) {
                    $out['wrong'][] = $item;
                }
            }

            return $out;
        }

        /**
         * Payment page for an order.
         *
         * @param string $ref   order or cart number, unique in this shop
         * @param float  $sum   total
         * @param string $currency store currency code
         * @param array  $o     network, coin, description, return_url, lang, metadata
         * @return array url | paid | error (choice, check, review, rate, api)
         */
        public function start($ref, $sum, $currency, array $o)
        {
            $net = isset($o['network']) ? $o['network'] : '';
            $coin = isset($o['coin']) ? $o['coin'] : '';
            if (!$this->offered($net, $coin)) {
                return array('error' => 'choice');
            }
            $total = self::total($sum, $currency);
            // The customer may have paid an earlier link. Look before asking for money again.
            $s = $this->sync($ref, $total);
            if ($s['paid']) {
                return array('paid' => $s['paid']);
            }
            if ($s['error']) {
                return array('error' => 'check');
            }
            $rows = $this->invoices($ref);
            foreach ($s['got'] as $inv) {
                if ($inv['status'] === 'paid') {
                    return array('error' => 'review');
                }
            }
            foreach ($rows as $row) {
                $inv = isset($s['got'][$row['invoice']]) ? $s['got'][$row['invoice']] : null;
                if ($inv && $inv['status'] === 'pending' && isset($inv['expires_at']) && (int) $inv['expires_at'] > time() + 120
                    && $row['total'] === $total && $row['coin'] === $coin && $row['network'] === $net
                    && isset($s['mine'][$row['invoice']]) && ($this->isTest() || $this->paysTheShop($inv, $net))) {
                    return array('url' => $row['url'], 'invoice' => $row['invoice']);
                }
            }
            $amount = $this->amount($sum, $currency);
            if ($amount === '') {
                return array('error' => 'rate');
            }
            $attempt = $rows ? (int) $rows[0]['attempt'] + 1 : 0;
            $r = null;
            for ($i = 0; $i < 5; ++$i, ++$attempt) {
                $r = $this->api('POST', '/invoices', $this->body($ref, $attempt, $amount, $coin, $net, $o));
                if ($r['ok'] || !in_array($r['code'], array('order_exists', 'order_paid'), true)) {
                    break;
                }
            }
            if (!$r['ok'] || !$this->saneInvoice($r['data'], $amount, $coin, $net)) {
                $this->shop->log('Invoice not created for ' . $ref . ': ' . ($r['ok'] ? 'unexpected answer' : $r['code'] . ' ' . $r['message']));

                return array('error' => 'api');
            }
            $id = $r['data']['id'];
            if (!$this->find($id)) {
                $this->shop->query('INSERT INTO ' . $this->table() . ' (`invoice`,`ref`,`attempt`,`total`,`coin`,`network`,`amount`,`url`,`test`,`status`,`created`) VALUES ('
                    . implode(',', array($this->q($id), $this->q($ref), (int) $attempt, $this->q($total), $this->q($coin), $this->q($net),
                        $this->q($amount), $this->q($r['data']['payment_url']), $this->isTest() ? 1 : 0, "''", time())) . ')');
            }
            // Never send a customer to a payment the shop could not recognise later.
            if (!$this->find($id)) {
                $this->shop->log('Invoice ' . $id . ' was not saved');

                return array('error' => 'api');
            }

            return array('url' => $r['data']['payment_url'], 'invoice' => $id, 'new' => true, 'amount' => $amount);
        }

        private function body($ref, $attempt, $amount, $coin, $net, array $o)
        {
            $b = array(
                'amount' => $amount,
                'currency' => $coin,
                'network' => $net,
                'order_id' => $this->s['platform'] . $ref . '-' . substr(md5($this->s['site_url']), 0, 8) . ($attempt ? '-' . $attempt : ''),
                'description' => self::cleanText(isset($o['description']) ? $o['description'] : '', 64),
                'expires_in' => max(5, min(10080, (int) $this->s['expires'])) * 60,
                'metadata' => array('ref' => (string) $ref, 'site' => self::cleanText((string) parse_url($this->s['site_url'], PHP_URL_HOST), 200)),
            );
            $name = self::cleanText($this->s['shop_name'], 48);
            if ($name !== '') {
                $b['shop_name'] = $name;
            }
            if (isset($o['return_url']) && strpos($o['return_url'], 'https://') === 0) {
                $b['success_url'] = $o['return_url'];
            }
            $lang = isset($o['lang']) ? strtolower(substr((string) $o['lang'], 0, 2)) : '';
            if (in_array($lang, array('ru', 'en', 'es', 'tr', 'pt'), true)) {
                $b['lang'] = $lang;
            }
            if ($net === 'solana' || $net === 'aptos') {
                $to = $this->addresses();
                $b[$net . '_address'] = $to[$net];
            }

            return $b;
        }

        private function saneInvoice($inv, $amount, $coin, $net)
        {
            return is_array($inv) && isset($inv['id'], $inv['payment_url'], $inv['amount'], $inv['currency'])
                && self::idLooksValid($inv['id'])
                && strpos((string) $inv['payment_url'], 'https://wallet.tavarov.com/') === 0
                && self::sameAmount($inv['amount'], $amount) && $inv['currency'] === $coin
                && ($this->isTest() || (isset($inv['network']) && $inv['network'] === self::NETWORKS[$net][0] && $this->paysTheShop($inv, $net)));
        }

        /* ---------- webhook ---------- */

        /**
         * The webhook only says WHICH invoice to look at. Whether it is paid, sync() asks the API.
         *
         * @return array [http code, invoice id or '']
         */
        public function webhook($raw, $signature)
        {
            if (!is_string($raw) || strlen($raw) > self::WEBHOOK_MAX) {
                return array(413, '');
            }
            $secrets = $this->secrets();
            if ($secrets && !$this->signed($raw, $signature, $secrets)) {
                return array(401, '');
            }
            $e = json_decode($raw, true);
            if (!is_array($e) || !isset($e['type'])) {
                return array(400, '');
            }
            $id = isset($e['data']['id']) ? $e['data']['id'] : '';

            return array(200, $e['type'] === 'invoice.paid' && self::idLooksValid($id) ? $id : '');
        }

        /** Whether this shop has a secret for signed webhooks. */
        public function hasSecret()
        {
            $c = $this->byKey() ? null : $this->connection();

            return $this->byKey() ? (string) $this->s['webhook_secret'] !== '' : $c && $c['secret'] !== '';
        }

        /** Secrets a webhook may be signed with. None: accept it unsigned, the body only says which invoice to ask about. */
        private function secrets()
        {
            $own = (string) $this->s['webhook_secret'];
            if ($this->byKey() && $own === '') {
                return array();
            }
            $all = array($own);
            foreach ($this->shops() as $c) {
                $all[] = isset($c['secret']) ? (string) $c['secret'] : '';
            }

            return array_values(array_filter($all));
        }

        private function signed($raw, $header, array $secrets)
        {
            if (!is_string($header) || !preg_match('/^t=(\d{9,11}),v1=([0-9a-f]{64})$/D', trim($header), $m)
                || abs(time() - (int) $m[1]) > self::WEBHOOK_TOLERANCE) {
                return false;
            }
            foreach ($secrets as $secret) {
                if (hash_equals(hash_hmac('sha256', $m[1] . '.' . $raw, $secret), $m[2])) {
                    return true;
                }
            }

            return false;
        }

        /* ---------- helpers ---------- */

        public static function explorer($network, $tx)
        {
            $tx = (string) $tx;
            if ($network === 'solana') {
                return preg_match('/^[1-9A-HJ-NP-Za-km-z]{64,90}$/D', $tx) ? 'https://solscan.io/tx/' . $tx : '';
            }
            if (!preg_match('/^0x[0-9a-fA-F]{64}$/D', $tx)) {
                return '';
            }
            $hosts = array(
                'bnb' => 'https://bscscan.com/tx/',
                'ethereum' => 'https://etherscan.io/tx/',
                'base' => 'https://basescan.org/tx/',
                'xlayer' => 'https://web3.okx.com/explorer/x-layer/tx/',
                'aptos' => 'https://explorer.aptoslabs.com/txn/',
            );

            return isset($hosts[$network]) ? $hosts[$network] . strtolower($tx) . ($network === 'aptos' ? '?network=mainnet' : '') : '';
        }

        /** Transaction id from an API invoice, only if it looks like one of that network. */
        public static function tx(array $item)
        {
            $tx = isset($item['inv']['payment']['tx']) && is_string($item['inv']['payment']['tx']) ? $item['inv']['payment']['tx'] : '';

            return self::explorer($item['row']['network'], $tx) !== '' ? $tx : '';
        }

        public static function sameAmount($a, $b)
        {
            $x = self::micros($a);

            return $x !== null && $x === self::micros($b);
        }

        private static function micros($v)
        {
            if (!is_scalar($v) || !preg_match('/^(\d{1,15})(?:\.(\d{1,18}))?$/D', trim((string) $v), $m)) {
                return null;
            }
            $f = isset($m[2]) ? rtrim($m[2], '0') : '';

            return strlen($f) > 6 ? null : ltrim($m[1], '0') . '.' . str_pad($f, 6, '0');
        }

        public static function cleanText($s, $max)
        {
            $s = preg_replace('/[\x{0000}-\x{001F}\x{007F}-\x{009F}\x{2028}\x{2029}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]+/u', ' ', (string) $s);
            $s = trim((string) preg_replace('/\s+/u', ' ', (string) $s));

            return function_exists('mb_substr') ? mb_substr($s, 0, $max, 'UTF-8') : substr($s, 0, $max);
        }

        /** @param string|null $key null: the key in use now, '': the request needs none */
        private function api($method, $path, $body = null, $timeout = 15, $key = null)
        {
            $base = defined('TAVAROV_PAY_API_BASE') ? TAVAROV_PAY_API_BASE : self::API;
            $key = $key === null ? $this->key() : $key;
            $headers = array(
                'Content-Type: application/json',
                'Accept: application/json',
                'User-Agent: ' . self::cleanText($this->s['agent'] . '; ' . $this->s['site_url'], 200),
            );
            if ($key !== '') {
                $headers[] = 'Authorization: Bearer ' . $key;
            }
            $ch = curl_init($base . $path);
            curl_setopt_array($ch, array(
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_HTTPHEADER => $headers,
            ));
            if ($body !== null) {
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
            }
            $raw = curl_exec($ch);
            $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $err = curl_error($ch);
            $data = is_string($raw) ? json_decode($raw, true) : null;
            if ($code >= 200 && $code < 300 && is_array($data)) {
                return array('ok' => true, 'code' => '', 'message' => '', 'data' => $data);
            }
            $e = is_array($data) && isset($data['error']) && is_array($data['error']) ? $data['error'] : array();

            return array(
                'ok' => false,
                'code' => isset($e['code']) ? (string) $e['code'] : 'http_' . $code,
                'message' => isset($e['message']) ? (string) $e['message'] : $err,
                'data' => null,
            );
        }
    }
}
