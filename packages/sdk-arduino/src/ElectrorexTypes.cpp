// Electrorex Arduino SDK - shared types, status mapping and persistent event ids.
// SPDX-License-Identifier: MIT
#include "ElectrorexTypes.h"

#include <string.h>

#if defined(ESP32)
#include <Preferences.h>
#include <esp_random.h>
#elif defined(ESP8266) || defined(__AVR__)
#include <EEPROM.h>
#endif

const char* electrorexStatusName(ElectrorexStatus status) {
  switch (status) {
    case ELECTROREX_QUEUED: return "QUEUED";
    case ELECTROREX_SUBMITTED: return "SUBMITTED";
    case ELECTROREX_TX_CONFIRMED: return "TX_CONFIRMED";
    case ELECTROREX_OFFCHAIN_SIGNED: return "OFFCHAIN_SIGNED";
    case ELECTROREX_FAILED: return "FAILED";
    case ELECTROREX_SENT: return "SENT";
    case ELECTROREX_INVALID_INPUT: return "INVALID_INPUT";
    case ELECTROREX_NOT_READY: return "NOT_READY";
    case ELECTROREX_NETWORK_ERROR: return "NETWORK_ERROR";
    case ELECTROREX_AUTH_ERROR: return "AUTH_ERROR";
    case ELECTROREX_HTTP_ERROR: return "HTTP_ERROR";
    case ELECTROREX_SIGNER_ERROR: return "SIGNER_ERROR";
  }
  return "UNKNOWN";
}

namespace electrorex {

ElectrorexStatus statusFromString(const char* text) {
  if (!text) return ELECTROREX_QUEUED;
  if (strcmp(text, "QUEUED") == 0) return ELECTROREX_QUEUED;
  if (strcmp(text, "SUBMITTED") == 0) return ELECTROREX_SUBMITTED;
  if (strcmp(text, "TX_CONFIRMED") == 0) return ELECTROREX_TX_CONFIRMED;
  if (strcmp(text, "OFFCHAIN_SIGNED") == 0) return ELECTROREX_OFFCHAIN_SIGNED;
  return ELECTROREX_FAILED;
}

bool validJson(const char* text, bool wantArray) {
  JsonDocument doc;
  if (!text || deserializeJson(doc, text) != DeserializationError::Ok) return false;
  return wantArray ? doc.is<JsonArray>() : doc.is<JsonObject>();
}

void copyText(char* dst, size_t size, const char* src) {
  if (!size) return;
  size_t i = 0;
  if (src) {
    for (; src[i] && i + 1 < size; ++i) dst[i] = src[i];
  }
  dst[i] = '\0';
}

static uint32_t fnv1a(const void* data, size_t len, uint32_t h = 2166136261u) {
  const uint8_t* p = static_cast<const uint8_t*>(data);
  for (size_t i = 0; i < len; ++i) {
    h ^= p[i];
    h *= 16777619u;
  }
  return h;
}

uint32_t hashText(const char* text) { return text ? fnv1a(text, strlen(text)) : 0; }

bool CommandDeduper::firstTime(const char* id) {
  if (!id || !*id) return true;
  uint32_t h = hashText(id);
  if (h == 0) h = 1;
  for (uint8_t i = 0; i < 8; ++i) {
    if (recent_[i] == h) return false;
  }
  recent_[next_] = h;
  next_ = (next_ + 1) & 7;
  return true;
}

// --- persistent boot counter -------------------------------------------------------

#if defined(ESP8266) || defined(__AVR__)
namespace {
struct StoredIds {
  char magic[4];  // "ERX1"
  uint32_t salt;  // random, regenerated if the storage is wiped
  uint32_t boot;  // incremented on every begin()
  uint32_t reserved;
};
const char kMagic[4] = {'E', 'R', 'X', '1'};
}  // namespace
#endif

#if !defined(ESP8266) && !defined(ESP32)
// Without a hardware generator: the noise of a loose analog input, and the time each reading takes.
static uint32_t noise() {
  uint32_t x = micros();
  for (uint8_t i = 0; i < 64; ++i) {
    x = (x << 3) | (x >> 29);
    x ^= static_cast<uint32_t>(analogRead(A0)) ^ micros();
  }
  return x;
}
#endif

void EventIdGenerator::begin() {
  if (started_) return;
  started_ = true;
  uint32_t salt = 0;
  uint64_t chip = 0;

#if defined(ESP32)
  Preferences prefs;
  if (prefs.begin(nvsNamespace_, false)) {
    salt = prefs.getUInt("salt", 0);
    if (salt == 0) {
      salt = esp_random() | 1u;
      prefs.putUInt("salt", salt);
    }
    boot_ = prefs.getUInt("boot", 0) + 1;
    prefs.putUInt("boot", boot_);
    prefs.end();
  } else {
    salt = esp_random() | 1u;
    boot_ = 1;
  }
  chip = ESP.getEfuseMac();
#elif defined(ESP8266)
  const int kSector = 4096;
  int offset = eepromOffset_ >= 0 ? eepromOffset_ : kSector - static_cast<int>(sizeof(StoredIds));
  if (offset < 0 || offset + static_cast<int>(sizeof(StoredIds)) > kSector) offset = kSector - sizeof(StoredIds);
  EEPROM.begin(kSector);
  StoredIds s;
  EEPROM.get(offset, s);
  if (memcmp(s.magic, kMagic, 4) != 0 || s.salt == 0) {
    memcpy(s.magic, kMagic, 4);
    s.salt = ESP.random() | 1u;
    s.boot = 0;
    s.reserved = 0;
  }
  s.boot += 1;
  EEPROM.put(offset, s);
  EEPROM.end();  // commits and frees the RAM copy of the sector
  salt = s.salt;
  boot_ = s.boot;
  chip = ESP.getChipId();
#elif defined(__AVR__)
  int offset = eepromOffset_ >= 0 ? eepromOffset_ : static_cast<int>(E2END + 1 - sizeof(StoredIds));
  StoredIds s;
  EEPROM.get(offset, s);
  if (memcmp(s.magic, kMagic, 4) != 0 || s.salt == 0) {
    memcpy(s.magic, kMagic, 4);
    s.salt = noise() | 1u;
    s.boot = 0;
    s.reserved = 0;
  }
  s.boot += 1;
  EEPROM.put(offset, s);  // EEPROM.put only rewrites bytes that changed
  salt = s.salt;
  boot_ = s.boot;
#else
  // Nothing is stored here, and random() repeats itself after every reset: with it, a new payment
  // would carry the number of an old one and be taken for a retry.
  salt = noise();
  boot_ = noise() >> 16 | 1u;
#endif

  uint32_t h = fnv1a(&chip, sizeof(chip));
  h = fnv1a(&salt, sizeof(salt), h);
  static const char kHex[] = "0123456789abcdef";
  for (uint8_t i = 0; i < 8; ++i) tag_[i] = kHex[(h >> (28 - 4 * i)) & 0x0f];
  tag_[8] = '\0';
  seq_ = 0;
}

void EventIdGenerator::next(char* out, size_t outSize) {
  if (!started_) begin();
  ++seq_;
  snprintf(out, outSize, "%s.%lu.%lu", tag_, static_cast<unsigned long>(boot_), static_cast<unsigned long>(seq_));
}

}  // namespace electrorex
