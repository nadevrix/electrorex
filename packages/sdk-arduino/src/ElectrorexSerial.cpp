// Electrorex Arduino SDK - ElectrorexSerial (serial line protocol, §7).
// Output frames are streamed straight to the port (no String, no JSON document) so the
// class fits an Arduino Uno; only incoming lines are parsed with a short-lived
// ArduinoJson document.
// SPDX-License-Identifier: MIT
#include "ElectrorexSerial.h"

#include <stdlib.h>
#include <string.h>

#include "ElectrorexProtocol.h"

using electrorex::copyText;
using electrorex::hashText;

namespace {
const uint32_t kAnswerTimeoutMs = 5000;
const uint8_t kTries = 2;  // a line can get lost in a cable, and asking twice changes nothing
const uint32_t kStatusIntervalMs = 700;
const uint32_t kPaymentIntervalMs = 2000;
}  // namespace

ElectrorexSerial::ElectrorexSerial(Stream& port) : port_(port) {
  eventId_[0] = error_[0] = since_[0] = '\0';
}

void ElectrorexSerial::begin() { ids_.begin(); }

ElectrorexResult ElectrorexSerial::result(bool ok, ElectrorexStatus status) {
  ElectrorexResult r;
  r.ok = ok;
  r.status = status;
  r.httpStatus = 0;
  r.cached = false;
  r.eventId = eventId_;
  r.txHash = "";
  r.error = error_;
  return r;
}

void ElectrorexSerial::setError(const __FlashStringHelper* error) {
  strncpy_P(error_, reinterpret_cast<PGM_P>(error), sizeof(error_) - 1);
  error_[sizeof(error_) - 1] = '\0';
}

ElectrorexResult ElectrorexSerial::invalid(const __FlashStringHelper* error) {
  setError(error);
  return result(false, ELECTROREX_INVALID_INPUT);
}

ElectrorexResult ElectrorexSerial::sent() {
  error_[0] = '\0';
  return result(true, ELECTROREX_SENT);
}

const char* ElectrorexSerial::resolveEventId(const char* eventId) {
  if (eventId && *eventId) {
    copyText(eventId_, sizeof(eventId_), eventId);
  } else {
    ids_.next(eventId_, sizeof(eventId_));
  }
  return eventId_;
}

void ElectrorexSerial::printString(const char* text) {
  static const char kHex[] = "0123456789abcdef";
  port_.write('"');
  for (const char* p = text ? text : ""; *p; ++p) {
    uint8_t c = static_cast<uint8_t>(*p);
    if (c == '"' || c == '\\') {
      port_.write('\\');
      port_.write(c);
    } else if (c < 0x20) {
      port_.print(F("\\u00"));
      port_.write(kHex[c >> 4]);
      port_.write(kHex[c & 0x0f]);
    } else {
      port_.write(c);
    }
  }
  port_.write('"');
}

static bool looksLike(const char* json, char open, char close) {
  if (!json) return false;
  while (*json == ' ') ++json;
  size_t n = strlen(json);
  while (n && json[n - 1] == ' ') --n;
  return n >= 2 && json[0] == open && json[n - 1] == close;
}

void ElectrorexSerial::field(const __FlashStringHelper* name, const char* text) {
  port_.print(F(",\""));
  port_.print(name);
  port_.print(F("\":"));
  printString(text);
}

bool ElectrorexSerial::startAction(const __FlashStringHelper* action, const char* eventId) {
  resolveEventId(eventId);
  if (!electrorex::validEventId(eventId_)) return false;
  port_.print(F("{\"t\":\"WALLET\",\"action\":\""));
  port_.print(action);
  port_.print('"');
  field(F("event_id"), eventId_);
  return true;
}

ElectrorexResult ElectrorexSerial::send(const char* to, const char* amount, const char* token, const char* eventId) {
  if (!electrorex::validAddress(to)) return invalid(F("invalid address"));
  if (!amount || !*amount) return invalid(F("missing amount"));
  if (!startAction(F("send"), eventId)) return invalid(F("invalid event id"));
  field(F("to"), to);
  field(F("amount"), amount);
  if (token && *token) field(F("token"), token);
  port_.print(F("}\n"));
  return sent();
}

ElectrorexResult ElectrorexSerial::sendNft(const char* contract, const char* tokenId, const char* to,
                                           const char* eventId) {
  if (!electrorex::validAddress(contract) || !electrorex::validAddress(to)) {
    return invalid(F("invalid address"));
  }
  if (!tokenId || !*tokenId) return invalid(F("missing token id"));
  if (!startAction(F("send-nft"), eventId)) return invalid(F("invalid event id"));
  field(F("contract"), contract);
  field(F("token_id"), tokenId);
  field(F("to"), to);
  port_.print(F("}\n"));
  return sent();
}

