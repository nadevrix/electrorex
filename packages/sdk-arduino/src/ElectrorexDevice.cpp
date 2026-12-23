// Electrorex Arduino SDK - ElectrorexDevice (Wi-Fi transport for ESP8266 / ESP32).
// Implements docs/02-hardware-protocol.md §3 (HTTP), §4 (WebSocket) and §5 (Level 2 records).
// SPDX-License-Identifier: MIT
#if defined(ESP8266) || defined(ESP32)

#include "ElectrorexDevice.h"

#include <stdarg.h>
#include <string.h>
#include <time.h>

#include "ElectrorexCrypto.h"
#include "ElectrorexProtocol.h"
#include "ElectrorexRootCA.h"

#if defined(ESP32)
#include <Preferences.h>

#include "ElectrorexEdgeSigner.h"
#include "ElectrorexEip712.h"
#endif

using electrorex::copyText;

namespace {
const uint32_t kMinValidUnix = 1700000000UL;  // anything older means the clock is not set
const uint32_t kWifiWaitMs = 15000;
const uint32_t kNtpWaitMs = 4000;
const uint32_t kWifiRetryMs = 10000;
const uint32_t kClockRetryMs = 5000;
const uint32_t kIdentityRetryMs = 10000;
const uint32_t kPingIntervalMs = 25000;  // the gateway expects one every <= 30 s
const uint32_t kEdgeDeadlineSeconds = 3600;

const char kPathTime[] = "/v1/hw/time";
const char kPathIdentity[] = "/v1/hw/identity";
const char kPathEvents[] = "/v1/hw/events";
const char kPathIntents[] = "/v1/hw/intents";
const char kPathPoll[] = "/v1/hw/commands/poll";
const char kPathAck[] = "/v1/hw/ack";
const char kPathConnect[] = "/v1/connect";
const char kTimeHeader[] = "X-Electrorex-Time";
}  // namespace

ElectrorexDevice::ElectrorexDevice(const char* gatewayUrl, const char* route, const char* secret)
    : wallet(*this),
      url_(gatewayUrl),
      route_(route),
      secret_(secret),
#if defined(ESP32)
      transport_(ELECTROREX_WEBSOCKET),
#else
      transport_(ELECTROREX_HTTP_POLLING),
#endif
      log_(&Serial) {
  host_[0] = basePath_[0] = '\0';
  deviceWallet_[0] = signingMode_[0] = '\0';
  eventId_[0] = txHash_[0] = error_[0] = '\0';
  memset(deviceId_, 0, sizeof(deviceId_));
  memset(registry_, 0, sizeof(registry_));
}

void ElectrorexDevice::logf(const char* fmt, ...) const {
  if (!log_) return;
  char line[160];
  va_list args;
  va_start(args, fmt);
  vsnprintf(line, sizeof(line), fmt, args);
  va_end(args);
  log_->print(F("[electrorex] "));
  log_->println(line);
}

// --- configuration -----------------------------------------------------------------

bool ElectrorexDevice::parseUrl() {
  const char* p = url_;
  if (!p) return false;
  if (strncmp(p, "https://", 8) == 0) {
    secure_ = true;
    port_ = 443;
    p += 8;
  } else if (strncmp(p, "http://", 7) == 0) {
    secure_ = false;
    port_ = 80;
    p += 7;
  } else {
    return false;
  }

  size_t hostLen = strcspn(p, ":/");
  if (hostLen == 0 || hostLen >= sizeof(host_)) return false;
  memcpy(host_, p, hostLen);
  host_[hostLen] = '\0';
  p += hostLen;

  if (*p == ':') {
    char* end = nullptr;
    unsigned long port = strtoul(p + 1, &end, 10);
    if (end == p + 1 || port == 0 || port > 65535) return false;
    port_ = static_cast<uint16_t>(port);
    p = end;
  }
  if (*p != '\0' && *p != '/') return false;

  size_t pathLen = strlen(p);
  while (pathLen && p[pathLen - 1] == '/') --pathLen;
  if (pathLen >= sizeof(basePath_)) return false;
  memcpy(basePath_, p, pathLen);
  basePath_[pathLen] = '\0';
  return true;
}

void ElectrorexDevice::setRootCA(const char* pem) { rootCa_ = pem; }

#if defined(ESP8266)
void ElectrorexDevice::setFingerprint(const char* sha1Hex) { fingerprint_ = sha1Hex; }
#endif

