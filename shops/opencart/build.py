"""Собирает расширение для OpenCart 4 и 3 из общих файлов: python3 build.py → dist/."""
import json, os, re, shutil, zipfile
H = os.path.dirname(os.path.abspath(__file__)); S = H+'/src/'; D = H+'/dist/'
rd = lambda p: open(p, encoding='utf8').read()
HEAD = "<?php\n/**\n * @author    Tavarov\n * @copyright 2026 Tavarov\n * @license   https://opensource.org/licenses/MIT MIT License\n */\n"
JS = rd(H+'/../core/checkout.js')
VERSION = re.search(r"const VERSION = '([\d.]+)'", rd(S+'tavarov_pay_opencart.php')).group(1)

def catalog(v4):
    lib = "DIR_EXTENSION . 'tavarov_pay/system/library/tavarov_pay_opencart.php'" if v4 else "DIR_SYSTEM . 'library/tavarov_pay/tavarov_pay_opencart.php'"
    view = 'extension/tavarov_pay/payment/' if v4 else 'extension/payment/'
    lang = 'extension/tavarov_pay/payment/tavarov_pay' if v4 else 'extension/payment/tavarov_pay'
    t = ': void' if v4 else ''
    cls = ("namespace Opencart\\Catalog\\Controller\\Extension\\TavarovPay\\Payment;\n\nclass TavarovPay extends \\Opencart\\System\\Engine\\Controller" if v4 else "class ControllerExtensionPaymentTavarovPay extends Controller")
    code = 'tavarov_pay.tavarov_pay' if v4 else 'tavarov_pay'
    base = '\\' if v4 else ''
    args = "'language=' . $this->config->get('config_language')" if v4 else "''"
    return HEAD + cls + f"""
{{
    private $tp;

    private function tp()
    {{
        if (!$this->tp) {{
            require_once {lib};
            $this->tp = new {base}TavarovPayOpencart($this->registry, {str(v4).lower()});
            $this->load->language('{lang}');
        }}

        return $this->tp;
    }}

    /** The last checkout step: choose the coin and the network. */
    public function index(){': string' if v4 else ''}
    {{
        $currency = $this->session->data['currency'];
        $data = $this->tp()->form($currency);

        return $this->load->view('{view}tavarov_pay', $data + $this->texts());
    }}

    private function texts(){': array' if v4 else ''}
    {{
        $out = array();
        foreach (array('text_wallets', 'text_choose', 'text_test', 'entry_coin', 'entry_network', 'button_pay', 'error_start') as $k) {{
            $out[$k] = $this->language->get($k);
        }}

        return $out;
    }}

    public function confirm(){t}
    {{
        $tp = $this->tp();
        $json = array();
        $post = $this->request->post;
        $network = isset($post['tavarov_pay_network']) && is_string($post['tavarov_pay_network']) ? $post['tavarov_pay_network'] : '';
        $coin = isset($post['tavarov_pay_coin']) && is_string($post['tavarov_pay_coin']) ? $post['tavarov_pay_coin'] : '';
        $order = null;
        if (isset($this->request->get['order_id'])) {{ // From the result page: the same order, another network.
            $id = $tp->orderFromLink();
            $order = $id ? $tp->order($id) : null;
        }} elseif (isset($this->session->data['order_id'], $this->session->data['payment_method']['code']) && $this->session->data['payment_method']['code'] === '{code}') {{
            $order = $tp->order($this->session->data['order_id']);
        }}
        $json = $order ? $tp->start($order, $network, $coin) : array('error' => $this->language->get('error_order'));
        $this->response->addHeader('Content-Type: application/json');
        $this->response->setOutput(json_encode($json));
    }}

    /** The customer comes back from the payment page. */
    public function result(){t}
    {{
        $tp = $this->tp();
        $id = $tp->orderFromLink();
        if (!$id) {{
            $this->response->redirect($tp->link('common/home', {args}));

            return;
        }}
        $reload = $tp->returnedWithoutSession();
        if ($reload !== '') {{
            $this->response->setOutput($reload);

            return;
        }}
        $state = $tp->refresh($id);
        $order = $tp->order($id);
        if ($state === 'paid' && !isset($this->request->get['stay'])) {{
            $this->response->redirect($tp->link('checkout/success', {args}));

            return;
        }}
        $this->document->setTitle($this->language->get('heading_result'));
        $data = $this->texts();
        $rows = $tp->core()->invoices((string) $id);
        if ($state === 'waiting' && $order) {{
            $data = $tp->form($order['currency_code'], $rows ? $rows[0]['coin'] : '', $rows ? $rows[0]['network'] : '') + $data;
            $data['confirm'] = $tp->link($tp->route('confirm'), $tp->resultArgs($id));
        }}
        $data['heading_title'] = $this->language->get('heading_result');
        $data['order_text'] = sprintf($this->language->get('text_order'), $id);
        $data['state_text'] = $this->language->get('state_' . $state);
        $data['waiting'] = $state === 'waiting';
        $data['text_again'] = $this->language->get('text_again');
        $data['button_refresh'] = $this->language->get('button_refresh');
        $data['refresh'] = $tp->link($tp->route('result'), $tp->resultArgs($id));
        $data['form'] = !empty($data['coins']) ? $this->load->view('{view}tavarov_pay', $data) : '';
        $data['header'] = $this->load->controller('common/header');
        $data['footer'] = $this->load->controller('common/footer');
        $this->response->setOutput($this->load->view('{view}tavarov_pay_result', $data));
    }}

    /** Tavarov Pay tells the shop that an invoice was paid. The shop then asks the API itself. */
    public function webhook(){t}
    {{
        list($code, $body) = $this->tp()->webhook();
        http_response_code($code);
        $this->response->addHeader('Content-Type: application/json');
        $this->response->addHeader('Cache-Control: no-store');
        $this->response->setOutput(json_encode($body));
    }}
}}
"""

