// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * MerchantVaultTron — MerchantVaultV2 для сети Tron. Отличий два: функция
 * _send (см. её описание), потому что USDT в Tron отвечает на transfer
 * словом false, и settle оставляет в приёмнике одну мельчайшую долю (KEEP),
 * чтобы перевод покупателя стоил дешевле. Остальное — как в MerchantVaultV2.
 *
 * MerchantVaultV2 — личный адрес продавца для приёма оплаты (для TavarovPay v3).
 *
 * Отличие от первой версии одно: если продавца кто-то привёл, пятая часть
 * комиссии уходит пригласившему, остальное — в казну. Сколько и кому,
 * решает контракт оплаты по записи, которую продавец сделал сам.
 *
 * Продавец показывает покупателю QR с адресом своего приёмника. Покупатель
 * платит обычным переводом из любого кошелька — Trust Wallet, биржа, что
 * угодно. Приёмнику всё равно, откуда пришло.
 *
 * Дальше любой может нажать «разделить» (это делает наше приложение, когда
 * продавец открывает кассу): деньги уходят продавцу, комиссия — в казну,
 * продавцу начисляются бонусы TVR.
 *
 * ЧЕГО ЗДЕСЬ НЕТ, И ЭТО ГЛАВНОЕ:
 *   нет владельца, нет обновления, нет функции «забрать себе».
 *   Деньги из приёмника могут уйти ровно по трём адресам: продавцу, в казну
 *   и пригласившему продавца — только в пределах комиссии.
 *   Ни автор контракта, ни кто-либо ещё не может отправить их куда-то ещё,
 *   заморозить или задержать. Это не обещание — это единственное, что
 *   написано в коде.
 *
 * Разворачивается не целиком, а дешёвой копией (EIP-1167) — поэтому у каждого
 * продавца свой приёмник, и это почти ничего не стоит.
 */

interface IPayHubV3 {
    function splitOf(uint256 amount) external view returns (uint256 fee, uint256 toMerchant);
    function treasury() external view returns (address);
    function accrueFromVault(address merchant, address token, uint256 amount) external returns (uint256);
    function acceptedToken(address token) external view returns (bool);
    function routeVaultFee(address merchant, address token, uint256 fee) external returns (address referrer, uint256 share);
}

contract MerchantVaultTron {
    address public merchant;
    IPayHubV3 public hub;

    event Settled(address indexed token, uint256 toMerchant, uint256 fee, uint256 reward);

    /// Сколько мельчайших долей остаётся в приёмнике после выплаты (см. settle).
    uint256 public constant KEEP = 1;

    /// Вызывается один раз при создании копии. Повторно — уже нельзя.
    function init(address merchant_, address hub_) external {
        require(merchant == address(0), "Vault: already initialised");
        require(merchant_ != address(0) && hub_ != address(0), "Vault: zero address");
        merchant = merchant_;
        hub = IPayHubV3(hub_);
    }

    /// Сколько сейчас лежит и ждёт разделения.
    function pending(address token) external view returns (uint256) {
        return IERC20MinimalV2(token).balanceOf(address(this));
    }

    /**
     * Разделить всё, что пришло. Звать может кто угодно — приложение продавца,
     * сам продавец, ваш служебный скрипт. Кто зовёт, тот платит комиссию сети,
     * но деньги всё равно идут только продавцу, в казну и пригласившему.
     */
    function settle(address token) external returns (uint256 toMerchant, uint256 fee) {
        require(merchant != address(0), "Vault: not initialised");

        /* Одна мельчайшая доля (0.000001 USDT) остаётся в приёмнике. В Tron
           перевод USDT на адрес с нулевым балансом стоит покупателю примерно
           вдвое больше энергии, чем на адрес, где USDT уже есть: так каждый
           следующий покупатель платит по нижней цене. Эта доля — продавца:
           она уйдёт ему со следующей выплатой. */
        uint256 balance = IERC20MinimalV2(token).balanceOf(address(this));
        require(balance > KEEP, "Vault: nothing to settle");
        balance -= KEEP;

        (fee, toMerchant) = hub.splitOf(balance);

        // Сначала записали, потом отправили — порядок важен против повторного входа.
        if (fee > 0) {
            (address referrer, uint256 share) = hub.routeVaultFee(merchant, token, fee);
            require(share <= fee, "Vault: bad split");
            if (share > 0) _send(token, referrer, share);
            _send(token, hub.treasury(), fee - share);
        }
        _send(token, merchant, toMerchant);

        uint256 reward = 0;
        // Бонусы даются только за валюты, которые вы разрешили. За случайно
        // присланный посторонний токен приёмник просто перешлёт его продавцу.
        if (hub.acceptedToken(token)) {
            reward = hub.accrueFromVault(merchant, token, balance);
        }

        emit Settled(token, toMerchant, fee, reward);
    }

    /**
     * В сети Tron USDT отвечает на transfer словом false, даже когда перевод
     * прошёл (известная особенность контракта Tether в Tron). Поэтому ответу
     * токена здесь не верим совсем: успех — это когда баланс получателя
     * вырос ровно на отправленное. Если токен откатил перевод, откатимся и
     * мы; если «сказал true», но денег не перевёл, — тоже.
     */
    function _send(address token, address to, uint256 value) internal {
        if (value == 0) return;
        uint256 before = IERC20MinimalV2(token).balanceOf(to);
        (bool ok, ) = token.call(
            abi.encodeWithSelector(IERC20MinimalV2.transfer.selector, to, value)
        );
        require(ok, "Vault: transfer failed");
        require(IERC20MinimalV2(token).balanceOf(to) == before + value, "Vault: transfer not received");
    }
}

interface IERC20MinimalV2 {
    function transfer(address to, uint256 value) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}
