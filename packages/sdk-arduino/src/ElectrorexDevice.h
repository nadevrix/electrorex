// Electrorex Arduino SDK - ElectrorexDevice: an ESP8266 / ESP32 with its own wallet on
// Arbitrum, connected over Wi-Fi (HTTPS for what the board asks, WebSocket or HTTP polling
// for the commands it receives). See docs/02-hardware-protocol.md.
// SPDX-License-Identifier: MIT
#pragma once

#if !defined(ESP8266) && !defined(ESP32)
#error "ElectrorexDevice needs an ESP8266 or ESP32. On other boards use ElectrorexSerial with a bridge."
#endif

#include <Arduino.h>
#include <WebSocketsClient.h>

#if defined(ESP32)
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#else
#include <ESP8266HTTPClient.h>
#include <ESP8266WiFi.h>
#include <WiFiClientSecureBearSSL.h>
#endif

#include "ElectrorexRelay.h"
#include "ElectrorexTypes.h"
#include "ElectrorexWallet.h"

#if defined(ESP32)
class ElectrorexEdgeSigner;
#endif

// How the device receives commands.
enum ElectrorexTransport : uint8_t {
  ELECTROREX_WEBSOCKET = 0,  // wss://<gateway>/v1/connect, real time (default on ESP32)
  ELECTROREX_HTTP_POLLING    // GET /v1/hw/commands/poll every interval (default on ESP8266)
};

class ElectrorexDevice {
 public:
  // gatewayUrl: "https://<gateway>" (an optional path prefix is kept).
  // route:      "<username>/<project>/<board>" as shown in the dashboard.
  // secret:     the secret of the board ("sec_live_...").
  // The three strings are not copied: pass literals or buffers that outlive the object.
  ElectrorexDevice(const char* gatewayUrl, const char* route, const char* secret);

  // The wallet of this board: balance, payments, NFTs, contracts and signatures.
  ElectrorexWallet wallet;

  // Call once in setup() after WiFi.begin(). Waits up to 15 s for Wi-Fi, syncs the clock
  // (NTP, falling back to GET /v1/hw/time), loads the Level 2 identity if an edge signer
  // is attached, and opens the command channel. Anything that cannot be done yet is
  // retried from loop(). Returns false only for configuration errors (bad URL, TLS).
  bool begin();

  // Keeps Wi-Fi, clock and command channel alive and dispatches commands. Call it on
  // every loop() iteration; it does not block except while talking to the gateway.
  void loop();

  void onCommand(ElectrorexCommandCallback callback) { commandCallback_ = callback; }
  // TX_RESULT notifications (WebSocket transport only).
  void onTxResult(ElectrorexTxResultCallback callback) { txCallback_ = callback; }

  // Records data on-chain (RECORD_DATA, POST /v1/hw/events).
  //   subject  what the event is about, 1-64 bytes, e.g. "slot-1"
  //   value    decimal string, e.g. "5.00" or "-3.25"
  //   unit     1-16 ASCII chars, e.g. "BOB", "degC"
  //   dataJson JSON object with any extra data (hashed on-chain as payloadHash)
  //   kind     ELECTROREX_KIND_DEVICE_RECORD or ELECTROREX_KIND_CASH_SALE
  //   eventId  idempotency key; nullptr generates one that survives reboots
  // With an edge signer attached (ESP32, Level 2) the record is signed on the chip.
  ElectrorexResult recordEvent(const char* subject, const char* value, const char* unit,
                               const char* dataJson = "{}", const char* kind = ELECTROREX_KIND_DEVICE_RECORD,
                               const char* eventId = nullptr);

  // Calls functionName(args...) on contractTarget with this device's wallet as msg.sender
  // (CALL_CONTRACT, POST /v1/hw/intents). The contract and function must be linked to the
  // server in the dashboard. argsJson is a JSON array, e.g. "[\"0xabc...\", 500]".
  // Custodial (Level 1) devices only; edge-signed intents are not in this SDK yet.
  ElectrorexResult callContract(const char* contractTarget, const char* functionName, const char* argsJson,
                                const char* dataJson = "{}", const char* eventId = nullptr);

  // Makes this board the Wi-Fi module of another one that has no internet and uses
  // ElectrorexSerial, such as an Arduino Uno. port is the cable between them. The wallet of
  // this route becomes the wallet of that board. Call before begin(); see the WiFiModule example.
  void giveInternetTo(Stream& port);

  // Acknowledges a command: "OK" when ok is true, "FAILED" otherwise. dataJson is a JSON
  // object returned to whoever sent the command.
  bool ack(const ElectrorexCommand& cmd, bool ok, const char* dataJson = "{}");
  // Same, with an explicit status: "OK", "FAILED" or "EXPIRED".
  bool ack(const char* commandId, const char* status, const char* dataJson = "{}");

  // Command channel. Call before begin(). intervalMs is used by HTTP polling only.
  void setTransport(ElectrorexTransport transport, uint32_t intervalMs = 2000);

  // TLS. With an https:// gateway and none of these calls, the bundled roots
  // (Let's Encrypt ISRG X1/X2, Google Trust Services R1/R4) are used. Call before begin().
  void setRootCA(const char* pem);  // PEM, may contain several certificates; not copied
#if defined(ESP8266)
  void setFingerprint(const char* sha1Hex);  // "AA:BB:..." SHA-1 of the server certificate
#endif
  // Disables certificate verification. For bench tests only: anyone on the network path
  // can then read the request signatures and impersonate the gateway.
  void setInsecure();

