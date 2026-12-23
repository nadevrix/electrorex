// Electrorex Arduino SDK - secp256k1 ECDSA used by the Level 2 edge signer.
// Thin wrapper over the vendored micro-ecc. Available when ELECTROREX_HAS_EDGE is 1
// (ESP32 and the host test suite).
// SPDX-License-Identifier: MIT
#pragma once

#include <stdint.h>

#include "ElectrorexUECCConfig.h"

#if ELECTROREX_HAS_EDGE
namespace electrorex {

// Returns false if priv is zero or >= the curve order.
bool ecdsaPublicKey(const uint8_t privateKey[32], uint8_t publicKey[64]);

// Deterministic (RFC 6979, HMAC-SHA256) signature of a 32-byte digest, normalized to
// low-s. Output is r||s (64 bytes).
bool ecdsaSignDigest(const uint8_t privateKey[32], const uint8_t digest[32], uint8_t signature[64]);

bool ecdsaVerifyDigest(const uint8_t publicKey[64], const uint8_t digest[32], const uint8_t signature[64]);

// Optional entropy source used by micro-ecc to blind scalar multiplications.
typedef int (*EcdsaRng)(uint8_t* dest, unsigned size);
void ecdsaSetRng(EcdsaRng rng);

}  // namespace electrorex
#endif
