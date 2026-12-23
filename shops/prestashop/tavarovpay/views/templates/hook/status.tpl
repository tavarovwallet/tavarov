{**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 *}
{if $tavarov_status.by_key}
<div class="panel">
  <h3>{l s='How to connect with a key' mod='tavarovpay'}</h3>
  <ol>
    <li>{l s='Open' mod='tavarovpay'} <a href="https://wallet.tavarov.com/dev" target="_blank" rel="noopener">wallet.tavarov.com/dev</a> {l s='and sign in with the wallet that should receive the money. It is a free signature, no money moves.' mod='tavarovpay'}</li>
    <li>{l s='Create a key and paste it below.' mod='tavarovpay'}</li>
    <li>{l s='In the cabinet, set this webhook address and paste the secret below:' mod='tavarovpay'} <code>{$tavarov_status.webhook|escape:'htmlall':'UTF-8'}</code></li>
  </ol>
  <p>{l s='The API key is a key for creating invoices. It cannot move your money. Never enter a seed phrase or a private key here.' mod='tavarovpay'}</p>
</div>
{if !$tavarov_status.on}<div class="alert alert-warning">{l s='Add an API key: until then the payment method is not shown.' mod='tavarovpay'}</div>{/if}
{elseif !$tavarov_status.to}
<div class="alert alert-info">{l s='Paste your wallet address below and save. That is the whole setup: no account and no API key.' mod='tavarovpay'}</div>
{elseif !$tavarov_status.on}
<div class="alert alert-danger">{l s='Not connected, customers do not see this method yet.' mod='tavarovpay'} {$tavarov_status.problem|escape:'htmlall':'UTF-8'}</div>
{else}
<div class="alert alert-success">
  {l s='Connected. Money goes straight to these addresses, compare them with your wallet:' mod='tavarovpay'}
  {foreach $tavarov_status.to as $where => $address}<br>{$where|escape:'htmlall':'UTF-8'}: <code>{$address|escape:'htmlall':'UTF-8'}</code>{/foreach}
</div>
{/if}
{if $tavarov_status.on}
  {if $tavarov_status.test}<div class="alert alert-warning">{l s='Test mode: the method is shown only to signed-in employees, and test payments never complete an order.' mod='tavarovpay'}</div>{/if}
  {if !$tavarov_status.has_secret}<div class="alert alert-info">{l s='No webhook: orders are checked when the customer returns or when you open the order. The webhook needs a shop with https.' mod='tavarovpay'}</div>{/if}
  {if $tavarov_status.offers}<div class="alert alert-info">{foreach $tavarov_status.offers as $coin => $networks}{l s='At checkout, %1$s on: %2$s' sprintf=[$coin, $networks] mod='tavarovpay'}<br>{/foreach}</div>
  {else}<div class="alert alert-danger">{l s='Choose at least one network and one coin that work together.' mod='tavarovpay'}</div>{/if}
  {if $tavarov_status.currency != 'USD'}
    {if $tavarov_status.rate}<div class="alert alert-info">{l s='Totals are converted to US dollars at the daily rate and rounded up to a cent. Now 1 %1$s = %2$s USD.' sprintf=[$tavarov_status.currency, $tavarov_status.rate] mod='tavarovpay'}</div>
    {else}<div class="alert alert-danger">{l s='There is no exchange rate for %s right now, so the method is not shown.' sprintf=[$tavarov_status.currency] mod='tavarovpay'}</div>{/if}
  {/if}
{/if}