void ElectrorexDevice::setInsecure() { insecure_ = true; }

void ElectrorexDevice::setTransport(ElectrorexTransport transport, uint32_t intervalMs) {
  transport_ = transport;
  pollIntervalMs_ = intervalMs < 500 ? 500 : intervalMs;
}

void ElectrorexDevice::configureTls() {
  if (!secure_) return;
  if (insecure_) {
    logf("WARNING: TLS certificate checks are off, use this on the bench only");
    tls_.setInsecure();
    return;
  }
#if defined(ESP8266)
  tls_.setBufferSizes(4096, 512);  // a full 16 KB record buffer does not fit next to the sketch
  if (fingerprint_) {
    tls_.setFingerprint(fingerprint_);
    return;
  }
  if (!trust_) {
    trust_ = new BearSSL::X509List(rootCa_ ? rootCa_ : ELECTROREX_DEFAULT_ROOT_CAS);
  }
  tls_.setTrustAnchors(trust_);
#else
  tls_.setCACert(rootCa_ ? rootCa_ : ELECTROREX_DEFAULT_ROOT_CAS);
#endif
}

// --- clock -------------------------------------------------------------------------

uint32_t ElectrorexDevice::now() const {
  if (clockFromGateway_) return gatewayEpoch_ + (millis() - gatewayEpochMillis_) / 1000;
  time_t t = time(nullptr);
  return t > static_cast<time_t>(kMinValidUnix) ? static_cast<uint32_t>(t) : 0;
}

void ElectrorexDevice::setGatewayClock(uint32_t unixSeconds) {
  if (unixSeconds < kMinValidUnix) return;
  gatewayEpoch_ = unixSeconds;
  gatewayEpochMillis_ = millis();
  clockFromGateway_ = true;
#if defined(ESP8266)
  tls_.setX509Time(unixSeconds);
#endif
}

bool ElectrorexDevice::syncClockNtp(uint32_t waitMs) {
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  uint32_t start = millis();
  while (time(nullptr) < static_cast<time_t>(kMinValidUnix)) {
    if (millis() - start >= waitMs) return false;
    delay(100);
  }
#if defined(ESP8266)
  tls_.setX509Time(time(nullptr));
#endif
  return true;
}

bool ElectrorexDevice::fetchGatewayTime() {
  JsonDocument doc;
  if (request("GET", kPathTime, String(), false, doc) != 200) return false;
  uint32_t t = doc["now"] | 0UL;
  setGatewayClock(t);
  return t >= kMinValidUnix;
}

// --- lifecycle ---------------------------------------------------------------------

bool ElectrorexDevice::begin() {
  configured_ = false;
  if (!route_ || !*route_ || !secret_ || !*secret_) {
    logf("missing device route or secret");
    return false;
  }
  if (!parseUrl()) {
    logf("invalid gateway URL, expected https://host[:port]");
    return false;
  }
  if (strcmp(host_, "localhost") == 0 || strncmp(host_, "127.", 4) == 0) {
    logf("'%s' is this board, not your computer: use the computer's LAN address", host_);
    return false;
  }
#if defined(ESP32)
  if (signer_ && !signer_->valid()) {
    logf("the edge signer has no valid private key");
    return false;
  }
#endif

  ids_.begin();
  configureTls();
  http_.setReuse(true);
  configured_ = true;

#if defined(ESP32)
  if (signer_) {
    Preferences prefs;
    if (prefs.begin(ids_.nvsNamespace(), true)) {
      localNonce_ = prefs.getULong64("nonce", 0);
      prefs.end();
    }
  }
#endif

  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < kWifiWaitMs) delay(100);
  if (WiFi.status() == WL_CONNECTED) {
    bringUp();
  } else {
    lastWifiAttempt_ = millis();
    logf("no Wi-Fi yet, retrying from loop()");
  }
  return true;
}

// Everything that needs a working network. Each step is skipped once done, so it is
// safe to call again from loop() until all of them succeed.
void ElectrorexDevice::bringUp() {
  if (now() == 0) {
    lastClockSync_ = millis();
    if (!syncClockNtp(kNtpWaitMs) && !fetchGatewayTime()) {
      logf("clock not set (NTP and gateway unreachable), retrying");
      return;
    }
  }
#if defined(ESP32)
  if (signer_ && !hasIdentity_) {
    lastIdentityAttempt_ = millis();
    if (!fetchIdentity()) return;
  }
#endif
  if (transport_ == ELECTROREX_WEBSOCKET && !wsStarted_) startWebSocket();
  if (!online_) {
    online_ = true;
    logf("ready as %s", route_);
  }
}

