// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title MockClientTarget
 * @notice Test-only contract simulating a client contract (e.g., livestock asset registry or dispenser ledger)
 *         invoked via ElectrorexRegistry.executeContractIntentWithSig.
 */
contract MockClientTarget {
    address public lastCaller;
    string public lastAssetId;
    uint256 public lastValue;
    uint256 public callCount;

    event AssetUpdated(address indexed caller, string assetId, uint256 value);

    function recordAsset(string calldata assetId, uint256 value) external {
        lastCaller = msg.sender;
        lastAssetId = assetId;
        lastValue = value;
        callCount += 1;
        emit AssetUpdated(msg.sender, assetId, value);
    }
}
