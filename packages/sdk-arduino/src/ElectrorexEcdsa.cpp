// Electrorex Arduino SDK - secp256k1 ECDSA used by the Level 2 edge signer.
// SPDX-License-Identifier: MIT
#include "ElectrorexEcdsa.h"

#if ELECTROREX_HAS_EDGE

#include <string.h>

#include "ElectrorexCrypto.h"
#include "ElectrorexEip712.h"
#include "vendor/micro-ecc/uECC.h"

// Defined in micro-ecc's uECC.c (exported for testing, not declared in uECC.h).
extern "C" int uECC_sign_with_k(const uint8_t* private_key, const uint8_t* message_hash, unsigned hash_size,
                                const uint8_t* k, uint8_t* signature, uECC_Curve curve);

namespace electrorex {

namespace {

// Big-endian secp256k1 group order.
const uint8_t kOrder[32] = {0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            0xff, 0xff, 0xff, 0xff, 0xfe, 0xba, 0xae, 0xdc, 0xe6, 0xaf, 0x48,
                            0xa0, 0x3b, 0xbf, 0xd2, 0x5e, 0x8c, 0xd0, 0x36, 0x41, 0x41};

void hmac(const uint8_t key[32], const uint8_t* a, size_t aLen, int8_t sep, const uint8_t* b, const uint8_t* c,
          uint8_t out[32]) {
  HmacSha256 h;
  h.begin(key, 32);
  h.update(a, aLen);
  if (sep >= 0) h.update(static_cast<char>(sep));
  if (b) h.update(b, 32);
  if (c) h.update(c, 32);
  h.final(out);
}

}  // namespace

bool ecdsaPublicKey(const uint8_t privateKey[32], uint8_t publicKey[64]) {
  return uECC_compute_public_key(privateKey, publicKey, uECC_secp256k1()) == 1;
}

bool ecdsaSignDigest(const uint8_t privateKey[32], const uint8_t digest[32], uint8_t signature[64]) {
  // RFC 6979 section 3.2 nonce derivation with HMAC-SHA256 (the scheme used by
  // ethers.js, viem and libsecp256k1), so signatures are reproducible across SDKs.
  // micro-ecc's own uECC_sign_deterministic reads T in native word order and does not
  // match RFC 6979, so the nonce is derived here and passed to uECC_sign_with_k().
  uint8_t h1[32];
  memcpy(h1, digest, 32);
  if (memcmp(h1, kOrder, 32) >= 0) {  // bits2octets: h mod n
    int16_t borrow = 0;
    for (int8_t i = 31; i >= 0; --i) {
      int16_t v = static_cast<int16_t>(h1[i]) - kOrder[i] - borrow;
      borrow = v < 0 ? 1 : 0;
      h1[i] = static_cast<uint8_t>(v + (borrow ? 256 : 0));
    }
  }
  uint8_t v[32], k[32];
  memset(v, 0x01, sizeof(v));
  memset(k, 0x00, sizeof(k));
  hmac(k, v, 32, 0x00, privateKey, h1, k);
  hmac(k, v, 32, -1, nullptr, nullptr, v);
  hmac(k, v, 32, 0x01, privateKey, h1, k);
  hmac(k, v, 32, -1, nullptr, nullptr, v);
  bool ok = false;
  for (uint8_t tries = 0; tries < 64 && !ok; ++tries) {
    hmac(k, v, 32, -1, nullptr, nullptr, v);  // T = V (qlen == hlen == 256)
    ok = uECC_sign_with_k(privateKey, digest, 32, v, signature, uECC_secp256k1()) == 1;
    if (!ok) {
      hmac(k, v, 32, 0x00, nullptr, nullptr, k);
      hmac(k, v, 32, -1, nullptr, nullptr, v);
    }
  }
  secureZero(k, sizeof(k));
  secureZero(v, sizeof(v));
  if (!ok) return false;
  normalizeLowS(signature);
  return true;
}

bool ecdsaVerifyDigest(const uint8_t publicKey[64], const uint8_t digest[32], const uint8_t signature[64]) {
  return uECC_verify(publicKey, digest, 32, signature, uECC_secp256k1()) == 1;
}

void ecdsaSetRng(EcdsaRng rng) { uECC_set_rng(rng); }

}  // namespace electrorex

#endif