def model(v4):
    lib = "DIR_EXTENSION . 'tavarov_pay/system/library/tavarov_pay_opencart.php'" if v4 else "DIR_SYSTEM . 'library/tavarov_pay/tavarov_pay_opencart.php'"
    lang = 'extension/tavarov_pay/payment/tavarov_pay' if v4 else 'extension/payment/tavarov_pay'
    cls = ("namespace Opencart\\Catalog\\Model\\Extension\\TavarovPay\\Payment;\n\nclass TavarovPay extends \\Opencart\\System\\Engine\\Model" if v4 else "class ModelExtensionPaymentTavarovPay extends Model")
    sig = "getMethods(array $address = []): array" if v4 else "getMethod($address, $total)"
    b = '\\' if v4 else ''
    sub = "method_exists($this->cart, 'hasSubscription') && $this->cart->hasSubscription()" if v4 else "method_exists($this->cart, 'hasRecurringProducts') && $this->cart->hasRecurringProducts()"
    ret = """array(
            'code' => 'tavarov_pay',
            'name' => $title,
            'option' => array('tavarov_pay' => array('code' => 'tavarov_pay.tavarov_pay', 'name' => $title)),
            'sort_order' => (int) $this->config->get('payment_tavarov_pay_sort_order'),
        )""" if v4 else """array(
            'code' => 'tavarov_pay',
            'title' => $title,
            'terms' => '',
            'sort_order' => (int) $this->config->get('payment_tavarov_pay_sort_order'),
        )"""
    return HEAD + cls + f"""
{{
    public function {sig}
    {{
        require_once {lib};
        $this->load->language('{lang}');
        $tp = new {b}TavarovPayOpencart($this->registry, {str(v4).lower()});
        $zone = (int) $this->config->get('payment_tavarov_pay_geo_zone_id');
        if ({sub}
            || ($zone && !$this->inZone($zone, $address))
            || !$tp->available($this->session->data['currency'])) {{
            return array();
        }}
        $title = $this->language->get('text_title') . ($tp->core()->isTest() ? ' [TEST]' : '');

        return {ret};
    }}

    private function inZone($zone, $address)
    {{
        if (!isset($address['country_id'])) {{
            return {"!$this->config->get('config_checkout_payment_address')" if v4 else "false"};
        }}
        $q = $this->db->query("SELECT * FROM `" . DB_PREFIX . "zone_to_geo_zone` WHERE `geo_zone_id` = '" . (int) $zone . "' AND `country_id` = '" . (int) $address['country_id'] . "' AND (`zone_id` = '" . (int) $address['zone_id'] . "' OR `zone_id` = '0')");

        return (bool) $q->num_rows;
    }}
}}
"""

