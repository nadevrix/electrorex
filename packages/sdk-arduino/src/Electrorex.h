#pragma once

#include <Arduino.h>
#include <EEPROM.h>
#if defined(ESP32)
#include <HTTPClient.h>
#include <WiFi.h>
#else
#include <ESP8266HTTPClient.h>
#include <ESP8266WiFi.h>
#endif
#include <WiFiClient.h>
#include <WiFiClientSecure.h>

#include "ElectrorexCrypto.h"

enum class RexStatus {
  HW_CONNECTED,
  TX_PENDING,
  TX_CONFIRMED,
  ERR_NO_SIGNAL,
  ERR_TIMEOUT,
  ERR_REJECTED
};

struct RexCommand {
  String id;
  String action;
  String sku;
  int slot;
  String paidAmount;
  String currency;
  String txHash;
};

struct RexResult {
  RexStatus status;
  String txHash;
  String deviceWallet;
  String rawResponse;
  String errorMessage;
};

typedef void (*RexCommandCallback)(const RexCommand& cmd);

class ElectrorexDevice {
 public:
  explicit ElectrorexDevice(const String& gatewayBaseUrl = "");

  /// Connects directly over Wi-Fi/HTTP(S) to Electrorex Cloud Gateway.
  void begin(const String& route, const String& deviceSecret);

  /// Connects over USB/Serial/UART through a local S1 Bridge (no Wi-Fi needed on chip).
  void beginSerial(Stream& serialPort, const String& route, const String& deviceSecret);

  /// Sets polling interval (ms) for receiving on-chain payment commands in Wi-Fi mode.
  void setPollInterval(unsigned long intervalMs);

  /// Allows insecure TLS on ESP8266 when testing custom HTTPS hosts (enabled by default for easy MVP).
  void setInsecureTls(bool insecure);

  /// Registers callback executed when a remote cloud or on-chain trigger issues a hardware command.
  void onCommand(RexCommandCallback cb);

  /// Polls for pending commands (Wi-Fi) or incoming lines (Serial bridge). Call inside loop().
  void loop();

  /// Records a physical sale with custom amount & free currency/unit (e.g. "slot-1", "5.00", "BOB").
  RexResult recordSale(
      const String& itemCode,
      const String& amountText,
      const String& currency,
      const String& dataJson = "{}");

  /// Backward-compatible numeric overload (amount as integer units).
  RexResult recordSale(const String& itemCode, uint64_t amountUnits, const String& dataJson = "{}");

  /// Signs any custom hardware/sensor event on Arbitrum (`amountText = "0"` for pure telemetry).
  RexResult signEvent(
      const String& kind,
      const String& itemCode,
      const String& amountText,
      const String& currency = "unidad",
      const String& dataJson = "{}");

  /// Backward-compatible numeric overload.
  RexResult signEvent(
      const String& kind,
      const String& itemCode,
      uint64_t amountUnits,
      const String& dataJson = "{}");

  /// Sends physical execution confirmation back to Electrorex after running an actuator.
  bool ack(const String& commandId, const String& status = "OK");

  String getChipIdHex() const;
  uint64_t nextNonce();

 private:
  String baseUrl_;
  String route_;
  String secret_;
  Stream* serial_ = nullptr;
  bool serialMode_ = false;
  bool insecureTls_ = true;
  unsigned long pollIntervalMs_ = 2000;
  unsigned long lastPollMs_ = 0;
  uint32_t bootEpoch_ = 1;
  uint32_t seq_ = 0;
  String serialBuf_;
  RexCommandCallback cmdCallback_ = nullptr;

  void initBootEpoch();
  String buildSignedBody(
      const String& eventId,
      const String& kind,
      const String& itemCode,
      const String& amountText,
      const String& currency,
      const String& dataJson);
  RexResult postJson(const String& path, const String& jsonBody);
  bool getJson(const String& path, String& outBody);
  void handleSerialLine(const String& line);
  void dispatchCommandJson(const String& json);
  static String extractJsonString(const String& json, const String& key);
  static int extractJsonInt(const String& json, const String& key, int fallback = 0);
};
