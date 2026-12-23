// Electrorex Arduino SDK - hashing primitives.
//
// SHA-256, HMAC-SHA256 and Keccak-256 (the Ethereum variant, padding 0x01) in
// portable C++ with no Arduino dependency, so the same code runs on AVR, ESP8266,
// ESP32 and in the host test suite (test/host).
//
// SPDX-License-Identifier: MIT
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace electrorex {

class Sha256 {
 public:
  Sha256() { init(); }
  void init();
  void update(const void* data, size_t len);
  void update(const char* text);
  void final(uint8_t out[32]);

  static const size_t kBlockSize = 64;
  static const size_t kDigestSize = 32;

 private:
  void transform();
  uint32_t state_[8];
  uint64_t bitlen_;
  uint8_t data_[64];
  uint8_t datalen_;
};

// Streaming HMAC-SHA256 (RFC 2104). Keys longer than 64 bytes are hashed first.
class HmacSha256 {
 public:
  void begin(const void* key, size_t keyLen);
  void begin(const char* key);
  void update(const void* data, size_t len) { inner_.update(data, len); }
  void update(const char* text) { inner_.update(text); }
  void update(char c) { inner_.update(&c, 1); }
  void final(uint8_t out[32]);

 private:
  Sha256 inner_;
  uint8_t key_[64];
};

// Streaming Keccak-256 as used by Ethereum (NOT NIST SHA3-256).
class Keccak256 {
 public:
  Keccak256() { init(); }
  void init();
  void update(const void* data, size_t len);
  void update(const char* text);
  void final(uint8_t out[32]);

 private:
  uint64_t state_[25];
  uint8_t offset_;
};

void keccak256(const void* data, size_t len, uint8_t out[32]);

// Writes 2*len lowercase hex chars plus a NUL terminator to out.
void toHex(const uint8_t* bytes, size_t len, char* out);

// Parses exactly 2*len hex chars (optional "0x" prefix). Returns false on error.
bool fromHex(const char* hex, uint8_t* out, size_t len);

// Constant-time comparison.
bool equalBytes(const uint8_t* a, const uint8_t* b, size_t len);

// Overwrites memory in a way the optimizer will not remove.
void secureZero(void* p, size_t len);

}  // namespace electrorex
