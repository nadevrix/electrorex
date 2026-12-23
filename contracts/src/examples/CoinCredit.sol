// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title CoinCredit
 * @notice Example: tokenizing physical coins. A vending machine's coin acceptor counts the coins a
 *         customer inserts, and the machine itself — a device wallet acting through
 *         ElectrorexDeviceAccount — mints the same value as ERC-20 credits to the customer's wallet.
 *         Customers can spend the credits at any machine of the operator (`spend`) or keep them.
 *
 * It is a plain OpenZeppelin token: machines are ordinary accounts holding MINTER_ROLE / MACHINE_ROLE,
 * which is exactly what EIP-7702 device accounts make possible.
 */
contract CoinCredit is ERC20, ERC20Burnable, AccessControl {
    bytes32 public constant MACHINE_ROLE = keccak256("MACHINE_ROLE");

    /// @dev Prevents the same physical coin event from being tokenized twice.
    mapping(bytes32 receiptId => bool) public tokenized;

    event CoinsTokenized(address indexed machine, address indexed customer, uint256 amount, bytes32 indexed receiptId);
    event CreditSpent(address indexed machine, address indexed customer, uint256 amount, string item);

    error AlreadyTokenized(bytes32 receiptId);

    constructor(address operator) ERC20("Electrorex Coin Credit", "CREDIT") {
        _grantRole(DEFAULT_ADMIN_ROLE, operator);
    }

    /// @notice Credits use cents: 1.00 CREDIT = 100 units, matching coin values such as "5.00".
    function decimals() public pure override returns (uint8) {
        return 2;
    }

    /// @notice Called by a machine when a customer inserts coins.
    function tokenizeCoins(address customer, uint256 amount, bytes32 receiptId) external onlyRole(MACHINE_ROLE) {
        if (tokenized[receiptId]) revert AlreadyTokenized(receiptId);
        tokenized[receiptId] = true;
        _mint(customer, amount);
        emit CoinsTokenized(msg.sender, customer, amount, receiptId);
    }

    /// @notice Called by a machine to charge a customer who approved it (e.g. via the dApp) for an item.
    function spend(address customer, uint256 amount, string calldata item) external onlyRole(MACHINE_ROLE) {
        burnFrom(customer, amount);
        emit CreditSpent(msg.sender, customer, amount, item);
    }
}
