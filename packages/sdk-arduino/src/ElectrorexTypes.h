// Electrorex Arduino SDK - types shared by ElectrorexDevice (Wi-Fi) and
// ElectrorexSerial (USB/UART bridge).
// SPDX-License-Identifier: MIT
#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#define ELECTROREX_SDK_VERSION "0.3.0"

// Event kinds (docs/02-hardware-protocol.md §3.3).
#define ELECTROREX_KIND_DEVICE_RECORD "DEVICE_RECORD"
#define ELECTROREX_KIND_CASH_SALE "CASH_SALE"

// Outcome of an action.
enum ElectrorexStatus : uint8_t {
  ELECTROREX_QUEUED = 0,       // accepted (202), the transaction will be sent asynchronously
  ELECTROREX_SUBMITTED,        // transaction broadcast, waiting for confirmation
  ELECTROREX_TX_CONFIRMED,     // mined on Arbitrum
  ELECTROREX_OFFCHAIN_SIGNED,  // gateway runs without relayer (development): signed, not sent
  ELECTROREX_FAILED,           // refused by the gateway or by Arbitrum: error says why
  ELECTROREX_SENT,             // ElectrorexSerial: line written to the bridge (no reply on serial)
  ELECTROREX_INVALID_INPUT,    // rejected locally, nothing was sent
  ELECTROREX_NOT_READY,        // no Wi-Fi, no clock, or begin() not called
  ELECTROREX_NETWORK_ERROR,    // connection, TLS or timeout error
  ELECTROREX_AUTH_ERROR,       // HTTP 401/403: wrong route/secret or clock skew
  ELECTROREX_HTTP_ERROR,       // any other non-2xx HTTP status (see httpStatus)
  ELECTROREX_SIGNER_ERROR      // Level 2: identity unavailable or signing failed
};

const char* electrorexStatusName(ElectrorexStatus status);

// Result of an action (wallet, recordEvent() or callContract()).
// The strings point to buffers owned by the client object and stay valid until the
// next call on that object. They are never null.
struct ElectrorexResult {
  bool ok;                  // true when the gateway accepted (or the bridge got) the request
  ElectrorexStatus status;  // see ElectrorexStatus
  int16_t httpStatus;       // HTTP status code, 0 when not applicable, < 0 for client errors
  bool cached;              // true when the gateway already knew this event_id (idempotent replay)
  const char* eventId;      // idempotency key that was used (auto-generated if you passed none)
  const char* txHash;       // "0x..." once known, otherwise ""
  const char* error;        // human-readable reason when !ok, otherwise ""

  const char* statusName() const { return electrorexStatusName(status); }
};

// A command sent to this device from the dashboard, the REST API or an SDK.
// Valid only during the onCommand() callback.
struct ElectrorexCommand {
  const char* id;           // "cmd_..."; pass the command to ack()
  const char* action;       // e.g. "DISPENSE", "START_SESSION", "UNLOCK"
  JsonObjectConst params;   // free-form parameters, e.g. cmd.params["slot"] | 1
  uint32_t expiresAt;       // unix seconds; expired commands never reach the callback
};

// TX_RESULT notification for an event or intent (WebSocket and serial transports only). Its texts
// are valid inside the callback, until it asks the wallet something: copy what you need first.
struct ElectrorexTxResult {
  const char* eventId;
  ElectrorexStatus status;  // ELECTROREX_QUEUED, _SUBMITTED, _TX_CONFIRMED, _OFFCHAIN_SIGNED or _FAILED
  const char* txHash;       // "" until known
  const char* explorerUrl;  // "" if the gateway did not send one
  const char* error;        // why it failed, "" otherwise
};

typedef void (*ElectrorexCommandCallback)(const ElectrorexCommand& cmd);
typedef void (*ElectrorexTxResultCallback)(const ElectrorexTxResult& result);

namespace electrorex {

// Maps a gateway status string ("QUEUED", "TX_CONFIRMED", ...) to ElectrorexStatus.
ElectrorexStatus statusFromString(const char* text);

// Remembers the last few command ids so a command redelivered after a reconnect or a
// slow ACK is executed only once.
class CommandDeduper {
 public:
  // Returns true the first time an id is seen.
  bool firstTime(const char* id);

 private:
  uint32_t recent_[8] = {0};
  uint8_t next_ = 0;
};

// Builds idempotent event ids that survive reboots: "<tag>.<boot>.<seq>", where tag is
// 8 hex chars unique to the chip (and to the current contents of its storage), boot is a
// counter persisted in EEPROM/NVS and incremented on every begin(), and seq counts the
// events of this boot. Example: "3fa2c1d0.17.42".
class EventIdGenerator {
 public:
  // Reads and increments the persisted boot counter. Safe to call more than once.
  void begin();

  // ESP8266 / AVR: first byte of the 16 bytes of EEPROM used by the SDK.
  // Defaults: AVR = last 16 bytes of EEPROM (E2END - 15); ESP8266 = bytes 4080..4095 of
  // the 4096-byte emulated EEPROM sector.
  void setEepromOffset(int offset) { eepromOffset_ = offset; }

  // ESP32: Preferences (NVS) namespace used by the SDK. Default "electrorex".
  void setNvsNamespace(const char* ns) { nvsNamespace_ = ns; }
  const char* nvsNamespace() const { return nvsNamespace_; }

  // Writes the next id (at most 32 chars + NUL) into out.
  void next(char* out, size_t outSize);

  uint32_t bootCount() const { return boot_; }
  const char* tag() const { return tag_; }

 private:
  int eepromOffset_ = -1;
  const char* nvsNamespace_ = "electrorex";
  uint32_t boot_ = 0;
  uint32_t seq_ = 0;
  char tag_[9] = {0};
  bool started_ = false;
};

// True when text is a JSON array (or object).
bool validJson(const char* text, bool wantArray);

// Short fingerprint of a text (FNV-1a), to compare ids without keeping them.
uint32_t hashText(const char* text);

// Copies at most size-1 bytes and always terminates.
void copyText(char* dst, size_t size, const char* src);

}  // namespace electrorex