void ElectrorexDevice::maintainWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (online_) {
    online_ = false;
    pollHealthy_ = false;
    logf("Wi-Fi lost, reconnecting");
  }
  if (millis() - lastWifiAttempt_ >= kWifiRetryMs) {
    lastWifiAttempt_ = millis();
    WiFi.reconnect();
  }
}

void ElectrorexDevice::giveInternetTo(Stream& port) {
  transport_ = ELECTROREX_WEBSOCKET;
  if (!relay_) relay_ = new electrorex::LineRelay();
  relay_->begin(port);
}

// Before anything else in loop(), so the other board hears at once that there is no internet.
void ElectrorexDevice::relayLines() {
  while (const char* line = relay_->nextLine()) {
    if (!connected() || !ws_.sendTXT(line)) relay_->refuse(line);
  }
}

void ElectrorexDevice::loop() {
  if (relay_) relayLines();
  if (!configured_) return;
  maintainWifi();
  if (WiFi.status() != WL_CONNECTED) return;

  if (!online_) {
    bool clockDue = now() != 0 || millis() - lastClockSync_ >= kClockRetryMs;
    bool identityDue = lastIdentityAttempt_ == 0 || millis() - lastIdentityAttempt_ >= kIdentityRetryMs;
    if (clockDue && identityDue) bringUp();
    if (!online_) return;
  }

  if (transport_ == ELECTROREX_WEBSOCKET) {
    ws_.loop();
    if (wsAuthenticated_ && millis() - lastPing_ >= kPingIntervalMs) {
      lastPing_ = millis();
      ws_.sendTXT("{\"t\":\"PING\"}");
    }
  } else if (millis() - lastPoll_ >= pollIntervalMs_) {
    lastPoll_ = millis();
    pollCommands();
  }
}

bool ElectrorexDevice::connected() const {
  if (!online_) return false;
  return transport_ == ELECTROREX_WEBSOCKET ? wsAuthenticated_ : pollHealthy_;
}

// --- HTTP --------------------------------------------------------------------------

// Returns the HTTP status, or a negative HTTPClient error. A 401 caused by clock skew is
// retried once with the gateway's own clock (every response carries X-Electrorex-Time).
int ElectrorexDevice::request(const char* method, const char* path, const String& body, bool sign,
                              JsonDocument& out) {
  int status = -1;
  for (uint8_t attempt = 0; attempt < 2; ++attempt) {
    out.clear();
    WiFiClient& client = secure_ ? static_cast<WiFiClient&>(tls_) : plain_;
    String fullPath = String(basePath_) + path;
    if (!http_.begin(client, String(host_), port_, fullPath, secure_)) return -1;
    http_.setTimeout(timeoutMs_);
    const char* wanted[] = {kTimeHeader};
    http_.collectHeaders(wanted, 1);

    uint32_t timestamp = now();
    if (sign) {
      char signature[65];
      // The gateway signs over its own path, so a proxy prefix is not part of it.
      electrorex::signRequest(secret_, timestamp, method, path, route_, body.c_str(), body.length(), signature);
      http_.addHeader("X-Electrorex-Route", route_);
      http_.addHeader("X-Electrorex-Timestamp", String(timestamp));
      http_.addHeader("X-Electrorex-Signature", signature);
    }
    if (body.length()) http_.addHeader("Content-Type", "application/json");

    status = http_.sendRequest(method, body);
    uint32_t gatewayTime = 0;
    if (status > 0) {
      gatewayTime = strtoul(http_.header(kTimeHeader).c_str(), nullptr, 10);
      if (deserializeJson(out, http_.getString()) != DeserializationError::Ok) out.clear();
    }
    http_.end();

    if (status != 401 || !sign || attempt > 0 || gatewayTime < kMinValidUnix) return status;
    uint32_t skew = gatewayTime > timestamp ? gatewayTime - timestamp : timestamp - gatewayTime;
    if (skew < 60) return status;  // the clock is fine: the credentials are wrong
    logf("clock was off by %lu s, using the gateway clock", static_cast<unsigned long>(skew));
    setGatewayClock(gatewayTime);
  }
  return status;
}

