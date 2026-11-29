// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ElectrorexRegistry
 * @notice Minimal-storage EVM registry and delegated intent router for physical microcontrollers (SPs) on Arbitrum.
 * @dev Keeps device creation at $0 on-chain via lazy bootstrap, verifies EIP-712 signatures from either
 *      custodied Level-1 device wallets or hardware-edge Level-2 ECDSA signers, and keeps Relayer gas
 *      completely separate from device ownership and funds.
 */
contract ElectrorexRegistry {
    struct DeviceConfig {
        address owner;
        address deviceWallet;
        uint64 nonce;
        uint64 policyNonce;
        bool isActive;
        bool registered;
    }

    bytes32 public constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");

    bytes32 public constant REGISTER_DEVICE_TYPEHASH =
        keccak256("RegisterDevice(bytes32 routeHash,address owner,address deviceWallet,uint64 policyNonce,uint256 deadline)");

    bytes32 public constant RECORD_EVENT_TYPEHASH =
        keccak256("RecordEvent(bytes32 routeHash,uint8 kind,bytes32 subjectHash,uint256 numericValue,string unit,bytes32 payloadHash,uint64 nonce,uint256 deadline)");

    bytes32 public constant EXECUTE_INTENT_TYPEHASH =
        keccak256("ExecuteIntent(bytes32 routeHash,address target,bytes32 callDataHash,bytes32 payloadHash,uint64 nonce,uint256 deadline)");

    bytes32 public constant SET_POLICY_TYPEHASH =
        keccak256("SetPolicy(bytes32 routeHash,bool isActive,address newDeviceWallet,uint64 policyNonce,uint256 deadline)");

    bytes32 public constant SET_WHITELIST_TYPEHASH =
        keccak256("SetContractWhitelist(bytes32 routeHash,address target,bool allowed,uint64 policyNonce,uint256 deadline)");

    uint256 private constant SECP256K1N_HALF =
        0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    uint256 private _lock = 1;

    mapping(bytes32 => DeviceConfig) public devices;
    mapping(bytes32 => mapping(address => bool)) public contractWhitelist;

    event DeviceRegistered(
        bytes32 indexed routeHash,
        address indexed owner,
        address indexed deviceWallet,
        string route
    );

    event DevicePolicyUpdated(
        bytes32 indexed routeHash,
        bool isActive,
        address indexed deviceWallet
    );

    event DeviceOwnershipTransferred(
        bytes32 indexed routeHash,
        address indexed previousOwner,
        address indexed newOwner
    );

    event ContractWhitelistUpdated(
        bytes32 indexed routeHash,
        address indexed target,
        bool allowed
    );

    event DeviceDataRecorded(
        bytes32 indexed routeHash,
        address indexed deviceWallet,
        uint8 indexed kind,
        bytes32 subjectHash,
        uint256 numericValue,
        string unit,
        bytes32 payloadHash,
        uint64 nonce
    );

    event ContractIntentExecuted(
        bytes32 indexed routeHash,
        address indexed deviceWallet,
        address indexed target,
        bytes4 selector,
        bytes32 payloadHash,
        uint64 nonce
    );

    error AlreadyRegistered();
    error DeviceNotRegistered();
    error DevicePaused();
    error NotOwner();
    error ZeroAddress();
    error RouteMismatch();
    error SignatureExpired();
    error InvalidSignature();
    error InvalidNonce();
    error TargetNotWhitelisted();
    error InvalidTarget();
    error ExternalCallFailed(bytes reason);
    error Reentrancy();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(
            abi.encode(
                EIP712_DOMAIN_TYPEHASH,
                keccak256("ElectrorexRegistry"),
                keccak256("2"),
                block.chainid,
                address(this)
            )
        );
    }

    function registerDevice(
        bytes32 routeHash,
        string calldata route,
        address deviceWallet
    ) external {
        _register(routeHash, route, msg.sender, deviceWallet);
    }

    function registerDeviceWithSig(
        bytes32 routeHash,
        string calldata route,
        address owner,
        address deviceWallet,
        uint256 deadline,
        bytes calldata ownerSig
    ) external {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (owner == address(0)) revert ZeroAddress();

        bytes32 structHash = keccak256(
            abi.encode(
                REGISTER_DEVICE_TYPEHASH,
                routeHash,
                owner,
                deviceWallet,
                uint64(0),
                deadline
            )
        );
        _verifySig(structHash, owner, ownerSig);
        _register(routeHash, route, owner, deviceWallet);
    }

    function bootstrapAndRecordEventWithSig(
        bytes32 routeHash,
        string calldata route,
        address owner,
        address deviceWallet,
        uint256 ownerDeadline,
        bytes calldata ownerSig,
        uint8 kind,
        bytes32 subjectHash,
        uint256 numericValue,
        string calldata unit,
        bytes32 payloadHash,
        uint64 nonce,
        uint256 deviceDeadline,
        bytes calldata deviceSig
    ) external {
        if (!devices[routeHash].registered) {
            if (block.timestamp > ownerDeadline) revert SignatureExpired();
            if (owner == address(0)) revert ZeroAddress();
            bytes32 regStruct = keccak256(
                abi.encode(
                    REGISTER_DEVICE_TYPEHASH,
                    routeHash,
                    owner,
                    deviceWallet,
                    uint64(0),
                    ownerDeadline
                )
            );
            _verifySig(regStruct, owner, ownerSig);
            _register(routeHash, route, owner, deviceWallet);
        }

        _recordEventWithSig(
            routeHash,
            kind,
            subjectHash,
            numericValue,
            unit,
            payloadHash,
            nonce,
            deviceDeadline,
            deviceSig
        );
    }

    function recordEventWithSig(
        bytes32 routeHash,
        uint8 kind,
        bytes32 subjectHash,
        uint256 numericValue,
        string calldata unit,
        bytes32 payloadHash,
        uint64 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external {
        _recordEventWithSig(
            routeHash,
            kind,
            subjectHash,
            numericValue,
            unit,
            payloadHash,
            nonce,
            deadline,
            signature
        );
    }

    function executeContractIntentWithSig(
        bytes32 routeHash,
        address target,
        bytes calldata callData,
        bytes32 payloadHash,
        uint64 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant returns (bytes memory result) {
        if (block.timestamp > deadline) revert SignatureExpired();

        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (!dev.isActive) revert DevicePaused();
        if (!contractWhitelist[routeHash][target]) revert TargetNotWhitelisted();
        if (target == address(this) || target.code.length == 0) revert InvalidTarget();
        if (nonce <= dev.nonce) revert InvalidNonce();

        address signerWallet = dev.deviceWallet;
        _verifyExecuteIntent(routeHash, target, callData, payloadHash, nonce, deadline, signerWallet, signature);

        dev.nonce = nonce;

        (bool ok, bytes memory ret) = target.call(callData);
        if (!ok) revert ExternalCallFailed(ret);

        bytes4 selector = callData.length >= 4 ? bytes4(callData[:4]) : bytes4(0);
        emit ContractIntentExecuted(routeHash, signerWallet, target, selector, payloadHash, nonce);
        return ret;
    }

    function _verifyExecuteIntent(
        bytes32 routeHash,
        address target,
        bytes calldata callData,
        bytes32 payloadHash,
        uint64 nonce,
        uint256 deadline,
        address signerWallet,
        bytes calldata signature
    ) internal view {
        bytes32 structHash = keccak256(
            abi.encode(
                EXECUTE_INTENT_TYPEHASH,
                routeHash,
                target,
                keccak256(callData),
                payloadHash,
                nonce,
                deadline
            )
        );
        _verifySig(structHash, signerWallet, signature);
    }

    function setDevicePolicy(
        bytes32 routeHash,
        bool isActive,
        address newDeviceWallet
    ) external {
        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (msg.sender != dev.owner) revert NotOwner();
        if (newDeviceWallet == address(0)) revert ZeroAddress();

        dev.isActive = isActive;
        dev.deviceWallet = newDeviceWallet;
        emit DevicePolicyUpdated(routeHash, isActive, newDeviceWallet);
    }

    function setDevicePolicyWithSig(
        bytes32 routeHash,
        bool isActive,
        address newDeviceWallet,
        uint64 policyNonce,
        uint256 deadline,
        bytes calldata ownerSig
    ) external {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (newDeviceWallet == address(0)) revert ZeroAddress();

        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (policyNonce <= dev.policyNonce) revert InvalidNonce();

        bytes32 structHash = keccak256(
            abi.encode(
                SET_POLICY_TYPEHASH,
                routeHash,
                isActive,
                newDeviceWallet,
                policyNonce,
                deadline
            )
        );
        _verifySig(structHash, dev.owner, ownerSig);

        dev.policyNonce = policyNonce;
        dev.isActive = isActive;
        dev.deviceWallet = newDeviceWallet;
        emit DevicePolicyUpdated(routeHash, isActive, newDeviceWallet);
    }

    function setContractWhitelist(
        bytes32 routeHash,
        address target,
        bool allowed
    ) external {
        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (msg.sender != dev.owner) revert NotOwner();
        if (target == address(0) || target == address(this)) revert InvalidTarget();

        contractWhitelist[routeHash][target] = allowed;
        emit ContractWhitelistUpdated(routeHash, target, allowed);
    }

    function setContractWhitelistWithSig(
        bytes32 routeHash,
        address target,
        bool allowed,
        uint64 policyNonce,
        uint256 deadline,
        bytes calldata ownerSig
    ) external {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (target == address(0) || target == address(this)) revert InvalidTarget();

        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (policyNonce <= dev.policyNonce) revert InvalidNonce();

        bytes32 structHash = keccak256(
            abi.encode(
                SET_WHITELIST_TYPEHASH,
                routeHash,
                target,
                allowed,
                policyNonce,
                deadline
            )
        );
        _verifySig(structHash, dev.owner, ownerSig);

        dev.policyNonce = policyNonce;
        contractWhitelist[routeHash][target] = allowed;
        emit ContractWhitelistUpdated(routeHash, target, allowed);
    }

    function transferDeviceOwnership(bytes32 routeHash, address newOwner) external {
        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (msg.sender != dev.owner) revert NotOwner();
        if (newOwner == address(0)) revert ZeroAddress();

        address prev = dev.owner;
        dev.owner = newOwner;
        emit DeviceOwnershipTransferred(routeHash, prev, newOwner);
    }

    function _register(
        bytes32 routeHash,
        string calldata route,
        address owner,
        address deviceWallet
    ) internal {
        if (devices[routeHash].registered) revert AlreadyRegistered();
        if (owner == address(0) || deviceWallet == address(0)) revert ZeroAddress();
        if (keccak256(bytes(route)) != routeHash) revert RouteMismatch();

        devices[routeHash] = DeviceConfig({
            owner: owner,
            deviceWallet: deviceWallet,
            nonce: 0,
            policyNonce: 0,
            isActive: true,
            registered: true
        });

        emit DeviceRegistered(routeHash, owner, deviceWallet, route);
    }

    function _recordEventWithSig(
        bytes32 routeHash,
        uint8 kind,
        bytes32 subjectHash,
        uint256 numericValue,
        string calldata unit,
        bytes32 payloadHash,
        uint64 nonce,
        uint256 deadline,
        bytes calldata signature
    ) internal {
        if (block.timestamp > deadline) revert SignatureExpired();

        DeviceConfig storage dev = devices[routeHash];
        if (!dev.registered) revert DeviceNotRegistered();
        if (!dev.isActive) revert DevicePaused();
        if (nonce <= dev.nonce) revert InvalidNonce();

        bytes32 structHash = keccak256(
            abi.encode(
                RECORD_EVENT_TYPEHASH,
                routeHash,
                kind,
                subjectHash,
                numericValue,
                keccak256(bytes(unit)),
                payloadHash,
                nonce,
                deadline
            )
        );
        _verifySig(structHash, dev.deviceWallet, signature);

        dev.nonce = nonce;
        emit DeviceDataRecorded(
            routeHash,
            dev.deviceWallet,
            kind,
            subjectHash,
            numericValue,
            unit,
            payloadHash,
            nonce
        );
    }

    function _verifySig(
        bytes32 structHash,
        address expectedSigner,
        bytes calldata sig
    ) internal view {
        if (sig.length != 65) revert InvalidSignature();

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 32))
            v := byte(0, calldataload(add(sig.offset, 64)))
        }

        if (uint256(s) > SECP256K1N_HALF) revert InvalidSignature();
        if (v < 27) v += 27;
        if (v != 27 && v != 28) revert InvalidSignature();

        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
        address recovered = ecrecover(digest, v, r, s);
        if (recovered == address(0) || recovered != expectedSigner) revert InvalidSignature();
    }
}
