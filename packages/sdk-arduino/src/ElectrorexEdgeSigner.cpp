// Electrorex Arduino SDK - ElectrorexEdgeSigner (Level 2, ESP32).
// SPDX-License-Identifier: MIT
#include "ElectrorexEdgeSigner.h"

#if ELECTROREX_HAS_EDGE

#include <string.h>

#include "ElectrorexCrypto.h"
#include "ElectrorexEcdsa.h"
#include "ElectrorexEip712.h"

#if defined(ESP32)
#include <esp_random.h>

static int electrorexEspRng(uint8_t* dest, unsigned size) {
  esp_fill_random(dest, size);
  return 1;
}
#endif

ElectrorexEdgeSigner::ElectrorexEdgeSigner() {
  memset(key_, 0, sizeof(key_));
  address_[0] = '\0';
#if defined(ESP32)
  electrorex::ecdsaSetRng(electrorexEspRng);  // blinding only; signatures stay deterministic
#endif
}

ElectrorexEdgeSigner::ElectrorexEdgeSigner(const char* privateKeyHex) : ElectrorexEdgeSigner() {
  setPrivateKeyHex(privateKeyHex);
}

ElectrorexEdgeSigner::~ElectrorexEdgeSigner() { electrorex::secureZero(key_, sizeof(key_)); }

bool ElectrorexEdgeSigner::setPrivateKey(const uint8_t privateKey[32]) {
  uint8_t publicKey[64];
  valid_ = false;
  address_[0] = '\0';
  if (!electrorex::ecdsaPublicKey(privateKey, publicKey)) return false;
  memcpy(key_, privateKey, 32);
  electrorex::addressFromPublicKey(publicKey, address_);
  valid_ = true;
  return true;
}

bool ElectrorexEdgeSigner::setPrivateKeyHex(const char* privateKeyHex) {
  uint8_t key[32];
  bool ok = electrorex::fromHex(privateKeyHex, key, 32) && setPrivateKey(key);
  electrorex::secureZero(key, sizeof(key));
  if (!ok) {
    valid_ = false;
    address_[0] = '\0';
  }
  return ok;
}

bool ElectrorexEdgeSigner::signDigest(const uint8_t digest[32], uint8_t signature[64]) const {
  return valid_ && electrorex::ecdsaSignDigest(key_, digest, signature);
}

#if defined(ESP32)
bool ElectrorexEdgeSigner::generatePrivateKey(uint8_t out[32]) {
  uint8_t publicKey[64];
  for (uint8_t attempt = 0; attempt < 8; ++attempt) {
    esp_fill_random(out, 32);
    if (electrorex::ecdsaPublicKey(out, publicKey)) return true;
  }
  electrorex::secureZero(out, 32);
  return false;
}
#endif

#endif