bool ElectrorexDevice::fetchIdentity() {
  JsonDocument doc;
  int status = request("GET", kPathIdentity, String(), true, doc);
  if (status != 200) {
    logf("could not load the device identity (HTTP %d): %s", status, doc["error"] | "no response");
    return false;
  }
  const char* wallet = doc["device_wallet"] | "";
  const char* registry = doc["registry"] | "";
  copyText(deviceWallet_, sizeof(deviceWallet_), wallet);
  copyText(signingMode_, sizeof(signingMode_), doc["signing_mode"] | "");
  chainId_ = doc["chain_id"] | 0ULL;
  lastNonce_ = doc["last_nonce"] | 0ULL;
#if defined(ESP32)
  if (signer_) {
    if (strcasecmp(wallet, signer_->address()) != 0) {
      logf("this key is %s but the dashboard has %s", signer_->address(), wallet);
      return false;
    }
    if (!electrorex::fromHex(doc["device_id"] | "", deviceId_, sizeof(deviceId_)) ||
        !electrorex::fromHex(registry, registry_, sizeof(registry_))) {
      logf("the gateway has no registry contract, Level 2 records need one");
      return false;
    }
  }
#else
  (void)registry;
#endif
  hasIdentity_ = true;
  return true;
}

// --- events and intents ------------------------------------------------------------

ElectrorexResult ElectrorexDevice::finish(bool ok, ElectrorexStatus status, int16_t httpStatus, const char* error) {
  copyText(error_, sizeof(error_), error);
  ElectrorexResult r;
  r.ok = ok;
  r.status = status;
  r.httpStatus = httpStatus;
  r.cached = false;
  r.eventId = eventId_;
  r.txHash = txHash_;
  r.error = error_;
  return r;
}

bool ElectrorexDevice::ready(ElectrorexResult* notReady) {
  const char* reason = nullptr;
  if (!configured_) {
    reason = "call begin() first";
  } else if (WiFi.status() != WL_CONNECTED) {
    reason = "no Wi-Fi";
  } else {
    if (!online_) bringUp();
    if (now() == 0) reason = "clock not set yet";
  }
  if (reason) *notReady = finish(false, ELECTROREX_NOT_READY, 0, reason);
  return reason == nullptr;
}

void ElectrorexDevice::useEventId(const char* eventId) {
  txHash_[0] = '\0';
  if (eventId && *eventId) {
    copyText(eventId_, sizeof(eventId_), eventId);
  } else {
    ids_.next(eventId_, sizeof(eventId_));
  }
}

// Sends a signed request and turns the answer into a result. A lost connection is retried
// once: actions carry an event_id, so the gateway never runs the same one twice.
ElectrorexResult ElectrorexDevice::exchange(const char* method, const char* path, const String& body,
                                            JsonDocument& reply) {
  int status = request(method, path, body, true, reply);
  if (status <= 0) {
    delay(300);
    status = request(method, path, body, true, reply);
  }
  if (status <= 0) return finish(false, ELECTROREX_NETWORK_ERROR, status, HTTPClient::errorToString(status).c_str());

  if (status == 200 || status == 202) {
    copyText(txHash_, sizeof(txHash_), reply["tx_hash"] | "");
    ElectrorexStatus state = electrorex::statusFromString(reply["status"] | "TX_CONFIRMED");
    bool ok = state != ELECTROREX_FAILED;
    ElectrorexResult r = finish(ok, state, status, ok ? "" : (reply["error"] | "the action failed on Arbitrum"));
    r.cached = reply["cached"] | false;
    return r;
  }
  const char* reason = reply["error"] | "unexpected response";
  if (status == 401 || status == 403) return finish(false, ELECTROREX_AUTH_ERROR, status, reason);
  if (status == 400 || status == 429) return finish(false, ELECTROREX_FAILED, status, reason);
  return finish(false, ELECTROREX_HTTP_ERROR, status, reason);
}

