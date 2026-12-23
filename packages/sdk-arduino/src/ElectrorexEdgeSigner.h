// Electrorex Arduino SDK - ElectrorexEdgeSigner: Level 2 (EDGE_ECDSA) key for ESP32.
//
// The secp256k1 private key lives only on the chip. Records are signed on the device
// (EIP-712 RecordEvent, docs/02-hardware-protocol.md §5), so neither the gateway nor its
// operator can forge them. Paste address() in the dashboard when you create the SP.
// SPDX-License-Identifier: MIT
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "ElectrorexUECCConfig.h"

#if ELECTROREX_HAS_EDGE

class ElectrorexEdgeSigner {
 public:
  ElectrorexEdgeSigner();
  // privateKeyHex: 64 hex chars, with or without "0x".
  explicit ElectrorexEdgeSigner(const char* privateKeyHex);
  ~ElectrorexEdgeSigner();

  bool setPrivateKey(const uint8_t privateKey[32]);
  bool setPrivateKeyHex(const char* privateKeyHex);

  // True when a valid key is loaded.
  bool valid() const { return valid_; }

  // EIP-55 checksummed device wallet address ("0x..."), "" when no valid key.
  const char* address() const { return address_; }

  // Signs a 32-byte digest: deterministic (RFC 6979) and low-s normalized, r||s.
  bool signDigest(const uint8_t digest[32], uint8_t signature[64]) const;

#if defined(ESP32)
  // Fills out with a new random private key from the ESP32 hardware RNG. The RNG is
  // only truly random while the radio is on (call WiFi.mode(WIFI_STA) first) or after
  // bootloader_random_enable(). Returns false if no valid key could be produced.
  static bool generatePrivateKey(uint8_t out[32]);
#endif

 private:
  ElectrorexEdgeSigner(const ElectrorexEdgeSigner&) = delete;
  ElectrorexEdgeSigner& operator=(const ElectrorexEdgeSigner&) = delete;

  uint8_t key_[32];
  bool valid_ = false;
  char address_[43];
};

#endif