ElectrorexResult ElectrorexSerial::call(const char* contract, const char* function, const char* argsJson,
                                        const char* value, const char* eventId) {
  if (!electrorex::validAddress(contract)) return invalid(F("invalid contract address"));
  if (!function || !*function) return invalid(F("missing function"));
  if (!argsJson || !*argsJson) argsJson = "[]";
  if (!looksLike(argsJson, '[', ']')) return invalid(F("argsJson must be a JSON array"));
  if (!startAction(F("call"), eventId)) return invalid(F("invalid event id"));
  field(F("contract"), contract);
  field(F("function"), function);
  port_.print(F(",\"args\":"));
  port_.print(argsJson);
  if (value && *value) field(F("value"), value);
  port_.print(F("}\n"));
  return sent();
}

ElectrorexResult ElectrorexSerial::recordEvent(const char* subject, const char* value, const char* unit,
                                               const char* dataJson, const char* kind, const char* eventId) {
  resolveEventId(eventId);
  if (!electrorex::validEventId(eventId_)) return invalid(F("invalid event id"));
  if (!electrorex::validSubject(subject)) return invalid(F("subject must be 1-64 bytes"));
  if (!electrorex::validValue(value)) return invalid(F("value must be a decimal string"));
  if (!electrorex::validUnit(unit)) return invalid(F("unit must be 1-16 ASCII chars"));
  if (!dataJson || !*dataJson) dataJson = "{}";
  if (!looksLike(dataJson, '{', '}')) return invalid(F("dataJson must be a JSON object"));
  if (!kind || !*kind) kind = ELECTROREX_KIND_DEVICE_RECORD;
  if (strcmp(kind, ELECTROREX_KIND_DEVICE_RECORD) != 0 && strcmp(kind, ELECTROREX_KIND_CASH_SALE) != 0) {
    return invalid(F("unknown kind"));
  }

  port_.print(F("{\"t\":\"SIGN_EVENT\",\"event_id\":"));
  printString(eventId_);
  port_.print(F(",\"kind\":"));
  printString(kind);
  port_.print(F(",\"subject\":"));
  printString(subject);
  port_.print(F(",\"value\":"));
  printString(value);
  port_.print(F(",\"unit\":"));
  printString(unit);
  port_.print(F(",\"data_json\":"));
  printString(dataJson);
  port_.print(F("}\n"));
  return sent();
}

ElectrorexResult ElectrorexSerial::callContract(const char* contractTarget, const char* functionName,
                                                const char* argsJson, const char* dataJson, const char* eventId) {
  resolveEventId(eventId);
  if (!electrorex::validEventId(eventId_)) return invalid(F("invalid event id"));
  if (!electrorex::validAddress(contractTarget)) return invalid(F("invalid contract address"));
  if (!functionName || !*functionName) return invalid(F("missing function name"));
  if (!argsJson || !*argsJson) argsJson = "[]";
  if (!looksLike(argsJson, '[', ']')) return invalid(F("argsJson must be a JSON array"));
  if (!dataJson || !*dataJson) dataJson = "{}";
  if (!looksLike(dataJson, '{', '}')) return invalid(F("dataJson must be a JSON object"));

  port_.print(F("{\"t\":\"CALL_CONTRACT\",\"event_id\":"));
  printString(eventId_);
  port_.print(F(",\"contract_target\":"));
  printString(contractTarget);
  port_.print(F(",\"function_name\":"));
  printString(functionName);
  port_.print(F(",\"args\":"));
  port_.print(argsJson);
  port_.print(F(",\"data_json\":"));
  printString(dataJson);
  port_.print(F("}\n"));
  return sent();
}

bool ElectrorexSerial::ack(const ElectrorexCommand& cmd, bool ok, const char* dataJson) {
  return ack(cmd.id, ok ? "OK" : "FAILED", dataJson);
}

bool ElectrorexSerial::ack(const char* commandId, const char* status, const char* dataJson) {
  if (!commandId || !*commandId || !status) return false;
  if (!dataJson || !looksLike(dataJson, '{', '}')) dataJson = "{}";
  port_.print(F("{\"t\":\"ACK\",\"id\":"));
  printString(commandId);
  port_.print(F(",\"status\":"));
  printString(status);
  port_.print(F(",\"data\":"));
  port_.print(dataJson);
  port_.print(F("}\n"));
  return true;
}