bool ElectrorexDevice::buildBody(String& body, bool isIntent, const char* subject, const char* value, const char* unit,
                                 const char* dataJson, const char* kind, const char* contractTarget,
                                 const char* functionName, const char* argsJson) {
  JsonDocument doc;
  doc["event_id"] = static_cast<const char*>(eventId_);
  if (isIntent) {
    doc["contract_target"] = contractTarget;
    doc["function_name"] = functionName;
    doc["args"] = serialized(argsJson);  // as written: parsing would round large numbers
  } else {
    doc["kind"] = kind;
    doc["subject"] = subject;
    doc["value"] = value;
    doc["unit"] = unit;
  }
  // Sent as text: payloadHash is computed over these exact bytes (§3.3).
  doc["data_json"] = dataJson;
#if defined(ESP32)
  if (signer_ && !isIntent && !signRecord(doc, subject, value, unit, dataJson, kind)) return false;
#endif
  return !doc.overflowed() && serializeJson(doc, body) > 0;
}

ElectrorexResult ElectrorexDevice::submit(const char* path, bool isIntent, const char* subject, const char* value,
                                          const char* unit, const char* dataJson, const char* kind,
                                          const char* contractTarget, const char* functionName,
                                          const char* argsJson) {
  ElectrorexResult notReady;
  if (!ready(&notReady)) return notReady;
#if defined(ESP32)
  if (signer_ && !hasIdentity_) return finish(false, ELECTROREX_SIGNER_ERROR, 0, "device identity not loaded");
#endif

  String body;
  if (!buildBody(body, isIntent, subject, value, unit, dataJson, kind, contractTarget, functionName, argsJson)) {
    return finish(false, ELECTROREX_SIGNER_ERROR, 0, "could not build or sign the request");
  }

  JsonDocument reply;
  ElectrorexResult result = exchange("POST", path, body, reply);
#if defined(ESP32)
  // The nonce may have been used elsewhere: read the current one before the next record.
  if (signer_ && result.httpStatus == 400) hasIdentity_ = fetchIdentity();
#endif
  return result;
}

ElectrorexResult ElectrorexDevice::recordEvent(const char* subject, const char* value, const char* unit,
                                               const char* dataJson, const char* kind, const char* eventId) {
  useEventId(eventId);
  if (!dataJson || !*dataJson) dataJson = "{}";
  if (!kind || !*kind) kind = ELECTROREX_KIND_DEVICE_RECORD;

  if (!electrorex::validEventId(eventId_)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "invalid event id");
  if (!electrorex::validSubject(subject)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "subject must be 1-64 bytes");
  if (!electrorex::validValue(value)) {
    return finish(false, ELECTROREX_INVALID_INPUT, 0, "value must be a decimal string such as \"5.00\"");
  }
  if (!electrorex::validUnit(unit)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "unit must be 1-16 ASCII chars");
  if (strcmp(kind, ELECTROREX_KIND_DEVICE_RECORD) != 0 && strcmp(kind, ELECTROREX_KIND_CASH_SALE) != 0) {
    return finish(false, ELECTROREX_INVALID_INPUT, 0, "unknown kind");
  }
  if (!electrorex::validJson(dataJson, false)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "dataJson must be a JSON object");
  return submit(kPathEvents, false, subject, value, unit, dataJson, kind, nullptr, nullptr, nullptr);
}

ElectrorexResult ElectrorexDevice::callContract(const char* contractTarget, const char* functionName,
                                                const char* argsJson, const char* dataJson, const char* eventId) {
  useEventId(eventId);
  if (!argsJson || !*argsJson) argsJson = "[]";
  if (!dataJson || !*dataJson) dataJson = "{}";

#if defined(ESP32)
  if (signer_) return finish(false, ELECTROREX_INVALID_INPUT, 0, "edge-signed contract calls are not in this SDK yet");
#endif
  if (!electrorex::validEventId(eventId_)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "invalid event id");
  if (!electrorex::validAddress(contractTarget)) {
    return finish(false, ELECTROREX_INVALID_INPUT, 0, "invalid contract address");
  }
  if (!functionName || !*functionName) return finish(false, ELECTROREX_INVALID_INPUT, 0, "missing function name");
  if (!electrorex::validJson(argsJson, true)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "argsJson must be a JSON array");
  if (!electrorex::validJson(dataJson, false)) return finish(false, ELECTROREX_INVALID_INPUT, 0, "dataJson must be a JSON object");
  return submit(kPathIntents, true, nullptr, nullptr, nullptr, dataJson, nullptr, contractTarget, functionName, argsJson);
}