  // Level 2 (EDGE_ECDSA, ESP32): records are signed on the chip with this key.
  // Call before begin(). The signer must outlive the device object.
#if defined(ESP32)
  void useEdgeSigner(ElectrorexEdgeSigner* signer) { signer_ = signer; }
#endif

  // HTTP timeout per request (default 8000 ms).
  void setTimeout(uint16_t ms) { timeoutMs_ = ms; }
  // Where the SDK prints diagnostics (default Serial). nullptr silences it.
  void setLogOutput(Print* out) { log_ = out; }
  // Persistent storage for the boot counter (and the Level 2 nonce). Call before begin().
  void setEepromOffset(int offset) { ids_.setEepromOffset(offset); }  // ESP8266
  void setNvsNamespace(const char* ns) { ids_.setNvsNamespace(ns); }  // ESP32

  // Writes the next auto-generated event id into out (at most 32 chars + NUL).
  void nextEventId(char* out, size_t outSize) { ids_.next(out, outSize); }

  // Current unix time in seconds as used for signatures, 0 if unknown.
  uint32_t now() const;
  // True when the command channel is up (WebSocket authenticated, or last poll succeeded).
  bool connected() const;
  // Filled from GET /v1/hw/identity (edge mode) or AUTH_OK (WebSocket); "" until known.
  const char* deviceWallet() const { return deviceWallet_; }
  const char* signingMode() const { return signingMode_; }

 private:
  friend class ElectrorexWallet;

  bool parseUrl();
  void configureTls();
  void bringUp();
  bool syncClockNtp(uint32_t waitMs);
  bool fetchGatewayTime();
  void setGatewayClock(uint32_t unixSeconds);
  bool fetchIdentity();
  void startWebSocket();
  void onWsEvent(WStype_t type, uint8_t* payload, size_t length);
  void handleFrame(JsonDocument& frame);
  void dispatchCommand(JsonObjectConst frame);
  void pollCommands();
  void maintainWifi();
  void relayLines();
  bool ready(ElectrorexResult* notReady);
  void useEventId(const char* eventId);
  ElectrorexResult exchange(const char* method, const char* path, const String& body, JsonDocument& reply);
  int request(const char* method, const char* path, const String& body, bool sign, JsonDocument& out);
  ElectrorexResult submit(const char* path, bool isIntent, const char* subject, const char* value,
                          const char* unit, const char* dataJson, const char* kind, const char* contractTarget,
                          const char* functionName, const char* argsJson);
  bool buildBody(String& body, bool isIntent, const char* subject, const char* value, const char* unit,
                 const char* dataJson, const char* kind, const char* contractTarget, const char* functionName,
                 const char* argsJson);
  ElectrorexResult finish(bool ok, ElectrorexStatus status, int16_t httpStatus, const char* error);
  void logf(const char* fmt, ...) const;
#if defined(ESP32)
  bool signRecord(JsonDocument& doc, const char* subject, const char* value, const char* unit,
                  const char* dataJson, const char* kind);
  void persistNonce(uint64_t nonce);
#endif

  // configuration
  const char* url_;
  const char* route_;
  const char* secret_;
  char host_[64];
  char basePath_[32];
  uint16_t port_ = 443;
  bool secure_ = true;
  const char* rootCa_ = nullptr;
  bool insecure_ = false;
#if defined(ESP8266)
  const char* fingerprint_ = nullptr;
  BearSSL::X509List* trust_ = nullptr;
  BearSSL::WiFiClientSecure tls_;
#else
  WiFiClientSecure tls_;
#endif
  WiFiClient plain_;
  HTTPClient http_;
  WebSocketsClient ws_;
  ElectrorexTransport transport_;
  uint32_t pollIntervalMs_ = 2000;
  uint16_t timeoutMs_ = 8000;
  Print* log_;

  // state
  bool configured_ = false;
  bool online_ = false;
  bool wsStarted_ = false;
  bool wsAuthenticated_ = false;
  bool pollHealthy_ = false;
  bool clockFromGateway_ = false;
  uint32_t gatewayEpoch_ = 0;
  uint32_t gatewayEpochMillis_ = 0;
  uint32_t lastClockSync_ = 0;
  uint32_t lastPoll_ = 0;
  uint32_t lastPing_ = 0;
  uint32_t lastWifiAttempt_ = 0;
  uint32_t lastIdentityAttempt_ = 0;
  electrorex::EventIdGenerator ids_;
  electrorex::CommandDeduper deduper_;
  ElectrorexCommandCallback commandCallback_ = nullptr;
  ElectrorexTxResultCallback txCallback_ = nullptr;

  electrorex::LineRelay* relay_ = nullptr;  // only with giveInternetTo()

  // identity (Level 2)
#if defined(ESP32)
  ElectrorexEdgeSigner* signer_ = nullptr;
#endif
  bool hasIdentity_ = false;
  uint8_t deviceId_[32];
  uint8_t registry_[20];
  uint64_t chainId_ = 0;
  uint64_t lastNonce_ = 0;
  uint64_t localNonce_ = 0;
  char deviceWallet_[43];
  char signingMode_[16];

  // result buffers (see ElectrorexResult)
  char eventId_[65];
  char txHash_[67];
  char error_[200];
};
