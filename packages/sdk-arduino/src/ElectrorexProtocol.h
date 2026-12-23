// Electrorex Arduino SDK - wire-protocol helpers shared by every transport.
// Pure C++ (no Arduino dependency) so they are covered by the host test suite.
// SPDX-License-Identifier: MIT
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace electrorex {

// HMAC-SHA256(secret, "<ts>.<METHOD>.<path>.<route>.<raw body>") as 64 lowercase hex
// chars + NUL (docs/02-hardware-protocol.md §3.1).
void signRequest(const char* secret, uint32_t timestamp, const char* method, const char* path,
                 const char* route, const char* body, size_t bodyLen, char outHex[65]);

// WebSocket AUTH_VERIFY signature: HMAC-SHA256(secret, challenge + "." + route) (§4).
void signWsChallenge(const char* secret, const char* challenge, const char* route, char outHex[65]);

// Local validation of the §3.3 field rules, so bad input fails fast on the device
// instead of costing a round trip to the gateway.
bool validEventId(const char* eventId);       // [A-Za-z0-9_.:-]{1,64}
bool validValue(const char* value);           // ^-?\d{1,60}(\.\d{1,18})?$
bool validUnit(const char* unit);             // 1-16 printable ASCII chars
bool validSubject(const char* subject);       // 1-64 bytes
bool validAddress(const char* address);       // 0x + 40 hex chars

// Formats cents as a protocol decimal string: 550 -> "5.50", -325 -> "-3.25".
void formatCents(int32_t cents, char* out, size_t outSize);

// Walks the pairs of a JSON object of one level, in its own text and without asking for
// memory: an Arduino Uno has none to spare. Texts come decoded; numbers, true, false, null,
// lists and objects come as written. The text is not JSON any more afterwards.
class FlatJson {
 public:
  FlatJson(char* text, size_t length) : at_(text), end_(text + length) {}
  bool next();
  const char* key = "";
  const char* value = "";

 private:
  void skipSpaces();
  char* readText();   // at a quote; leaves at_ after the closing one
  char* readOther();  // leaves at_ after the value

  char* at_;
  char* end_;
  char separator_ = '{';
  bool opened_ = false;  // the separator before the next pair is already taken
};

}  // namespace electrorex