#if defined(ESP32)
bool ElectrorexDevice::signRecord(JsonDocument& doc, const char* subject, const char* value, const char* unit,
                                  const char* dataJson, const char* kind) {
  electrorex::Eip712Domain domain;
  domain.name = "ElectrorexRegistry";
  domain.version = "2";
  domain.chainId = chainId_;
  memcpy(domain.verifyingContract, registry_, sizeof(registry_));

  uint64_t nonce = (localNonce_ > lastNonce_ ? localNonce_ : lastNonce_) + 1;
  electrorex::RecordEventMessage msg;
  memcpy(msg.deviceId, deviceId_, sizeof(deviceId_));
  if (!electrorex::kindCode(kind, &msg.kind)) return false;
  msg.subject = subject;
  msg.value = value;
  msg.unit = unit;
  msg.dataJson = dataJson;
  msg.nonce = nonce;
  msg.deadline = static_cast<uint64_t>(now()) + kEdgeDeadlineSeconds;

  uint8_t digest[32];
  uint8_t signature[64];
  if (!electrorex::recordEventDigest(domain, msg, digest) || !signer_->signDigest(digest, signature)) return false;

  char hex[131] = "0x";
  electrorex::toHex(signature, sizeof(signature), hex + 2);
  doc["signature"] = hex;
  doc["nonce"] = nonce;
  doc["deadline"] = msg.deadline;
  persistNonce(nonce);  // before sending: a reboot mid-request must never reuse it
  return true;
}

void ElectrorexDevice::persistNonce(uint64_t nonce) {
  localNonce_ = nonce;
  Preferences prefs;
  if (prefs.begin(ids_.nvsNamespace(), false)) {
    prefs.putULong64("nonce", nonce);
    prefs.end();
  }
}
#endif

// --- commands ----------------------------------------------------------------------

void ElectrorexDevice::pollCommands() {
  JsonDocument doc;
  int status = request("GET", kPathPoll, String(), true, doc);
  bool healthy = status == 200;
  if (healthy != pollHealthy_ || (!healthy && lastPing_ == 0)) {
    if (healthy) {
      logf("connected to the gateway");
    } else {
      logf("command poll failed (HTTP %d): %s", status, doc["error"] | "no response");
    }
    lastPing_ = millis() | 1;  // reused as "already reported" in polling mode
  }
  pollHealthy_ = healthy;
  if (healthy && strcmp(doc["t"] | "", "CMD") == 0) dispatchCommand(doc.as<JsonObjectConst>());
}

void ElectrorexDevice::dispatchCommand(JsonObjectConst frame) {
  ElectrorexCommand cmd;
  cmd.id = frame["id"] | "";
  cmd.action = frame["action"] | "";
  cmd.params = frame["params"].as<JsonObjectConst>();
  cmd.expiresAt = frame["expires_at"] | 0UL;
  if (!*cmd.id || !deduper_.firstTime(cmd.id)) return;
  if (cmd.expiresAt && now() >= cmd.expiresAt) {
    ack(cmd.id, "EXPIRED");
    return;
  }
  if (!commandCallback_) {
    ack(cmd.id, "FAILED", "{\"error\":\"no command handler\"}");
    return;
  }
  commandCallback_(cmd);
}

bool ElectrorexDevice::ack(const ElectrorexCommand& cmd, bool ok, const char* dataJson) {
  return ack(cmd.id, ok ? "OK" : "FAILED", dataJson);
}

bool ElectrorexDevice::ack(const char* commandId, const char* status, const char* dataJson) {
  if (!configured_ || !commandId || !*commandId || !status) return false;
  JsonDocument doc;
  JsonDocument data;
  if (!dataJson || deserializeJson(data, dataJson) != DeserializationError::Ok || !data.is<JsonObject>()) {
    data.to<JsonObject>();
  }
  bool overSocket = transport_ == ELECTROREX_WEBSOCKET && wsAuthenticated_;
  if (overSocket) doc["t"] = "ACK";
  doc["id"] = commandId;
  doc["status"] = status;
  doc["data"] = data;
  String body;
  serializeJson(doc, body);
  if (overSocket) return ws_.sendTXT(body);

  JsonDocument reply;
  int code = request("POST", kPathAck, body, true, reply);
  if (code != 200) logf("ACK failed (HTTP %d): %s", code, reply["error"] | "no response");
  return code == 200;
}

// --- WebSocket ---------------------------------------------------------------------