def admin(v4):
    lib = "DIR_EXTENSION . 'tavarov_pay/system/library/tavarov_pay_opencart.php'" if v4 else "DIR_SYSTEM . 'library/tavarov_pay/tavarov_pay_opencart.php'"
    r = 'extension/tavarov_pay/payment/tavarov_pay' if v4 else 'extension/payment/tavarov_pay'
    cls = ("namespace Opencart\\Admin\\Controller\\Extension\\TavarovPay\\Payment;\n\nclass TavarovPay extends \\Opencart\\System\\Engine\\Controller" if v4 else "class ControllerExtensionPaymentTavarovPay extends Controller")
    t = ': void' if v4 else ''; b = '\\' if v4 else ''
    head = "" if v4 else """
        if ($this->request->server['REQUEST_METHOD'] === 'POST') {
            $errors = $this->store($tp);
            if (!$errors) {
                $this->session->data['success'] = $this->language->get('text_success');
                $this->response->redirect($this->url->link('extension/payment/tavarov_pay', 'user_token=' . $this->session->data['user_token'], true));
            }
        }"""
    save = """
    public function save(): void
    {
        $tp = $this->tp();
        $errors = $this->store($tp);
        $json = array('error' => implode(' ', $errors));
        if (!$errors) { // The page is opened again to show whether the shop is connected.
            $this->session->data['success'] = $this->language->get('text_success');
            $json = array('redirect' => $this->url->link('extension/tavarov_pay/payment/tavarov_pay', 'user_token=' . $this->session->data['user_token'], true));
        }
        $this->response->addHeader('Content-Type: application/json');
        $this->response->setOutput(json_encode($json));
    }
""" if v4 else ""
    return HEAD + cls + f"""
{{
    private function tp()
    {{
        require_once {lib};
        $this->load->language('{r}');

        return new {b}TavarovPayOpencart($this->registry, {str(v4).lower()});
    }}

    public function install(){t}
    {{
        $this->tp()->install();
    }}

    private function store($tp)
    {{
        if (!$this->user->hasPermission('modify', '{r}')) {{
            return array($this->language->get('error_permission'));
        }}

        return $tp->save($this->request->post);
    }}
{save}
    public function index(){t}
    {{
        $tp = $this->tp();
        $errors = array();{head}
        $this->document->setTitle($this->language->get('heading_title'));
        $data = $tp->adminData();
        foreach (array('heading_title', 'text_edit', 'text_enabled', 'text_disabled', 'text_all_zones', 'text_steps', 'text_step1', 'text_step2', 'text_step3', 'text_safe', 'text_invoices', 'text_saved_value', 'text_by_address', 'text_by_key', 'text_terms', 'button_save', 'button_check',
            'entry_connect', 'entry_evm', 'entry_key', 'entry_secret', 'entry_networks', 'entry_coins', 'entry_solana', 'entry_aptos', 'entry_expires', 'entry_order_status', 'entry_geo_zone', 'entry_status', 'entry_sort_order',
            'help_connect', 'help_evm', 'help_solana', 'help_aptos', 'help_key', 'help_secret', 'help_networks', 'help_coins', 'column_order', 'column_total', 'column_invoice', 'column_network', 'column_created') as $k) {{
            $data[$k] = $this->language->get($k);
        }}
        $token = 'user_token=' . $this->session->data['user_token'];
        $data['errors'] = $errors;
        $data['success'] = '';
        if (isset($this->session->data['success'])) {{
            $data['success'] = $this->session->data['success'];
            unset($this->session->data['success']);
        }}
        $data['breadcrumbs'] = array(
            array('text' => $this->language->get('text_home'), 'href' => $this->url->link('common/dashboard', $token, true)),
            array('text' => $this->language->get('text_extension'), 'href' => $this->url->link('marketplace/extension', $token . '&type=payment', true)),
            array('text' => $this->language->get('heading_title'), 'href' => $this->url->link('{r}', $token, true)),
        );
        $data['action'] = $this->url->link('{r + ('.save' if v4 else '')}', $token, true);
        $data['back'] = $this->url->link('marketplace/extension', $token . '&type=payment', true);
        $this->load->model('localisation/order_status');
        $data['order_statuses'] = $this->model_localisation_order_status->getOrderStatuses();
        $this->load->model('localisation/geo_zone');
        $data['geo_zones'] = $this->model_localisation_geo_zone->getGeoZones();
        $data['header'] = $this->load->controller('common/header');
        $data['column_left'] = $this->load->controller('common/column_left');
        $data['footer'] = $this->load->controller('common/footer');
        $this->response->setOutput($this->load->view('{r}', $data));
    }}
}}
"""

