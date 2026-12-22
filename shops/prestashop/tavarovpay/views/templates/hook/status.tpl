{**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 *}
<div class="panel">
  <h3>{l s='How to connect' mod='tavarovpay'}</h3>
  <ol>
    <li>{l s='Open' mod='tavarovpay'} <a href="https://wallet.tavarov.com/dev" target="_blank" rel="noopener">wallet.tavarov.com/dev</a> {l s='and sign in with the wallet that should receive the money. It is a free signature, no money moves.' mod='tavarovpay'}</li>
    <li>{l s='Create a key and paste it below.' mod='tavarovpay'}</li>
    <li>{l s='In the cabinet, set this webhook address and paste the secret below:' mod='tavarovpay'} <code>{$tavarov_status.webhook|escape:'htmlall':'UTF-8'}</code></li>
  </ol>
  <p>{l s='The API key is a key for creating invoices. It cannot move your money. Never enter a seed phrase or a private key here.' mod='tavarovpay'}</p>
</div>
{if !$tavarov_status.has_key}<div class="alert alert-warning">{l s='Add an API key: until then the payment method is not shown.' mod='tavarovpay'}</div>
{else}
  {if $tavarov_status.test}<div class="alert alert-warning">{l s='Test mode: the method is shown only to signed-in employees, and test payments never complete an order.' mod='tavarovpay'}</div>{/if}
  {if !$tavarov_status.has_secret}<div class="alert alert-info">{l s='No webhook secret: orders are checked only when the customer returns or when you open the order.' mod='tavarovpay'}</div>{/if}
  {if !$tavarov_status.choices}<div class="alert alert-danger">{l s='Choose at least one network and one coin that work together.' mod='tavarovpay'}</div>{/if}
  {if $tavarov_status.missing}<div class="alert alert-danger">{l s='Your address is missing, customers will not see this network:' mod='tavarovpay'} {$tavarov_status.missing|escape:'htmlall':'UTF-8'}</div>{/if}
  {if $tavarov_status.currency != 'USD'}
    {if $tavarov_status.rate}<div class="alert alert-info">{l s='Totals are converted to US dollars at the daily rate and rounded up to a cent. Now 1 %1$s = %2$s USD.' sprintf=[$tavarov_status.currency, $tavarov_status.rate] mod='tavarovpay'}</div>
    {else}<div class="alert alert-danger">{l s='There is no exchange rate for %s right now, so the method is not shown.' sprintf=[$tavarov_status.currency] mod='tavarovpay'}</div>{/if}
  {/if}
{/if}
