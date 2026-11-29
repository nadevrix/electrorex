#include "Electrorex.h"

ElectrorexDevice::ElectrorexDevice(const String& gatewayBaseUrl) : baseUrl_(gatewayBaseUrl) {
  if (baseUrl_.endsWith("/")) {
    baseUrl_.remove(baseUrl_.length() - 1);
  }
}

void ElectrorexDevice::begin(const String& route, const String& deviceSecret) {
  route_ = route;
  secret_ = deviceSecret;
  serialMode_ = false;
  initBootEpoch();
}

void ElectrorexDevice::beginSerial(Stream& serialPort, const String& route, const String& deviceSecret) {
  serial_ = &serialPort;
  route_ = route;
  secret_ = deviceSecret;
  serialMode_ = true;
  initBootEpoch();

  // Announce presence to local S1 bridge
  String hello = "{\"t\":\"AUTH_HELLO\",\"route\":\"" + route_ + "\",\"chip_id\":\"" + getChipIdHex() + "\"}";
  serial_->println(hello);
}

void ElectrorexDevice::setPollInterval(unsigned long intervalMs) {
  pollIntervalMs_ = intervalMs < 500 ? 500 : intervalMs;
}

void ElectrorexDevice::setInsecureTls(bool insecure) {
  insecureTls_ = insecure;
}

void ElectrorexDevice::onCommand(RexCommandCallback cb) {
  cmdCallback_ = cb;
}

String ElectrorexDevice::getChipIdHex() const {
  char buf[12];
#if defined(ESP32)
  uint32_t chipId = static_cast<uint32_t>(ESP.getEfuseMac() & 0xFFFFFFFFULL);
  snprintf(buf, sizeof(buf), "%08X", chipId);
#else
  snprintf(buf, sizeof(buf), "%08X", ESP.getChipId());
#endif
  return String(buf);
}

void ElectrorexDevice::initBootEpoch() {
  EEPROM.begin(16);
  uint32_t magic = 0;
  uint32_t epoch = 0;
  EEPROM.get(0, magic);
  EEPROM.get(4, epoch);
  if (magic != 0x45525831) {  // "ERX1"
    magic = 0x45525831;
    epoch = 1;
    EEPROM.put(0, magic);
  } else {
    epoch += 1;
  }
  EEPROM.put(4, epoch);
  EEPROM.commit();
  bootEpoch_ = epoch;
  seq_ = 0;
}

uint64_t ElectrorexDevice::nextNonce() {
  seq_ += 1;
  return (static_cast<uint64_t>(bootEpoch_) << 32) | static_cast<uint64_t>(seq_);
}

String ElectrorexDevice::buildSignedBody(
    const String& eventId,
    const String& kind,
    const String& itemCode,
    const String& amountText,
    const String& currency,
    const String& dataJson) {
  uint64_t nonce = nextNonce();
  unsigned long ts = millis() / 1000UL;
  String safeData = dataJson.length() > 0 ? dataJson : "{}";
  String safeAmount = amountText.length() > 0 ? amountText : "0";
  String safeCurrency = currency.length() > 0 ? currency : "unidad";
  String payloadHash = electrorex::sha256Hex(safeData);

  String message = route_ + "|" + getChipIdHex() + "|" + eventId + "|" +
                   String(static_cast<unsigned long>(nonce >> 32)) + ":" +
                   String(static_cast<unsigned long>(nonce & 0xFFFFFFFFUL)) + "|" +
                   String(ts) + "|" + payloadHash;
  String sig = electrorex::hmacSha256Hex(secret_, message);

  String body = "{";
  body += "\"t\":\"SIGN_EVENT\",";
  body += "\"id\":\"" + eventId + "\",";
  body += "\"route\":\"" + route_ + "\",";
  body += "\"chip_id\":\"" + getChipIdHex() + "\",";
  body += "\"kind\":\"" + kind + "\",";
  body += "\"item_code\":\"" + itemCode + "\",";
  body += "\"amount\":\"" + safeAmount + "\",";
  body += "\"currency\":\"" + safeCurrency + "\",";
  body += "\"data\":" + safeData + ",";
  body += "\"nonce_hi\":" + String(static_cast<unsigned long>(nonce >> 32)) + ",";
  body += "\"nonce_lo\":" + String(static_cast<unsigned long>(nonce & 0xFFFFFFFFUL)) + ",";
  body += "\"ts\":" + String(ts) + ",";
  body += "\"sig\":\"" + sig + "\"";
  body += "}";
  return body;
}

