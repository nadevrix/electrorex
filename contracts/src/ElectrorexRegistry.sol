// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/**
 * @title ElectrorexRegistry
 * @notice On-chain identity, policy and data log for physical devices.
 *
 * Every device is identified by `deviceId = keccak256(abi.encode(owner, keccak256(bytes(route))))`
 * and has a `signer`: its own EVM wallet. Devices never hold ETH: any relayer may submit their
 * EIP-712 signed messages and pay the gas. Namespacing the id by owner means nobody can squat or
 * hijack another owner's routes.
 *
 * Devices act on other contracts as regular users through {ElectrorexDeviceAccount} (EIP-7702):
 * the device wallet itself is `msg.sender`, while this registry holds the owner's policy
 * (Kill Switch, and either any target or a list of allowed ones) that the account enforces on every
 * sponsored call.
 *
 * Roles
 *  - owner:   controls the device (pause, rotate signer, allow-list target contracts, transfer).
 *             May be an EOA or an ERC-1271 smart account (e.g. a Safe).
 *  - signer:  the device key. Records data and acts on allowed contracts.
 *  - relayer: anyone. Pays gas, cannot forge anything.
 *
 * The contract has no admin, no upgradeability and holds no funds.
 */
contract ElectrorexRegistry is EIP712 {
    struct Device {
        address owner;
        address signer;
        uint64 nonce;
        uint64 policyNonce;
        bool active;
    }

    /// @dev Owner authorization to register a device, signed off-chain and submitted by a relayer.
    struct Registration {
        string route;
        address owner;
        address signer;
        uint256 deadline;
    }

    /// @dev A data point signed by the device.
    struct DataRecord {
        bytes32 deviceId;
        uint8 kind;
        bytes32 subjectHash;
        int256 value;
        uint8 decimals;
        string unit;
        bytes32 payloadHash;
        uint64 nonce;
        uint256 deadline;
    }

    bytes32 public constant REGISTER_DEVICE_TYPEHASH =
        keccak256("RegisterDevice(bytes32 routeHash,address owner,address signer,uint256 deadline)");

    bytes32 public constant RECORD_EVENT_TYPEHASH = keccak256(
        "RecordEvent(bytes32 deviceId,uint8 kind,bytes32 subjectHash,int256 value,uint8 decimals,string unit,bytes32 payloadHash,uint64 nonce,uint256 deadline)"
    );


    bytes32 public constant SET_POLICY_TYPEHASH =
        keccak256("SetPolicy(bytes32 deviceId,bool active,address signer,uint64 policyNonce,uint256 deadline)");

    bytes32 public constant SET_ALLOWED_TARGET_TYPEHASH = keccak256(
        "SetAllowedTarget(bytes32 deviceId,address target,bool allowed,uint64 policyNonce,uint256 deadline)"
    );

    /// @notice Allow-listing this value opens the wallet: the device may act on any address except this registry.
    address public constant ANY_TARGET = address(type(uint160).max);

    uint8 public constant MAX_DECIMALS = 36;
    uint256 public constant MAX_UNIT_LENGTH = 16;

    mapping(bytes32 deviceId => Device) private _devices;
    mapping(bytes32 deviceId => mapping(address target => bool)) public isAllowedTarget;

    event DeviceRegistered(bytes32 indexed deviceId, address indexed owner, address indexed signer, string route);
    event DevicePolicyUpdated(bytes32 indexed deviceId, address indexed signer, bool active);
    event DeviceOwnershipTransferred(bytes32 indexed deviceId, address indexed previousOwner, address indexed newOwner);
    event AllowedTargetUpdated(bytes32 indexed deviceId, address indexed target, bool allowed);
    event DataRecorded(
        bytes32 indexed deviceId,
        address indexed signer,
        uint8 indexed kind,
        bytes32 subjectHash,
        int256 value,
        uint8 decimals,
        string unit,
        bytes32 payloadHash,
        uint64 nonce
    );

    error AlreadyRegistered();
    error DeviceNotRegistered();
    error DevicePaused();
    error NotOwner();
    error ZeroAddress();
    error EmptyRoute();
    error SignatureExpired();
    error InvalidSignature();
    error InvalidNonce();
    error InvalidRecord();
    error InvalidTarget();

    constructor() EIP712("ElectrorexRegistry", "2") {}

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function deviceIdOf(address owner, string calldata route) public pure returns (bytes32) {
        return _deviceId(owner, keccak256(bytes(route)));
    }

    function getDevice(bytes32 deviceId) external view returns (Device memory) {
        return _devices[deviceId];
    }

    function isRegistered(bytes32 deviceId) public view returns (bool) {
        return _devices[deviceId].owner != address(0);
    }

    /**
     * @notice Whether `signer` may currently act for `deviceId` on `target`.
     * @dev Queried by {ElectrorexDeviceAccount} before every sponsored call.
     */
    function isExecutionAllowed(bytes32 deviceId, address signer, address target) external view returns (bool) {
        Device storage dev = _devices[deviceId];
        if (dev.owner == address(0) || !dev.active || dev.signer != signer || target == address(this)) return false;
        return isAllowedTarget[deviceId][ANY_TARGET] || isAllowedTarget[deviceId][target];
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------------------------------------------------------------------
    // Registration
    // ---------------------------------------------------------------------

    /// @notice Registers a device owned by the caller.
    function registerDevice(string calldata route, address signer) external returns (bytes32 deviceId) {
        return _register(route, msg.sender, signer);
    }

    /// @notice Registers a device on behalf of `reg.owner`, authorized by the owner's signature.
    function registerDeviceWithSig(Registration calldata reg, bytes calldata ownerSig)
        external
        returns (bytes32 deviceId)
    {
        _verifyRegistration(reg, ownerSig);
        return _register(reg.route, reg.owner, reg.signer);
    }

    /// @notice Lazily registers a device (if needed) and records its first data point in one transaction.
    /// @dev Lets platforms create devices off-chain for free and only pay gas once they are used.
    function registerAndRecordWithSig(
        Registration calldata reg,
        bytes calldata ownerSig,
        DataRecord calldata record,
        bytes calldata deviceSig
    ) external {
        bytes32 deviceId = _deviceId(reg.owner, keccak256(bytes(reg.route)));
        if (record.deviceId != deviceId) revert InvalidRecord();
        if (!isRegistered(deviceId)) {
            _verifyRegistration(reg, ownerSig);
            _register(reg.route, reg.owner, reg.signer);
        }
        _record(record, deviceSig);
    }

    // ---------------------------------------------------------------------
    // Device actions (signed by the device, submitted by any relayer)
    // ---------------------------------------------------------------------

    function recordWithSig(DataRecord calldata record, bytes calldata deviceSig) external {
        _record(record, deviceSig);
    }

    // ---------------------------------------------------------------------
    // Owner actions (direct, or signed by the owner and relayed)
    // ---------------------------------------------------------------------

    function setPolicy(bytes32 deviceId, bool active, address signer) external {
        _setPolicy(_ownedDevice(deviceId), deviceId, active, signer);
    }

    function setPolicyWithSig(
        bytes32 deviceId,
        bool active,
        address signer,
        uint64 policyNonce,
        uint256 deadline,
        bytes calldata ownerSig
    ) external {
        Device storage dev = _consumePolicyNonce(deviceId, policyNonce, deadline);
        _requireSig(
            dev.owner,
            keccak256(abi.encode(SET_POLICY_TYPEHASH, deviceId, active, signer, policyNonce, deadline)),
            ownerSig
        );
        _setPolicy(dev, deviceId, active, signer);
    }

    function setAllowedTarget(bytes32 deviceId, address target, bool allowed) external {
        _ownedDevice(deviceId);
        _setAllowedTarget(deviceId, target, allowed);
    }

    function setAllowedTargetWithSig(
        bytes32 deviceId,
        address target,
        bool allowed,
        uint64 policyNonce,
        uint256 deadline,
        bytes calldata ownerSig
    ) external {
        Device storage dev = _consumePolicyNonce(deviceId, policyNonce, deadline);
        _requireSig(
            dev.owner,
            keccak256(abi.encode(SET_ALLOWED_TARGET_TYPEHASH, deviceId, target, allowed, policyNonce, deadline)),
            ownerSig
        );
        _setAllowedTarget(deviceId, target, allowed);
    }

    /// @notice Transfers control of a device. The device id does not change.
    function transferDeviceOwnership(bytes32 deviceId, address newOwner) external {
        Device storage dev = _ownedDevice(deviceId);
        if (newOwner == address(0)) revert ZeroAddress();
        address previous = dev.owner;
        dev.owner = newOwner;
        emit DeviceOwnershipTransferred(deviceId, previous, newOwner);
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _deviceId(address owner, bytes32 routeHash) private pure returns (bytes32) {
        return keccak256(abi.encode(owner, routeHash));
    }

    function _register(string calldata route, address owner, address signer) private returns (bytes32 deviceId) {
        if (owner == address(0) || signer == address(0)) revert ZeroAddress();
        if (bytes(route).length == 0) revert EmptyRoute();
        deviceId = _deviceId(owner, keccak256(bytes(route)));
        if (isRegistered(deviceId)) revert AlreadyRegistered();

        _devices[deviceId] = Device({owner: owner, signer: signer, nonce: 0, policyNonce: 0, active: true});
        emit DeviceRegistered(deviceId, owner, signer, route);
    }

    function _verifyRegistration(Registration calldata reg, bytes calldata ownerSig) private view {
        if (block.timestamp > reg.deadline) revert SignatureExpired();
        if (reg.owner == address(0)) revert ZeroAddress();
        bytes32 structHash = keccak256(
            abi.encode(REGISTER_DEVICE_TYPEHASH, keccak256(bytes(reg.route)), reg.owner, reg.signer, reg.deadline)
        );
        _requireSig(reg.owner, structHash, ownerSig);
    }

    function _record(DataRecord calldata r, bytes calldata deviceSig) private {
        if (block.timestamp > r.deadline) revert SignatureExpired();
        if (r.decimals > MAX_DECIMALS || bytes(r.unit).length > MAX_UNIT_LENGTH) revert InvalidRecord();
        Device storage dev = _activeDevice(r.deviceId);
        if (r.nonce <= dev.nonce) revert InvalidNonce();

        bytes32 structHash = keccak256(
            abi.encode(
                RECORD_EVENT_TYPEHASH,
                r.deviceId,
                r.kind,
                r.subjectHash,
                r.value,
                r.decimals,
                keccak256(bytes(r.unit)),
                r.payloadHash,
                r.nonce,
                r.deadline
            )
        );
        address signer = dev.signer;
        _requireSig(signer, structHash, deviceSig);
        dev.nonce = r.nonce;

        emit DataRecorded(
            r.deviceId, signer, r.kind, r.subjectHash, r.value, r.decimals, r.unit, r.payloadHash, r.nonce
        );
    }

    function _setPolicy(Device storage dev, bytes32 deviceId, bool active, address signer) private {
        if (signer == address(0)) revert ZeroAddress();
        dev.active = active;
        dev.signer = signer;
        emit DevicePolicyUpdated(deviceId, signer, active);
    }

    function _setAllowedTarget(bytes32 deviceId, address target, bool allowed) private {
        if (target == address(0) || target == address(this)) revert InvalidTarget();
        isAllowedTarget[deviceId][target] = allowed;
        emit AllowedTargetUpdated(deviceId, target, allowed);
    }

    function _consumePolicyNonce(bytes32 deviceId, uint64 policyNonce, uint256 deadline)
        private
        returns (Device storage dev)
    {
        if (block.timestamp > deadline) revert SignatureExpired();
        dev = _devices[deviceId];
        if (dev.owner == address(0)) revert DeviceNotRegistered();
        if (policyNonce <= dev.policyNonce) revert InvalidNonce();
        dev.policyNonce = policyNonce;
    }

    function _ownedDevice(bytes32 deviceId) private view returns (Device storage dev) {
        dev = _devices[deviceId];
        if (dev.owner == address(0)) revert DeviceNotRegistered();
        if (msg.sender != dev.owner) revert NotOwner();
    }

    function _activeDevice(bytes32 deviceId) private view returns (Device storage dev) {
        dev = _devices[deviceId];
        if (dev.owner == address(0)) revert DeviceNotRegistered();
        if (!dev.active) revert DevicePaused();
    }

    /// @dev Accepts ECDSA signatures from EOAs (65 bytes, low-s enforced) and ERC-1271 smart accounts.
    function _requireSig(address expected, bytes32 structHash, bytes calldata sig) private view {
        if (!SignatureChecker.isValidSignatureNowCalldata(expected, _hashTypedDataV4(structHash), sig)) {
            revert InvalidSignature();
        }
    }
}
