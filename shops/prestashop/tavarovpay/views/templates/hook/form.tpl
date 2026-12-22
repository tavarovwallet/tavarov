{**
 * @author    Tavarov
 * @copyright 2026 Tavarov
 * @license   https://opensource.org/licenses/MIT MIT License
 *}
<form action="{$tavarov.action|escape:'htmlall':'UTF-8'}" method="post" class="tavarov-pay" data-tavarov-choices="{$tavarov.choices|escape:'htmlall':'UTF-8'}">
  {foreach from=$tavarov.hidden key=name item=value}
    <input type="hidden" name="{$name|escape:'htmlall':'UTF-8'}" value="{$value|escape:'htmlall':'UTF-8'}">
  {/foreach}
  <p>{l s='Pay from any crypto wallet: MetaMask, Trust Wallet, Phantom, NoN Wallet and others.' mod='tavarovpay'}</p>
  <div class="form-group">
    <label for="tavarov_pay_coin" class="form-label">{l s='Coin' mod='tavarovpay'}</label>
    <select name="tavarov_pay_coin" id="tavarov_pay_coin" class="form-control form-control-select form-select">
      {foreach from=$tavarov.coins item=c}
        <option value="{$c|escape:'htmlall':'UTF-8'}"{if $c == $tavarov.coin} selected{/if}>{$c|escape:'htmlall':'UTF-8'}</option>
      {/foreach}
    </select>
  </div>
  <div class="form-group">
    <label for="tavarov_pay_network" class="form-label">{l s='Network' mod='tavarovpay'}</label>
    <select name="tavarov_pay_network" id="tavarov_pay_network" class="form-control form-control-select form-select">
      {foreach from=$tavarov.networks key=k item=n}
        <option value="{$k|escape:'htmlall':'UTF-8'}"{if $k == $tavarov.network} selected{/if}{if $n.off} hidden disabled{/if}>{$n.label|escape:'htmlall':'UTF-8'}</option>
      {/foreach}
    </select>
  </div>
  <p><small>
    {l s='Choose the network where your coins are.' mod='tavarovpay'}
    {if $tavarov.rate}{l s='The total is converted to US dollars: 1 %1$s = %2$s USD.' sprintf=[$tavarov.currency, $tavarov.rate] mod='tavarovpay'}{/if}
  </small></p>
  {if $tavarov.button}<button type="submit" class="btn btn-primary">{$tavarov.button|escape:'htmlall':'UTF-8'}</button>{/if}
</form>
