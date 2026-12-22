{**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 *}
<div class="card mt-2" id="tavarovpay-order">
  <div class="card-header"><h3 class="card-header-title">Tavarov Pay</h3></div>
  <div class="card-body">
    <p>
      {if $tavarov_state == 'paid'}{l s='Paid.' mod='tavarovpay'}
      {elseif $tavarov_state == 'review'}{l s='A payment needs a manual check, see the order note.' mod='tavarovpay'}
      {elseif $tavarov_state == 'error'}{l s='The payment could not be checked right now. Reload the page in a minute.' mod='tavarovpay'}
      {else}{l s='No payment yet. It is checked every time you open this page.' mod='tavarovpay'}{/if}
    </p>
    {if $tavarov_rows}
    <table class="table">
      <thead><tr><th>{l s='Created' mod='tavarovpay'}</th><th>{l s='Order total' mod='tavarovpay'}</th><th>{l s='Invoice' mod='tavarovpay'}</th><th>{l s='Network' mod='tavarovpay'}</th><th></th></tr></thead>
      <tbody>
      {foreach from=$tavarov_rows item=r}
        <tr><td>{$r.created|escape:'htmlall':'UTF-8'}</td><td>{$r.total|escape:'htmlall':'UTF-8'}</td><td>{$r.sum|escape:'htmlall':'UTF-8'}{if $r.test} (test){/if}</td><td>{$r.network|escape:'htmlall':'UTF-8'}</td><td><a href="{$r.url|escape:'htmlall':'UTF-8'}" target="_blank" rel="noopener">{l s='Open' mod='tavarovpay'}</a> {$r.status|escape:'htmlall':'UTF-8'}</td></tr>
      {/foreach}
      </tbody>
    </table>
    {/if}
  </div>
</div>
