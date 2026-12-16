// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * Только для тестов. Ведёт себя как USDT в сети Tron
 * (TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t): transfer переводит, но отвечает
 * false; transferFrom и approve отвечают true. 6 знаков после запятой.
 */
contract TronUSDTMock {
    string public constant name = "Tether USD (Tron mock)";
    string public constant symbol = "USDT";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 v) external { balanceOf[to] += v; }

    function transfer(address to, uint256 v) external returns (bool) {
        require(balanceOf[msg.sender] >= v, "balance");
        balanceOf[msg.sender] -= v; balanceOf[to] += v;
        return false; // так отвечает настоящий USDT в Tron
    }
    function approve(address s, uint256 v) external returns (bool) {
        allowance[msg.sender][s] = v; return true;
    }
    function transferFrom(address f, address to, uint256 v) external returns (bool) {
        require(balanceOf[f] >= v, "balance");
        require(allowance[f][msg.sender] >= v, "allowance");
        allowance[f][msg.sender] -= v; balanceOf[f] -= v; balanceOf[to] += v;
        return true;
    }
}
