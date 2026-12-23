// Electrorex Arduino SDK - hashing primitives.
//
// The Keccak-f[1600] permutation follows the public-domain reference design by the
// Keccak team (Bertoni, Daemen, Peeters, Van Assche) in its compact form; this
// implementation is dedicated to the public domain (CC0) like its references.
//
// SPDX-License-Identifier: MIT
#include "ElectrorexCrypto.h"

#include <string.h>

#if defined(__AVR__)
#include <avr/pgmspace.h>
#define ERX_PROGMEM PROGMEM
#define ERX_READ32(p) pgm_read_dword(p)
#define ERX_READ8(p) pgm_read_byte(p)
static inline uint64_t erxRead64(const uint64_t* p) {
  uint64_t v;
  memcpy_P(&v, p, sizeof(v));
  return v;
}
#define ERX_READ64(p) erxRead64(p)
#else
#define ERX_PROGMEM
#define ERX_READ32(p) (*(p))
#define ERX_READ8(p) (*(p))
#define ERX_READ64(p) (*(p))
#endif

namespace electrorex {

// ---------------------------------------------------------------------------
// SHA-256 (FIPS 180-4)
// ---------------------------------------------------------------------------

static const uint32_t kSha256K[64] ERX_PROGMEM = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};

static inline uint32_t rotr32(uint32_t x, uint8_t n) { return (x >> n) | (x << (32 - n)); }

void Sha256::init() {
  state_[0] = 0x6a09e667;
  state_[1] = 0xbb67ae85;
  state_[2] = 0x3c6ef372;
  state_[3] = 0xa54ff53a;
  state_[4] = 0x510e527f;
  state_[5] = 0x9b05688c;
  state_[6] = 0x1f83d9ab;
  state_[7] = 0x5be0cd19;
  bitlen_ = 0;
  datalen_ = 0;
}

void Sha256::update(const void* data, size_t len) {
  const uint8_t* p = static_cast<const uint8_t*>(data);
  for (size_t i = 0; i < len; ++i) {
    data_[datalen_++] = p[i];
    if (datalen_ == 64) {
      transform();
      bitlen_ += 512;
      datalen_ = 0;
    }
  }
}

void Sha256::update(const char* text) {
  if (text) update(text, strlen(text));
}

void Sha256::final(uint8_t out[32]) {
  uint8_t i = datalen_;
  data_[i++] = 0x80;
  if (datalen_ >= 56) {
    while (i < 64) data_[i++] = 0;
    transform();
    i = 0;
  }
  while (i < 56) data_[i++] = 0;
  bitlen_ += static_cast<uint64_t>(datalen_) * 8;
  for (uint8_t b = 0; b < 8; ++b) data_[63 - b] = static_cast<uint8_t>(bitlen_ >> (8 * b));
  transform();
  for (uint8_t w = 0; w < 8; ++w) {
    out[w * 4] = static_cast<uint8_t>(state_[w] >> 24);
    out[w * 4 + 1] = static_cast<uint8_t>(state_[w] >> 16);
    out[w * 4 + 2] = static_cast<uint8_t>(state_[w] >> 8);
    out[w * 4 + 3] = static_cast<uint8_t>(state_[w]);
  }
  init();
}

void Sha256::transform() {
  uint32_t m[64];
  for (uint8_t i = 0, j = 0; i < 16; ++i, j += 4) {
    m[i] = (static_cast<uint32_t>(data_[j]) << 24) | (static_cast<uint32_t>(data_[j + 1]) << 16) |
           (static_cast<uint32_t>(data_[j + 2]) << 8) | static_cast<uint32_t>(data_[j + 3]);
  }
  for (uint8_t i = 16; i < 64; ++i) {
    uint32_t s0 = rotr32(m[i - 15], 7) ^ rotr32(m[i - 15], 18) ^ (m[i - 15] >> 3);
    uint32_t s1 = rotr32(m[i - 2], 17) ^ rotr32(m[i - 2], 19) ^ (m[i - 2] >> 10);
    m[i] = m[i - 16] + s0 + m[i - 7] + s1;
  }
  uint32_t a = state_[0], b = state_[1], c = state_[2], d = state_[3];
  uint32_t e = state_[4], f = state_[5], g = state_[6], h = state_[7];
  for (uint8_t i = 0; i < 64; ++i) {
    uint32_t t1 = h + (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) + ((e & f) ^ (~e & g)) +
                  ERX_READ32(&kSha256K[i]) + m[i];
    uint32_t t2 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
    h = g;
    g = f;
    f = e;
    e = d + t1;
    d = c;
    c = b;
    b = a;
    a = t1 + t2;
  }
  state_[0] += a;
  state_[1] += b;
  state_[2] += c;
  state_[3] += d;
  state_[4] += e;
  state_[5] += f;
  state_[6] += g;
  state_[7] += h;
}

// ---------------------------------------------------------------------------
// HMAC-SHA256
// ---------------------------------------------------------------------------

void HmacSha256::begin(const void* key, size_t keyLen) {
  memset(key_, 0, sizeof(key_));
  if (keyLen > 64) {
    Sha256 h;
    h.update(key, keyLen);
    h.final(key_);
  } else if (keyLen) {
    memcpy(key_, key, keyLen);
  }
  uint8_t pad[64];
  for (uint8_t i = 0; i < 64; ++i) pad[i] = key_[i] ^ 0x36;
  inner_.init();
  inner_.update(pad, sizeof(pad));
  secureZero(pad, sizeof(pad));
}

void HmacSha256::begin(const char* key) { begin(key, key ? strlen(key) : 0); }