void ElectrorexDevice::startWebSocket() {
  wsStarted_ = true;
  String path = String(basePath_) + kPathConnect;
#if defined(ESP8266)
  uint8_t n = 0;
#endif
  if (!secure_) {
    ws_.begin(host_, port_, path.c_str());
#if defined(ESP8266)
  } else if (insecure_) {
    ws_.beginSSL(host_, port_, path.c_str());
  } else if (fingerprint_) {
    uint8_t sha1[20] = {0};
    for (const char* p = fingerprint_; *p && n < 40; ++p) {
      if (!isxdigit(static_cast<unsigned char>(*p))) continue;
      uint8_t digit = *p <= '9' ? *p - '0' : (*p | 0x20) - 'a' + 10;
      sha1[n / 2] = static_cast<uint8_t>(sha1[n / 2] << 4 | digit);
      ++n;
    }
    ws_.beginSSL(host_, port_, path.c_str(), sha1);
  } else {
    ws_.beginSslWithCA(host_, port_, path.c_str(), trust_);
  }
#else
  } else if (insecure_) {
    ws_.beginSSL(host_, port_, path.c_str());
  } else {
    ws_.beginSslWithCA(host_, port_, path.c_str(), rootCa_ ? rootCa_ : ELECTROREX_DEFAULT_ROOT_CAS);
  }
#endif
  ws_.setReconnectInterval(5000);
  ws_.onEvent([this](WStype_t type, uint8_t* payload, size_t length) { onWsEvent(type, payload, length); });
}

void ElectrorexDevice::onWsEvent(WStype_t type, uint8_t* payload, size_t length) {
  if (type == WStype_CONNECTED) {
    JsonDocument hello;
    hello["t"] = "AUTH_HELLO";
    hello["mode"] = "device";
    hello["route"] = route_;
    String text;
    serializeJson(hello, text);
    ws_.sendTXT(text);
  } else if (type == WStype_DISCONNECTED) {
    if (wsAuthenticated_) logf("disconnected from the gateway, reconnecting");
    wsAuthenticated_ = false;
  } else if (type == WStype_TEXT) {
    JsonDocument frame;
    if (deserializeJson(frame, payload, length) == DeserializationError::Ok) handleFrame(frame);
  }
}

void ElectrorexDevice::handleFrame(JsonDocument& frame) {
  const char* type = frame["t"] | "";

  if (strcmp(type, "AUTH_CHALLENGE") == 0) {
    char signature[65];
    electrorex::signWsChallenge(secret_, frame["challenge"] | "", route_, signature);
    JsonDocument verify;
    verify["t"] = "AUTH_VERIFY";
    verify["sig"] = static_cast<const char*>(signature);
    String text;
    serializeJson(verify, text);
    ws_.sendTXT(text);
  } else if (strcmp(type, "AUTH_OK") == 0) {
    wsAuthenticated_ = true;
    lastPing_ = millis();
    copyText(deviceWallet_, sizeof(deviceWallet_), frame["device_wallet"] | "");
    copyText(signingMode_, sizeof(signingMode_), frame["signing_mode"] | "");
    logf("connected to the gateway, wallet %s", deviceWallet_);
  } else if (relay_ && (strcmp(type, "CMD") == 0 || strcmp(type, "TX_RESULT") == 0 || strcmp(type, "ANSWER") == 0)) {
    uint32_t expiresAt = frame["expires_at"] | 0UL;
    if (expiresAt && now() >= expiresAt) {
      ack(frame["id"] | "", "EXPIRED");  // the other board has no clock to notice
    } else {
      relay_->deliver(frame);
    }
  } else if (strcmp(type, "CMD") == 0) {
    dispatchCommand(frame.as<JsonObjectConst>());
  } else if (strcmp(type, "TX_RESULT") == 0) {
    if (!txCallback_) return;
    ElectrorexTxResult result;
    result.eventId = frame["id"] | "";
    result.status = electrorex::statusFromString(frame["status"] | "FAILED");
    result.txHash = frame["tx"] | "";
    result.explorerUrl = frame["explorer_url"] | "";
    result.error = frame["error"] | "";
    txCallback_(result);
  } else if (strcmp(type, "ERR") == 0) {
    logf("gateway error: %s", frame["error"] | "unknown");
  }
}

#endif  // ESP8266 || ESP32