RexResult ElectrorexDevice::recordSale(
    const String& itemCode,
    const String& amountText,
    const String& currency,
    const String& dataJson) {
  return signEvent("CASH_SALE", itemCode, amountText, currency, dataJson);
}

RexResult ElectrorexDevice::recordSale(const String& itemCode, uint64_t amountUnits, const String& dataJson) {
  char amountBuf[24];
  snprintf(amountBuf, sizeof(amountBuf), "%llu", static_cast<unsigned long long>(amountUnits));
  return signEvent("CASH_SALE", itemCode, String(amountBuf), "unidad", dataJson);
}

RexResult ElectrorexDevice::signEvent(
    const String& kind,
    const String& itemCode,
    const String& amountText,
    const String& currency,
    const String& dataJson) {
  String eventId = "evt_" + getChipIdHex() + "_" + String(bootEpoch_) + "_" + String(seq_ + 1);
  String body = buildSignedBody(eventId, kind, itemCode, amountText, currency, dataJson);

  if (serialMode_) {
    if (!serial_) {
      return {RexStatus::ERR_NO_SIGNAL, "", "", "", "Serial port not initialized"};
    }
    serial_->println(body);
    return {RexStatus::TX_PENDING, "", "", body, ""};
  }

  return postJson("/v1/hw/events", body);
}

RexResult ElectrorexDevice::signEvent(
    const String& kind,
    const String& itemCode,
    uint64_t amountUnits,
    const String& dataJson) {
  char amountBuf[24];
  snprintf(amountBuf, sizeof(amountBuf), "%llu", static_cast<unsigned long long>(amountUnits));
  return signEvent(kind, itemCode, String(amountBuf), "unidad", dataJson);
}

bool ElectrorexDevice::ack(const String& commandId, const String& status) {
  uint64_t nonce = nextNonce();
  String body = "{\"t\":\"ACK\",\"id\":\"" + commandId + "\",\"route\":\"" + route_ +
                "\",\"status\":\"" + status + "\",\"nonce_lo\":" +
                String(static_cast<unsigned long>(nonce & 0xFFFFFFFFUL)) + "}";

  if (serialMode_ && serial_) {
    serial_->println(body);
    return true;
  }
  RexResult res = postJson("/v1/hw/ack", body);
  return res.status == RexStatus::TX_CONFIRMED || res.status == RexStatus::TX_PENDING;
}

void ElectrorexDevice::loop() {
  if (serialMode_) {
    if (!serial_) return;
    while (serial_->available()) {
      char c = static_cast<char>(serial_->read());
      if (c == '\n') {
        serialBuf_.trim();
        if (serialBuf_.length() > 0) {
          handleSerialLine(serialBuf_);
        }
        serialBuf_ = "";
      } else if (c != '\r') {
        serialBuf_ += c;
      }
    }
    return;
  }

  if (WiFi.status() != WL_CONNECTED || !cmdCallback_) return;
  unsigned long now = millis();
  if (now - lastPollMs_ < pollIntervalMs_) return;
  lastPollMs_ = now;

  String resp;
  if (getJson("/v1/hw/commands/poll?route=" + route_, resp)) {
    if (resp.indexOf("\"t\":\"CMD\"") >= 0) {
      dispatchCommandJson(resp);
    }
  }
}

void ElectrorexDevice::handleSerialLine(const String& line) {
  if (line.indexOf("\"t\":\"CMD\"") >= 0) {
    dispatchCommandJson(line);
  }
}