void HmacSha256::final(uint8_t out[32]) {
  uint8_t innerHash[32];
  inner_.final(innerHash);
  uint8_t pad[64];
  for (uint8_t i = 0; i < 64; ++i) pad[i] = key_[i] ^ 0x5c;
  Sha256 outer;
  outer.update(pad, sizeof(pad));
  outer.update(innerHash, sizeof(innerHash));
  outer.final(out);
  secureZero(pad, sizeof(pad));
  secureZero(key_, sizeof(key_));
}

// ---------------------------------------------------------------------------
// Keccak-256 (rate 136 bytes, Keccak padding 0x01 ... 0x80)
// ---------------------------------------------------------------------------

static const uint64_t kKeccakRc[24] ERX_PROGMEM = {
    0x0000000000000001ULL, 0x0000000000008082ULL, 0x800000000000808aULL, 0x8000000080008000ULL,
    0x000000000000808bULL, 0x0000000080000001ULL, 0x8000000080008081ULL, 0x8000000000008009ULL,
    0x000000000000008aULL, 0x0000000000000088ULL, 0x0000000080008009ULL, 0x000000008000000aULL,
    0x000000008000808bULL, 0x800000000000008bULL, 0x8000000000008089ULL, 0x8000000000008003ULL,
    0x8000000000008002ULL, 0x8000000000000080ULL, 0x000000000000800aULL, 0x800000008000000aULL,
    0x8000000080008081ULL, 0x8000000000008080ULL, 0x0000000080000001ULL, 0x8000000080008008ULL};
static const uint8_t kKeccakRot[24] ERX_PROGMEM = {1,  3,  6,  10, 15, 21, 28, 36, 45, 55, 2,  14,
                                                   27, 41, 56, 8,  25, 43, 62, 18, 39, 61, 20, 44};
static const uint8_t kKeccakPi[24] ERX_PROGMEM = {10, 7,  11, 17, 18, 3, 5,  16, 8,  21, 24, 4,
                                                  15, 23, 19, 13, 12, 2, 20, 14, 22, 9,  6,  1};
static const uint8_t kKeccakRate = 136;

static inline uint64_t rotl64(uint64_t x, uint8_t n) { return (x << n) | (x >> (64 - n)); }

static void keccakF1600(uint64_t st[25]) {
  uint64_t bc[5];
  for (uint8_t round = 0; round < 24; ++round) {
    for (uint8_t i = 0; i < 5; ++i) bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
    for (uint8_t i = 0; i < 5; ++i) {
      uint64_t t = bc[(i + 4) % 5] ^ rotl64(bc[(i + 1) % 5], 1);
      for (uint8_t j = 0; j < 25; j += 5) st[j + i] ^= t;
    }
    uint64_t t = st[1];
    for (uint8_t i = 0; i < 24; ++i) {
      uint8_t j = ERX_READ8(&kKeccakPi[i]);
      uint64_t tmp = st[j];
      st[j] = rotl64(t, ERX_READ8(&kKeccakRot[i]));
      t = tmp;
    }
    for (uint8_t j = 0; j < 25; j += 5) {
      for (uint8_t i = 0; i < 5; ++i) bc[i] = st[j + i];
      for (uint8_t i = 0; i < 5; ++i) st[j + i] ^= (~bc[(i + 1) % 5]) & bc[(i + 2) % 5];
    }
    st[0] ^= ERX_READ64(&kKeccakRc[round]);
  }
}

static inline void keccakXorByte(uint64_t st[25], uint8_t pos, uint8_t b) {
  st[pos >> 3] ^= static_cast<uint64_t>(b) << (8 * (pos & 7));
}

void Keccak256::init() {
  memset(state_, 0, sizeof(state_));
  offset_ = 0;
}

void Keccak256::update(const void* data, size_t len) {
  const uint8_t* p = static_cast<const uint8_t*>(data);
  for (size_t i = 0; i < len; ++i) {
    keccakXorByte(state_, offset_++, p[i]);
    if (offset_ == kKeccakRate) {
      keccakF1600(state_);
      offset_ = 0;
    }
  }
}

void Keccak256::update(const char* text) {
  if (text) update(text, strlen(text));
}

void Keccak256::final(uint8_t out[32]) {
  keccakXorByte(state_, offset_, 0x01);
  keccakXorByte(state_, kKeccakRate - 1, 0x80);
  keccakF1600(state_);
  for (uint8_t i = 0; i < 32; ++i) out[i] = static_cast<uint8_t>(state_[i >> 3] >> (8 * (i & 7)));
  init();
}

void keccak256(const void* data, size_t len, uint8_t out[32]) {
  Keccak256 k;
  k.update(data, len);
  k.final(out);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

void toHex(const uint8_t* bytes, size_t len, char* out) {
  static const char kHex[] = "0123456789abcdef";
  for (size_t i = 0; i < len; ++i) {
    out[2 * i] = kHex[bytes[i] >> 4];
    out[2 * i + 1] = kHex[bytes[i] & 0x0f];
  }
  out[2 * len] = '\0';
}

static int hexNibble(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

bool fromHex(const char* hex, uint8_t* out, size_t len) {
  if (!hex) return false;
  if (hex[0] == '0' && (hex[1] == 'x' || hex[1] == 'X')) hex += 2;
  for (size_t i = 0; i < len; ++i) {
    int hi = hexNibble(hex[2 * i]);
    if (hi < 0) return false;
    int lo = hexNibble(hex[2 * i + 1]);
    if (lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return hex[2 * len] == '\0';
}

bool equalBytes(const uint8_t* a, const uint8_t* b, size_t len) {
  uint8_t diff = 0;
  for (size_t i = 0; i < len; ++i) diff |= a[i] ^ b[i];
  return diff == 0;
}

void secureZero(void* p, size_t len) {
  volatile uint8_t* v = static_cast<volatile uint8_t*>(p);
  while (len--) *v++ = 0;
}

}  // namespace electrorex
