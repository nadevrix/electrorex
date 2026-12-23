// Electrorex Arduino SDK - EIP-712 helpers for Level 2 (EDGE_ECDSA) records.
//
// Pure C++ (no Arduino dependency): reproduces docs/02-hardware-protocol.md §5 and the
// vectors in docs/protocol-test-vectors.json byte for byte.
//
// SPDX-License-Identifier: MIT
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace electrorex {

// On-chain kind codes (ElectrorexRegistry).
enum : uint8_t { kKindCashSale = 0, kKindDeviceRecord = 1 };

// Maps "CASH_SALE" -> 0 and "DEVICE_RECORD" -> 1. Returns false for anything else.
bool kindCode(const char* kind, uint8_t* code);

// Validates a protocol decimal string (^-?\d{1,60}(\.\d{1,18})?$) and encodes it as a
// big-endian two's-complement int256 plus the number of fraction digits written.
// "-3.25" -> -325, decimals 2. Returns false if the text is invalid or overflows int256.
bool parseDecimal(const char* text, uint8_t outInt256[32], uint8_t* decimals);

struct RecordEventMessage {
  uint8_t deviceId[32];
  uint8_t kind;          // kKindCashSale or kKindDeviceRecord
  const char* subject;   // hashed with keccak256(utf8)
  const char* value;     // decimal string, see parseDecimal()
  const char* unit;      // stored as an EIP-712 string (hashed)
  const char* dataJson;  // payloadHash = keccak256(utf8(dataJson))
  uint64_t nonce;
  uint64_t deadline;
};

struct Eip712Domain {
  const char* name;     // "ElectrorexRegistry"
  const char* version;  // "2"
  uint64_t chainId;
  uint8_t verifyingContract[20];
};

// keccak256(0x1901 || domainSeparator || hashStruct(RecordEvent)).
// Returns false if value cannot be encoded.
bool recordEventDigest(const Eip712Domain& domain, const RecordEventMessage& msg, uint8_t digest[32]);

// Derives the EVM address from an uncompressed public key (64 bytes X||Y, no 0x04 prefix)
// and writes it EIP-55 checksummed with "0x" prefix (43 bytes including the NUL).
void addressFromPublicKey(const uint8_t publicKey[64], char out[43]);

// Writes the EIP-55 checksummed form of 20 address bytes ("0x" + 40 chars + NUL).
void checksumAddress(const uint8_t address[20], char out[43]);

// Turns a 64-byte r||s signature into its low-s form (s <= n/2) as Ethereum requires.
// Returns true if s was changed.
bool normalizeLowS(uint8_t signature[64]);

}  // namespace electrorex