void ElectrorexSerial::loop() {
  while (port_.available() > 0) {
    int c = port_.read();
    if (c < 0) break;
    if (c == '\r') continue;
    if (c == '\n') {
      size_t length = lineLen_;
      bool dropped = overflow_;
      // Cleared first: attending an order can end up reading more lines from here.
      lineLen_ = 0;
      overflow_ = false;
      line_[length] = '\0';
      if (!dropped && length > 0) {
        handleLine(length);
      } else if (dropped && questions_ && lineIs(F("ANSWER"))) {
        questions_->answered = true;
        setError(F("the answer is too long for this board"));
      }
      continue;
    }
    if (lineLen_ + 1u >= sizeof(line_)) {
      overflow_ = true;  // keep consuming until the newline, then drop the line
      continue;
    }
    line_[lineLen_++] = static_cast<char>(c);
  }
}

// Every line begins with its type: {"t":"ANSWER",...
bool ElectrorexSerial::lineIs(const __FlashStringHelper* type) const {
  PGM_P name = reinterpret_cast<PGM_P>(type);
  size_t n = strlen_P(name);
  return strncmp_P(line_, PSTR("{\"t\":\""), 6) == 0 && strncmp_P(line_ + 6, name, n) == 0 && line_[6 + n] == '"';
}

void ElectrorexSerial::handleLine(size_t length) {
  if (lineIs(F("ANSWER"))) {
    handleAnswer(length);
  } else if (lineIs(F("TX_RESULT"))) {
    handleTxResult(length);
  } else if (lineIs(F("CMD"))) {
    JsonDocument doc;
    if (deserializeJson(doc, static_cast<const char*>(line_), length) != DeserializationError::Ok) return;
    ElectrorexCommand cmd;
    cmd.id = doc["id"] | "";
    cmd.action = doc["action"] | "";
    cmd.params = doc["params"].as<JsonObjectConst>();
    cmd.expiresAt = doc["expires_at"] | 0UL;
    if (!*cmd.id || !deduper_.firstTime(cmd.id)) return;
    if (!commandCallback_) {
      ack(cmd.id, "FAILED", "{\"error\":\"no command handler\"}");
      return;
    }
    commandCallback_(cmd);
  }
}

void ElectrorexSerial::handleTxResult(size_t length) {
  ElectrorexTxResult result = {"", ELECTROREX_FAILED, "", "", ""};
  electrorex::FlatJson frame(line_, length);
  while (frame.next()) {
    bool null = strcmp_P(frame.value, PSTR("null")) == 0;
    if (strcmp_P(frame.key, PSTR("id")) == 0) {
      result.eventId = frame.value;
    } else if (strcmp_P(frame.key, PSTR("status")) == 0) {
      result.status = electrorex::statusFromString(frame.value);
    } else if (strcmp_P(frame.key, PSTR("tx")) == 0 && !null) {
      result.txHash = frame.value;
    } else if (strcmp_P(frame.key, PSTR("error")) == 0 && !null) {
      result.error = frame.value;
    }
  }
  if (result.status == ELECTROREX_TX_CONFIRMED || result.status == ELECTROREX_FAILED) {
    settled_ = hashText(result.eventId);
    settledOk_ = result.status == ELECTROREX_TX_CONFIRMED;
    copyText(error_, sizeof(error_), result.error);
  }
  if (txCallback_) txCallback_(result);
}

// --- questions -----------------------------------------------------------------------

void ElectrorexSerial::handleAnswer(size_t length) {
  uint32_t id = 0;
  const char* value = "";
  const char* error = nullptr;
  bool paid = false;
  bool again = false;
  electrorex::FlatJson frame(line_, length);
  while (frame.next()) {
    if (strcmp_P(frame.key, PSTR("id")) == 0) {
      id = strtoul(frame.value, nullptr, 10);
    } else if (strcmp_P(frame.key, PSTR("value")) == 0) {
      value = frame.value;
    } else if (strcmp_P(frame.key, PSTR("error")) == 0) {
      error = frame.value;
    } else if (strcmp_P(frame.key, PSTR("paid")) == 0) {
      paid = frame.value[0] == 't';
    } else if (strcmp_P(frame.key, PSTR("retry")) == 0) {
      again = frame.value[0] == 't';
    }
  }
  for (Question* q = questions_; q; q = q->next) {
    if (q->id != id || q->answered) continue;
    q->answered = true;
    q->paid = paid;
    q->again = again;
    if (error) {
      copyText(error_, sizeof(error_), error);
      return;
    }
    size_t size = strlen(value) + 1;
    q->value = static_cast<char*>(malloc(size));
    if (q->value) {
      memcpy(q->value, value, size);
      q->ok = true;
    } else {
      setError(F("not enough memory for the answer"));
    }
    return;
  }
}

