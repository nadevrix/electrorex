// Electrorex Arduino SDK - EIP-712 helpers for Level 2 (EDGE_ECDSA) records.
// SPDX-License-Identifier: MIT
#include "ElectrorexEip712.h"

#include <string.h>

#include "ElectrorexCrypto.h"

namespace electrorex {

static const char kDomainType[] =
    "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)";
static const char kRecordEventType[] =
    "RecordEvent(bytes32 deviceId,uint8 kind,bytes32 subjectHash,int256 value,uint8 decimals,"
    "string unit,bytes32 payloadHash,uint64 nonce,uint256 deadline)";

// secp256k1 group order n and n/2 (big-endian).
static const uint8_t kCurveN[32] = {0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                    0xff, 0xff, 0xff, 0xff, 0xfe, 0xba, 0xae, 0xdc, 0xe6, 0xaf, 0x48,
                                    0xa0, 0x3b, 0xbf, 0xd2, 0x5e, 0x8c, 0xd0, 0x36, 0x41, 0x41};
static const uint8_t kCurveHalfN[32] = {0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                        0xff, 0xff, 0xff, 0xff, 0xff, 0x5d, 0x57, 0x6e, 0x73, 0x57, 0xa4,
                                        0x50, 0x1d, 0xdf, 0xe9, 0x2f, 0x46, 0x68, 0x1b, 0x20, 0xa0};

bool kindCode(const char* kind, uint8_t* code) {
  if (!kind || !*kind || strcmp(kind, "DEVICE_RECORD") == 0) {
    *code = kKindDeviceRecord;
    return true;
  }
  if (strcmp(kind, "CASH_SALE") == 0) {
    *code = kKindCashSale;
    return true;
  }
  return false;
}

bool parseDecimal(const char* text, uint8_t out[32], uint8_t* decimals) {
  if (!text) return false;
  const char* p = text;
  bool negative = false;
  if (*p == '-') {
    negative = true;
    ++p;
  }
  memset(out, 0, 32);
  uint8_t intDigits = 0, fracDigits = 0;
  bool inFraction = false;
  for (; *p; ++p) {
    if (*p == '.') {
      if (inFraction || intDigits == 0) return false;
      inFraction = true;
      continue;
    }
    if (*p < '0' || *p > '9') return false;
    if (inFraction) {
      if (++fracDigits > 18) return false;
    } else {
      if (++intDigits > 60) return false;
    }
    // out = out * 10 + digit (big-endian, 256-bit)
    uint16_t carry = static_cast<uint16_t>(*p - '0');
    for (int8_t i = 31; i >= 0; --i) {
      uint16_t v = static_cast<uint16_t>(out[i]) * 10 + carry;
      out[i] = static_cast<uint8_t>(v);
      carry = v >> 8;
    }
    if (carry) return false;
  }
  if (intDigits == 0 || (inFraction && fracDigits == 0)) return false;
  if (out[0] & 0x80) return false;  // magnitude must fit in int256
  if (negative) {
    // two's complement: invert and add one
    uint16_t carry = 1;
    for (int8_t i = 31; i >= 0; --i) {
      uint16_t v = static_cast<uint16_t>(static_cast<uint8_t>(~out[i])) + carry;
      out[i] = static_cast<uint8_t>(v);
      carry = v >> 8;
    }
    // "-0" encodes as 0: the add-one overflowed back to zero, nothing else to do.
  }
  *decimals = fracDigits;
  return true;
}

static void putUint(uint8_t word[32], uint64_t v) {
  memset(word, 0, 32);
  for (uint8_t i = 0; i < 8; ++i) word[31 - i] = static_cast<uint8_t>(v >> (8 * i));
}

static void hashText(const char* text, uint8_t out[32]) {
  keccak256(text ? text : "", text ? strlen(text) : 0, out);
}

bool recordEventDigest(const Eip712Domain& domain, const RecordEventMessage& msg, uint8_t digest[32]) {
  uint8_t word[32];
  uint8_t value[32];
  uint8_t decimals = 0;
  if (!parseDecimal(msg.value, value, &decimals)) return false;

  // domainSeparator
  uint8_t domainSeparator[32];
  {
    Keccak256 k;
    hashText(kDomainType, word);
    k.update(word, 32);
    hashText(domain.name, word);
    k.update(word, 32);
    hashText(domain.version, word);
    k.update(word, 32);
    putUint(word, domain.chainId);
    k.update(word, 32);
    memset(word, 0, 12);
    memcpy(word + 12, domain.verifyingContract, 20);
    k.update(word, 32);
    k.final(domainSeparator);
  }

  // hashStruct(RecordEvent)
  uint8_t structHash[32];
  {
    Keccak256 k;
    hashText(kRecordEventType, word);
    k.update(word, 32);
    k.update(msg.deviceId, 32);
    putUint(word, msg.kind);
    k.update(word, 32);
    hashText(msg.subject, word);
    k.update(word, 32);
    k.update(value, 32);
    putUint(word, decimals);
    k.update(word, 32);
    hashText(msg.unit, word);
    k.update(word, 32);
    hashText(msg.dataJson ? msg.dataJson : "{}", word);
    k.update(word, 32);
    putUint(word, msg.nonce);
    k.update(word, 32);
    putUint(word, msg.deadline);
    k.update(word, 32);
    k.final(structHash);
  }

  Keccak256 k;
  const uint8_t prefix[2] = {0x19, 0x01};
  k.update(prefix, 2);
  k.update(domainSeparator, 32);
  k.update(structHash, 32);
  k.final(digest);
  return true;
}

void checksumAddress(const uint8_t address[20], char out[43]) {
  char lower[41];
  toHex(address, 20, lower);
  uint8_t h[32];
  keccak256(lower, 40, h);
  out[0] = '0';
  out[1] = 'x';
  for (uint8_t i = 0; i < 40; ++i) {
    char c = lower[i];
    uint8_t nibble = (i & 1) ? (h[i >> 1] & 0x0f) : (h[i >> 1] >> 4);
    if (c >= 'a' && nibble >= 8) c = static_cast<char>(c - 'a' + 'A');
    out[2 + i] = c;
  }
  out[42] = '\0';
}

void addressFromPublicKey(const uint8_t publicKey[64], char out[43]) {
  uint8_t h[32];
  keccak256(publicKey, 64, h);
  checksumAddress(h + 12, out);
}

bool normalizeLowS(uint8_t signature[64]) {
  uint8_t* s = signature + 32;
  if (memcmp(s, kCurveHalfN, 32) <= 0) return false;
  // s = n - s
  int16_t borrow = 0;
  for (int8_t i = 31; i >= 0; --i) {
    int16_t v = static_cast<int16_t>(kCurveN[i]) - s[i] - borrow;
    borrow = v < 0 ? 1 : 0;
    s[i] = static_cast<uint8_t>(v + (borrow ? 256 : 0));
  }
  return true;
}

}  // namespace electrorex