void ElectrorexDevice::dispatchCommandJson(const String& json) {
  if (!cmdCallback_) return;
  RexCommand cmd;
  cmd.id = extractJsonString(json, "id");
  cmd.action = extractJsonString(json, "action");
  cmd.sku = extractJsonString(json, "sku");
  cmd.slot = extractJsonInt(json, "slot", 1);
  cmd.paidAmount = extractJsonString(json, "paid_amount");
  cmd.currency = extractJsonString(json, "currency");
  cmd.txHash = extractJsonString(json, "tx");
  if (cmd.id.length() > 0) {
    cmdCallback_(cmd);
  }
}

RexResult ElectrorexDevice::postJson(const String& path, const String& jsonBody) {
  RexResult result;
  if (WiFi.status() != WL_CONNECTED) {
    result.status = RexStatus::ERR_NO_SIGNAL;
    result.errorMessage = "WiFi disconnected";
    return result;
  }

  String url = baseUrl_ + path;
  HTTPClient http;
  http.setTimeout(15000);

  bool begun = false;
  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  if (url.startsWith("https://")) {
    if (insecureTls_) secureClient.setInsecure();
    begun = http.begin(secureClient, url);
  } else {
    begun = http.begin(plainClient, url);
  }

  if (!begun) {
    result.status = RexStatus::ERR_NO_SIGNAL;
    result.errorMessage = "HTTP begin failed";
    return result;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Electrorex-Route", route_);
  http.addHeader("X-Electrorex-Secret", secret_);

  int code = http.POST(jsonBody);
  if (code <= 0) {
    result.status = code == HTTPC_ERROR_READ_TIMEOUT ? RexStatus::ERR_TIMEOUT : RexStatus::ERR_NO_SIGNAL;
    result.errorMessage = http.errorToString(code);
    http.end();
    return result;
  }

  String payload = http.getString();
  http.end();
  result.rawResponse = payload;
  result.txHash = extractJsonString(payload, "tx_hash");
  result.deviceWallet = extractJsonString(payload, "server_wallet");
  if (result.deviceWallet.length() == 0) {
    result.deviceWallet = extractJsonString(payload, "device_wallet");
  }

  if (code >= 200 && code < 300) {
    String statusStr = extractJsonString(payload, "status");
    result.status =
        (statusStr == "TX_PENDING" || statusStr == "QUEUED") ? RexStatus::TX_PENDING : RexStatus::TX_CONFIRMED;
  } else {
    result.status = RexStatus::ERR_REJECTED;
    result.errorMessage = extractJsonString(payload, "error");
  }
  return result;
}

bool ElectrorexDevice::getJson(const String& path, String& outBody) {
  String url = baseUrl_ + path;
  HTTPClient http;
  http.setTimeout(8000);

  bool begun = false;
  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  if (url.startsWith("https://")) {
    if (insecureTls_) secureClient.setInsecure();
    begun = http.begin(secureClient, url);
  } else {
    begun = http.begin(plainClient, url);
  }
  if (!begun) return false;

  http.addHeader("X-Electrorex-Route", route_);
  http.addHeader("X-Electrorex-Secret", secret_);
  int code = http.GET();
  if (code >= 200 && code < 300) {
    outBody = http.getString();
    http.end();
    return true;
  }
  http.end();
  return false;
}

String ElectrorexDevice::extractJsonString(const String& json, const String& key) {
  String pattern = "\"" + key + "\":\"";
  int idx = json.indexOf(pattern);
  if (idx < 0) return "";
  int start = idx + pattern.length();
  int end = json.indexOf("\"", start);
  if (end < 0) return "";
  return json.substring(start, end);
}

int ElectrorexDevice::extractJsonInt(const String& json, const String& key, int fallback) {
  String pattern = "\"" + key + "\":";
  int idx = json.indexOf(pattern);
  if (idx < 0) return fallback;
  int start = idx + pattern.length();
  while (start < static_cast<int>(json.length()) && json[start] == ' ') start++;
  int end = start;
  while (end < static_cast<int>(json.length()) && (isDigit(json[end]) || json[end] == '-')) end++;
  if (end == start) return fallback;
  return json.substring(start, end).toInt();
}
