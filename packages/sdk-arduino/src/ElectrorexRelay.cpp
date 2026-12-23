// Electrorex Arduino SDK - the internet side of the cable.
// SPDX-License-Identifier: MIT
#if defined(ESP8266) || defined(ESP32) || defined(ELECTROREX_HOST_TEST)

#include "ElectrorexRelay.h"

#include <string.h>

namespace electrorex {

namespace {
const size_t kErrorMax = 160;
const char kOffline[] = "no connection to Electrorex, nothing was sent";

// Only what a board may say. It never authenticates and never picks another board.
bool mayPass(const char* line, size_t length) {
  if (line[0] != '{') return false;  // debug output of the board
  JsonDocument frame;
  if (deserializeJson(frame, line, length) != DeserializationError::Ok) return false;
  const char* type = frame["t"] | "";
  static const char* const kTypes[] = {"WALLET", "ASK", "ACK", "SIGN_EVENT", "CALL_CONTRACT"};
  for (const char* allowed : kTypes) {
    if (strcmp(type, allowed) == 0) return true;
  }
  return false;
}
}  // namespace

void LineRelay::begin(Stream& port) {
  port_ = &port;
  port_->print('\n');  // ends whatever noise the start left in the cable
}

const char* LineRelay::nextLine() {
  while (port_ && port_->available() > 0) {
    int c = port_->read();
    if (c < 0) break;
    if (c == '\r') continue;
    if (c != '\n') {
      if (length_ < kLineMax) {
        line_[length_++] = static_cast<char>(c);
      } else {
        overflow_ = true;
      }
      continue;
    }
    size_t length = length_;
    bool whole = !overflow_ && length > 0;
    length_ = 0;
    overflow_ = false;
    line_[length] = '\0';
    if (whole && mayPass(line_, length)) return line_;
  }
  return nullptr;
}

void LineRelay::refuse(const char* line) {
  JsonDocument frame;
  if (deserializeJson(frame, line) != DeserializationError::Ok) return;
  const char* type = frame["t"] | "";
  if (strcmp(type, "ACK") == 0) return;
  JsonDocument reply;
  if (strcmp(type, "ASK") == 0) {
    reply["t"] = "ANSWER";
    reply["id"] = frame["id"];
    reply["retry"] = true;
  } else {
    reply["t"] = "TX_RESULT";
    reply["id"] = frame["event_id"];
    reply["status"] = "FAILED";
  }
  reply["error"] = kOffline;
  write(reply);
}

void LineRelay::deliver(JsonDocument& frame) {
  frame.remove("route");
  frame.remove("explorer_url");
  frame.remove("cached");
  const char* error = frame["error"] | "";
  if (strlen(error) > kErrorMax) {
    char cut[kErrorMax + 1];
    copyText(cut, sizeof(cut), error);
    frame["error"] = cut;
  }
  write(frame);
}

void LineRelay::write(JsonDocument& frame) {
  if (!port_) return;
  serializeJson(frame, *port_);
  port_->print('\n');
}

}  // namespace electrorex

#endif  // ESP8266 || ESP32 || ELECTROREX_HOST_TEST