// fields() writes the rest of the question to the port. It runs once per try.
template <typename Fields>
ElectrorexSerial::Question ElectrorexSerial::ask(const __FlashStringHelper* what, Fields fields) {
  ids_.begin();
  Question q;
  // The boot number keeps an answer meant for before a reset from being taken as this one.
  q.id = ids_.bootCount() << 16 | ++asked_;
  q.value = nullptr;
  q.answered = q.ok = q.paid = q.again = false;
  q.next = questions_;
  questions_ = &q;
  for (uint8_t i = 0; i < kTries && !q.answered; ++i) {
    port_.print(F("{\"t\":\"ASK\",\"id\":\""));
    port_.print(q.id);
    port_.print(F("\",\"ask\":\""));
    port_.print(what);
    port_.print('"');
    fields();
    port_.print(F("}\n"));
    uint32_t start = millis();
    while (!q.answered && millis() - start < kAnswerTimeoutMs) {
      loop();
      yield();
    }
  }
  questions_ = q.next;
  if (q.ok) {
    error_[0] = '\0';
  } else if (!q.answered) {
    q.again = true;
    setError(F("no answer: check the cable and what gives it internet"));
  }
  return q;
}

template <typename Fields>
const char* ElectrorexSerial::text(const __FlashStringHelper* what, Fields fields) {
  free(answer_);
  answer_ = nullptr;
  Question q = ask(what, fields);
  free(answer_);  // of an order that asked something in the middle
  answer_ = q.value;
  return answer_ ? answer_ : "";
}

void ElectrorexSerial::pause(uint32_t ms) {
  uint32_t start = millis();
  while (millis() - start < ms) {
    loop();
    yield();
  }
}

const char* ElectrorexSerial::address() {
  return text(F("address"), [] {});
}

const char* ElectrorexSerial::balance(const char* token) {
  return text(F("balance"), [&] {
    if (token && *token) field(F("token"), token);
  });
}

const char* ElectrorexSerial::read(const char* contract, const char* function, const char* argsJson) {
  if (!argsJson || !*argsJson) argsJson = "[]";
  if (!electrorex::validAddress(contract)) {
    setError(F("invalid contract address"));
    return "";
  }
  if (!looksLike(argsJson, '[', ']')) {
    setError(F("argsJson must be a JSON array"));
    return "";
  }
  return text(F("read"), [&] {
    field(F("contract"), contract);
    field(F("function"), function);
    port_.print(F(",\"args\":"));
    port_.print(argsJson);
  });
}

const char* ElectrorexSerial::sign(const char* message) {
  return text(F("sign"), [&] { field(F("message"), message); });
}

bool ElectrorexSerial::waitForPayment(const char* amount, const char* token, uint32_t timeoutMs) {
  uint32_t which = token && *token ? hashText(token) : 0;
  if (which != chargeToken_) {
    since_[0] = '\0';
    chargeToken_ = which;
  }
  uint32_t start = millis();
  for (;;) {
    Question q = ask(F("incoming"), [&] {
      field(F("amount"), amount);
      if (which) field(F("token"), token);
      if (since_[0]) field(F("since"), since_);
    });
    if (q.ok) {
      bool fits = strlen(q.value) < sizeof(since_);
      if (fits) copyText(since_, sizeof(since_), q.value);
      free(q.value);
      if (!fits) {
        setError(F("this wallet holds too much for this board to count"));
        return false;
      }
      if (q.paid) return true;
    } else if (!q.again) {
      return false;  // asking again would get the same answer: see error()
    }
    if (millis() - start >= timeoutMs) return false;
    pause(kPaymentIntervalMs);
  }
}

bool ElectrorexSerial::wait(const ElectrorexResult& action, uint32_t timeoutMs) {
  if (!action.ok || !action.eventId || !*action.eventId) return false;
  // action.eventId points to eventId_, and an order attended meanwhile can start another action.
  char id[sizeof(eventId_)];
  copyText(id, sizeof(id), action.eventId);
  uint32_t key = hashText(id);
  uint32_t start = millis();
  for (;;) {
    if (settled_ != key) pause(kStatusIntervalMs);
    if (settled_ == key) {
      if (!settledOk_ && !error_[0]) setError(F("the action failed"));
      return settledOk_;
    }
    Question q = ask(F("action"), [&] { field(F("event_id"), id); });
    bool confirmed = q.ok && strcmp_P(q.value, PSTR("TX_CONFIRMED")) == 0;
    bool unknown = q.ok && strcmp_P(q.value, PSTR("UNKNOWN")) == 0;
    free(q.value);
    if (confirmed) return true;
    if (!q.ok && !q.again) return false;
    if (settled_ != key && millis() - start >= timeoutMs) {
      setError(unknown ? F("it did not reach Electrorex, nothing was sent")
                       : F("still waiting for Arbitrum, it was not cancelled"));
      return false;
    }
  }
}
