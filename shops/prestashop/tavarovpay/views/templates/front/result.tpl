{**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 *}
{extends file='page.tpl'}
{block name='page_title'}{l s='Crypto payment' mod='tavarovpay'}{/block}
{block name='page_content'}
  <p><strong>{l s='Order %s' sprintf=[$tavarov_reference] mod='tavarovpay'}</strong></p>
  {if $tavarov_state == 'cancelled'}
    <p>{l s='This order was cancelled. Please contact the shop.' mod='tavarovpay'}</p>
  {elseif $tavarov_state == 'review'}
    <p>{l s='We received a payment that needs a manual check. The shop will contact you. Please do not pay again.' mod='tavarovpay'}</p>
  {elseif $tavarov_state == 'error'}
    <p>{l s='We could not check the payment right now. If you have paid, the order will update by itself. Please do not pay again.' mod='tavarovpay'}</p>
  {else}
    <p>{l s='We have not seen the payment yet. If you have just paid, it usually shows up within a minute: refresh this page.' mod='tavarovpay'}</p>
    <p><a class="btn btn-secondary btn-outline-primary" href="">{l s='Refresh' mod='tavarovpay'}</a></p>
    {if $tavarov_form}
      <hr>
      <p>{l s='Not paid yet? Continue, or choose another coin or network:' mod='tavarovpay'}</p>
      {$tavarov_form nofilter}
    {/if}
  {/if}
{/block}
