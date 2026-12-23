// Electrorex Arduino SDK - wire-protocol helpers shared by every transport.
// SPDX-License-Identifier: MIT
#include "ElectrorexProtocol.h"

#include <stdio.h>
#include <string.h>

#include "ElectrorexCrypto.h"
#include "ElectrorexEip712.h"

namespace electrorex {

static void appendUint(HmacSha256& h, uint32_t v) {
  char buf[11];
  char* p = buf + sizeof(buf);
  *--p = '\0';
  do {
    *--p = static_cast<char>('0' + v % 10);
    v /= 10;
  } while (v);
  h.update(p);
}

void signRequest(const char* secret, uint32_t timestamp, const char* method, const char* path,
                 const char* route, const char* body, size_t bodyLen, char outHex[65]) {
  HmacSha256 h;
  h.begin(secret);
  appendUint(h, timestamp);
  h.update('.');
  h.update(method);
  h.update('.');
  h.update(path);
  h.update('.');
  h.update(route);
  h.update('.');
  if (body && bodyLen) h.update(body, bodyLen);
  uint8_t mac[32];
  h.final(mac);
  toHex(mac, 32, outHex);
}

void signWsChallenge(const char* secret, const char* challenge, const char* route, char outHex[65]) {
  HmacSha256 h;
  h.begin(secret);
  h.update(challenge);
  h.update('.');
  h.update(route);
  uint8_t mac[32];
  h.final(mac);
  toHex(mac, 32, outHex);
}

bool validEventId(const char* id) {
  if (!id) return false;
  size_t n = 0;
  for (; id[n]; ++n) {
    char c = id[n];
    bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' ||
              c == '.' || c == ':' || c == '-';
    if (!ok || n >= 64) return false;
  }
  return n > 0;
}

bool validValue(const char* value) {
  uint8_t word[32];
  uint8_t decimals;
  return parseDecimal(value, word, &decimals);
}

bool validUnit(const char* unit) {
  if (!unit) return false;
  size_t n = 0;
  for (; unit[n]; ++n) {
    if (unit[n] < 0x20 || unit[n] > 0x7e || n >= 16) return false;
  }
  return n > 0;
}

bool validSubject(const char* subject) {
  if (!subject) return false;
  size_t n = strlen(subject);
  return n >= 1 && n <= 64;
}

bool validAddress(const char* a) {
  if (!a || a[0] != '0' || (a[1] != 'x' && a[1] != 'X')) return false;
  for (uint8_t i = 2; i < 42; ++i) {
    char c = a[i];
    bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
    if (!hex) return false;
  }
  return a[42] == '\0';
}

void formatCents(int32_t cents, char* out, size_t outSize) {
  bool negative = cents < 0;
  uint32_t magnitude = negative ? static_cast<uint32_t>(-(cents + 1)) + 1u : static_cast<uint32_t>(cents);
  snprintf(out, outSize, "%s%lu.%02lu", negative ? "-" : "", static_cast<unsigned long>(magnitude / 100),
           static_cast<unsigned long>(magnitude % 100));
}

void FlatJson::skipSpaces() {
  while (at_ < end_ && (*at_ == ' ' || *at_ == '\t')) ++at_;
}

char* FlatJson::readText() {
  char* start = ++at_;
  char* out = start;
  while (at_ < end_ && *at_ != '"') {
    char c = *at_++;
    if (c != '\\') {
      *out++ = c;
      continue;
    }
    if (at_ >= end_) return nullptr;
    c = *at_++;
    if (c == 'n') {
      c = '\n';
    } else if (c == 't') {
      c = '\t';
    } else if (c == 'r') {
      c = '\r';
    } else if (c == 'b' || c == 'f') {
      c = ' ';
    } else if (c == 'u') {
      uint16_t code = 0;
      for (uint8_t i = 0; i < 4; ++i, ++at_) {
        if (at_ >= end_) return nullptr;
        char d = *at_ | 0x20;
        code = static_cast<uint16_t>(code << 4 | (d >= 'a' ? d - 'a' + 10 : *at_ - '0'));
      }
      c = code < 0x80 ? static_cast<char>(code) : '?';
    }
    *out++ = c;
  }
  if (at_ >= end_) return nullptr;
  ++at_;
  *out = '\0';
  return start;
}

char* FlatJson::readOther() {
  char* start = at_;
  uint8_t depth = 0;
  bool quoted = false;
  for (; at_ < end_; ++at_) {
    char c = *at_;
    if (quoted) {
      if (c == '\\') {
        ++at_;
      } else if (c == '"') {
        quoted = false;
      }
    } else if (c == '"') {
      quoted = true;
    } else if (c == '[' || c == '{') {
      ++depth;
    } else if ((c == ']' || c == '}') && depth) {
      --depth;
    } else if (!depth && (c == ',' || c == '}')) {
      return start;
    }
  }
  return nullptr;
}

bool FlatJson::next() {
  skipSpaces();
  if (!opened_) {
    if (at_ >= end_ || *at_ != separator_) return false;
    ++at_;
    skipSpaces();
  }
  opened_ = false;
  separator_ = ',';
  if (at_ >= end_ || *at_ != '"') return false;
  key = readText();
  if (!key) return false;
  skipSpaces();
  if (at_ >= end_ || *at_++ != ':') return false;
  skipSpaces();
  if (at_ >= end_) return false;
  if (*at_ == '"') {
    value = readText();
    return value != nullptr;
  }
  value = readOther();
  if (!value) return false;
  // Its text ends where the next comma is, so the comma is taken now.
  if (*at_ == ',') {
    *at_++ = '\0';
    opened_ = true;
  } else {
    *at_ = '\0';
    at_ = end_;
  }
  return true;
}

}  // namespace electrorex
