// Electrorex Arduino SDK - the wallet of a board over Wi-Fi.
// SPDX-License-Identifier: MIT
#if defined(ESP8266) || defined(ESP32)

#include "ElectrorexWallet.h"

#include <string.h>

#include "ElectrorexDevice.h"
#include "ElectrorexProtocol.h"

using electrorex::copyText;

namespace {
const char kPathWallet[] = "/v1/hw/wallet";
const uint32_t kStatusIntervalMs = 700;
const uint32_t kPaymentIntervalMs = 2000;

bool isToken(const char* text) {
  size_t n = strlen(text);
  if (n == 0 || n > 42) return false;
  for (const char* p = text; *p; ++p) {
    if (!isalnum(static_cast<unsigned char>(*p))) return false;
  }
  return true;
}
}  // namespace

const char* ElectrorexWallet::error() const { return device_.error_; }

const char* ElectrorexWallet::address() {
  ElectrorexResult notReady;
  if (!device_.deviceWallet_[0] && device_.ready(&notReady)) device_.fetchIdentity();
  return device_.deviceWallet_;
}

const char* ElectrorexWallet::balance(const char* token) {
  if (!fetchBalance(token)) balance_[0] = '\0';
  return balance_;
}

bool ElectrorexWallet::fetchBalance(const char* token) {
  ElectrorexResult result;
  if (!device_.ready(&result)) return false;
  String path = kPathWallet;
  if (token && *token) {
    if (!isToken(token)) {
      device_.finish(false, ELECTROREX_INVALID_INPUT, 0, "token must be a symbol or an address");
      return false;
    }
    path += "/tokens/";
    path += token;
  }
  JsonDocument doc;
  result = device_.exchange("GET", path.c_str(), String(), doc);
  if (!result.ok) return false;
  copyText(balance_, sizeof(balance_), doc["balance"] | "");
  return true;
}

ElectrorexResult ElectrorexWallet::act(const char* path, JsonDocument& body, const char* eventId) {
  device_.useEventId(eventId);
  if (!electrorex::validEventId(device_.eventId_)) {
    return device_.finish(false, ELECTROREX_INVALID_INPUT, 0, "invalid event id");
  }
  ElectrorexResult result;
  if (!device_.ready(&result)) return result;
  body["event_id"] = static_cast<const char*>(device_.eventId_);
  String text;
  if (body.overflowed() || serializeJson(body, text) == 0) {
    return device_.finish(false, ELECTROREX_INVALID_INPUT, 0, "not enough memory for this request");
  }
  JsonDocument reply;
  return device_.exchange("POST", path, text, reply);
}

ElectrorexResult ElectrorexWallet::send(const char* to, const char* amount, const char* token, const char* eventId) {
  JsonDocument body;
  body["to"] = to;
  body["amount"] = amount;
  if (token && *token) body["token"] = token;
  return act("/v1/hw/wallet/send", body, eventId);
}

ElectrorexResult ElectrorexWallet::sendNft(const char* contract, const char* tokenId, const char* to,
                                           const char* eventId) {
  JsonDocument body;
  body["contract"] = contract;
  body["token_id"] = tokenId;
  body["to"] = to;
  return act("/v1/hw/wallet/send-nft", body, eventId);
}

ElectrorexResult ElectrorexWallet::call(const char* contract, const char* function, const char* argsJson,
                                        const char* value, const char* eventId) {
  if (!argsJson || !*argsJson) argsJson = "[]";
  if (!electrorex::validJson(argsJson, true)) {
    return device_.finish(false, ELECTROREX_INVALID_INPUT, 0, "argsJson must be a JSON array such as [7]");
  }
  JsonDocument body;
  body["contract"] = contract;
  body["function"] = function;
  body["args"] = serialized(argsJson);  // as written: parsing would round large numbers
  if (value && *value) body["value"] = value;
  return act("/v1/hw/wallet/call", body, eventId);
}

bool ElectrorexWallet::read(const char* contract, const char* function, const char* argsJson, JsonDocument& out) {
  if (!argsJson || !*argsJson) argsJson = "[]";
  if (!electrorex::validJson(argsJson, true)) {
    device_.finish(false, ELECTROREX_INVALID_INPUT, 0, "argsJson must be a JSON array such as [7]");
    return false;
  }
  ElectrorexResult result;
  if (!device_.ready(&result)) return false;
  String text;
  {
    JsonDocument body;
    body["contract"] = contract;
    body["function"] = function;
    body["args"] = serialized(argsJson);
    serializeJson(body, text);
  }
  return device_.exchange("POST", "/v1/hw/wallet/read", text, out).ok;
}

bool ElectrorexWallet::waitForPayment(const char* amount, const char* token, uint32_t timeoutMs) {
  if (!token) token = "";
  if (*token && !isToken(token)) {
    device_.finish(false, ELECTROREX_INVALID_INPUT, 0, "token must be a symbol or an address");
    return false;
  }
  if (strcmp(token, chargeToken_) != 0) {
    since_[0] = '\0';
    copyText(chargeToken_, sizeof(chargeToken_), token);
  }
  uint32_t start = millis();
  for (;;) {
    ElectrorexResult result;
    if (!device_.ready(&result)) return false;
    String text;
    {
      JsonDocument body;
      body["amount"] = amount;
      if (*token) body["token"] = token;
      if (since_[0]) body["since"] = static_cast<const char*>(since_);
      serializeJson(body, text);
    }
    JsonDocument reply;
    result = device_.exchange("POST", "/v1/hw/wallet/incoming", text, reply);
    if (result.ok) {
      copyText(since_, sizeof(since_), reply["since"] | "");
      if (reply["paid"] | false) return true;
    } else if (result.httpStatus >= 400 && result.httpStatus < 500 && result.httpStatus != 429) {
      return false;  // asking again would get the same answer: see error()
    }
    if (millis() - start >= timeoutMs) return false;
    delay(kPaymentIntervalMs);
  }
}

const char* ElectrorexWallet::sign(const char* message) {
  signature_[0] = '\0';
  ElectrorexResult result;
  if (!device_.ready(&result)) return signature_;
  String text;
  {
    JsonDocument body;
    body["message"] = message;
    serializeJson(body, text);
  }
  JsonDocument reply;
  if (device_.exchange("POST", "/v1/hw/wallet/sign", text, reply).ok) {
    copyText(signature_, sizeof(signature_), reply["signature"] | "");
  }
  return signature_;
}

bool ElectrorexWallet::wait(const ElectrorexResult& action, uint32_t timeoutMs) {
  if (!action.ok || !action.eventId || !*action.eventId) return false;
  if (action.status == ELECTROREX_TX_CONFIRMED) return true;
  // action.eventId may point to the device's own buffer, so the path is built once here.
  String path = "/v1/hw/wallet/actions/";
  path += action.eventId;
  uint32_t start = millis();
  for (;;) {
    JsonDocument reply;
    ElectrorexResult now = device_.exchange("GET", path.c_str(), String(), reply);
    if (now.ok && now.status == ELECTROREX_TX_CONFIRMED) return true;
    if (now.status == ELECTROREX_FAILED) return false;
    if (millis() - start >= timeoutMs) {
      device_.finish(false, ELECTROREX_SUBMITTED, 0, "still waiting for Arbitrum, it was not cancelled");
      return false;
    }
    delay(kStatusIntervalMs);
  }
}

#endif  // ESP8266 || ESP32
