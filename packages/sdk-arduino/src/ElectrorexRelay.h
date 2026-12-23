// Electrorex Arduino SDK - the internet side of the cable (docs/02-hardware-protocol.md §7).
// It moves lines between a board that uses ElectrorexSerial and the gateway. Use it through
// ElectrorexDevice::giveInternetTo().
// SPDX-License-Identifier: MIT
#pragma once

#include "ElectrorexTypes.h"

namespace electrorex {

class LineRelay {
 public:
  void begin(Stream& port);
  bool active() const { return port_ != nullptr; }

  // Next line of the board that has to reach the gateway, nullptr when there is none.
  // Valid until the next call.
  const char* nextLine();

  // Tells the board that this line did not leave. Nothing is kept for later: a payment that
  // leaves hours late is worse than one that fails.
  void refuse(const char* line);

  // Gives the board a frame of the gateway, without what it has no use for.
  void deliver(JsonDocument& frame);

 private:
  static const size_t kLineMax = 512;

  void write(JsonDocument& frame);

  Stream* port_ = nullptr;
  char line_[kLineMax + 1];
  size_t length_ = 0;
  bool overflow_ = false;
};

}  // namespace electrorex
