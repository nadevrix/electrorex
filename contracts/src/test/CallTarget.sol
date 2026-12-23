// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Test-only target recording its caller.
contract CallTarget {
    address public lastSender;
    uint256 public lastValue;

    function ping(uint256 value) external payable {
        lastSender = msg.sender;
        lastValue = value;
    }

    function boom() external pure {
        revert("boom");
    }
}
