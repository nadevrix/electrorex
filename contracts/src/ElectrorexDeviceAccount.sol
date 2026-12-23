// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {IERC1155Receiver} from "@openzeppelin/contracts/token/ERC1155/IERC1155Receiver.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";

interface IElectrorexPolicy {
    function isExecutionAllowed(bytes32 deviceId, address signer, address target) external view returns (bool);
}

/**
 * @title ElectrorexDeviceAccount
 * @notice EIP-7702 delegation target that turns a device wallet (a plain EOA) into a smart account
 *         that acts as a regular user — `msg.sender` is the device itself — while a relayer pays the gas.
 *
 * Flow: the device key signs an EIP-7702 authorization once (delegating its address to this code) and
 * an EIP-712 `Execute` message per action. Any relayer submits `execute` to the device's own address.
 * Before every call the account asks the {ElectrorexRegistry} whether the device's owner currently
 * allows it (Kill Switch + allowed targets), so sponsored actions always respect the owner's policy.
 *
 * The device can hold and use ETH, ERC-20, ERC-721 and ERC-1155 tokens, and it can sign off-chain
 * messages for other protocols via ERC-1271.
 *
 * Storage lives in the device's own account, in an ERC-7201 namespace.
 */
contract ElectrorexDeviceAccount is EIP712, IERC1271, IERC721Receiver, IERC1155Receiver {
    struct Call {
        address target;
        uint256 value;
        bytes data;
    }

    bytes32 public constant CALL_TYPEHASH = keccak256("Call(address target,uint256 value,bytes data)");
    bytes32 public constant EXECUTE_TYPEHASH = keccak256(
        "Execute(bytes32 deviceId,Call[] calls,bytes32 payloadHash,uint256 nonce,uint256 deadline)Call(address target,uint256 value,bytes data)"
    );

    /// @custom:storage-location erc7201:electrorex.device-account
    struct AccountStorage {
        uint256 nonce;
    }

    // keccak256(abi.encode(uint256(keccak256("electrorex.device-account")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_SLOT = 0x8bb490f3ee6f69488dbe54925b747360dcefe3ddace9938aca2d53820720ce00;

    IElectrorexPolicy public immutable registry;

    event Executed(bytes32 indexed deviceId, uint256 indexed nonce, bytes32 payloadHash, uint256 calls);

    error SignatureExpired();
    error InvalidSignature();
    error InvalidNonce();
    error NotAllowed(address target);
    error CallFailed(uint256 index, bytes reason);

    constructor(address registry_) EIP712("ElectrorexDeviceAccount", "1") {
        registry = IElectrorexPolicy(registry_);
    }

    receive() external payable {}

    /// @notice Next nonce expected by {execute}.
    function nonce() public view returns (uint256) {
        return _storage().nonce;
    }

    /**
     * @notice Executes `calls` from this device account. Callable by anyone (the relayer) with a valid
     *         device signature; nonces are sequential.
     */
    function execute(
        bytes32 deviceId,
        Call[] calldata calls,
        bytes32 payloadHash,
        uint256 nonce_,
        uint256 deadline,
        bytes calldata signature
    ) external payable {
        if (block.timestamp > deadline) revert SignatureExpired();
        AccountStorage storage $ = _storage();
        if (nonce_ != $.nonce) revert InvalidNonce();

        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(EXECUTE_TYPEHASH, deviceId, _hashCalls(calls), payloadHash, nonce_, deadline))
        );
        if (ECDSA.recoverCalldata(digest, signature) != address(this)) revert InvalidSignature();
        $.nonce = nonce_ + 1;

        for (uint256 i = 0; i < calls.length; ++i) {
            Call calldata c = calls[i];
            if (c.target == address(this) || !registry.isExecutionAllowed(deviceId, address(this), c.target)) {
                revert NotAllowed(c.target);
            }
            (bool ok, bytes memory ret) = c.target.call{value: c.value}(c.data);
            if (!ok) revert CallFailed(i, ret);
        }
        emit Executed(deviceId, nonce_, payloadHash, calls.length);
    }

    /// @notice ERC-1271: messages signed by the device key are valid signatures of this account.
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecoverCalldata(hash, signature);
        return err == ECDSA.RecoverError.NoError && recovered == address(this) ? this.isValidSignature.selector : bytes4(0xffffffff);
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return this.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IERC165).interfaceId || interfaceId == type(IERC721Receiver).interfaceId
            || interfaceId == type(IERC1155Receiver).interfaceId || interfaceId == type(IERC1271).interfaceId;
    }

    function _hashCalls(Call[] calldata calls) private pure returns (bytes32) {
        bytes32[] memory hashes = new bytes32[](calls.length);
        for (uint256 i = 0; i < calls.length; ++i) {
            hashes[i] = keccak256(abi.encode(CALL_TYPEHASH, calls[i].target, calls[i].value, keccak256(calls[i].data)));
        }
        return keccak256(abi.encodePacked(hashes));
    }

    function _storage() private pure returns (AccountStorage storage $) {
        assembly {
            $.slot := STORAGE_SLOT
        }
    }
}