def lang(d):
    return HEAD + ''.join("$_['%s'] = '%s';\n" % (k, v.replace("\\", "\\\\").replace("'", "\\'")) for k, v in d.items())

def admin_view(v4):
    s = rd(S+'admin.twig')
    rep = {'@right': 'float-end' if v4 else 'pull-right', '@row': 'row mb-3' if v4 else 'form-group', '@label': 'col-form-label' if v4 else 'control-label', '@select': 'form-select' if v4 else 'form-control',
           '@card': 'card' if v4 else 'panel panel-default', '@body': 'card-body' if v4 else 'panel-body', '@head': 'card-header' if v4 else 'panel-heading', '@help': 'form-text' if v4 else 'help-block',
           '@crumb': 'breadcrumb-item' if v4 else '', '@ajax': 'data-oc-toggle="ajax"' if v4 else 'class="form-horizontal"', '@back': 'btn-light' if v4 else 'btn-default'}
    for k, v in rep.items(): s = s.replace(k, v)
    return s

def files(v4):
    L = json.load(open(S+'lang.json', encoding='utf8')); f = {}
    if v4:
        c, a, sysd, cv, av = 'catalog/', 'admin/', 'system/library/', 'catalog/view/template/payment/', 'admin/view/template/payment/'
        cc, cm, ac, cl, al = 'catalog/controller/payment/', 'catalog/model/payment/', 'admin/controller/payment/', 'catalog/language/%s/payment/', 'admin/language/%s/payment/'
        f['install.json'] = json.dumps({'name': 'Tavarov Pay: USDT and USDC', 'description': 'USDT and USDC payments straight to your wallet. The customer chooses the coin and the network.', 'version': VERSION, 'author': 'Tavarov', 'link': 'https://tavarov.com/'}, indent=2)
    else:
        sysd, cv, av = 'upload/system/library/tavarov_pay/', 'upload/catalog/view/theme/default/template/extension/payment/', 'upload/admin/view/template/extension/payment/'
        cc, cm, ac, cl, al = 'upload/catalog/controller/extension/payment/', 'upload/catalog/model/extension/payment/', 'upload/admin/controller/extension/payment/', 'upload/catalog/language/%s/extension/payment/', 'upload/admin/language/%s/extension/payment/'
    f[sysd+'tavarov_pay_core.php'] = rd(H+'/../core/tavarov_pay_core.php'); f[sysd+'tavarov_pay_opencart.php'] = rd(S+'tavarov_pay_opencart.php')
    f[cc+'tavarov_pay.php'] = catalog(v4); f[cm+'tavarov_pay.php'] = model(v4); f[ac+'tavarov_pay.php'] = admin(v4)
    f[cv+'tavarov_pay.twig'] = rd(S+'form.twig').replace('@@JS@@', JS); f[cv+'tavarov_pay_result.twig'] = rd(S+'result.twig'); f[av+'tavarov_pay.twig'] = admin_view(v4)
    for code in ('en-gb', 'ru-ru'):
        f[cl % code+'tavarov_pay.php'] = lang(L['catalog'][code]); f[al % code+'tavarov_pay.php'] = lang(L['admin'][code])
    return f

shutil.rmtree(D, ignore_errors=True); os.makedirs(D)
for v4, name in ((True, 'tavarov_pay.ocmod.zip'), (False, 'tavarov_pay_oc3.ocmod.zip')):
    with zipfile.ZipFile(D+name, 'w', zipfile.ZIP_DEFLATED) as z:
        for p, body in sorted(files(v4).items()):
            i = zipfile.ZipInfo(p, (2026, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; i.external_attr = 0o644 << 16; z.writestr(i, body)
    print(name, os.path.getsize(D+name))
